import { PCMPlayer } from './pcmPlayer.js';
import { getWsBaseUrl } from './runtimeConfig.js';

function calcPacketCRC(uint8Buf, length) {
  let te = 1;
  let ae = 0;
  for (let i = 0; i < length; i++) {
    te = (te + uint8Buf[i]) ^ 2024;
    ae = (ae + te) ^ 2024;
  }
  const crcHex = (((ae << 16) | te) >>> 0).toString(16).padStart(8, '0');
  const crcBytes = new Uint8Array(4);
  for (let i = 0; i < 8; i += 2) {
    crcBytes[i / 2] = parseInt(crcHex.substring(i, i + 2), 16);
  }
  return crcBytes;
}

function buildVoicePacket(evrcPayload116) {
  const pkt = new Uint8Array(129);
  pkt[0] = 0;
  pkt[1] = 0;
  pkt[2] = 6;
  pkt[3] = 216;
  pkt[4] = 0;
  pkt[5] = 0;
  pkt[6] = 0;
  pkt[7] = 121;
  pkt[8] = 10;
  pkt.set(evrcPayload116, 9);
  // Official iTalkPOC calculates CRC over bytes [4..124] (121 bytes)
  const crc = calcPacketCRC(pkt.slice(4, 125), 121);
  pkt.set(crc, 125);
  return pkt;
}

function waitForWasm(timeoutMs = 15000) {
  if (window.__TYT_WASM_READY__ && typeof window.proto_make_login_packet === 'function') {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('โหลดระบบถอดรหัสเสียง EVRC (WASM) ไม่ทันเวลา'));
    }, timeoutMs);
    const onReady = () => {
      clearTimeout(timer);
      resolve();
    };
    window.addEventListener('tyt-wasm-ready', onReady, { once: true });
  });
}

function downsampleTo8kInt16(float32Input, inputSampleRate, micGain = 1.6) {
  const ratio = inputSampleRate / 8000;
  const step = Math.max(ratio, 1);
  const outLength = Math.floor(float32Input.length / ratio);
  const result = new Int16Array(outLength);
  let r = 0;
  for (let c = 0; c < outLength; c++) {
    const idx = Math.floor(r);
    const s = Math.max(-1, Math.min(1, (float32Input[idx] || 0) * micGain));
    result[c] = s < 0 ? s * 32768 : s * 32767;
    r += step;
  }
  return result;
}

export class PocSocketClient {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.ws = null;
    this.pingTimer = null;
    this.reconnectTimer = null;
    this.manualDisconnect = false;
    this.lastGroupId = null;
    this.session = null;
    this.wsLoginInfo = null;
    this.player = new PCMPlayer({ sampleRate: 8000, channels: 1, volume: 1.0, gainBoost: 10.0 });

    // Mic state
    this.micStream = null;
    this.micCtx = null;
    this.micProcessor = null;
    this.pcmRemainder = new Uint8Array(0);
    this.isTransmitting = false;
    this.micRequested = false;

    // Mobile Chrome background/foreground lifecycle recovery
    this.handleVisibilityOrOnline = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (this.manualDisconnect || !this.session) return;

      this.player.ensureContext();
      if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        this.connect(this.session).catch(() => {});
      } else if (this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(window.proto_make_ping_packet());
        } catch {
          // ignore
        }
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityOrOnline);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleVisibilityOrOnline);
      window.addEventListener('pageshow', this.handleVisibilityOrOnline);
    }
  }

  emit(event, payload) {
    if (typeof this.callbacks[event] === 'function') {
      this.callbacks[event](payload);
    }
  }

  playTone(freq = 880, durationMs = 70, delayMs = 0, type = 'sine', gainVal = 0.18) {
    try {
      this.player.ensureContext();
      const ctx = this.player.audioCtx;
      if (!ctx) return;
      const startAt = ctx.currentTime + delayMs / 1000;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startAt);
      gain.gain.setValueAtTime(gainVal, startAt);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + durationMs / 1000);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + durationMs / 1000);
    } catch {
      // ignore
    }
  }

  playDisconnectAlert() {
    // Distinct 3-tone descending radio disconnect warning (ตุ๊ด-ตู่-ตูด)
    this.playTone(880, 140, 0, 'triangle', 0.35);
    this.playTone(587, 140, 160, 'triangle', 0.35);
    this.playTone(370, 260, 320, 'triangle', 0.4);
  }

  playConnectAlert() {
    // 2-tone ascending radio connected chime
    this.playTone(587, 90, 0, 'sine', 0.2);
    this.playTone(880, 140, 105, 'sine', 0.25);
  }

  setVolume(vol, boost = 2.0) {
    this.player.setVolume(vol, boost);
  }

  async connect(session) {
    this.session = session;
    this.manualDisconnect = false;
    await waitForWasm();

    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const role = session?.role === 'admin' ? 'admin' : 'guest';
    const callsign = session?.callsign || session?.setting?.name || 'OHM';
    const clientId = session?.clientId || `web_${Date.now()}`;
    const qs = new URLSearchParams({ role, callsign, clientId }).toString();
    const configuredWsBase = getWsBaseUrl();
    const wsUrl = configuredWsBase
      ? `${configuredWsBase}/wss?${qs}`
      : `${wsProtocol}//${window.location.host}/wss?${qs}`;

    this.cleanupSocketOnly();
    this.emit('status', 'connecting');

    this.ws = new WebSocket(wsUrl);
    this.ws.binaryType = 'arraybuffer';

    this.ws.onopen = () => {
      this.emit('status', 'authenticating');
      try {
        const isGuest = session.role !== 'admin';
        const wsAcc = isGuest ? 'guest' : String(session.account || session.acc || '');
        const wsPwd = isGuest ? 'guest' : String(session.password || session.pwd || '');
        const loginPkt = window.proto_make_login_packet(wsAcc, wsPwd);
        this.ws.send(loginPkt);
      } catch (err) {
        this.emit('error', `สร้างแพ็กเกจ Login WebSocket ไม่สำเร็จ: ${err.message}`);
      }

      this.pingTimer = setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          try {
            this.ws.send(window.proto_make_ping_packet());
          } catch {
            // ignore
          }
        }
      }, 6000);
    };

    this.ws.onmessage = (evt) => {
      if (typeof evt.data === 'string') {
        this.handleHubJson(evt.data);
        return;
      }
      if (!(evt.data instanceof ArrayBuffer)) return;
      this.handlePacket(new Uint8Array(evt.data));
    };

    this.ws.onclose = () => {
      this.stopMicCapture();
      this.clearTimers();
      const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      if (!isHidden) {
        this.playDisconnectAlert();
      }
      this.emit('status', 'disconnected');

      if (!this.manualDisconnect && this.session) {
        if (!isHidden) {
          this.emit('error', '⚠️ สัญญาณวิทยุขาดการเชื่อมต่อ กำลังเชื่อมต่อใหม่อัตโนมัติ...');
        }
        this.reconnectTimer = setTimeout(() => {
          if (!this.manualDisconnect && this.session) {
            this.connect(this.session).catch(() => {});
          }
        }, 2000);
      }
    };

    this.ws.onerror = () => {
      this.emit('error', 'การเชื่อมต่อ WebSocket ขัดข้อง');
    };
  }

  handleHubJson(rawStr) {
    let msg = null;
    try {
      msg = JSON.parse(rawStr);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'hub_state': {
        this.emit('hubState', msg);
        if (Array.isArray(msg.callHistory)) {
          this.emit('callHistory', msg.callHistory);
        }
        if (msg.activeSpeaker) {
          try {
            window.evrc_init?.();
            this.player.ensureContext();
          } catch {
            // ignore
          }
          this.emit('memberSpeaking', msg.activeSpeaker);
        }
        break;
      }
      case 'hub_call_history': {
        if (Array.isArray(msg.history)) {
          this.emit('callHistory', msg.history);
        }
        break;
      }
      case 'hub_speaker': {
        if (msg.speaker) {
          try {
            window.evrc_init?.();
            this.player.ensureContext();
          } catch {
            // ignore
          }
          this.emit('memberSpeaking', msg.speaker);
        } else {
          this.emit('memberStopped', true);
        }
        break;
      }
      case 'hub_mic_denied': {
        this.micRequested = false;
        this.isTransmitting = false;
        this.playTone(330, 120);
        this.emit('micDenied', msg.reason || 'ช่องสนทนากำลังมีผู้พูดอยู่ (คิวไมค์ไม่ว่าง)');
        break;
      }
      case 'hub_channel_changed': {
        this.lastGroupId = msg.groupId;
        this.emit('channelChanged', msg);
        break;
      }
      case 'hub_muted': {
        this.emit('mutedByAdmin', Boolean(msg.muted));
        break;
      }
      case 'hub_kicked': {
        this.manualDisconnect = true;
        this.emit('kickedByAdmin', msg.reason || 'แม่ข่ายเชิญคุณออกจากห้องสนทนา');
        break;
      }
      case 'hub_new_recording': {
        if (msg.recording) this.emit('newRecording', msg.recording);
        break;
      }
      case 'hub_new_media': {
        if (msg.media) this.emit('newMedia', msg.media);
        break;
      }
      case 'hub_error': {
        if (msg.message) this.emit('error', msg.message);
        break;
      }
      default:
        break;
    }
  }

  handlePacket(buf) {
    if (buf.length < 13) return;
    const msgType = buf[8];
    const body = buf.slice(9, buf.length - 4);
    const bodyLen = buf.length - 4 - 9;

    switch (msgType) {
      case 0x0a: {
        // Inbound EVRC audio (10)
        try {
          const pcmBuffer = window.evrc_decode(body);
          this.player.feed(pcmBuffer);
        } catch (err) {
          console.warn('evrc_decode error:', err);
        }
        break;
      }
      case 0x41:
        // Pong (65)
        break;
      case 0x81: {
        // Login ACK (129)
        const res = window.proto_unpack_login_ack(body, bodyLen);
        if (res === 0) {
          this.emit('error', 'ยืนยันตัวตน WebSocket ไม่ผ่าน');
        } else {
          this.emit('status', 'connected');
          this.playConnectAlert();
          let parsed = { raw: res };
          try {
            parsed = typeof res === 'string' ? JSON.parse(res) : res;
            this.wsLoginInfo = parsed;
          } catch {
            // ignore
          }
          const targetGid = this.lastGroupId || this.session?.activeGroupId || parsed?.gid;
          if (targetGid && this.session?.role === 'admin') {
            this.enterGroup(targetGid);
          }
          this.emit('loginAck', parsed);
        }
        break;
      }
      case 0x82: {
        // Group query ACK (130)
        const res = window.proto_unpack_query_group_ack(body, bodyLen);
        if (res && res !== 0) {
          try {
            this.emit('groups', JSON.parse(res));
          } catch {
            // ignore
          }
        }
        break;
      }
      case 0x83: {
        // Member query ACK (131)
        const res = window.proto_unpack_query_member_ack(body, bodyLen);
        if (res && res !== 0) {
          try {
            this.emit('members', JSON.parse(res));
          } catch {
            // ignore
          }
        }
        break;
      }
      case 0x84: {
        // Enter group ACK (132)
        const ack = window.proto_unpack_enter_group_ack(body, bodyLen);
        this.emit('enterGroupAck', ack);
        break;
      }
      case 0x86: {
        // Request Mic ACK (134)
        const granted = window.proto_unpack_request_mic_ack(body, bodyLen);
        if (granted !== 0) {
          try {
            window.evrc_init?.();
          } catch {
            // ignore
          }
          this.isTransmitting = true;
          this.playTone(1046, 65);
          this.emit('micGranted', true);
          this.startMicCapture().catch((err) => {
            this.emit('error', `ไม่สามารถเปิดไมโครโฟนได้: ${err.message}`);
            this.releaseMic();
          });
        } else {
          this.micRequested = false;
          this.isTransmitting = false;
          this.playTone(330, 120);
          this.emit('micDenied', 'ช่องสนทนากำลังมีผู้พูดอยู่ (คิวไมค์ไม่ว่าง)');
        }
        break;
      }
      case 0x87: {
        // Release Mic ACK (135)
        this.isTransmitting = false;
        this.micRequested = false;
        this.stopMicCapture();
        this.emit('micReleased', true);
        break;
      }
      case 0x89: {
        // Temp call ACK (137)
        const ack = window.proto_unpack_temp_call_ack(body, bodyLen);
        this.emit('tempCallAck', ack);
        break;
      }
      case 0xc7: {
        // Member speaking (199)
        try {
          window.evrc_init?.();
          this.player.ensureContext();
          const str = window.proto_unpack_member_get_mic(body, bodyLen);
          const info = str ? JSON.parse(str) : null;
          this.emit('memberSpeaking', info);
        } catch {
          // ignore
        }
        break;
      }
      case 0xc8:
      case 0xca: {
        // Member stopped speaking (200 / 202)
        this.emit('memberStopped', true);
        break;
      }
      case 0xcc: {
        // Inbound temp call arrived (204)
        try {
          const str = window.proto_unpack_temp_call_arrived(body, bodyLen);
          this.emit('tempCallArrived', JSON.parse(str));
        } catch {
          // ignore
        }
        break;
      }
      case 0xcd: {
        // SOS Alarm (205)
        try {
          const str = window.proto_unpack_member_report_alarm(body, bodyLen);
          this.emit('sosAlarm', JSON.parse(str));
        } catch {
          // ignore
        }
        break;
      }
      case 0xce: {
        this.emit('sosCleared', true);
        break;
      }
      default:
        break;
    }
  }

  enterGroup(gid, groupName = '') {
    this.lastGroupId = gid;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.session?.role === 'admin') {
      this.ws.send(JSON.stringify({ type: 'admin_select_group', groupId: Number(gid), groupName }));
    }
    const pkt = window.proto_make_enter_group_packet(Number(gid));
    this.ws.send(pkt);
  }

  adminMuteGuest(clientId, muted) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'admin_mute_guest', clientId, muted: Boolean(muted) }));
  }

  adminKickGuest(clientId) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'admin_kick_guest', clientId }));
  }

  sendLocation(location) {
    if (!location || typeof location.lat !== 'number') return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify({ type: 'client_location', location }));
    } catch {
      // ignore
    }
  }

  startPrivateCall(uid) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const pkt = window.proto_make_temp_call_packet(Number(uid));
    this.ws.send(pkt);
  }

  startTempGroupCall(uids) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const pkt = window.proto_make_temp_call_packet_ex(uids.join(','));
    this.ws.send(pkt);
  }

  requestMic() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.emit('error', 'ยังไม่ได้เชื่อมต่อระบบสื่อสาร WebSocket');
      return;
    }
    if (this.micRequested || this.isTransmitting) return;
    this.player.ensureContext();
    this.micRequested = true;
    const pkt = window.proto_make_request_mic_packet();
    this.ws.send(pkt);
  }

  releaseMic() {
    const wasTransmitting = this.isTransmitting;
    this.micRequested = false;
    this.isTransmitting = false;
    this.stopMicCapture();
    if (wasTransmitting) {
      this.playTone(784, 55);
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        const pkt = window.proto_make_release_mic_packet();
        this.ws.send(pkt);
      } catch {
        // ignore
      }
    }
    this.emit('micReleased', true);
  }

  async startMicCapture() {
    if (this.micStream) return;
    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.micCtx = new AudioCtx();
    if (this.micCtx.state === 'suspended') {
      await this.micCtx.resume().catch(() => {});
    }

    const source = this.micCtx.createMediaStreamSource(this.micStream);
    const processor = this.micCtx.createScriptProcessor(1024, 1, 1);
    this.micProcessor = processor;
    this.pcmRemainder = new Uint8Array(0);

    const uidNum =
      Number(this.wsLoginInfo?.uid || this.session?.setting?.masterUid || this.session?.setting?.uid || 70132) >>> 0;
    const uidHex = uidNum.toString(16).padStart(8, '0');
    const uidArr = new Uint8Array([
      parseInt(uidHex.substring(0, 2), 16),
      parseInt(uidHex.substring(2, 4), 16),
      parseInt(uidHex.substring(4, 6), 16),
      parseInt(uidHex.substring(6, 8), 16),
    ]);

    processor.onaudioprocess = (e) => {
      if (!this.isTransmitting || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;

      const input = e.inputBuffer.getChannelData(0);

      // Compute RMS mic level for UI meter
      let sum = 0;
      for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
      const rms = Math.sqrt(sum / input.length);
      this.emit('micLevel', Math.min(100, Math.round(rms * 350)));

      const int16 = downsampleTo8kInt16(input, this.micCtx.sampleRate);
      const newBytes = new Uint8Array(int16.buffer);

      const combined = new Uint8Array(this.pcmRemainder.length + newBytes.length);
      combined.set(this.pcmRemainder, 0);
      combined.set(newBytes, this.pcmRemainder.length);

      let offset = 0;
      const CHUNK_BYTES = 3200; // 10 EVRC frames * 320 bytes = 200ms @ 8kHz Int16
      while (offset + CHUNK_BYTES <= combined.length) {
        const chunk = combined.slice(offset, offset + CHUNK_BYTES);
        offset += CHUNK_BYTES;

        try {
          const evrcPayload = window.evrc_encode(chunk, uidArr); // 116 bytes
          const packet = buildVoicePacket(evrcPayload); // 129 bytes
          this.ws.send(packet);
        } catch (err) {
          console.warn('evrc_encode error:', err);
        }
      }

      this.pcmRemainder = combined.slice(offset);
    };

    source.connect(processor);
    processor.connect(this.micCtx.destination);
  }

  stopMicCapture() {
    this.emit('micLevel', 0);
    if (this.micProcessor) {
      try {
        this.micProcessor.disconnect();
      } catch {
        // ignore
      }
      this.micProcessor = null;
    }
    if (this.micCtx) {
      this.micCtx.close().catch(() => {});
      this.micCtx = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    this.pcmRemainder = new Uint8Array(0);
  }

  clearTimers() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  cleanupSocketOnly() {
    this.stopMicCapture();
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  disconnect(playAlert = false) {
    this.manualDisconnect = true;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityOrOnline);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleVisibilityOrOnline);
      window.removeEventListener('pageshow', this.handleVisibilityOrOnline);
    }
    if (playAlert) {
      this.playDisconnectAlert();
    }
    this.cleanupSocketOnly();
  }
}
