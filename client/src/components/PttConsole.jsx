import React, { useEffect, useRef } from 'react';
import { Mic, MicOff, Volume2, Radio, Lock, Clock, Camera, Video, ImagePlus, MapPin, Loader2 } from 'lucide-react';

const SOURCE_BADGE = {
  radio: { label: 'วิทยุ', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  web: { label: 'เว็บ', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  admin: { label: 'แม่ข่าย', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  private: { label: 'Private', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  sos: { label: 'SOS', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
};

function formatCallTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString('th-TH', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return '--:--:--';
  }
}

export default function PttConsole({
  activeGroup,
  wsStatus,
  isTransmitting,
  micRequested,
  activeSpeaker,
  callHistory = [],
  micLevel,
  volume,
  onVolumeChange,
  gainBoost = 4,
  onGainBoostChange,
  onPressPtt,
  onReleasePtt,
  latchMode,
  onToggleLatch,
  gpsLocation = null,
  onSendMediaFile,
  mediaUploading = false,
}) {
  const isConnected = wsStatus === 'connected';
  const cameraPhotoInputRef = useRef(null);
  const cameraVideoInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  const handleFileSelected = (e, captureSource) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onSendMediaFile) return;
    onSendMediaFile(file, captureSource);
  };

  // Spacebar Push-To-Talk hotkey on desktop
  useEffect(() => {
    const isTyping = (target) => {
      if (!target) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };

    const handleKeyDown = (e) => {
      if (e.code === 'Space' && !e.repeat && !isTyping(e.target)) {
        e.preventDefault();
        if (latchMode) {
          if (isTransmitting || micRequested) onReleasePtt();
          else onPressPtt();
        } else {
          onPressPtt();
        }
      }
    };

    const handleKeyUp = (e) => {
      if (e.code === 'Space' && !isTyping(e.target)) {
        e.preventDefault();
        if (!latchMode) {
          onReleasePtt();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [latchMode, isTransmitting, micRequested, onPressPtt, onReleasePtt]);

  const handlePointerDown = (e) => {
    e.preventDefault();
    if (!isConnected) return;
    if (latchMode) {
      if (isTransmitting || micRequested) onReleasePtt();
      else onPressPtt();
    } else {
      onPressPtt();
    }
  };

  const handlePointerUp = (e) => {
    e.preventDefault();
    if (!latchMode) {
      onReleasePtt();
    }
  };

  return (
    <div className="flex flex-col items-center justify-between h-full overflow-y-auto p-4 sm:p-5 bg-gradient-to-b from-[#081529] to-[#050b14] border-b lg:border-b-0 lg:border-r border-cyan-500/20 select-none">
      {/* Top Channel Banner */}
      <div className="w-full rounded-2xl border border-cyan-500/30 bg-[#0b1b33]/80 p-4 text-center">
        <div className="flex items-center justify-center gap-2 text-xs text-cyan-400 font-semibold uppercase tracking-wider">
          <Radio className="h-3.5 w-3.5" />
          <span>ช่องสนทนาปัจจุบัน</span>
        </div>
        <div className="mt-1 text-lg sm:text-xl font-bold text-white truncate">
          {activeGroup ? activeGroup.name || `CH ${activeGroup.id}` : 'ยังไม่ได้เลือกช่อง'}
        </div>
        {activeGroup && (
          <div className="mt-1 text-xs text-slate-400 font-mono">
            ออนไลน์ {activeGroup.online_count ?? 0} / {activeGroup.total_count ?? 0} เครื่อง
          </div>
        )}
      </div>

      {/* Live Speaker Indicator */}
      <div className="w-full my-4">
        {isTransmitting ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-rose-500/50 bg-rose-500/15 py-2.5 px-4 text-sm font-semibold text-rose-300">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-ping" />
            <span>กำลังส่งสัญญาณเสียง (TX)...</span>
          </div>
        ) : activeSpeaker ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-500/15 py-2.5 px-4 text-sm font-semibold text-emerald-300">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>กำลังพูด (RX): {activeSpeaker.uname || activeSpeaker.uid}</span>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-[#071121] py-2.5 px-4 text-xs text-slate-400">
            <span>ช่องว่าง — กดปุ่มหรือ Spacebar ค้างเพื่อพูด</span>
          </div>
        )}
      </div>

      {/* Giant PTT Button */}
      <div className="relative flex items-center justify-center my-4">
        {isTransmitting && (
          <>
            <span className="absolute h-44 w-44 sm:h-48 sm:w-48 rounded-full border-2 border-rose-500/60 animate-ptt-ripple" />
            <span className="absolute h-44 w-44 sm:h-48 sm:w-48 rounded-full bg-rose-500/10 blur-xl" />
          </>
        )}

        <button
          type="button"
          disabled={!isConnected}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            if (!latchMode && (isTransmitting || micRequested)) onReleasePtt();
          }}
          onContextMenu={(e) => e.preventDefault()}
          className={`relative z-10 flex flex-col items-center justify-center h-40 w-40 sm:h-44 sm:w-44 rounded-full border-4 transition-all duration-150 touch-none ${
            !isConnected
              ? 'border-slate-700 bg-slate-900 text-slate-500 cursor-not-allowed'
              : isTransmitting
              ? 'border-rose-400 bg-gradient-to-b from-rose-500 to-rose-700 text-white scale-95 shadow-[0_0_45px_rgba(244,63,94,0.6)]'
              : micRequested
              ? 'border-amber-400 bg-amber-500/20 text-amber-300'
              : 'border-cyan-400/80 bg-gradient-to-b from-[#0e2a4d] to-[#08172c] text-cyan-300 hover:border-cyan-300 hover:shadow-[0_0_35px_rgba(0,229,255,0.35)] active:scale-95'
          }`}
        >
          {isConnected ? (
            <Mic className={`h-12 w-12 sm:h-14 sm:w-14 ${isTransmitting ? 'animate-pulse' : ''}`} />
          ) : (
            <MicOff className="h-12 w-12" />
          )}
          <span className="mt-2 text-sm font-bold tracking-wider">
            {isTransmitting ? 'กำลังพูด' : micRequested ? 'ขอคิว...' : 'กดเพื่อพูด'}
          </span>
          <span className="text-[11px] opacity-75">
            {latchMode ? 'แตะเพื่อเปิด/ปิด' : 'Space / กดค้าง'}
          </span>
        </button>
      </div>

      {/* v3.0 Photo / Short Video Dispatch & GPS Status Bar */}
      <div className="w-full space-y-2 my-1.5">
        <input
          ref={cameraPhotoInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => handleFileSelected(e, 'camera')}
        />
        <input
          ref={cameraVideoInputRef}
          type="file"
          accept="video/*"
          capture="environment"
          className="hidden"
          onChange={(e) => handleFileSelected(e, 'camera')}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          onChange={(e) => handleFileSelected(e, 'gallery')}
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!isConnected || mediaUploading}
            onClick={() => cameraPhotoInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-2 px-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 transition"
          >
            {mediaUploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Camera className="h-3.5 w-3.5" />
            )}
            <span>ถ่ายรูปสด</span>
          </button>

          <button
            type="button"
            disabled={!isConnected || mediaUploading}
            onClick={() => cameraVideoInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 py-2 px-2.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/25 disabled:opacity-50 transition"
          >
            {mediaUploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Video className="h-3.5 w-3.5" />
            )}
            <span>อัดคลิปสด</span>
          </button>
        </div>

        <button
          type="button"
          disabled={!isConnected || mediaUploading}
          onClick={() => galleryInputRef.current?.click()}
          className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 py-1.5 px-3 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-50 transition"
        >
          {mediaUploading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ImagePlus className="h-3.5 w-3.5" />
          )}
          <span>เลือกจากคลังภาพ (รูป / วิดีโอ)</span>
        </button>

        <div className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#050c18]/80 px-2.5 py-1 text-[11px]">
          <span className="inline-flex items-center gap-1 text-slate-400">
            <MapPin className={`h-3 w-3 ${gpsLocation ? 'text-emerald-400' : 'text-slate-500'}`} />
            <span>พิกัด GPS:</span>
          </span>
          {gpsLocation && typeof gpsLocation.lat === 'number' ? (
            <a
              href={`https://www.google.com/maps?q=${gpsLocation.lat},${gpsLocation.lng}`}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-emerald-300 hover:underline"
            >
              {gpsLocation.lat.toFixed(5)}, {gpsLocation.lng.toFixed(5)}
            </a>
          ) : (
            <span className="text-slate-500">รอรับสัญญาณพิกัด...</span>
          )}
        </div>
      </div>

      {/* Recent Callers History (Latest 5) */}
      <div className="w-full rounded-xl border border-slate-800/90 bg-[#071121]/90 p-2.5 my-2">
        <div className="flex items-center justify-between text-[11px] font-semibold text-cyan-300/90 mb-1.5 px-1">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-cyan-400" />
            ผู้เรียกล่าสุด (5 รายการ)
          </span>
        </div>
        {callHistory.length === 0 ? (
          <div className="py-2 text-center text-[11px] text-slate-500">
            ยังไม่มีรายการเรียกเข้ามา
          </div>
        ) : (
          <div className="space-y-1">
            {callHistory.slice(0, 5).map((item, idx) => {
              const badge = SOURCE_BADGE[item.source] || SOURCE_BADGE.radio;
              return (
                <div
                  key={item.id || `${item.uid}_${idx}`}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs ${
                    idx === 0 ? 'bg-cyan-500/10 border border-cyan-500/25' : 'bg-[#050c18]/70'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span className="truncate font-medium text-slate-100">
                      {item.uname || item.uid}
                    </span>
                    {item.location && typeof item.location.lat === 'number' && (
                      <a
                        href={`https://www.google.com/maps?q=${item.location.lat},${item.location.lng}`}
                        target="_blank"
                        rel="noreferrer"
                        title="ดูตำแหน่งผู้เรียกบน Google Maps"
                        className="shrink-0 inline-flex items-center gap-0.5 rounded bg-rose-500/20 border border-rose-500/40 px-1 py-0.5 text-[10px] text-rose-300 hover:bg-rose-500/30"
                      >
                        <MapPin className="h-2.5 w-2.5" />
                        <span>GPS</span>
                      </a>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-slate-400">
                    {formatCallTime(item.timestamp)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Audio Level & Controls */}
      <div className="w-full space-y-2.5 mt-1">
        {/* Mic level bar */}
        <div className="w-full">
          <div className="flex justify-between text-[11px] text-slate-400 mb-1">
            <span>ระดับเสียงไมค์</span>
            <span className="font-mono">{micLevel}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-rose-500 transition-all duration-75"
              style={{ width: `${micLevel}%` }}
            />
          </div>
        </div>

        {/* Speaker volume & Latch toggle */}
        <div className="space-y-2 rounded-xl border border-slate-800 bg-[#071121] px-3 py-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1">
              <Volume2 className="h-4 w-4 text-cyan-400 shrink-0" />
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round(volume * 100)}
                onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            <button
              type="button"
              onClick={onToggleLatch}
              className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                latchMode
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300'
                  : 'border-slate-700 bg-slate-800 text-slate-400'
              }`}
              title="โหมดล็อกไมค์ (แตะครั้งเดียวเพื่อพูด แตะอีกครั้งเพื่อหยุด)"
            >
              <Lock className="h-3 w-3" />
              <span>ล็อกไมค์</span>
            </button>
          </div>

          {/* Incoming Audio Gain Booster (2x - 15x) */}
          <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-800/80">
            <span className="text-[11px] text-slate-400">ขยายเสียงขาเข้า (RX Boost):</span>
            <div className="flex items-center gap-1">
              {[2, 5, 10, 15].map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => onGainBoostChange && onGainBoostChange(b)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-mono font-semibold transition ${
                    Number(gainBoost) === b
                      ? 'bg-cyan-500/25 text-cyan-300 border border-cyan-400/60'
                      : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {b}x
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
