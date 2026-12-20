import React from 'react';
import { HudSnapshot } from '../game/types';

interface PauseModalProps {
  hud: HudSnapshot;
  sensitivity: number;
  crosshairColor: string;
  muted: boolean;
  onSensitivityChange: (val: number) => void;
  onCrosshairColorChange: (color: string) => void;
  onToggleMute: () => void;
  onResume: () => void;
  onPlayAgain: () => void;
  onMainMenu: () => void;
}

const CROSSHAIR_COLORS = ['#38E4AE', '#ECE8E1', '#FF4655', '#F5B041'];

export const PauseModal: React.FC<PauseModalProps> = ({
  hud,
  sensitivity,
  crosshairColor,
  muted,
  onSensitivityChange,
  onCrosshairColorChange,
  onToggleMute,
  onResume,
  onPlayAgain,
  onMainMenu,
}) => {
  const isMatchEnd = hud.screen === 'matchEnd';
  const playerWon =
    hud.playerTeam === 'ally' ? hud.allyScore > hud.enemyScore : hud.enemyScore > hud.allyScore;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#0F1923]/88 p-6">
      <div className="w-full max-w-md border border-white/15 bg-[#121D28] p-6 shadow-2xl tactical-clip">
        <div className="border-b border-white/10 pb-4 text-center">
          {isMatchEnd ? (
            <>
              <div
                className={`font-display text-5xl font-extrabold tracking-widest uppercase ${
                  playerWon ? 'text-[#38E4AE]' : 'text-[#FF4655]'
                }`}
              >
                {playerWon ? 'Victory' : 'Defeat'}
              </div>
              <div className="mt-1 font-mono-num text-lg font-bold text-[#ECE8E1]">
                {hud.allyScore} — {hud.enemyScore}
              </div>
              <div className="mt-2 flex justify-center gap-6 text-xs text-[#ECE8E1]/65 font-mono-num">
                <span>KILLS {hud.playerKills}</span>
                <span>DEATHS {hud.playerDeaths}</span>
              </div>
            </>
          ) : (
            <>
              <div className="font-display text-3xl font-extrabold tracking-widest uppercase text-[#ECE8E1]">
                Match Paused
              </div>
              <div className="mt-1 text-xs text-[#ECE8E1]/55">
                Press Esc to return to combat
              </div>
            </>
          )}
        </div>

        {/* Settings */}
        {!isMatchEnd && (
          <div className="mt-5 space-y-4">
            <div>
              <div className="flex items-center justify-between text-xs font-medium text-[#ECE8E1]/75">
                <span>Mouse Sensitivity</span>
                <span className="font-mono-num text-[#38E4AE]">
                  {(sensitivity * 1000).toFixed(1)}
                </span>
              </div>
              <input
                type="range"
                min={0.0006}
                max={0.005}
                step={0.0001}
                value={sensitivity}
                onChange={(e) => onSensitivityChange(parseFloat(e.target.value))}
                className="mt-1.5 w-full accent-[#FF4655]"
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#ECE8E1]/75">Crosshair Color</span>
              <div className="flex items-center gap-2">
                {CROSSHAIR_COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => onCrosshairColorChange(c)}
                    className={`h-6 w-6 border ${
                      crosshairColor === c ? 'border-white scale-110' : 'border-white/20'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Crosshair color ${c}`}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#ECE8E1]/75">Sound Effects</span>
              <button
                onClick={onToggleMute}
                className="border border-white/20 bg-white/5 px-3 py-1 font-display text-xs font-bold uppercase tracking-wider text-[#ECE8E1] hover:bg-white/15"
              >
                {muted ? 'Muted' : 'Enabled'}
              </button>
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="mt-6 flex flex-col gap-2.5">
          {isMatchEnd ? (
            hud.mode !== 'multiplayer' && (
              <button
                onClick={onPlayAgain}
                className="w-full bg-[#FF4655] py-3 font-display text-lg font-extrabold tracking-widest uppercase text-[#ECE8E1] hover:bg-[#ff5a68] tactical-clip-sm"
              >
                Play Again
              </button>
            )
          ) : (
            <button
              onClick={onResume}
              className="w-full bg-[#38E4AE] py-3 font-display text-lg font-extrabold tracking-widest uppercase text-[#0F1923] hover:bg-[#52efc0] tactical-clip-sm"
            >
              Resume Match
            </button>
          )}
          <button
            onClick={onMainMenu}
            className="w-full border border-white/15 bg-white/5 py-2.5 font-display text-sm font-bold tracking-widest uppercase text-[#ECE8E1] hover:bg-white/15 tactical-clip-sm"
          >
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
};
