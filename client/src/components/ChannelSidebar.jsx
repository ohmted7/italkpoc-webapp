import React, { useState } from 'react';
import { Search, Radio, CheckCircle2, Lock } from 'lucide-react';

export default function ChannelSidebar({ groups, activeGroupId, onSelectGroup, isAdmin = true }) {
  const [query, setQuery] = useState('');

  const filtered = groups.filter((g) => {
    const name = String(g.name || g.id || '').toLowerCase();
    return name.includes(query.toLowerCase());
  });

  return (
    <aside className="flex flex-col h-full bg-[#071324] border-r border-cyan-500/20">
      <div className="p-3 border-b border-slate-800/80">
        <div className="flex items-center justify-between mb-2 gap-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-cyan-400">
            ช่องสนทนา / กลุ่ม ({groups.length})
          </h2>
          {!isAdmin && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
              <Lock className="h-2.5 w-2.5" />
              แม่ข่ายคุมช่อง
            </span>
          )}
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ค้นหาช่อง..."
            className="w-full rounded-xl border border-slate-700/80 bg-[#050c18] py-2 pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">ไม่พบช่องสนทนา</div>
        ) : (
          filtered.map((group) => {
            const isActive = String(group.id) === String(activeGroupId);
            const online = group.online_count ?? group.online ?? 0;
            const total = group.total_count ?? group.total ?? 0;

            return (
              <button
                key={group.id}
                onClick={() => onSelectGroup(group)}
                className={`w-full flex items-center justify-between rounded-xl border px-3 py-3 text-left transition ${
                  isActive
                    ? 'border-cyan-400/70 bg-cyan-500/15 shadow-[0_0_15px_rgba(0,229,255,0.15)]'
                    : isAdmin
                    ? 'border-slate-800/80 bg-[#0b192e]/70 hover:border-cyan-500/40 hover:bg-[#0f223d]'
                    : 'border-slate-800/60 bg-[#0b192e]/40 opacity-70 cursor-not-allowed'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      isActive ? 'bg-cyan-400 text-[#040914]' : 'bg-slate-800 text-cyan-400'
                    }`}
                  >
                    <Radio className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-white truncate">
                        {group.name || `CH ${group.id}`}
                      </span>
                      {isActive && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />}
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      ID: {group.id}
                    </span>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-mono font-semibold ${
                      online > 0
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {online}/{total}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
