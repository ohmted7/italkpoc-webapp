import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import WebSocket, { WebSocketServer } from 'ws';
import { loadWasmCodec, getCodec } from './wasmCodec.js';
import {
  DATA_ROOT,
  RECORDINGS_DIR,
  MEDIA_DIR,
  APK_DIR,
  getBangkokDateStr,
  saveVoiceRecording,
  saveMediaDispatch,
  listAvailableDates,
  listRecordingsByDate,
  listMediaByDate,
  syncUnsyncedToGoogleDrive,
  cleanupOldDailyFolders,
} from './v3Storage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3001);
const ITALKPOC_API_BASE = (process.env.ITALKPOC_API_BASE || 'https://www.italkpoc.com/radio/Api').replace(/\/+$/, '');
const ITALKPOC_WS_URL = process.env.ITALKPOC_WS_URL || 'wss://www.italkpoc.com/wss/';

const DEFAULT_MASTER_ACCOUNT = process.env.ITALKPOC_MASTER_ACCOUNT || '488089002833';
const DEFAULT_MASTER_PASSWORD = process.env.ITALKPOC_MASTER_PASSWORD || '';
const DEFAULT_GROUP_ID = Number(process.env.ITALKPOC_DEFAULT_GID || 6278); // 152.800
const ENABLE_VOICE_RECORDING = process.env.ENABLE_VOICE_RECORDING === 'true';
const CORS_ALLOWED_ORIGINS = (
  process.env.CORS_ALLOWED_ORIGINS || 'https://nachaliang.phetchabun.police.go.th,http://localhost:5173'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const MASTER_SESSION_FILE = path.join(DATA_ROOT, '.hub-master-session.json');
const LEGACY_MASTER_SESSION_FILE = path.join(__dirname, '.hub-master-session.json');

function loadSavedMasterSession() {
  for (const candidate of [MASTER_SESSION_FILE, LEGACY_MASTER_SESSION_FILE]) {
    try {
      if (fs.existsSync(candidate)) {
        const raw = fs.readFileSync(candidate, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed?.account && parsed?.password && parsed?.pwd) {
          return parsed;
        }
      }
    } catch (err) {
      console.warn('[Hub] Failed to read saved master session:', err.message);
    }
  }
  return null;
}

function saveMasterSession(session) {
  for (const candidate of [MASTER_SESSION_FILE, LEGACY_MASTER_SESSION_FILE]) {
    try {
      fs.mkdirSync(path.dirname(candidate), { recursive: true });
      fs.writeFileSync(candidate, JSON.stringify(session, null, 2), 'utf8');
    } catch (err) {
      console.warn('[Hub] Failed to save master session:', err.message);
    }
  }
}

async function callUpstreamApi(upstreamPath, { method = 'POST', body = {}, acc = '', pwd = '', extraHeaders = {} } = {}) {
  const targetUrl = `${ITALKPOC_API_BASE}/${upstreamPath.replace(/^\/+/, '')}`;
  const headers = {
    'Content-Type': 'application/json',
    clientId: 'poc-web',
    Origin: 'https://www.italkpoc.com',
    Referer: 'https://www.italkpoc.com/poc-web/',
    ...extraHeaders,
  };
  if (acc) headers.acc = String(acc);
  if (pwd) headers.pwd = String(pwd);

  const options = { method, headers };
  if (method !== 'GET' && method !== 'HEAD') {
    options.body = JSON.stringify(body ?? {});
  }

  const res = await fetch(targetUrl, options);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-json
  }
  return { status: res.status, contentType: res.headers.get('content-type') || 'application/json', text, json };
}

// ============================================================================
// Shared Web Radio Hub State
// ============================================================================
class RadioHub {
  constructor() {
    this.masterSession = loadSavedMasterSession();
    this.upstreamWs = null;
    this.upstreamStatus = 'disconnected'; // 'disconnected' | 'connecting' | 'authenticating' | 'connected'
    this.pingTimer = null;
    this.reconnectTimer = null;

    this.activeGroupId = DEFAULT_GROUP_ID;
    this.lastLoginAckPacket = null;
    this.wsLoginInfo = null;
    this.cachedGroups = [];

    // Connected browser clients: Map<WebSocket, ClientMeta>
    this.clients = new Map();

    // Floor control (Mic state)
    this.currentTxClient = null; // WebSocket of web client currently holding/requesting mic
    this.micGrantedToWeb = false;
    this.micRequestTimer = null;
    this.upstreamSpeaker = null; // { uid, uname } if an external radio terminal is speaking

    // Recent call history (latest 5)
    this.callHistory = [];

    // v3.0 Daily Voice Logger buffers
    this.rxVoiceBuffers = [];
    this.rxVoiceStartedAt = null;
    this.rxVoiceSpeaker = null;
    this.txVoiceBuffers = [];
    this.txVoiceStartedAt = null;
    this.txVoiceMeta = null;

    // Daily auto-cleanup timer (every 6 hours, keeping 1 day on server)
    this.cleanupInterval = ENABLE_VOICE_RECORDING
      ? setInterval(() => {
          cleanupOldDailyFolders(1);
        }, 6 * 60 * 60 * 1000)
      : null;
  }

  async init() {
    await loadWasmCodec();
    console.log('[Hub] WASM EVRC/Protobuf codec initialized in Node.js');

    if (!this.masterSession && DEFAULT_MASTER_ACCOUNT && DEFAULT_MASTER_PASSWORD) {
      try {
        console.log(`[Hub] Logging in with configured master account ${DEFAULT_MASTER_ACCOUNT}...`);
        const { json } = await callUpstreamApi('Applet/pttlogin', {
          method: 'POST',
          body: { name: DEFAULT_MASTER_ACCOUNT, pass: DEFAULT_MASTER_PASSWORD },
          acc: DEFAULT_MASTER_ACCOUNT,
        });
        if (json && json.status === 100) {
          this.setMasterSession({
            account: DEFAULT_MASTER_ACCOUNT,
            password: DEFAULT_MASTER_PASSWORD,
            acc: json.acc || DEFAULT_MASTER_ACCOUNT,
            pwd: json.pwd,
            setting: json.setting || {},
          });
        }
      } catch (err) {
        console.warn('[Hub] Auto master login failed:', err.message);
      }
    }

    if (this.masterSession && this.upstreamStatus === 'disconnected') {
      this.connectUpstream();
    }
  }

  setMasterSession(session) {
    const prevAcc = this.masterSession?.account;
    const prevPass = this.masterSession?.password;
    this.masterSession = session;
    saveMasterSession(session);

    if (
      this.upstreamStatus === 'disconnected' ||
      prevAcc !== session.account ||
      prevPass !== session.password
    ) {
      this.connectUpstream();
    }
  }

  getWebClientsList() {
    const list = [];
    for (const meta of this.clients.values()) {
      list.push({
        clientId: meta.clientId,
        uid: meta.uid,
        uname: meta.callsign,
        role: meta.role,
        online: 1,
        isWebClient: true,
        mutedByAdmin: Boolean(meta.mutedByAdmin),
        location: meta.location || null,
        curgid: String(this.activeGroupId || DEFAULT_GROUP_ID),
        ingroup: 1,
        connectedAt: meta.connectedAt,
      });
    }
    return list;
  }

  broadcastJson(payload, excludeWs = null) {
    const str = JSON.stringify(payload);
    for (const [ws] of this.clients.entries()) {
      if (ws !== excludeWs && ws.readyState === WebSocket.OPEN) {
        ws.send(str);
      }
    }
  }

  broadcastBinary(buf, excludeWs = null) {
    for (const [ws] of this.clients.entries()) {
      if (ws !== excludeWs && ws.readyState === WebSocket.OPEN) {
        ws.send(buf, { binary: true });
      }
    }
  }

  recordCallHistory({ uid = '', uname = '', source = 'radio', location = null, recordingUrl = null }) {
    const displayName = String(uname || uid || 'ไม่ทราบชื่อ').trim();
    const entry = {
      id: `${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      uid: String(uid || ''),
      uname: displayName,
      source, // 'radio' | 'web' | 'admin' | 'private' | 'sos'
      location: location && typeof location.lat === 'number' ? location : null,
      recordingUrl: recordingUrl || null,
      timestamp: new Date().toISOString(),
    };
    this.callHistory = [entry, ...this.callHistory].slice(0, 5);
    this.broadcastJson({
      type: 'hub_call_history',
      history: this.callHistory,
    });
    return entry;
  }

  flushRxRecording() {
    if (!ENABLE_VOICE_RECORDING) {
      this.rxVoiceBuffers = [];
      this.rxVoiceStartedAt = null;
      this.rxVoiceSpeaker = null;
      return;
    }
    if (!this.rxVoiceBuffers || this.rxVoiceBuffers.length === 0) return;
    const chunks = this.rxVoiceBuffers;
    const spk = this.rxVoiceSpeaker || this.upstreamSpeaker || { uid: 'radio', uname: 'วิทยุสื่อสาร' };
    const startedAt = this.rxVoiceStartedAt || new Date();
    this.rxVoiceBuffers = [];
    this.rxVoiceStartedAt = null;
    this.rxVoiceSpeaker = null;

    saveVoiceRecording({
      pcmChunks: chunks,
      uid: spk.uid,
      uname: spk.uname || spk.uid,
      source: 'radio',
      groupId: this.activeGroupId,
      location: spk.location || null,
      startedAt,
    })
      .then((rec) => {
        if (rec) {
          this.broadcastJson({ type: 'hub_new_recording', recording: rec });
        }
      })
      .catch((err) => console.warn('[Hub] Failed to save RX recording:', err.message));
  }

  flushTxRecording() {
    if (!ENABLE_VOICE_RECORDING) {
      this.txVoiceBuffers = [];
      this.txVoiceStartedAt = null;
      this.txVoiceMeta = null;
      return;
    }
    if (!this.txVoiceBuffers || this.txVoiceBuffers.length === 0) return;
    const chunks = this.txVoiceBuffers;
    const meta = this.txVoiceMeta || { uid: 'web', callsign: 'ลูกข่ายเว็บ', role: 'guest', location: null };
    const startedAt = this.txVoiceStartedAt || new Date();
    this.txVoiceBuffers = [];
    this.txVoiceStartedAt = null;
    this.txVoiceMeta = null;

    saveVoiceRecording({
      pcmChunks: chunks,
      uid: meta.uid,
      uname: meta.callsign,
      source: meta.role === 'admin' ? 'admin' : 'web',
      groupId: this.activeGroupId,
      location: meta.location || null,
      startedAt,
    })
      .then((rec) => {
        if (rec) {
          this.broadcastJson({ type: 'hub_new_recording', recording: rec });
        }
      })
      .catch((err) => console.warn('[Hub] Failed to save TX recording:', err.message));
  }

  broadcastHubState() {
    this.broadcastJson({
      type: 'hub_state',
      wsConnected: this.upstreamStatus === 'connected',
      activeGroupId: this.activeGroupId,
      webClients: this.getWebClientsList(),
      activeSpeaker: this.getActiveSpeakerInfo(),
      callHistory: this.callHistory,
    });
  }

  getActiveSpeakerInfo() {
    if (this.upstreamSpeaker) {
      return this.upstreamSpeaker;
    }
    if (this.currentTxClient && this.micGrantedToWeb) {
      const meta = this.clients.get(this.currentTxClient);
      if (meta) {
        const masterUid = String(this.masterSession?.setting?.uid || '70132');
        return {
          uid: meta.role === 'admin' ? masterUid : meta.uid,
          uname: meta.role === 'admin' ? `${meta.callsign} (แม่ข่าย)` : `${meta.callsign} [🌐 เว็บ]`,
          isWebClient: true,
        };
      }
    }
    return null;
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
    if (this.micRequestTimer) {
      clearTimeout(this.micRequestTimer);
      this.micRequestTimer = null;
    }
  }

  connectUpstream() {
    if (!this.masterSession) return;
    const codec = getCodec();
    if (!codec) return;

    this.clearTimers();
    if (this.upstreamWs) {
      const oldWs = this.upstreamWs;
      this.upstreamWs = null;
      try {
        oldWs.removeAllListeners();
        oldWs.on('error', () => {});
        if (oldWs.readyState === WebSocket.CONNECTING) {
          oldWs.terminate();
        } else {
          oldWs.close();
        }
      } catch {
        // ignore
      }
    }

    this.upstreamStatus = 'connecting';
    console.log(`[Hub] Connecting upstream WebSocket for master ${this.masterSession.account}...`);

    const ws = new WebSocket(ITALKPOC_WS_URL, {
      headers: {
        Origin: 'https://www.italkpoc.com',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });
    ws.binaryType = 'arraybuffer';
    this.upstreamWs = ws;

    ws.on('open', () => {
      this.upstreamStatus = 'authenticating';
      try {
        const wsAcc = String(this.masterSession.account || this.masterSession.acc || '');
        const wsPwd = String(this.masterSession.password || this.masterSession.pwd || '');
        const loginPkt = codec.proto_make_login_packet(wsAcc, wsPwd);
        ws.send(Buffer.from(loginPkt), { binary: true });
      } catch (err) {
        console.error('[Hub] Failed to make upstream login packet:', err.message);
      }

      this.pingTimer = setInterval(() => {
        if (this.upstreamWs === ws && ws.readyState === WebSocket.OPEN) {
          try {
            const pingPkt = codec.proto_make_ping_packet();
            ws.send(Buffer.from(pingPkt), { binary: true });
          } catch {
            // ignore
          }
        }
      }, 6000);
    });

    ws.on('message', (data, isBinary) => {
      if (!isBinary) return;
      const buf = new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
      this.handleUpstreamPacket(buf);
    });

    ws.on('close', (code) => {
      console.warn(`[Hub] Upstream WebSocket closed (${code})`);
      this.clearTimers();
      this.upstreamStatus = 'disconnected';
      this.currentTxClient = null;
      this.micGrantedToWeb = false;
      this.upstreamSpeaker = null;
      this.broadcastHubState();

      if (this.masterSession) {
        this.reconnectTimer = setTimeout(() => {
          this.connectUpstream();
        }, 3500);
      }
    });

    ws.on('error', (err) => {
      console.error('[Hub] Upstream WebSocket error:', err.message);
    });
  }

  handleUpstreamPacket(buf) {
    if (buf.length < 13) return;
    const codec = getCodec();
    const msgType = buf[8];
    const body = buf.slice(9, buf.length - 4);
    const bodyLen = buf.length - 4 - 9;

    switch (msgType) {
      case 0x81: {
        // Login ACK
        const res = codec.proto_unpack_login_ack(body, bodyLen);
        if (res === 0) {
          console.error('[Hub] Upstream WebSocket authentication failed!');
          this.upstreamStatus = 'disconnected';
          this.broadcastJson({ type: 'hub_error', message: 'ยืนยันตัวตนบัญชีแม่ข่ายไม่สำเร็จ กรุณาให้ Admin ล็อกอินใหม่' });
        } else {
          this.upstreamStatus = 'connected';
          this.lastLoginAckPacket = Buffer.from(buf);
          try {
            this.wsLoginInfo = typeof res === 'string' ? JSON.parse(res) : res;
          } catch {
            this.wsLoginInfo = { raw: res };
          }
          console.log('[Hub] Upstream WebSocket authenticated:', this.wsLoginInfo);

          // Automatically enter default/active group (e.g., 6278 -> 152.800)
          const targetGid = this.activeGroupId || DEFAULT_GROUP_ID || this.wsLoginInfo?.gid;
          if (targetGid) {
            this.activeGroupId = Number(targetGid);
            this.sendEnterGroupUpstream(this.activeGroupId);
          }

          // Broadcast Login ACK to any waiting browser clients
          this.broadcastBinary(this.lastLoginAckPacket);
          this.broadcastHubState();
        }
        break;
      }

      case 0x0a: {
        // Inbound EVRC voice packet from external radio
        if (ENABLE_VOICE_RECORDING) {
          try {
            if (!this.rxVoiceStartedAt) {
              this.rxVoiceStartedAt = new Date();
            }
            if (this.upstreamSpeaker) {
              this.rxVoiceSpeaker = this.upstreamSpeaker;
            }
            const pcm = codec.evrc_decode(body);
            if (pcm) {
              const pcmBuf = pcm.byteLength !== undefined ? Buffer.from(pcm) : null;
              if (pcmBuf && pcmBuf.length > 0) {
                this.rxVoiceBuffers.push(pcmBuf);
              }
            }
          } catch {
            // ignore decode error
          }
        }
        this.broadcastBinary(Buffer.from(buf));
        break;
      }

      case 0xc7: {
        // External radio started speaking -> preempt any active web TX to avoid audio collision
        if (this.currentTxClient) {
          const prevTx = this.currentTxClient;
          this.releaseWebMicFrom(prevTx);
          if (prevTx.readyState === WebSocket.OPEN) {
            prevTx.send(
              JSON.stringify({
                type: 'hub_mic_denied',
                reason: 'มีวิทยุสื่อสารภายนอกกดคีย์แทรกเข้ามา',
              })
            );
          }
        }
        try {
          codec.evrc_init?.();
          const str = codec.proto_unpack_member_get_mic(body, bodyLen);
          this.upstreamSpeaker = str ? JSON.parse(str) : null;
        } catch {
          this.upstreamSpeaker = null;
        }
        this.rxVoiceBuffers = [];
        this.rxVoiceStartedAt = new Date();
        this.rxVoiceSpeaker = this.upstreamSpeaker;
        if (this.upstreamSpeaker) {
          this.recordCallHistory({
            uid: this.upstreamSpeaker.uid,
            uname: this.upstreamSpeaker.uname || this.upstreamSpeaker.uid,
            source: 'radio',
          });
        }
        this.broadcastBinary(Buffer.from(buf));
        this.broadcastJson({
          type: 'hub_speaker',
          speaker: this.upstreamSpeaker,
        });
        break;
      }

      case 0xc8:
      case 0xca: {
        // External radio stopped speaking
        this.flushRxRecording();
        this.upstreamSpeaker = null;
        this.broadcastBinary(Buffer.from(buf));
        this.broadcastJson({
          type: 'hub_speaker',
          speaker: null,
        });
        break;
      }

      case 0x86: {
        // Request Mic ACK from upstream
        if (this.micRequestTimer) {
          clearTimeout(this.micRequestTimer);
          this.micRequestTimer = null;
        }
        const granted = codec.proto_unpack_request_mic_ack(body, bodyLen);
        const txClient = this.currentTxClient;
        if (txClient && txClient.readyState === WebSocket.OPEN) {
          txClient.send(Buffer.from(buf), { binary: true });
          if (granted !== 0) {
            this.micGrantedToWeb = true;
            const meta = this.clients.get(txClient);
            try {
              codec.evrc_init?.();
            } catch {
              // ignore
            }
            this.txVoiceBuffers = [];
            this.txVoiceStartedAt = new Date();
            this.txVoiceMeta = meta ? { ...meta } : null;
            if (meta) {
              this.recordCallHistory({
                uid: meta.uid,
                uname: meta.callsign,
                source: meta.role === 'admin' ? 'admin' : 'web',
                location: meta.location || null,
              });
            }
            const speaker = this.getActiveSpeakerInfo();
            this.broadcastJson({ type: 'hub_speaker', speaker }, txClient);
          } else {
            this.currentTxClient = null;
            this.micGrantedToWeb = false;
          }
        } else {
          this.currentTxClient = null;
          this.micGrantedToWeb = false;
          // Prevent dead-keying upstream radio if browser disconnected before 0x86 arrived
          if (granted !== 0 && this.upstreamWs && this.upstreamWs.readyState === WebSocket.OPEN) {
            try {
              const relPkt = codec.proto_make_release_mic_packet();
              this.upstreamWs.send(Buffer.from(relPkt), { binary: true });
            } catch {
              // ignore
            }
          }
        }
        break;
      }

      case 0x87: {
        // Release Mic ACK from upstream
        this.flushTxRecording();
        const txClient = this.currentTxClient;
        this.currentTxClient = null;
        this.micGrantedToWeb = false;
        if (txClient && txClient.readyState === WebSocket.OPEN) {
          txClient.send(Buffer.from(buf), { binary: true });
        }
        this.broadcastJson({ type: 'hub_speaker', speaker: null });
        break;
      }

      case 0xcc: {
        try {
          const str = codec.proto_unpack_temp_call_arrived(body, bodyLen);
          const info = str ? JSON.parse(str) : null;
          if (info) {
            this.recordCallHistory({
              uid: info.uid,
              uname: info.uname || info.uid,
              source: 'private',
            });
          }
        } catch {
          // ignore
        }
        this.broadcastBinary(Buffer.from(buf));
        break;
      }
      case 0xcd: {
        try {
          const str = codec.proto_unpack_member_report_alarm(body, bodyLen);
          const alarm = str ? JSON.parse(str) : null;
          if (alarm) {
            this.recordCallHistory({
              uid: alarm.uid,
              uname: alarm.uname || alarm.uid,
              source: 'sos',
            });
          }
        } catch {
          // ignore
        }
        this.broadcastBinary(Buffer.from(buf));
        break;
      }
      case 0x84:
      case 0x89:
      case 0xce: {
        // Enter group ACK, Temp call ACK, SOS cleared -> broadcast to all
        this.broadcastBinary(Buffer.from(buf));
        break;
      }

      default:
        break;
    }
  }

  sendEnterGroupUpstream(gid) {
    const codec = getCodec();
    if (!codec || !this.upstreamWs || this.upstreamWs.readyState !== WebSocket.OPEN) return;
    try {
      const pkt = codec.proto_make_enter_group_packet(Number(gid));
      this.upstreamWs.send(Buffer.from(pkt), { binary: true });
    } catch (err) {
      console.error('[Hub] Failed to send enter group packet:', err.message);
    }
  }

  releaseWebMicFrom(clientWs) {
    if (this.currentTxClient !== clientWs) return;
    this.flushTxRecording();
    this.currentTxClient = null;
    this.micGrantedToWeb = false;

    const codec = getCodec();
    if (codec && this.upstreamWs && this.upstreamWs.readyState === WebSocket.OPEN) {
      try {
        const pkt = codec.proto_make_release_mic_packet();
        this.upstreamWs.send(Buffer.from(pkt), { binary: true });
      } catch {
        // ignore
      }
    }
    this.broadcastJson({ type: 'hub_speaker', speaker: null });
  }

  handleClientBinary(clientWs, buf) {
    if (buf.length < 9) return;
    const meta = this.clients.get(clientWs);
    if (!meta) return;

    const msgType = buf[8];

    switch (msgType) {
      case 0x01: {
        // Client sent Login Packet -> DO NOT forward to upstream if already connected!
        if (this.upstreamStatus === 'connected' && this.lastLoginAckPacket) {
          clientWs.send(this.lastLoginAckPacket, { binary: true });
          clientWs.send(
            JSON.stringify({
              type: 'hub_state',
              wsConnected: true,
              activeGroupId: this.activeGroupId,
              webClients: this.getWebClientsList(),
              activeSpeaker: this.getActiveSpeakerInfo(),
              callHistory: this.callHistory,
            })
          );
        } else if (this.masterSession) {
          if (this.upstreamStatus === 'disconnected') {
            this.connectUpstream();
          }
        } else {
          clientWs.send(
            JSON.stringify({
              type: 'hub_error',
              message: 'ระบบแม่ข่ายยังไม่ได้เชื่อมต่อ กรุณาให้ผู้ดูแลระบบ (Admin OHM) ล็อกอินครั้งแรกก่อน',
            })
          );
        }
        break;
      }

      case 0x0b: {
        // Client Ping -> keepalive handled by hub; no need to flood upstream
        break;
      }

      case 0x04: {
        // Enter Group request from client
        // Only Admin can switch the shared hub channel; guests follow the hub channel
        if (meta.role === 'admin') {
          if (this.upstreamWs && this.upstreamWs.readyState === WebSocket.OPEN) {
            this.upstreamWs.send(Buffer.from(buf), { binary: true });
          }
        }
        break;
      }

      case 0x06: {
        // Request Mic (PTT pressed)
        if (meta.mutedByAdmin) {
          clientWs.send(
            JSON.stringify({
              type: 'hub_mic_denied',
              reason: 'ไมโครโฟนของคุณถูกปิดชั่วคราวโดยแม่ข่าย (Admin)',
            })
          );
          return;
        }

        if (this.upstreamSpeaker) {
          clientWs.send(
            JSON.stringify({
              type: 'hub_mic_denied',
              reason: `คิวไมค์ไม่ว่าง (${this.upstreamSpeaker.uname || this.upstreamSpeaker.uid} กำลังพูด)`,
            })
          );
          return;
        }

        if (this.currentTxClient && this.currentTxClient !== clientWs) {
          const holder = this.clients.get(this.currentTxClient);
          const holderName = holder ? holder.callsign : 'ผู้ใช้อื่น';
          clientWs.send(
            JSON.stringify({
              type: 'hub_mic_denied',
              reason: `คิวไมค์ไม่ว่าง (${holderName} กำลังพูดผ่านเว็บ)`,
            })
          );
          return;
        }

        if (!this.upstreamWs || this.upstreamWs.readyState !== WebSocket.OPEN) {
          clientWs.send(
            JSON.stringify({
              type: 'hub_error',
              message: 'ท่อสัญญาณแม่ข่ายกำลังเชื่อมต่อใหม่ กรุณารอสักครู่',
            })
          );
          return;
        }

        this.currentTxClient = clientWs;
        this.micGrantedToWeb = false;
        if (this.micRequestTimer) clearTimeout(this.micRequestTimer);
        this.micRequestTimer = setTimeout(() => {
          if (this.currentTxClient === clientWs && !this.micGrantedToWeb) {
            this.currentTxClient = null;
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'hub_mic_denied',
                  reason: 'การขอคิวไมค์หมดเวลา กรุณาลองกดใหม่อีกครั้ง',
                })
              );
            }
          }
          this.micRequestTimer = null;
        }, 5000);
        this.upstreamWs.send(Buffer.from(buf), { binary: true });
        break;
      }

      case 0x07: {
        // Release Mic (PTT released)
        this.releaseWebMicFrom(clientWs);
        break;
      }

      case 0x0a: {
        // Outbound EVRC voice packet from transmitting web client
        if (this.currentTxClient === clientWs && this.micGrantedToWeb) {
          if (ENABLE_VOICE_RECORDING) {
            try {
              const codec = getCodec();
              if (codec && buf.length >= 13) {
                const body = buf.slice(9, buf.length - 4);
                const pcm = codec.evrc_decode(body);
                if (pcm) {
                  const pcmBuf = pcm.byteLength !== undefined ? Buffer.from(pcm) : null;
                  if (pcmBuf && pcmBuf.length > 0) {
                    this.txVoiceBuffers.push(pcmBuf);
                  }
                }
              }
            } catch {
              // ignore decode error
            }
          }
          // 1. Send to upstream iTalkPOC so all real radios hear the voice
          if (this.upstreamWs && this.upstreamWs.readyState === WebSocket.OPEN) {
            this.upstreamWs.send(Buffer.from(buf), { binary: true });
          }
          // 2. Broadcast to all OTHER web clients so everyone on the web hears the voice too
          this.broadcastBinary(Buffer.from(buf), clientWs);
        }
        break;
      }

      default: {
        // Other packets (e.g. private call / temp group call by Admin)
        if (meta.role === 'admin' && this.upstreamWs && this.upstreamWs.readyState === WebSocket.OPEN) {
          this.upstreamWs.send(Buffer.from(buf), { binary: true });
        }
        break;
      }
    }
  }

  handleClientJson(clientWs, msg) {
    const meta = this.clients.get(clientWs);
    if (!meta || !msg || typeof msg !== 'object') return;

    if (msg.type === 'client_location' && msg.location && typeof msg.location.lat === 'number') {
      meta.location = {
        lat: Number(msg.location.lat),
        lng: Number(msg.location.lng),
        accuracy: Number(msg.location.accuracy || 0),
        timestamp: msg.location.timestamp || new Date().toISOString(),
      };
      if (this.txVoiceMeta && this.currentTxClient === clientWs) {
        this.txVoiceMeta.location = meta.location;
      }
      this.broadcastHubState();
    } else if (msg.type === 'admin_select_group' && meta.role === 'admin' && msg.groupId) {
      this.activeGroupId = Number(msg.groupId);
      this.sendEnterGroupUpstream(this.activeGroupId);
      this.broadcastJson({
        type: 'hub_channel_changed',
        groupId: this.activeGroupId,
        groupName: msg.groupName || '',
      });
      this.broadcastHubState();
    } else if (msg.type === 'admin_mute_guest' && meta.role === 'admin') {
      for (const [ws, m] of this.clients.entries()) {
        if (m.clientId === msg.clientId || m.uid === msg.clientId) {
          m.mutedByAdmin = Boolean(msg.muted);
          if (m.mutedByAdmin && this.currentTxClient === ws) {
            this.releaseWebMicFrom(ws);
          }
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'hub_muted',
                muted: m.mutedByAdmin,
              })
            );
          }
        }
      }
      this.broadcastHubState();
    } else if (msg.type === 'admin_kick_guest' && meta.role === 'admin') {
      for (const [ws, m] of this.clients.entries()) {
        if ((m.clientId === msg.clientId || m.uid === msg.clientId) && m.role !== 'admin') {
          if (this.currentTxClient === ws) {
            this.releaseWebMicFrom(ws);
          }
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'hub_kicked',
                reason: 'แม่ข่าย (Admin) ได้เชิญคุณออกจากห้องสนทนา',
              })
            );
            ws.close(1000, 'Kicked by Admin');
          }
          this.clients.delete(ws);
        }
      }
      this.broadcastHubState();
    }
  }
}

const hub = new RadioHub();
hub.init().catch((err) => console.error('[Hub Init Error]', err));

// ============================================================================
// Express HTTP Server & API Routes
// ============================================================================
const app = express();
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || CORS_ALLOWED_ORIGINS.includes('*') || CORS_ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'acc', 'pwd', 'clientId', 'Authorization'],
  })
);
app.use(express.json({ limit: '25mb' }));

// Health check for Railway / Render / Docker / Oracle VPS
app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'italkpoc-webapp',
    version: '3.0-hub-gps-media-logger',
    voiceRecordingEnabled: ENABLE_VOICE_RECORDING,
    upstreamStatus: hub.upstreamStatus,
    activeGroupId: hub.activeGroupId,
    webClientsCount: hub.clients.size,
    timestamp: new Date().toISOString(),
  });
});

// ============================================================================
// v3.0 Daily Voice Logger, Photo/Video Dispatch, GPS & APK Endpoints
// ============================================================================
app.get('/api/v3/dates', (_req, res) => {
  res.json({
    status: 100,
    today: getBangkokDateStr(),
    dates: listAvailableDates(),
  });
});

app.get('/api/v3/recordings', (req, res) => {
  const dateStr = String(req.query.date || getBangkokDateStr());
  res.json({
    status: 100,
    date: dateStr,
    recordings: listRecordingsByDate(dateStr),
  });
});

app.get('/api/v3/recordings/file/:date/:filename', (req, res) => {
  const safeDate = String(req.params.date || '').replace(/[^0-9-]/g, '');
  const safeFile = path.basename(String(req.params.filename || ''));
  const filePath = path.join(RECORDINGS_DIR, safeDate, safeFile);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ status: 404, msg: 'ไม่พบไฟล์เสียงบันทึก' });
  }
  res.setHeader('Content-Type', 'audio/wav');
  res.sendFile(filePath);
});

app.get('/api/v3/media', (req, res) => {
  const dateStr = String(req.query.date || getBangkokDateStr());
  res.json({
    status: 100,
    date: dateStr,
    media: listMediaByDate(dateStr),
  });
});

app.get('/api/v3/media/file/:date/:filename', (req, res) => {
  const safeDate = String(req.params.date || '').replace(/[^0-9-]/g, '');
  const safeFile = path.basename(String(req.params.filename || ''));
  const filePath = path.join(MEDIA_DIR, safeDate, safeFile);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ status: 404, msg: 'ไม่พบไฟล์รูปภาพหรือวิดีโอ' });
  }
  res.sendFile(filePath);
});

app.post('/api/v3/media', async (req, res) => {
  try {
    const {
      base64Data,
      mimeType,
      mediaType,
      captureSource,
      caption,
      uid,
      uname,
      role,
      groupId,
      location,
    } = req.body || {};

    const saved = await saveMediaDispatch({
      base64Data,
      mimeType: mimeType || 'image/jpeg',
      mediaType: mediaType === 'video' ? 'video' : 'photo',
      captureSource: captureSource === 'gallery' ? 'gallery' : 'camera',
      caption: caption || '',
      uid: uid || '',
      uname: uname || 'ลูกข่าย',
      role: role || 'guest',
      groupId: groupId || hub.activeGroupId,
      location: location || null,
    });

    hub.broadcastJson({
      type: 'hub_new_media',
      media: saved,
    });

    return res.json({ status: 100, media: saved });
  } catch (err) {
    console.error('[v3 Media Upload Error]', err.message);
    return res.status(400).json({ status: 400, msg: err.message || 'อัปโหลดไฟล์ไม่สำเร็จ' });
  }
});

app.post('/api/v3/cleanup', async (req, res) => {
  const retentionDays = Number(req.body?.retentionDays ?? 1);
  const removed = await cleanupOldDailyFolders(retentionDays);
  res.json({ status: 100, removed });
});

app.post('/api/v3/sync-gdrive', (_req, res) => {
  syncUnsyncedToGoogleDrive(500)
    .then((r) => console.log('[v3 Sync GDrive]', r))
    .catch((e) => console.warn('[v3 Sync GDrive Error]', e.message));
  res.json({ status: 100, started: true, message: 'เริ่มซิงก์ไฟล์เข้า Google Drive ในพื้นหลังแล้ว' });
});

app.get('/api/v3/apk/download', (_req, res) => {
  const candidates = [
    path.join(APK_DIR, 'italkpoc-v3.0.apk'),
    path.resolve(__dirname, '../client/dist/italkpoc-v3.0.apk'),
    path.resolve(__dirname, '../client/public/italkpoc-v3.0.apk'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return res.download(p, 'iTalkPOC-Nachaliang-v3.0.apk');
    }
  }
  return res.status(404).json({ status: 404, msg: 'ยังไม่พบไฟล์ APK บนเซิร์ฟเวอร์' });
});

// Hub public status endpoint
app.get('/api/hub/status', (_req, res) => {
  res.json({
    status: 100,
    ready: Boolean(hub.masterSession),
    wsConnected: hub.upstreamStatus === 'connected',
    activeGroupId: hub.activeGroupId,
    masterAccount: hub.masterSession?.account || DEFAULT_MASTER_ACCOUNT,
    masterName: hub.masterSession?.setting?.name || 'OHM',
    masterUid: hub.masterSession?.setting?.uid || '70132',
    webClients: hub.getWebClientsList(),
  });
});

// Guest Callsign Login (No 12-digit account or PIN required)
app.post('/api/hub/guest-login', (req, res) => {
  const callsign = String(req.body?.callsign || '').trim();
  if (!callsign) {
    return res.status(400).json({ status: 400, msg: 'กรุณากรอกชื่อเรียกขาน (Callsign)' });
  }

  if (!hub.masterSession) {
    return res.status(503).json({
      status: 503,
      msg: 'ระบบแม่ข่ายยังไม่ได้เปิดใช้งานครั้งแรก กรุณาให้ Admin (OHM) ล็อกอินเข้าสู่ระบบ 1 ครั้งเพื่อเปิดสะพานสัญญาณ',
    });
  }

  const clientId = req.body?.clientId || `web_${crypto.randomBytes(4).toString('hex')}`;
  const masterSetting = hub.masterSession.setting || {};

  return res.json({
    status: 100,
    role: 'guest',
    callsign,
    clientId,
    activeGroupId: hub.activeGroupId || DEFAULT_GROUP_ID,
    setting: {
      name: callsign,
      masterUid: masterSetting.uid || '70132',
      uid: masterSetting.uid || '70132',
    },
  });
});

// Intercept Admin Login to save/refresh Master Session
app.post('/api/Applet/pttlogin', async (req, res) => {
  try {
    const account = String(req.body?.name || '').trim();
    const password = String(req.body?.pass || '');
    const { status, contentType, text, json } = await callUpstreamApi('Applet/pttlogin', {
      method: 'POST',
      body: { name: account, pass: password },
      acc: account,
    });

    if (json && json.status === 100) {
      hub.setMasterSession({
        account,
        password,
        acc: json.acc || account,
        pwd: json.pwd,
        setting: json.setting || {},
      });
    }

    res.status(status).setHeader('Content-Type', contentType).send(text);
  } catch (err) {
    console.error('[API Login Proxy Error]', err);
    res.status(502).json({ status: 502, msg: 'Upstream API proxy error', error: err.message });
  }
});

// Intercept Logout so browser logout does NOT kill the shared server hub session!
app.post('/api/Applet/appLogOut', (_req, res) => {
  res.json({ status: 100, msg: 'Logged out from web client (Hub kept active)' });
});

// General HTTP API Proxy: /api/* -> https://www.italkpoc.com/radio/Api/*
app.all('/api/*', async (req, res) => {
  try {
    const upstreamPath = req.params[0] || '';
    const qIdx = req.originalUrl.indexOf('?');
    const queryString = qIdx >= 0 ? req.originalUrl.slice(qIdx) : '';

    // Fallback to masterSession credentials if a guest makes the request
    const acc = req.headers['acc'] || hub.masterSession?.acc || hub.masterSession?.account || '';
    const pwd = req.headers['pwd'] || hub.masterSession?.pwd || '';

    const { status, contentType, text } = await callUpstreamApi(`${upstreamPath}${queryString}`, {
      method: req.method,
      body: req.body,
      acc,
      pwd,
      extraHeaders: {
        'Content-Type': req.headers['content-type'] || 'application/json',
        clientId: req.headers['clientid'] || 'poc-web',
      },
    });

    res.status(status).setHeader('Content-Type', contentType).send(text);
  } catch (err) {
    console.error('[API Proxy Error]', err);
    res.status(502).json({ status: 502, msg: 'Upstream API proxy error', error: err.message });
  }
});

// Serve built React frontend in production
const clientDistPath = path.resolve(__dirname, '../client/dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/wss')) return next();
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

const server = http.createServer(app);

// ============================================================================
// WebSocket Multiplexer Server (/wss)
// ============================================================================
const wss = new WebSocketServer({ server, path: '/wss' });

wss.on('connection', (clientWs, req) => {
  const urlObj = new URL(req.url || '/wss', 'http://localhost');
  const role = urlObj.searchParams.get('role') === 'admin' ? 'admin' : 'guest';
  const rawCallsign = (urlObj.searchParams.get('callsign') || '').trim();
  const clientId = urlObj.searchParams.get('clientId') || `web_${crypto.randomBytes(4).toString('hex')}`;
  const callsign = rawCallsign || (role === 'admin' ? 'OHM' : `ลูกข่ายเว็บ-${clientId.slice(-4)}`);
  const uid = role === 'admin' ? `admin_${clientId}` : clientId;

  const clientMeta = {
    clientId,
    uid,
    role,
    callsign,
    mutedByAdmin: false,
    connectedAt: new Date().toISOString(),
  };

  hub.clients.set(clientWs, clientMeta);
  console.log(`[WSS Hub] Connected: ${callsign} (${role}, id=${clientId}) — Total web clients: ${hub.clients.size}`);

  // Broadcast updated web clients list to all connected browsers
  hub.broadcastHubState();

  clientWs.on('message', (data, isBinary) => {
    if (isBinary) {
      const buf = new Uint8Array(
        data instanceof ArrayBuffer ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
      );
      hub.handleClientBinary(clientWs, buf);
    } else {
      try {
        const parsed = JSON.parse(data.toString());
        hub.handleClientJson(clientWs, parsed);
      } catch {
        // ignore invalid json
      }
    }
  });

  clientWs.on('close', () => {
    hub.releaseWebMicFrom(clientWs);
    hub.clients.delete(clientWs);
    console.log(`[WSS Hub] Disconnected: ${callsign} (${role}) — Total web clients: ${hub.clients.size}`);
    hub.broadcastHubState();
  });

  clientWs.on('error', (err) => {
    console.error(`[WSS Hub] Client error (${callsign}):`, err.message);
    hub.releaseWebMicFrom(clientWs);
    hub.clients.delete(clientWs);
    hub.broadcastHubState();
  });
});

server.listen(PORT, () => {
  console.log(`🚀 iTalkPOC Shared Radio Hub & WebApp v2.0 running on http://localhost:${PORT}`);
});
