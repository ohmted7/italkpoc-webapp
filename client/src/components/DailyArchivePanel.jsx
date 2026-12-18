import React, { useState, useRef } from 'react';
import {
  Calendar,
  Play,
  Pause,
  MapPin,
  FileAudio,
  Image as ImageIcon,
  Video,
  Camera,
  FolderOpen,
  RefreshCw,
  HardDriveDownload,
  ExternalLink,
  Smartphone,
  Cloud,
} from 'lucide-react';
import { buildApiUrl } from '../services/runtimeConfig.js';

const SOURCE_BADGE = {
  radio: { label: 'วิทยุ', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  web: { label: 'เว็บ', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  admin: { label: 'แม่ข่าย', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
};

function formatTime(iso) {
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

export default function DailyArchivePanel({
  dates = [],
  selectedDate,
  onSelectDate,
  recordings = [],
  mediaList = [],
  loading = false,
  onRefresh,
}) {
  const [subTab, setSubTab] = useState('voice'); // 'voice' | 'media'
  const [playingId, setPlayingId] = useState(null);
  const [previewMedia, setPreviewMedia] = useState(null);
  const audioRef = useRef(null);

  const handlePlayRecording = (rec) => {
    if (playingId === rec.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(rec.url);
    audioRef.current = audio;
    setPlayingId(rec.id);
    audio.onended = () => setPlayingId(null);
    audio.onerror = () => setPlayingId(null);
    audio.play().catch(() => setPlayingId(null));
  };

  return (
    <div className="flex flex-col h-full bg-[#060f1d] text-slate-100">
      {/* Header & Date Selector */}
      <div className="shrink-0 p-3 sm:p-4 border-b border-slate-800/80 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-cyan-400" />
            <h2 className="text-sm font-bold text-white">
              คลังบันทึกเสียง & ภาพเหตุการณ์รายวัน (v3.0)
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={buildApiUrl('v3/apk/download')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition"
              title="ดาวน์โหลดแอป Android (.apk) เวอร์ชัน 3.0"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>โหลดแอป Android (.apk)</span>
            </a>

            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-[#050c18] px-2.5 py-1.5 text-xs text-slate-300 hover:border-cyan-400/50 hover:text-cyan-300 transition"
              title="รีเฟรชข้อมูล"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* Date Picker + Sub-tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-400">วันที่:</label>
            <select
              value={selectedDate || ''}
              onChange={(e) => onSelectDate && onSelectDate(e.target.value)}
              className="rounded-xl border border-slate-700 bg-[#050c18] px-3 py-1.5 text-xs font-mono text-white focus:border-cyan-400 focus:outline-none"
            >
              {dates.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="flex rounded-xl border border-slate-700/80 bg-[#050c18] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setSubTab('voice')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition ${
                subTab === 'voice'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileAudio className="h-3.5 w-3.5" />
              <span>เสียงสนทนา ({recordings.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('media')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition ${
                subTab === 'media'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>รูปภาพ / วิดีโอ ({mediaList.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4">
        {loading ? (
          <div className="py-12 text-center text-xs text-cyan-300">กำลังโหลดข้อมูลรายวัน...</div>
        ) : subTab === 'voice' ? (
          recordings.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              ยังไม่มีบันทึกเสียงสนทนาในวันที่ {selectedDate}
            </div>
          ) : (
            <div className="space-y-2">
              {recordings.map((rec) => {
                const badge = SOURCE_BADGE[rec.source] || SOURCE_BADGE.radio;
                const isPlaying = playingId === rec.id;
                return (
                  <div
                    key={rec.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition ${
                      isPlaying
                        ? 'border-cyan-400 bg-cyan-500/15 shadow-[0_0_20px_rgba(0,229,255,0.2)]'
                        : 'border-slate-800/90 bg-[#081326] hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => handlePlayRecording(rec)}
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition ${
                          isPlaying
                            ? 'border-cyan-300 bg-cyan-500 text-slate-950'
                            : 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                        }`}
                      >
                        {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
                      </button>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                            {badge.label}
                          </span>
                          <span className="text-xs sm:text-sm font-semibold text-white truncate">
                            {rec.uname || rec.uid}
                          </span>
                          <span className="text-[11px] font-mono text-cyan-300/90">
                            ({rec.durationSec}s)
                          </span>
                          {rec.gdriveSynced && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300"
                              title="สำรองไฟล์เข้า Google Drive แล้ว"
                            >
                              <Cloud className="h-3 w-3" />
                              Drive
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400 flex-wrap">
                          <span className="font-mono">{formatTime(rec.timestamp)}</span>
                          {rec.location && typeof rec.location.lat === 'number' && (
                            <a
                              href={`https://www.google.com/maps?q=${rec.location.lat},${rec.location.lng}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.5 text-[10px] font-medium text-rose-300 hover:bg-rose-500/25"
                            >
                              <MapPin className="h-2.5 w-2.5" />
                              <span>
                                พิกัด {rec.location.lat.toFixed(5)}, {rec.location.lng.toFixed(5)}
                              </span>
                            </a>
                          )}
                        </div>
                      </div>
                    </div>

                    <a
                      href={rec.url}
                      download={rec.filename}
                      className="shrink-0 rounded-lg border border-slate-700 bg-slate-800/80 p-2 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-300 transition"
                      title="ดาวน์โหลดไฟล์เสียง .wav"
                    >
                      <HardDriveDownload className="h-4 w-4" />
                    </a>
                  </div>
                );
              })}
            </div>
          )
        ) : mediaList.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            ยังไม่มีรูปภาพหรือวิดีโอสั้นในวันที่ {selectedDate}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {mediaList.map((item) => {
              const isCamera = item.captureSource === 'camera';
              return (
                <div
                  key={item.id}
                  className="flex flex-col rounded-xl border border-slate-800 bg-[#081326] overflow-hidden"
                >
                  <div
                    onClick={() => setPreviewMedia(item)}
                    className="relative h-44 w-full bg-black cursor-pointer group overflow-hidden flex items-center justify-center"
                  >
                    {item.mediaType === 'video' ? (
                      <video
                        src={item.url}
                        className="h-full w-full object-cover"
                        preload="metadata"
                        muted
                      />
                    ) : (
                      <img
                        src={item.url}
                        alt={item.caption || item.uname}
                        className="h-full w-full object-cover group-hover:scale-105 transition duration-200"
                      />
                    )}
                    <div className="absolute top-2 left-2 flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold shadow ${
                          isCamera
                            ? 'bg-emerald-600/90 text-white'
                            : 'bg-slate-900/90 text-slate-200 border border-slate-700'
                        }`}
                      >
                        {isCamera ? (
                          <>
                            <Camera className="h-3 w-3" />
                            <span>ถ่ายสด</span>
                          </>
                        ) : (
                          <>
                            <FolderOpen className="h-3 w-3" />
                            <span>อัลบั้ม</span>
                          </>
                        )}
                      </span>
                      {item.mediaType === 'video' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-rose-600/90 px-2 py-0.5 text-[10px] font-semibold text-white">
                          <Video className="h-3 w-3" />
                          <span>วิดีโอ</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white truncate">
                        {item.uname || item.uid}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {formatTime(item.timestamp)}
                      </span>
                    </div>

                    {item.caption && (
                      <p className="text-xs text-slate-300 line-clamp-2">{item.caption}</p>
                    )}

                    <div className="pt-1 flex items-center justify-between gap-2 flex-wrap">
                      {item.location && typeof item.location.lat === 'number' ? (
                        <a
                          href={`https://www.google.com/maps?q=${item.location.lat},${item.location.lng}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/25"
                        >
                          <MapPin className="h-3 w-3" />
                          <span>เปิดแผนที่จุดเกิดเหตุ</span>
                        </a>
                      ) : (
                        <span className="text-[11px] text-slate-500">ไม่มีพิกัด GPS</span>
                      )}

                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>เปิดเต็มจอ</span>
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Fullscreen Lightbox Modal */}
      {previewMedia && (
        <div
          onClick={() => setPreviewMedia(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-2xl w-full rounded-2xl border border-cyan-500/40 bg-[#081326] overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-white">
                  {previewMedia.uname} — {formatTime(previewMedia.timestamp)}
                </h3>
                {previewMedia.caption && (
                  <p className="text-xs text-slate-300 mt-0.5">{previewMedia.caption}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewMedia(null)}
                className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:text-white"
              >
                ปิด
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[70vh]">
              {previewMedia.mediaType === 'video' ? (
                <video src={previewMedia.url} controls autoPlay className="max-h-[70vh] w-full" />
              ) : (
                <img
                  src={previewMedia.url}
                  alt={previewMedia.uname}
                  className="max-h-[70vh] object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
