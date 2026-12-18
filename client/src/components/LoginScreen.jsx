import React, { useState, useEffect } from 'react';
import { Radio, Lock, User, Loader2, ShieldAlert, ShieldCheck, Users, ArrowLeft } from 'lucide-react';
import { fetchHubStatus } from '../services/api.js';

export default function LoginScreen({ onLogin, onGuestLogin, loading, error }) {
  const savedAcc = localStorage.getItem('poc_saved_acc') || '488089002833';
  const savedPass = localStorage.getItem('poc_saved_pass') || '';
  const savedCallsign = localStorage.getItem('poc_saved_callsign') || '';

  const [mode, setMode] = useState('guest'); // 'guest' | 'admin'
  const [callsign, setCallsign] = useState(savedCallsign);
  const [account, setAccount] = useState(savedAcc);
  const [password, setPassword] = useState(savedPass);
  const [remember, setRemember] = useState(true);
  const [hubStatus, setHubStatus] = useState(null);

  useEffect(() => {
    let mounted = true;
    fetchHubStatus()
      .then((st) => {
        if (mounted) setHubStatus(st);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const handleGuestSubmit = (e) => {
    e.preventDefault();
    const trimmed = callsign.trim();
    if (!trimmed) return;
    localStorage.setItem('poc_saved_callsign', trimmed);

    let clientId = localStorage.getItem('poc_guest_client_id');
    if (!clientId) {
      clientId = `web_${Math.random().toString(36).substring(2, 9)}`;
      localStorage.setItem('poc_guest_client_id', clientId);
    }
    onGuestLogin(trimmed, clientId);
  };

  const handleAdminSubmit = (e) => {
    e.preventDefault();
    if (!account.trim() || !password) return;
    if (remember) {
      localStorage.setItem('poc_saved_acc', account.trim());
      localStorage.setItem('poc_saved_pass', password);
    } else {
      localStorage.removeItem('poc_saved_acc');
      localStorage.removeItem('poc_saved_pass');
    }
    onLogin(account.trim(), password);
  };

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#040914] flex items-center justify-center p-4">
      {/* Cyber grid & radial glow background */}
      <div
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 65%, rgba(0, 229, 255, 0.25), transparent 60%), linear-gradient(to right, rgba(14, 165, 233, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(14, 165, 233, 0.08) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 40px 40px, 40px 40px',
        }}
      />

      <div className="relative z-10 w-full max-w-md rounded-2xl border border-cyan-500/40 bg-[#081224]/90 backdrop-blur-xl shadow-[0_0_50px_rgba(0,229,255,0.15)] p-6 sm:p-8">
        {/* Corner HUD accents */}
        <span className="pointer-events-none absolute top-0 left-0 h-5 w-5 border-t-2 border-l-2 border-cyan-400 rounded-tl-2xl" />
        <span className="pointer-events-none absolute top-0 right-0 h-5 w-5 border-t-2 border-r-2 border-cyan-400 rounded-tr-2xl" />
        <span className="pointer-events-none absolute bottom-0 left-0 h-5 w-5 border-b-2 border-l-2 border-cyan-400 rounded-bl-2xl" />
        <span className="pointer-events-none absolute bottom-0 right-0 h-5 w-5 border-b-2 border-r-2 border-cyan-400 rounded-br-2xl" />

        <div className="flex flex-col items-center text-center mb-6">
          <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-cyan-500/15 border border-cyan-400/50 shadow-[0_0_25px_rgba(0,229,255,0.3)]">
            <Radio className="h-8 w-8 text-cyan-400" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-wider text-white">
            POC DISPATCH SYSTEM
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-cyan-300/80">
            ระบบศูนย์สั่งการวิทยุสื่อสารออนไลน์ สภ.นาเฉลียง (152.800)
          </p>

          {/* Hub Live Status Badge */}
          {hubStatus && (
            <div
              className={`mt-3 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
                hubStatus.wsConnected
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : hubStatus.ready
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  hubStatus.wsConnected
                    ? 'bg-emerald-400 animate-pulse'
                    : hubStatus.ready
                    ? 'bg-amber-400'
                    : 'bg-rose-400'
                }`}
              />
              <span>
                {hubStatus.wsConnected
                  ? `แม่ข่ายออนไลน์พร้อมใช้งาน (${hubStatus.webClients?.length || 0} คนบนเว็บ)`
                  : hubStatus.ready
                  ? 'กำลังเชื่อมสัญญาณแม่ข่าย...'
                  : 'รอแม่ข่าย (Admin OHM) ล็อกอินเปิดระบบครั้งแรก'}
              </span>
            </div>
          )}
        </div>

        {error && (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-500/50 bg-rose-500/10 px-3.5 py-3 text-sm text-rose-200">
            <ShieldAlert className="h-5 w-5 shrink-0 text-rose-400 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {mode === 'guest' ? (
          <form onSubmit={handleGuestSubmit} className="space-y-5">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                ชื่อเรียกขาน / นามเรียกขานของคุณ (Callsign)
              </label>
              <div className="relative">
                <Users className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-cyan-400/80" />
                <input
                  type="text"
                  value={callsign}
                  onChange={(e) => setCallsign(e.target.value)}
                  placeholder="เช่น ร้อยเวร 20, สายตรวจ 1, ส.ต.ท.สมชาย"
                  autoFocus
                  required
                  maxLength={40}
                  className="w-full rounded-xl border border-slate-700 bg-[#050c18] py-3 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400/60 transition"
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-400">
                * กรอกเฉพาะชื่อเรียกขานเพื่อเข้าฟังและกดคีย์พูดในช่อง 152.800 ได้ทันที
              </p>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 py-3.5 text-sm font-semibold text-white shadow-[0_0_25px_rgba(14,165,233,0.4)] hover:from-cyan-400 hover:to-blue-500 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed transition"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  กำลังเข้าร่วมช่องวิทยุ...
                </>
              ) : (
                'เข้าร่วมช่องวิทยุสื่อสาร'
              )}
            </button>

            <div className="pt-3 border-t border-slate-800/80 flex justify-center">
              <button
                type="button"
                onClick={() => setMode('admin')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-cyan-300 transition"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-cyan-400" />
                <span>สำหรับผู้ดูแลระบบ (Admin Login)</span>
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleAdminSubmit} className="space-y-5">
            <div className="flex items-center justify-between rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200">
              <div className="flex items-center gap-1.5 font-semibold">
                <ShieldCheck className="h-4 w-4 text-cyan-400" />
                <span>เข้าสู่ระบบแม่ข่าย (Admin OHM)</span>
              </div>
              <button
                type="button"
                onClick={() => setMode('guest')}
                className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:underline"
              >
                <ArrowLeft className="h-3 w-3" />
                กลับหน้าทั่วไป
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                บัญชีแม่ข่าย (Account)
              </label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-cyan-400/80" />
                <input
                  type="text"
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                  placeholder="เช่น 488089002833"
                  autoComplete="username"
                  required
                  className="w-full rounded-xl border border-slate-700 bg-[#050c18] py-3 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400/60 transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                รหัสผ่าน (Password)
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-cyan-400/80" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="กรอกรหัสผ่านแม่ข่าย"
                  autoComplete="current-password"
                  required
                  className="w-full rounded-xl border border-slate-700 bg-[#050c18] py-3 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400/60 transition"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-[#050c18] text-cyan-500 focus:ring-cyan-400"
              />
              <span>จำบัญชีและรหัสผ่านไว้ในเครื่องนี้</span>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 py-3.5 text-sm font-semibold text-white shadow-[0_0_25px_rgba(14,165,233,0.4)] hover:from-cyan-400 hover:to-blue-500 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed transition"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  กำลังเชื่อมต่อระบบแม่ข่าย...
                </>
              ) : (
                'เข้าสู่ระบบแม่ข่าย (Admin)'
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
