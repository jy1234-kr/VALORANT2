import React from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { AGENTS, WEAPONS } from '../game/data';
import { HudSnapshot } from '../game/types';
import { Minimap } from './Minimap';

interface TacticalHUDProps {
  hud: HudSnapshot;
  crosshairColor: string;
  muted: boolean;
  onToggleMute: () => void;
  onOpenBuy: () => void;
  onOpenPause: () => void;
  onLockPointer: () => void;
}

export const TacticalHUD: React.FC<TacticalHUDProps> = ({
  hud,
  crosshairColor,
  muted,
  onToggleMute,
  onOpenBuy,
  onOpenPause,
  onLockPointer,
}) => {
  const agent = AGENTS[hud.agentId];
  const weapon = WEAPONS[hud.currentWeaponId];
  const gapPx = 4 + hud.crosshairSpread * 22;

  const allies = hud.agentsStatus.filter((a) => a.team === 'ally');
  const enemies = hud.agentsStatus.filter((a) => a.team === 'enemy');

  return (
    <div className="pointer-events-none fixed inset-0 z-10 select-none overflow-hidden">
      {/* Flashbang Whiteout Overlay */}
      {hud.isFlashed > 0.02 && (
        <div
          className="fixed inset-0 bg-[#FFFBE6]"
          style={{ opacity: Math.min(0.95, hud.isFlashed) }}
        />
      )}

      {/* Damage Screen Vignette */}
      {hud.damageFlash > 0.02 && (
        <div
          className="fixed inset-0 border-[18px] border-[#FF4655]/70"
          style={{ opacity: hud.damageFlash }}
        />
      )}

      {/* Directional Hit Arc */}
      {hud.damageDirectionAngle !== null && (
        <div
          className="fixed left-1/2 top-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2"
          style={{ transform: `translate(-50%, -50%) rotate(${-hud.damageDirectionAngle}rad)` }}
        >
          <div className="mx-auto h-3 w-14 bg-[#FF4655] shadow-md" />
        </div>
      )}

      {/* Operator Sniper Scope Overlay */}
      {hud.isScoped && (
        <div className="fixed inset-0 flex items-center justify-center">
          <div className="relative h-full w-full border-[140px] border-[#070B10]/95">
            <div className="absolute left-0 right-0 top-1/2 h-px bg-[#FF4655]/60" />
            <div className="absolute bottom-0 top-0 left-1/2 w-px bg-[#FF4655]/60" />
            <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#FF4655]" />
          </div>
        </div>
      )}

      {/* Dynamic Tactical Crosshair */}
      {hud.alive && !hud.isScoped && !hud.buyMenuOpen && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          {/* Top */}
          <div
            className="absolute left-1/2 w-[2px] -translate-x-1/2"
            style={{
              height: '8px',
              bottom: `${gapPx}px`,
              backgroundColor: crosshairColor,
              boxShadow: '0 0 2px rgba(0,0,0,0.85)',
            }}
          />
          {/* Bottom */}
          <div
            className="absolute left-1/2 w-[2px] -translate-x-1/2"
            style={{
              height: '8px',
              top: `${gapPx}px`,
              backgroundColor: crosshairColor,
              boxShadow: '0 0 2px rgba(0,0,0,0.85)',
            }}
          />
          {/* Left */}
          <div
            className="absolute top-1/2 h-[2px] -translate-y-1/2"
            style={{
              width: '8px',
              right: `${gapPx}px`,
              backgroundColor: crosshairColor,
              boxShadow: '0 0 2px rgba(0,0,0,0.85)',
            }}
          />
          {/* Right */}
          <div
            className="absolute top-1/2 h-[2px] -translate-y-1/2"
            style={{
              width: '8px',
              left: `${gapPx}px`,
              backgroundColor: crosshairColor,
              boxShadow: '0 0 2px rgba(0,0,0,0.85)',
            }}
          />

          {/* Hitmarker X */}
          {hud.hitmarkerType !== 'none' && (
            <svg
              width="28"
              height="28"
              viewBox="0 0 28 28"
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
            >
              <g
                stroke={
                  hud.hitmarkerType === 'kill' || hud.hitmarkerType === 'head'
                    ? '#FF4655'
                    : '#FFFFFF'
                }
                strokeWidth={hud.hitmarkerType === 'head' ? '2.6' : '2'}
                strokeLinecap="square"
              >
                <line x1="5" y1="5" x2="10" y2="10" />
                <line x1="23" y1="5" x2="18" y2="10" />
                <line x1="5" y1="23" x2="10" y2="18" />
                <line x1="23" y1="23" x2="18" y2="18" />
              </g>
            </svg>
          )}
        </div>
      )}

      {/* TOP LEFT: Minimap & Quick Utility Buttons */}
      <div className="fixed left-4 top-4 flex flex-col gap-2">
        <Minimap hud={hud} />
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={onToggleMute}
            title="Toggle Audio"
            className="flex h-8 w-8 items-center justify-center border border-white/15 bg-[#0F1923]/85 text-[#ECE8E1] hover:border-[#38E4AE]"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          {(hud.phase === 'buy' || hud.mode === 'skirmish') && (
            <button
              onClick={onOpenBuy}
              className="border border-white/15 bg-[#0F1923]/85 px-2.5 py-1.5 font-display text-xs font-bold tracking-wider uppercase text-[#F5B041] hover:border-[#F5B041]"
            >
              Shop (B)
            </button>
          )}
          <button
            onClick={onOpenPause}
            className="border border-white/15 bg-[#0F1923]/85 px-2.5 py-1.5 font-display text-xs font-bold tracking-wider uppercase text-[#ECE8E1]/80 hover:border-white/40"
          >
            Menu (Esc)
          </button>
        </div>
        {hud.netSummary && (
          <div className="flex items-center gap-2.5 border border-white/12 bg-[#0F1923]/88 px-2.5 py-1 font-mono-num text-[10px] text-[#ECE8E1]/80">
            <span className="font-bold text-[#38E4AE]">{hud.netSummary.roomCode}</span>
            <span>P2P {hud.netSummary.p2pPeers}</span>
            {hud.netSummary.relayPeers > 0 && (
              <span className="text-[#F5B041]">RLY {hud.netSummary.relayPeers}</span>
            )}
            <span className={hud.netSummary.signalingOpen ? 'text-[#F5B041]' : 'text-[#38E4AE]'}>
              {hud.netSummary.signalingOpen ? 'WS ON' : 'WS OFF'}
            </span>
            <span className="text-[#ECE8E1]/50">DO {hud.netSummary.doRequestsSent}</span>
          </div>
        )}
      </div>

      {/* TOP CENTER: Match Scoreboard + Round Timer + Alive Agent Strips */}
      <div className="fixed left-1/2 top-3 flex -translate-x-1/2 items-center gap-2">
        {/* Ally Team Alive Pips */}
        <div className="hidden sm:flex items-center gap-1 bg-[#0F1923]/85 px-2 py-1.5 border border-white/10">
          {allies.map((a) => (
            <div
              key={a.id}
              className={`h-6 w-5 flex items-center justify-center text-[10px] font-bold border ${
                a.alive
                  ? a.isPlayer
                    ? 'border-[#ECE8E1] bg-[#38E4AE]/25 text-[#ECE8E1]'
                    : 'border-[#38E4AE]/60 bg-[#38E4AE]/15 text-[#38E4AE]'
                  : 'border-white/10 bg-black/40 text-white/25'
              }`}
            >
              {a.alive ? a.name[0] : '×'}
            </div>
          ))}
        </div>

        {/* Center Score & Clock */}
        <div className="flex items-center border border-white/15 bg-[#0F1923]/92 tactical-clip-sm">
          <div className="bg-[#38E4AE]/18 px-3.5 py-1.5 font-mono-num text-xl font-bold text-[#38E4AE]">
            {hud.allyScore}
          </div>
          <div className="flex min-w-[82px] flex-col items-center justify-center px-3 py-1">
            {hud.phase === 'planted' ? (
              <span className="font-mono-num text-sm font-bold text-[#FF4655]">
                SPIKE {Math.ceil(hud.phaseTimer)}s
              </span>
            ) : hud.mode === 'skirmish' ? (
              <span className="font-display text-xs font-bold tracking-widest uppercase text-[#38E4AE]">
                SKIRMISH
              </span>
            ) : (
              <span className="font-mono-num text-lg font-bold text-[#ECE8E1]">
                {Math.floor(hud.phaseTimer / 60)}:
                {String(Math.floor(hud.phaseTimer % 60)).padStart(2, '0')}
              </span>
            )}
            <span className="text-[9px] font-semibold tracking-widest uppercase text-[#ECE8E1]/55">
              {hud.mode === 'skirmish'
                ? `KILLS ${hud.playerKills}`
                : `RND ${hud.roundNumber}/${hud.maxRounds} · ${hud.phase.toUpperCase()}`}
            </span>
          </div>
          <div className="bg-[#FF4655]/18 px-3.5 py-1.5 font-mono-num text-xl font-bold text-[#FF4655]">
            {hud.enemyScore}
          </div>
        </div>

        {/* Enemy Team Alive Pips */}
        <div className="hidden sm:flex items-center gap-1 bg-[#0F1923]/85 px-2 py-1.5 border border-white/10">
          {enemies.map((e) => (
            <div
              key={e.id}
              className={`h-6 w-5 flex items-center justify-center text-[10px] font-bold border ${
                e.alive
                  ? 'border-[#FF4655]/60 bg-[#FF4655]/15 text-[#FF4655]'
                  : 'border-white/10 bg-black/40 text-white/25'
              }`}
            >
              {e.alive ? e.name[0] : '×'}
            </div>
          ))}
        </div>
      </div>

      {/* TOP RIGHT: Killfeed */}
      <div className="fixed right-4 top-4 flex flex-col items-end gap-1.5">
        {hud.killfeed.map((kf) => (
          <div
            key={kf.id}
            className="flex items-center gap-2 border border-white/10 bg-[#0F1923]/88 px-3 py-1 text-xs font-medium tactical-clip-sm"
          >
            <span className={kf.killerTeam === 'ally' ? 'text-[#38E4AE]' : 'text-[#FF4655]'}>
              {kf.killerName}
            </span>
            <span className="text-[10px] text-[#ECE8E1]/50">[{kf.weaponName}]</span>
            {kf.wallbang && (
              <span className="text-[10px] font-bold text-[#38E4AE]">WB</span>
            )}
            {kf.headshot && (
              <span className="text-[10px] font-bold text-[#F5B041]">HS</span>
            )}
            <span className={kf.victimTeam === 'ally' ? 'text-[#38E4AE]' : 'text-[#FF4655]'}>
              {kf.victimName}
            </span>
          </div>
        ))}
      </div>

      {/* Pointer Lock Helper Notice (if unlocked during play) */}
      {!hud.pointerLocked && !hud.buyMenuOpen && hud.screen === 'playing' && (
        <div className="pointer-events-auto fixed left-1/2 top-24 -translate-x-1/2">
          <button
            onClick={onLockPointer}
            className="border border-[#38E4AE]/50 bg-[#0F1923]/90 px-4 py-1.5 font-display text-xs font-bold tracking-wider uppercase text-[#38E4AE] shadow-lg"
          >
            Click Viewport to Lock Aim (or Drag to Look)
          </button>
        </div>
      )}

      {/* Buy Phase Hint */}
      {hud.phase === 'buy' && !hud.buyMenuOpen && (
        <div className="fixed left-1/2 top-20 -translate-x-1/2 border border-[#F5B041]/40 bg-[#0F1923]/88 px-5 py-1.5 text-center tactical-clip-sm">
          <span className="font-display text-sm font-bold tracking-wider uppercase text-[#F5B041]">
            Buy Phase · Press B for Armory · Press F to Start Round
          </span>
        </div>
      )}

      {/* Spike Plant / Defuse Prompt & Progress Bar */}
      {(hud.canPlant || hud.canDefuse || hud.plantProgress > 0 || hud.defuseProgress > 0) && (
        <div className="fixed left-1/2 bottom-36 -translate-x-1/2 flex flex-col items-center gap-1.5">
          <div className="bg-[#0F1923]/90 border border-white/15 px-4 py-1 font-display text-sm font-bold tracking-wider uppercase text-[#ECE8E1]">
            {hud.plantProgress > 0
              ? 'Planting Spike...'
              : hud.defuseProgress > 0
                ? 'Defusing Spike...'
                : hud.canPlant
                  ? 'Hold [E] or [4] to Plant Spike'
                  : 'Hold [E] to Defuse Spike'}
          </div>
          {(hud.plantProgress > 0 || hud.defuseProgress > 0) && (
            <div className="h-2 w-56 bg-black/60 border border-white/20">
              <div
                className={`h-full ${hud.plantProgress > 0 ? 'bg-[#FF4655]' : 'bg-[#38E4AE]'}`}
                style={{
                  width: `${Math.round((hud.plantProgress || hud.defuseProgress) * 100)}%`,
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* Center-Bottom Kill Banner */}
      {hud.killBannerText && (
        <div className="fixed left-1/2 bottom-32 -translate-x-1/2">
          <div className="border border-[#FF4655]/70 bg-[#0F1923]/92 px-6 py-1.5 font-display text-xl font-extrabold tracking-widest uppercase text-[#FF4655] tactical-clip-sm">
            {hud.killBannerText}
          </div>
        </div>
      )}

      {/* Round End Center Banner */}
      {hud.phase === 'roundEnd' && (
        <div className="fixed left-1/2 top-1/3 -translate-x-1/2 -translate-y-1/2 text-center">
          <div
            className={`border-y-2 px-14 py-5 bg-[#0F1923]/92 ${
              hud.roundWinner === hud.playerTeam ? 'border-[#38E4AE]' : 'border-[#FF4655]'
            }`}
          >
            <div
              className={`font-display text-5xl font-extrabold tracking-widest uppercase ${
                hud.roundWinner === hud.playerTeam ? 'text-[#38E4AE]' : 'text-[#FF4655]'
              }`}
            >
              {hud.roundWinner === hud.playerTeam ? 'Round Won' : 'Round Lost'}
            </div>
            <div className="mt-1 font-display text-sm font-semibold tracking-widest uppercase text-[#ECE8E1]/75">
              {hud.roundEndReason}
            </div>
          </div>
        </div>
      )}

      {/* BOTTOM LEFT: Shield + Health */}
      <div className="fixed bottom-4 left-4 flex items-end gap-3 border border-white/12 bg-[#0F1923]/88 px-4 py-2.5 tactical-clip-sm">
        <div className="flex flex-col items-center border-r border-white/10 pr-3">
          <span className="text-[10px] font-semibold tracking-widest uppercase text-[#ECE8E1]/55">
            Armor
          </span>
          <span className="font-mono-num text-2xl font-bold text-[#38E4AE]">{hud.shield}</span>
        </div>
        <div className="flex flex-col">
          <div className="flex items-baseline gap-2">
            <span className="font-mono-num text-4xl font-bold leading-none text-[#ECE8E1]">
              {hud.hp}
            </span>
            <span className="text-[10px] uppercase tracking-widest text-[#ECE8E1]/50">HP</span>
          </div>
          <div className="mt-1.5 h-1.5 w-36 bg-white/15">
            <div
              className={`h-full transition-all duration-100 ${
                hud.hp <= 30 ? 'bg-[#FF4655]' : 'bg-[#ECE8E1]'
              }`}
              style={{ width: `${Math.max(0, Math.min(100, hud.hp))}%` }}
            />
          </div>
        </div>
        {hud.phoenixUltActive && (
          <div className="ml-2 border-l border-white/10 pl-3 font-mono-num text-xs font-bold text-[#FF7A38]">
            RECALL {hud.phoenixUltTimer.toFixed(1)}s
          </div>
        )}
      </div>

      {/* BOTTOM CENTER: Agent Abilities (C, Q, E, X) */}
      <div className="fixed bottom-4 left-1/2 hidden -translate-x-1/2 items-center gap-2 md:flex">
        {agent.abilities.map((ab) => {
          const isUlt = ab.isUlt;
          const charges = isUlt ? 0 : hud.abilityCharges[ab.slot as 'C' | 'Q' | 'E'];
          const ultReady = isUlt && hud.ultPoints >= hud.ultRequired;

          return (
            <div
              key={ab.slot}
              className={`flex min-w-[74px] flex-col items-center border px-2.5 py-1.5 tactical-clip-sm ${
                ultReady
                  ? 'border-[#F5B041] bg-[#F5B041]/20'
                  : charges > 0
                    ? 'border-white/20 bg-[#0F1923]/88'
                    : 'border-white/8 bg-[#0F1923]/65 opacity-55'
              }`}
            >
              <div className="flex w-full items-center justify-between text-[10px] font-bold">
                <span className="bg-white/10 px-1 font-mono-num text-[#ECE8E1]">{ab.slot}</span>
                {isUlt ? (
                  <span className="font-mono-num text-[#F5B041]">
                    {hud.ultPoints}/{hud.ultRequired}
                  </span>
                ) : (
                  <div className="flex gap-0.5">
                    {Array.from({ length: ab.maxCharges }).map((_, i) => (
                      <span
                        key={i}
                        className={`h-1.5 w-2 ${i < charges ? 'bg-[#38E4AE]' : 'bg-white/20'}`}
                      />
                    ))}
                  </div>
                )}
              </div>
              <span className="mt-1 font-display text-xs font-bold tracking-wide uppercase text-[#ECE8E1]">
                {ab.name}
              </span>
            </div>
          );
        })}
      </div>

      {/* BOTTOM RIGHT: Weapon, Ammo, Credits */}
      <div className="fixed bottom-4 right-4 flex flex-col items-end gap-1 border border-white/12 bg-[#0F1923]/88 px-4 py-2.5 tactical-clip-sm">
        <div className="flex items-center gap-3">
          {hud.inStim && (
            <span className="font-display text-xs font-bold tracking-wider uppercase text-[#F5B041]">
              STIM +28%
            </span>
          )}
          {hud.spikeCarrierIsPlayer && hud.mode !== 'skirmish' && (
            <span className="font-display text-xs font-bold tracking-wider uppercase text-[#FF4655]">
              SPIKE CARRIER
            </span>
          )}
          {hud.isAdsZoomed && (
            <span className="font-display text-xs font-bold tracking-wider uppercase text-[#38E4AE]">
              {weapon.burstAlt ? `ADS ${weapon.burstAlt}점사` : 'ADS 정조준'}
            </span>
          )}
          <span className="font-display text-sm font-bold tracking-widest uppercase text-[#ECE8E1]/85">
            {weapon.nameKo} · {weapon.name}
          </span>
        </div>

        <div className="flex items-baseline gap-2">
          {hud.reloading ? (
            <span className="font-display text-2xl font-bold uppercase tracking-wider text-[#F5B041]">
              Reloading...
            </span>
          ) : weapon.category === 'melee' && weapon.id !== 'kunai' ? (
            <span className="font-mono-num text-2xl font-bold text-[#ECE8E1]">MELEE</span>
          ) : (
            <>
              <span
                className={`font-mono-num text-4xl font-bold leading-none ${
                  hud.ammoInMag <= 5 ? 'text-[#FF4655]' : 'text-[#ECE8E1]'
                }`}
              >
                {hud.ammoInMag}
              </span>
              {weapon.id !== 'kunai' && (
                <span className="font-mono-num text-base font-medium text-[#ECE8E1]/55">
                  / {hud.ammoReserve}
                </span>
              )}
            </>
          )}
        </div>

        <div className="mt-0.5 flex items-center gap-3 text-[11px] font-mono-num text-[#ECE8E1]/65">
          <span>[1] {hud.primaryWeapon ? WEAPONS[hud.primaryWeapon].name : '—'}</span>
          <span>[2] {WEAPONS[hud.secondaryWeapon].name}</span>
          <span className="text-[#F5B041] font-bold">¤ {hud.credits}</span>
        </div>
      </div>

      {/* TAB Scoreboard Overlay */}
      {hud.scoreBoardOpen && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-[#0F1923]/80 p-6">
          <div className="w-full max-w-2xl border border-white/15 bg-[#121D28] p-5 tactical-clip">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="font-display text-xl font-bold uppercase tracking-wider">
                Match Roster · Round {hud.roundNumber}
              </span>
              <span className="font-mono-num text-sm text-[#38E4AE]">
                K {hud.playerKills} / D {hud.playerDeaths}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-4">
              <div>
                <div className="mb-1.5 font-display text-xs font-bold uppercase tracking-widest text-[#38E4AE]">
                  Allies ({hud.allyScore})
                </div>
                {allies.map((a) => (
                  <div
                    key={a.id}
                    className="mb-1 flex items-center justify-between bg-white/5 px-3 py-1.5 text-xs"
                  >
                    <span className={a.isPlayer ? 'font-bold text-white' : 'text-white/80'}>
                      {a.name}
                    </span>
                    <span className="font-mono-num text-[#38E4AE]">
                      {a.alive ? `${a.hp} HP` : 'DOWN'}
                    </span>
                  </div>
                ))}
              </div>
              <div>
                <div className="mb-1.5 font-display text-xs font-bold uppercase tracking-widest text-[#FF4655]">
                  Enemies ({hud.enemyScore})
                </div>
                {enemies.map((e) => (
                  <div
                    key={e.id}
                    className="mb-1 flex items-center justify-between bg-white/5 px-3 py-1.5 text-xs"
                  >
                    <span className="text-white/80">{e.name}</span>
                    <span className="font-mono-num text-[#FF4655]">
                      {e.alive ? 'ACTIVE' : 'DOWN'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
