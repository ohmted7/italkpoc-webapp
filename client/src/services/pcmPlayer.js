/**
 * Ultra-Loud Web Audio API PCMPlayer for 8kHz Mono Int16 EVRC incoming radio streams.
 * Connects GainNode directly to destination (no compressor attenuation) + Auto Peak Boost.
 */
function createSilentWavUrl() {
  // 1-second 8kHz 16-bit mono silent WAV (all-zero PCM samples)
  const sampleRate = 8000;
  const numSamples = sampleRate;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

export class PCMPlayer {
  constructor({ sampleRate = 8000, channels = 1, volume = 1.0, gainBoost = 10.0 } = {}) {
    this.sampleRate = sampleRate;
    this.channels = channels;
    this.volume = volume;
    this.gainBoost = gainBoost;
    this.audioCtx = null;
    this.gainNode = null;
    this.startTime = 0;
    this.samples = new Float32Array(0);
    this.flushTimer = null;
    this.keepAliveAudio = null;
    this.keepAliveUrl = null;

    this.unlockHandler = () => {
      this.ensureContext();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.unlockHandler, { passive: true });
      window.addEventListener('keydown', this.unlockHandler, { passive: true });
    }
  }

  startBackgroundKeepAlive() {
    if (typeof document === 'undefined') return;
    try {
      if (!this.keepAliveAudio) {
        this.keepAliveUrl = createSilentWavUrl();
        const audio = document.createElement('audio');
        audio.src = this.keepAliveUrl;
        audio.loop = true;
        audio.volume = 0.01;
        audio.setAttribute('playsinline', '');
        this.keepAliveAudio = audio;
      }
      if (this.keepAliveAudio.paused) {
        this.keepAliveAudio.play().catch(() => {});
      }
      if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: 'POC DISPATCH — 152.800',
          artist: 'สภ.นาเฉลียง (กำลังรับฟังช่องวิทยุ)',
          album: 'iTalkPOC Web Hub',
        });
        navigator.mediaSession.playbackState = 'playing';
      }
    } catch {
      // ignore
    }
  }

  ensureContext() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx();

      this.gainNode = this.audioCtx.createGain();
      this.gainNode.gain.value = this.volume * this.gainBoost;
      this.gainNode.connect(this.audioCtx.destination);

      this.startTime = this.audioCtx.currentTime;
      this.flushTimer = setInterval(() => this.flush(), 20);
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    this.startBackgroundKeepAlive();
  }

  setVolume(vol, boost = this.gainBoost) {
    this.volume = vol;
    this.gainBoost = boost;
    if (this.gainNode && this.audioCtx) {
      this.gainNode.gain.setValueAtTime(vol * boost, this.audioCtx.currentTime);
    }
  }

  feed(data) {
    if (!data) return;
    this.ensureContext();

    const int16 =
      data instanceof ArrayBuffer
        ? new Int16Array(data)
        : new Int16Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 2));

    if (int16.length === 0) return;

    // Convert Int16 to Float32 and find peak for automatic voice normalization
    const float32 = new Float32Array(int16.length);
    let peak = 0;
    for (let i = 0; i < int16.length; i++) {
      const v = int16[i] / 32768;
      float32[i] = v;
      const abs = Math.abs(v);
      if (abs > peak) peak = abs;
    }

    // If incoming voice is quiet (but above background noise floor), normalize up to 3x in software
    const autoNorm = peak > 0.015 && peak < 0.85 ? Math.min(3.0, 0.85 / peak) : 1.0;
    if (autoNorm > 1.0) {
      for (let i = 0; i < float32.length; i++) {
        float32[i] *= autoNorm;
      }
    }

    const merged = new Float32Array(this.samples.length + float32.length);
    merged.set(this.samples, 0);
    merged.set(float32, this.samples.length);
    this.samples = merged;
  }

  flush() {
    if (!this.audioCtx || !this.samples || this.samples.length === 0) return;
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    const length = this.samples.length;
    const audioBuffer = this.audioCtx.createBuffer(this.channels, length, this.sampleRate);
    const channelData = audioBuffer.getChannelData(0);

    let fadeOut = 50;
    for (let i = 0; i < length; i++) {
      let sample = this.samples[i];
      if (i < 50) sample = (sample * i) / 50;
      if (i >= length - 51) sample = (sample * fadeOut--) / 50;
      channelData[i] = sample;
    }

    if (this.startTime < this.audioCtx.currentTime) {
      this.startTime = this.audioCtx.currentTime;
    }

    const source = this.audioCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.gainNode);
    source.start(this.startTime);
    this.startTime += audioBuffer.duration;
    this.samples = new Float32Array(0);
  }

  destroy() {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.keepAliveAudio) {
      try {
        this.keepAliveAudio.pause();
        this.keepAliveAudio.src = '';
      } catch {
        // ignore
      }
      this.keepAliveAudio = null;
    }
    if (this.keepAliveUrl) {
      URL.revokeObjectURL(this.keepAliveUrl);
      this.keepAliveUrl = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.unlockHandler);
      window.removeEventListener('keydown', this.unlockHandler);
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
      this.gainNode = null;
    }
  }
}
