import React, { useState } from 'react';
import { AGENTS, WEAPONS } from '../game/data';
import { HudSnapshot, WeaponId } from '../game/types';

interface BuyMenuProps {
  hud: HudSnapshot;
  onBuyWeapon: (id: WeaponId) => void;
  onBuyShield: (kind: 'light' | 'heavy') => void;
  onBuyAbility: (slot: 'C' | 'Q' | 'E') => void;
  onClose: () => void;
  onSkipBuy: () => void;
}

const SIDEARMS: WeaponId[] = ['classic', 'shorty', 'frenzy', 'ghost', 'bandit', 'sheriff'];
const SMGS: WeaponId[] = ['stinger', 'spectre'];
const SHOTGUNS: WeaponId[] = ['bucky', 'judge'];
const RIFLES: WeaponId[] = ['bulldog', 'guardian', 'phantom', 'vandal', 'warden'];
const SNIPERS: WeaponId[] = ['marshal', 'outlaw', 'operator'];
const HEAVIES: WeaponId[] = ['ares', 'odin'];

const PEN_LABEL: Record<string, { text: string; color: string }> = {
  high: { text: '관통 높음', color: 'text-[#FF4655]' },
  medium: { text: '관통 중간', color: 'text-[#F5B041]' },
  low: { text: '관통 낮음', color: 'text-[#ECE8E1]/45' },
};

export const BuyMenu: React.FC<BuyMenuProps> = ({
  hud,
  onBuyWeapon,
  onBuyShield,
  onBuyAbility,
  onClose,
  onSkipBuy,
}) => {
  const agent = AGENTS[hud.agentId];
  const [inspectedId, setInspectedId] = useState<WeaponId>(hud.currentWeaponId);
  const inspected = WEAPONS[inspectedId] || WEAPONS.classic;

  const renderWeaponCard = (id: WeaponId) => {
    const w = WEAPONS[id];
    const owned = hud.primaryWeapon === id || hud.secondaryWeapon === id;
    const canAfford = hud.credits >= w.cost;

    return (
      <button
        key={id}
        onClick={() => onBuyWeapon(id)}
        onMouseEnter={() => setInspectedId(id)}
        disabled={owned || !canAfford}
        className={`group flex w-full flex-col justify-between border px-2.5 py-1.5 text-left transition-colors tactical-clip-sm ${
          owned
            ? 'border-[#38E4AE] bg-[#38E4AE]/15 text-[#ECE8E1]'
            : canAfford
              ? 'border-white/15 bg-[#1B2733] text-[#ECE8E1] hover:border-[#FF4655] hover:bg-[#233242]'
              : 'border-white/5 bg-[#121A24] text-white/35 cursor-not-allowed'
        }`}
      >
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1.5 truncate">
            <span className="font-display text-sm font-bold tracking-wide uppercase">
              {w.nameKo}
            </span>
            <span className="text-[10px] text-[#ECE8E1]/50 uppercase">{w.name}</span>
          </div>
          <span
            className={`shrink-0 font-mono-num text-[11px] font-bold ${
              owned ? 'text-[#38E4AE]' : canAfford ? 'text-[#F5B041]' : 'text-white/30'
            }`}
          >
            {owned ? '보유중' : w.cost === 0 ? '무료' : `¤ ${w.cost}`}
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-between text-[10px] text-[#ECE8E1]/55 font-mono-num">
          <span>
            HEAD {w.pellets ? `${w.damageHead}×${w.pellets}` : w.damageHead} · BODY{' '}
            {w.pellets ? `${w.damageBody}×${w.pellets}` : w.damageBody}
          </span>
          <span className={PEN_LABEL[w.penetration].color}>{PEN_LABEL[w.penetration].text}</span>
        </div>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0F1923]/90 p-4">
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-y-auto border border-white/15 bg-[#111C27] p-5 shadow-2xl tactical-clip">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-3">
          <div>
            <h2 className="font-display text-2xl font-extrabold tracking-wider uppercase text-[#ECE8E1]">
              전술 무기고 · Tactical Armory
            </h2>
            <p className="text-xs text-[#ECE8E1]/60">
              {hud.mode === 'skirmish'
                ? '스커미시 연습장 — 전체 20종 무기 자유 장착'
                : `구매 단계 · ${Math.ceil(hud.phaseTimer)}초 남음`}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-widest text-[#ECE8E1]/55">
                보유 크레드
              </div>
              <div className="font-mono-num text-2xl font-bold text-[#F5B041]">
                ¤ {hud.credits.toLocaleString()}
              </div>
            </div>
            {hud.phase === 'buy' && (
              <button
                onClick={onSkipBuy}
                className="bg-[#38E4AE] px-4 py-2 font-display text-sm font-bold tracking-wider uppercase text-[#0F1923] hover:bg-[#52efc0] transition-colors tactical-clip-sm"
              >
                전투 준비 (F)
              </button>
            )}
            <button
              onClick={onClose}
              className="border border-white/20 bg-white/5 px-4 py-2 font-display text-sm font-bold tracking-wider uppercase text-[#ECE8E1] hover:bg-white/15 transition-colors tactical-clip-sm"
            >
              닫기 (B)
            </button>
          </div>
        </div>

        {/* 5-Column Full 20-Weapon Grid */}
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-5">
          {/* Column 1: Sidearms (6) */}
          <div className="space-y-1.5">
            <div className="font-display text-[11px] font-bold tracking-widest uppercase text-[#ECE8E1]/55">
              보조무기 · Sidearms
            </div>
            {SIDEARMS.map(renderWeaponCard)}
          </div>

          {/* Column 2: SMGs (2) & Shotguns (2) */}
          <div className="space-y-1.5">
            <div className="font-display text-[11px] font-bold tracking-widest uppercase text-[#ECE8E1]/55">
              기관단총 · SMGs
            </div>
            {SMGS.map(renderWeaponCard)}

            <div className="pt-2 font-display text-[11px] font-bold tracking-widest uppercase text-[#ECE8E1]/55">
              산탄총 · Shotguns
            </div>
            {SHOTGUNS.map(renderWeaponCard)}
          </div>

          {/* Column 3: Rifles (5) */}
          <div className="space-y-1.5">
            <div className="font-display text-[11px] font-bold tracking-widest uppercase text-[#ECE8E1]/55">
              소총 · Rifles
            </div>
            {RIFLES.map(renderWeaponCard)}
          </div>

          {/* Column 4: Snipers (3) & Heavy (2) */}
          <div className="space-y-1.5">
            <div className="font-display text-[11px] font-bold tracking-widest uppercase text-[#ECE8E1]/55">
              저격총 · Snipers
            </div>
            {SNIPERS.map(renderWeaponCard)}

            <div className="pt-2 font-display text-[11px] font-bold tracking-widest uppercase text-[#ECE8E1]/55">
              중화기 · Heavy
            </div>
            {HEAVIES.map(renderWeaponCard)}
          </div>

          {/* Column 5: Shields + Hovered Weapon Tactical Brief */}
          <div className="flex flex-col justify-between space-y-2">
            <div className="space-y-1.5">
              <div className="font-display text-[11px] font-bold tracking-widest uppercase text-[#ECE8E1]/55">
                보호막 · Shields
              </div>
              <button
                onClick={() => onBuyShield('light')}
                disabled={hud.shield >= 25 || hud.credits < 400}
                className={`flex w-full flex-col justify-between border p-2.5 text-left transition-colors tactical-clip-sm ${
                  hud.shield >= 25
                    ? 'border-[#38E4AE] bg-[#38E4AE]/15 text-[#ECE8E1]'
                    : hud.credits >= 400
                      ? 'border-white/15 bg-[#1B2733] text-[#ECE8E1] hover:border-[#FF4655]'
                      : 'border-white/5 bg-[#121A24] text-white/35 cursor-not-allowed'
                }`}
              >
                <div className="flex items-baseline justify-between">
                  <span className="font-display text-sm font-bold uppercase">경량 보호막</span>
                  <span className="font-mono-num text-xs font-bold text-[#F5B041]">
                    {hud.shield >= 25 ? '장착됨' : '¤ 400'}
                  </span>
                </div>
                <span className="mt-0.5 text-[11px] text-[#ECE8E1]/60">+25 방어력 흡수</span>
              </button>

              <button
                onClick={() => onBuyShield('heavy')}
                disabled={hud.shield >= 50 || hud.credits < 1000}
                className={`flex w-full flex-col justify-between border p-2.5 text-left transition-colors tactical-clip-sm ${
                  hud.shield >= 50
                    ? 'border-[#38E4AE] bg-[#38E4AE]/15 text-[#ECE8E1]'
                    : hud.credits >= 1000
                      ? 'border-white/15 bg-[#1B2733] text-[#ECE8E1] hover:border-[#FF4655]'
                      : 'border-white/5 bg-[#121A24] text-white/35 cursor-not-allowed'
                }`}
              >
                <div className="flex items-baseline justify-between">
                  <span className="font-display text-sm font-bold uppercase">중형 보호막</span>
                  <span className="font-mono-num text-xs font-bold text-[#F5B041]">
                    {hud.shield >= 50 ? '장착됨' : '¤ 1000'}
                  </span>
                </div>
                <span className="mt-0.5 text-[11px] text-[#ECE8E1]/60">+50 방어력 흡수</span>
              </button>
            </div>

            {/* Weapon Tactical Spec Preview */}
            <div className="border border-white/10 bg-[#0D151E] p-3 tactical-clip-sm">
              <div className="flex items-baseline justify-between">
                <span className="font-display text-base font-bold text-[#ECE8E1]">
                  {inspected.nameKo} ({inspected.name})
                </span>
                <span className={`text-[10px] font-bold ${PEN_LABEL[inspected.penetration].color}`}>
                  {PEN_LABEL[inspected.penetration].text}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#ECE8E1]/75">
                {inspected.tipKo}
              </p>
              <div className="mt-2 grid grid-cols-3 gap-1 border-t border-white/10 pt-2 text-[10px] font-mono-num text-[#ECE8E1]/65">
                <span>탄창 {inspected.magSize}</span>
                <span>연사 {inspected.fireRate}/s</span>
                <span>다리 {inspected.damageLeg}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom: Agent Abilities Purchase Row */}
        <div className="mt-4 border-t border-white/10 pt-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-display text-xs font-bold tracking-widest uppercase text-[#ECE8E1]/55">
              {agent.name} 스킬 · Abilities
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {agent.abilities
              .filter((a) => !a.isUlt)
              .map((ab) => {
                const slot = ab.slot as 'C' | 'Q' | 'E';
                const charges = hud.abilityCharges[slot];
                const maxed = charges >= ab.maxCharges;
                const canAfford = hud.credits >= ab.cost;

                return (
                  <button
                    key={ab.slot}
                    onClick={() => onBuyAbility(slot)}
                    disabled={maxed || !canAfford}
                    className={`flex items-center justify-between border px-3 py-2 text-left transition-colors tactical-clip-sm ${
                      maxed
                        ? 'border-[#38E4AE]/70 bg-[#38E4AE]/10'
                        : canAfford
                          ? 'border-white/15 bg-[#1B2733] hover:border-[#FF4655]'
                          : 'border-white/5 bg-[#121A24] opacity-45 cursor-not-allowed'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="bg-white/10 px-1.5 py-0.5 font-mono-num text-[11px] font-bold">
                          {ab.slot}
                        </span>
                        <span className="font-display text-sm font-bold uppercase tracking-wide">
                          {ab.name}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#ECE8E1]/60 line-clamp-1">
                        {ab.description}
                      </div>
                    </div>
                    <div className="ml-3 shrink-0 text-right">
                      <div className="font-mono-num text-xs font-bold text-[#F5B041]">
                        {maxed ? '최대' : ab.cost === 0 ? '무료' : `¤ ${ab.cost}`}
                      </div>
                      <div className="mt-1 flex justify-end gap-1">
                        {Array.from({ length: ab.maxCharges }).map((_, idx) => (
                          <span
                            key={idx}
                            className={`h-1.5 w-3 ${
                              idx < charges ? 'bg-[#38E4AE]' : 'bg-white/20'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </button>
                );
              })}
          </div>
        </div>
      </div>
    </div>
  );
};
