import React, { useEffect } from 'react';
import { AGENTS, loadCareerStats } from '../game/data';
import { AgentId, GameMode } from '../game/types';

interface TitleScreenProps {
  selectedAgent: AgentId;
  selectedMode: GameMode;
  disableShortcuts?: boolean;
  onSelectAgent: (id: AgentId) => void;
  onSelectMode: (mode: GameMode) => void;
  onStart: () => void;
  onOpenMultiplayer: () => void;
}

const MODES: { id: GameMode; label: string; detail: string }[] = [
  { id: 'tactical', label: 'Tactical 4v4', detail: 'Best of 7 · Attack & Defend Spike' },
  { id: 'clutch', label: '1v3 Clutch', detail: 'Solo Attack vs 3 Defenders' },
  { id: 'skirmish', label: 'Range Skirmish', detail: 'Infinite Respawns · Free Armory' },
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  selectedAgent,
  selectedMode,
  disableShortcuts = false,
  onSelectAgent,
  onSelectMode,
  onStart,
  onOpenMultiplayer,
}) => {
  const stats = loadCareerStats();
  const agent = AGENTS[selectedAgent];

  useEffect(() => {
    if (disableShortcuts) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onStart();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStart, disableShortcuts]);

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between bg-gradient-to-r from-[#0F1923]/92 via-[#0F1923]/65 to-[#0F1923]/25 p-8 md:p-12">
      {/* Top Row: Bespoke Tactical SVG Lockup + Career Record */}
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <svg
            width="340"
            height="72"
            viewBox="0 0 340 72"
            className="max-w-full"
            aria-label="VALIANCE"
          >
            <polygon points="0,8 18,8 28,44 38,8 56,8 34,64 22,64" fill="#FF4655" />
            <polygon points="10,54 22,54 28,64 16,64" fill="#ECE8E1" />
            <text
              x="72"
              y="52"
              fill="#ECE8E1"
              fontFamily="Barlow Condensed, sans-serif"
              fontWeight="800"
              fontSize="50"
              letterSpacing="6"
            >
              VALIANCE
            </text>
            <rect x="72" y="61" width="120" height="3" fill="#FF4655" />
          </svg>
          <p className="mt-2 max-w-md text-sm text-[#ECE8E1]/75">
            5v5-inspired 3D tactical arena shooter. Master crisp counter-strafing, agent
            utility, and Spike plant/defuse round control.
          </p>
        </div>

        <div className="flex items-center gap-6 border border-white/12 bg-[#0F1923]/88 px-5 py-3 text-xs tactical-clip-sm">
          <div>
            <div className="text-[10px] uppercase tracking-widest text-[#ECE8E1]/50">
              Wins
            </div>
            <div className="font-mono-num text-lg font-bold text-[#38E4AE]">
              {stats.matchesWon}/{stats.matchesPlayed}
            </div>
          </div>
          <div className="h-7 w-px bg-white/10" />
          <div>
            <div className="text-[10px] uppercase tracking-widest text-[#ECE8E1]/50">
              Total Kills
            </div>
            <div className="font-mono-num text-lg font-bold text-[#ECE8E1]">
              {stats.totalKills}
            </div>
          </div>
          <div className="h-7 w-px bg-white/10" />
          <div>
            <div className="text-[10px] uppercase tracking-widest text-[#ECE8E1]/50">
              Headshots
            </div>
            <div className="font-mono-num text-lg font-bold text-[#F5B041]">
              {stats.totalHeadshots}
            </div>
          </div>
        </div>
      </div>

      {/* Middle-Left: Compact Agent & Mode Selector */}
      <div className="my-auto max-w-xl space-y-5">
        {/* Mode Tabs */}
        <div>
          <div className="mb-2 font-display text-xs font-bold tracking-widest uppercase text-[#ECE8E1]/55">
            Select Operation Mode
          </div>
          <div className="grid grid-cols-3 gap-2">
            {MODES.map((m) => {
              const active = selectedMode === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => onSelectMode(m.id)}
                  className={`border px-3 py-2.5 text-left transition-colors tactical-clip-sm ${
                    active
                      ? 'border-[#FF4655] bg-[#FF4655]/20 text-[#ECE8E1]'
                      : 'border-white/12 bg-[#0F1923]/82 text-[#ECE8E1]/75 hover:border-white/35'
                  }`}
                >
                  <div className="font-display text-base font-bold uppercase tracking-wide">
                    {m.label}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#ECE8E1]/55">{m.detail}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Agent Selector */}
        <div>
          <div className="mb-2 font-display text-xs font-bold tracking-widest uppercase text-[#ECE8E1]/55">
            Select Agent
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(AGENTS) as AgentId[]).map((id) => {
              const a = AGENTS[id];
              const active = selectedAgent === id;
              return (
                <button
                  key={id}
                  onClick={() => onSelectAgent(id)}
                  className={`border px-3.5 py-3 text-left transition-colors tactical-clip-sm ${
                    active
                      ? 'border-[#ECE8E1] bg-[#192736]/95'
                      : 'border-white/12 bg-[#0F1923]/80 hover:border-white/35'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-xl font-extrabold tracking-wider uppercase text-[#ECE8E1]">
                      {a.name}
                    </span>
                    <span
                      className="h-2.5 w-2.5"
                      style={{ backgroundColor: a.color }}
                    />
                  </div>
                  <div className="text-[11px] font-medium text-[#ECE8E1]/60">{a.role}</div>
                </button>
              );
            })}
          </div>

          {/* Active Agent Kit Summary */}
          <div className="mt-2.5 border border-white/12 bg-[#0F1923]/88 p-3.5 tactical-clip-sm">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold uppercase tracking-wider text-[#ECE8E1]">
                {agent.name} Tactical Kit
              </span>
              <span className="text-xs text-[#ECE8E1]/60">{agent.tagline}</span>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {agent.abilities.map((ab) => (
                <div key={ab.slot} className="bg-white/5 px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono-num text-[10px] font-bold text-[#38E4AE]">
                      {ab.slot}
                    </span>
                    <span className="font-display text-xs font-bold uppercase tracking-wide">
                      {ab.name}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Primary CTA */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            onClick={onStart}
            className="bg-[#FF4655] px-10 py-3.5 font-display text-xl font-extrabold tracking-widest uppercase text-[#ECE8E1] shadow-lg transition-transform hover:scale-[1.02] hover:bg-[#ff5a68] active:scale-[0.99] tactical-clip"
          >
            Deploy to Match
          </button>
          <button
            onClick={onOpenMultiplayer}
            className="border border-[#38E4AE]/70 bg-[#0F1923]/90 px-7 py-3.5 font-display text-lg font-extrabold tracking-wider uppercase text-[#38E4AE] transition-colors hover:bg-[#38E4AE]/15 tactical-clip-sm"
          >
            멀티플레이 (P2P)
          </button>
        </div>
      </div>

      {/* Bottom Row: Single Flat Control-Hint Line */}
      <div className="text-xs font-medium tracking-wide text-[#ECE8E1]/65">
        WASD Move · Shift Walk · Ctrl Crouch · Left Click Fire · Right Click Scope/Burst · R
        Reload · B Buy · C/Q/E/X Abilities · E Spike · Enter Start
      </div>
    </div>
  );
};
