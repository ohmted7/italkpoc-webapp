import React, { useState } from 'react';
import { Search, PhoneCall, Users, UserCheck, Radio, Globe, MicOff, Mic, UserX, MapPin } from 'lucide-react';

export default function MemberGrid({
  members,
  webClients = [],
  groups = [],
  activeGroupId,
  loading,
  currentUid,
  currentClientId,
  isAdmin = false,
  activeSpeaker,
  onPrivateCall,
  onTempGroupCall,
  onMuteGuest,
  onKickGuest,
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'online' | 'offline'
  const [selectedUids, setSelectedUids] = useState([]);

  const groupNameById = React.useMemo(() => {
    const map = {};
    groups.forEach((g) => {
      map[String(g.id)] = g.name || `CH ${g.id}`;
    });
    return map;
  }, [groups]);

  // Merge live Web Guests (excluding admin since admin's radio terminal is already in `members`)
  const combinedMembers = React.useMemo(() => {
    const guestCards = webClients
      .filter((w) => w.role !== 'admin')
      .map((w) => ({
        uid: w.uid || w.clientId,
        clientId: w.clientId,
        uname: w.uname,
        online: 1,
        isWebClient: true,
        mutedByAdmin: Boolean(w.mutedByAdmin),
        location: w.location || null,
        curgid: String(w.curgid || activeGroupId || ''),
        ingroup: 1,
      }));
    return [...guestCards, ...members];
  }, [webClients, members, activeGroupId]);

  const toggleSelect = (uid) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const filtered = combinedMembers.filter((m) => {
    const idStr = String(m.uid || '').toLowerCase();
    const nameStr = String(m.uname || '').toLowerCase();
    const matchQuery = idStr.includes(query.toLowerCase()) || nameStr.includes(query.toLowerCase());
    if (!matchQuery) return false;
    if (statusFilter === 'online') return Number(m.online) === 1;
    if (statusFilter === 'offline') return Number(m.online) !== 1;
    return true;
  });

  const onlineRadioCount = members.filter((m) => Number(m.online) === 1).length;
  const webGuestCount = webClients.filter((w) => w.role !== 'admin').length;

  return (
    <div className="flex flex-col h-full bg-[#060f1d]">
      {/* Toolbar */}
      <div className="shrink-0 p-3 sm:p-4 border-b border-slate-800/80 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Users className="h-4 w-4 text-cyan-400" />
            <h2 className="text-sm font-bold text-white">
              ลูกข่ายในช่อง ({onlineRadioCount}/{members.length} ออนไลน์)
            </h2>
            {webGuestCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/50 bg-cyan-500/15 px-2.5 py-0.5 text-xs font-semibold text-cyan-300">
                <Globe className="h-3 w-3" />
                +{webGuestCount} เข้าผ่านเว็บ
              </span>
            )}
          </div>

          {isAdmin && selectedUids.length > 0 && (
            <button
              onClick={() => {
                onTempGroupCall(selectedUids);
                setSelectedUids([]);
              }}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500/20 border border-amber-400/50 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/30 transition"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              เรียกกลุ่มชั่วคราว ({selectedUids.length})
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ค้นหาชื่อหรือรหัสเครื่อง..."
              className="w-full rounded-xl border border-slate-700/80 bg-[#050c18] py-2 pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="flex rounded-xl border border-slate-700/80 bg-[#050c18] p-0.5 text-xs">
            {[
              { id: 'all', label: 'ทั้งหมด' },
              { id: 'online', label: 'ออนไลน์' },
              { id: 'offline', label: 'ออฟไลน์' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg font-medium transition ${
                  statusFilter === tab.id
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Grid */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4">
        {loading ? (
          <div className="py-12 text-center text-xs text-cyan-300">กำลังโหลดรายชื่อลูกข่าย...</div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">ไม่พบลูกข่ายตามเงื่อนไข</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {filtered.map((m) => {
              const isOnline = Number(m.online) === 1;
              const isWebGuest = Boolean(m.isWebClient);
              const isSelf = isWebGuest
                ? String(m.clientId || m.uid) === String(currentClientId)
                : isAdmin && String(m.uid) === String(currentUid);
              const isMasterCard = !isWebGuest && String(m.uid) === String(currentUid);
              const isSpeaking =
                activeSpeaker && String(activeSpeaker.uid) === String(m.uid);
              const isSelected = selectedUids.includes(m.uid);

              return (
                <div
                  key={isWebGuest ? `web_${m.clientId || m.uid}` : `radio_${m.uid}`}
                  className={`relative flex items-center justify-between rounded-xl border p-3 transition ${
                    isSpeaking
                      ? 'border-emerald-400 bg-emerald-500/15 shadow-[0_0_20px_rgba(0,230,118,0.25)]'
                      : isSelf
                      ? 'border-cyan-400/60 bg-cyan-500/10'
                      : isWebGuest
                      ? 'border-sky-500/45 bg-[#091e36]'
                      : isOnline
                      ? 'border-emerald-500/35 bg-[#0b1c30]'
                      : 'border-slate-800/80 bg-[#08111f] opacity-65'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isAdmin && !isWebGuest && !isSelf && isOnline && (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(m.uid)}
                        className="h-4 w-4 rounded border-slate-600 bg-[#050c18] text-cyan-500 focus:ring-cyan-400"
                      />
                    )}

                    <div
                      className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                        isSpeaking
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                          : isWebGuest
                          ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-300'
                          : isOnline
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                          : 'border-slate-700 bg-slate-800/70 text-slate-500'
                      }`}
                    >
                      {isSpeaking ? (
                        <Radio className="h-4 w-4 animate-pulse" />
                      ) : isWebGuest ? (
                        <Globe className="h-4 w-4" />
                      ) : (
                        <UserCheck className="h-4 w-4" />
                      )}
                      <span
                        className={`absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full border border-[#060f1d] ${
                          isOnline ? 'bg-emerald-400' : 'bg-slate-500'
                        }`}
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs sm:text-sm font-semibold text-white truncate">
                          {m.uname || m.uid}
                        </p>
                        {isSelf && (
                          <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300">
                            คุณ
                          </span>
                        )}
                        {isWebGuest && (
                          <span className="rounded bg-sky-500/20 border border-sky-400/30 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                            🌐 เว็บ
                          </span>
                        )}
                        {!isSelf && isMasterCard && (
                          <span className="rounded bg-amber-500/20 border border-amber-400/30 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            แม่ข่าย
                          </span>
                        )}
                        {m.mutedByAdmin && (
                          <span className="rounded bg-rose-500/20 border border-rose-400/30 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                            ปิดไมค์
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-slate-400 truncate">
                        {isWebGuest ? 'เชื่อมต่อผ่านเว็บแอป' : m.uid}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                        {m.curgid && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                              m.ingroup === 1 || String(m.curgid) === String(activeGroupId)
                                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                                : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                            }`}
                          >
                            <Radio className="h-2.5 w-2.5" />
                            {groupNameById[m.curgid] || `CH ${m.curgid}`}
                          </span>
                        )}
                        {m.location && typeof m.location.lat === 'number' && (
                          <a
                            href={`https://www.google.com/maps?q=${m.location.lat},${m.location.lng}`}
                            target="_blank"
                            rel="noreferrer"
                            title="ดูตำแหน่งบน Google Maps"
                            className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.5 text-[10px] font-medium text-rose-300 hover:bg-rose-500/25"
                          >
                            <MapPin className="h-2.5 w-2.5" />
                            <span>แผนที่ GPS</span>
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Admin Controls for Web Guests */}
                  {isAdmin && isWebGuest && (
                    <div className="shrink-0 flex items-center gap-1">
                      <button
                        onClick={() => onMuteGuest && onMuteGuest(m.clientId || m.uid, !m.mutedByAdmin)}
                        title={m.mutedByAdmin ? 'เปิดสิทธิ์ไมค์' : 'ปิดไมค์ชั่วคราว'}
                        className={`flex items-center justify-center rounded-lg border p-1.5 text-xs transition ${
                          m.mutedByAdmin
                            ? 'border-rose-500/50 bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                            : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:border-cyan-400/50'
                        }`}
                      >
                        {m.mutedByAdmin ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        onClick={() => onKickGuest && onKickGuest(m.clientId || m.uid)}
                        title="เชิญออกจากห้อง"
                        className="flex items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/10 p-1.5 text-xs text-rose-300 hover:bg-rose-500/25 transition"
                      >
                        <UserX className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Admin Private Call for Radio Terminals */}
                  {isAdmin && !isWebGuest && !isSelf && isOnline && (
                    <button
                      onClick={() => onPrivateCall(m)}
                      title="เรียกส่วนตัว (Private Call)"
                      className="shrink-0 flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 hover:bg-amber-500/25 transition"
                    >
                      <PhoneCall className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Private</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
