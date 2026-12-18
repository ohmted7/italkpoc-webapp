import React, { useState } from 'react';
import { Radio, RefreshCw, LogOut, Volume2, VolumeX, Wifi, WifiOff, Users, Mic, Share2, Check, FolderArchive, Smartphone } from 'lucide-react';
import { buildApiUrl } from '../services/runtimeConfig.js';

export default function HeaderBar({
  session,
  wsStatus,
  muted,
  onToggleMute,
  onRefresh,
  onLogout,
  mobileTab,
  onChangeMobileTab,
  rightPanel = 'members',
  onChangeRightPanel,
}) {
  const [copied, setCopied] = useState(false);

  const statusMap = {
    connected: { label: 'เชื่อมต่อ PTT แล้ว', color: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/40', icon: Wifi },
    connecting: { label: 'กำลังเชื่อมต่อ...', color: 'text-amber-300 bg-amber-500/15 border-amber-500/40', icon: Wifi },
    authenticating: { label: 'กำลังยืนยันตัวตน...', color: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/40', icon: Wifi },
    disconnected: { label: 'ขาดการเชื่อมต่อ', color: 'text-rose-400 bg-rose-500/15 border-rose-500/40', icon: WifiOff },
  };
  const st = statusMap[wsStatus] || statusMap.disconnected;
  const StatusIcon = st.icon;
  const isAdmin = session?.role === 'admin';

  const handleCopyInvite = () => {
    try {
      const shareUrl = window.location.href.split('?')[0].split('#')[0];
      navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  return (
    <header className="shrink-0 border-b border-cyan-500/30 bg-[#071121]/95 backdrop-blur-md">
      <div className="flex items-center justify-between px-3 sm:px-5 py-2.5 gap-2">
        {/* Brand */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-400/40">
            <Radio className="h-5 w-5 text-cyan-400" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm sm:text-base font-bold tracking-wide text-white truncate">
                POC DISPATCH
              </h1>
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                  isAdmin
                    ? 'bg-amber-500/20 border border-amber-400/40 text-amber-300'
                    : 'bg-cyan-500/20 border border-cyan-400/40 text-cyan-300'
                }`}
              >
                {isAdmin ? 'แม่ข่าย (Admin)' : 'ลูกข่ายเว็บ'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono truncate">
              {isAdmin ? `ID: ${session?.callsign || 'OHM'} (${session?.account})` : `นามเรียกขาน: ${session?.callsign || session?.setting?.name}`}
            </p>
          </div>
        </div>

        {/* Center Status Badge */}
        <div className={`hidden sm:flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${st.color}`}>
          <StatusIcon className="h-3.5 w-3.5" />
          <span>{st.label}</span>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            onClick={() => onChangeRightPanel && onChangeRightPanel(rightPanel === 'archive' ? 'members' : 'archive')}
            title="สลับดูคลังบันทึกเสียงรายวัน & รูปภาพเหตุการณ์"
            className={`hidden lg:flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
              rightPanel === 'archive'
                ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300'
                : 'border-slate-700 bg-slate-800/70 text-slate-200 hover:border-cyan-500/50'
            }`}
          >
            <FolderArchive className="h-4 w-4 text-cyan-400" />
            <span>{rightPanel === 'archive' ? 'ดูรายชื่อลูกข่าย' : 'คลังเสียง/ภาพรายวัน'}</span>
          </button>

          <a
            href={buildApiUrl('v3/apk/download')}
            title="ดาวน์โหลดแอป Android (.apk) v3.0"
            className="flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 transition"
          >
            <Smartphone className="h-4 w-4" />
            <span className="hidden md:inline">แอป APK</span>
          </a>

          <button
            onClick={handleCopyInvite}
            title="คัดลอกลิงก์เชิญคนเข้ากลุ่มวิทยุ"
            className="flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-2 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 transition"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Share2 className="h-4 w-4" />}
            <span className="hidden md:inline">{copied ? 'คัดลอกลิงก์แล้ว' : 'ลิงก์เชิญ'}</span>
          </button>

          <button
            onClick={onToggleMute}
            title={muted ? 'เปิดเสียงลำโพง' : 'ปิดเสียงลำโพง'}
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
              muted
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                : 'border-slate-700 bg-slate-800/70 text-slate-200 hover:border-cyan-500/50'
            }`}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4 text-cyan-400" />}
            <span className="hidden md:inline">{muted ? 'ปิดเสียง' : 'เปิดเสียง'}</span>
          </button>

          <button
            onClick={onRefresh}
            title="รีเฟรชข้อมูลช่องและลูกข่าย"
            className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/70 px-2.5 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/50 transition"
          >
            <RefreshCw className="h-4 w-4 text-cyan-400" />
            <span className="hidden md:inline">รีเฟรช</span>
          </button>

          <button
            onClick={onLogout}
            title="ออกจากระบบ"
            className="flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden md:inline">ออก</span>
          </button>
        </div>
      </div>

      {/* Mobile Navigation Tabs */}
      <div className="grid grid-cols-4 border-t border-slate-800/80 lg:hidden">
        <button
          onClick={() => onChangeMobileTab('ptt')}
          className={`flex items-center justify-center gap-1 py-2.5 text-xs font-semibold transition ${
            mobileTab === 'ptt'
              ? 'text-cyan-400 border-b-2 border-cyan-400 bg-cyan-500/10'
              : 'text-slate-400'
          }`}
        >
          <Mic className="h-3.5 w-3.5" />
          <span>วิทยุ PTT</span>
        </button>
        <button
          onClick={() => onChangeMobileTab('archive')}
          className={`flex items-center justify-center gap-1 py-2.5 text-xs font-semibold transition ${
            mobileTab === 'archive'
              ? 'text-cyan-400 border-b-2 border-cyan-400 bg-cyan-500/10'
              : 'text-slate-400'
          }`}
        >
          <FolderArchive className="h-3.5 w-3.5" />
          <span>เสียง/ภาพ</span>
        </button>
        <button
          onClick={() => onChangeMobileTab('members')}
          className={`flex items-center justify-center gap-1 py-2.5 text-xs font-semibold transition ${
            mobileTab === 'members'
              ? 'text-cyan-400 border-b-2 border-cyan-400 bg-cyan-500/10'
              : 'text-slate-400'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>ลูกข่าย</span>
        </button>
        <button
          onClick={() => onChangeMobileTab('channels')}
          className={`flex items-center justify-center gap-1 py-2.5 text-xs font-semibold transition ${
            mobileTab === 'channels'
              ? 'text-cyan-400 border-b-2 border-cyan-400 bg-cyan-500/10'
              : 'text-slate-400'
          }`}
        >
          <Radio className="h-3.5 w-3.5" />
          <span>ช่อง</span>
        </button>
      </div>
    </header>
  );
}
