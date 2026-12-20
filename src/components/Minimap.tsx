import React, { useEffect, useRef } from 'react';
import { MAP_BOUNDS, MAP_WALLS, SITE_A, SITE_B } from '../game/data';
import { HudSnapshot } from '../game/types';

interface MinimapProps {
  hud: HudSnapshot;
}

export const Minimap: React.FC<MinimapProps> = ({ hud }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 164;
    ctx.clearRect(0, 0, size, size);

    // Dark tactical radar background
    ctx.fillStyle = 'rgba(15, 25, 35, 0.88)';
    ctx.fillRect(0, 0, size, size);

    const mapW = MAP_BOUNDS.maxX - MAP_BOUNDS.minX;
    const mapH = MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ;
    const scale = Math.min((size - 16) / mapW, (size - 16) / mapH);
    const offsetX = size / 2;
    const offsetY = size / 2;

    const toX = (wx: number) => offsetX + wx * scale;
    const toY = (wz: number) => offsetY + wz * scale;

    // Draw Site A & B zones
    for (const site of [SITE_A, SITE_B]) {
      ctx.fillStyle = 'rgba(255, 70, 85, 0.16)';
      ctx.strokeStyle = 'rgba(255, 70, 85, 0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(toX(site.x), toY(site.z), site.radius * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.font = 'bold 10px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(site.label, toX(site.x), toY(site.z));
    }

    // Draw Map Walls & Cover
    for (const box of MAP_WALLS) {
      ctx.fillStyle =
        box.kind === 'wall'
          ? 'rgba(236, 232, 225, 0.34)'
          : box.kind === 'radianite'
            ? 'rgba(56, 228, 174, 0.4)'
            : 'rgba(148, 163, 184, 0.36)';
      ctx.fillRect(
        toX(box.x - box.w / 2),
        toY(box.z - box.d / 2),
        Math.max(1.5, box.w * scale),
        Math.max(1.5, box.d * scale)
      );
    }

    // Draw Active Smokes
    for (const sm of hud.minimapSmokes) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.beginPath();
      ctx.arc(toX(sm.x), toY(sm.z), sm.radius * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw Dropped / Planted Spike
    if (hud.spikePos) {
      const sx = toX(hud.spikePos.x);
      const sy = toY(hud.spikePos.z);
      ctx.fillStyle = hud.spikeState === 'planted' ? '#FF4655' : '#F5B041';
      ctx.beginPath();
      ctx.moveTo(sx, sy - 5);
      ctx.lineTo(sx + 4, sy + 3);
      ctx.lineTo(sx - 4, sy + 3);
      ctx.closePath();
      ctx.fill();
    }

    // Draw Bots & Player
    for (const ent of hud.minimapEntities) {
      if (!ent.alive) continue;
      if (!ent.isPlayer && !ent.spotted) continue;

      const ex = toX(ent.x);
      const ey = toY(ent.z);

      if (ent.isPlayer) {
        // Player FOV cone
        const yaw = ent.yaw || 0;
        const lookAngle = -yaw - Math.PI / 2;
        ctx.fillStyle = 'rgba(236, 232, 225, 0.16)';
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.arc(ex, ey, 26, lookAngle - 0.55, lookAngle + 0.55);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#ECE8E1';
        ctx.beginPath();
        ctx.arc(ex, ey, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#38E4AE';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.fillStyle = ent.team === 'ally' ? '#38E4AE' : '#FF4655';
        ctx.beginPath();
        ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, [hud]);

  return (
    <div className="relative border border-white/15 bg-[#0F1923]/90 p-1 shadow-lg tactical-clip-sm">
      <canvas ref={canvasRef} width={164} height={164} className="block" />
      <div className="mt-0.5 flex items-center justify-between px-1 text-[10px] font-medium tracking-wider text-[#ECE8E1]/70">
        <span>SITE NEXUS</span>
        <span className="font-mono-num text-[#38E4AE]">
          {hud.playerRole === 'attacker' ? 'ATK' : 'DEF'}
        </span>
      </div>
    </div>
  );
};
