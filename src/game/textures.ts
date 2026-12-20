import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTextureSet {
  floorTex: THREE.CanvasTexture;
  wallTex: THREE.CanvasTexture;
  crateTex: THREE.CanvasTexture;
  radianiteTex: THREE.CanvasTexture;
  siteRingTexA: THREE.CanvasTexture;
  siteRingTexB: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Tactical sandstone/concrete courtyard tile floor
  const [fCanvas, fCtx] = createCanvas(512, 512);
  fCtx.fillStyle = '#c8bca6';
  fCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 3200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 175 + Math.floor(Math.random() * 35);
    fCtx.fillStyle = `rgba(${v}, ${v - 10}, ${v - 24}, 0.28)`;
    fCtx.fillRect(x, y, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
  fCtx.strokeStyle = 'rgba(72, 66, 58, 0.35)';
  fCtx.lineWidth = 3;
  for (let g = 0; g <= 512; g += 128) {
    fCtx.beginPath();
    fCtx.moveTo(g, 0);
    fCtx.lineTo(g, 512);
    fCtx.stroke();
    fCtx.beginPath();
    fCtx.moveTo(0, g);
    fCtx.lineTo(512, g);
    fCtx.stroke();
  }
  // Subtle chamfer corner ticks
  fCtx.fillStyle = 'rgba(60, 56, 50, 0.22)';
  for (let x = 0; x < 512; x += 128) {
    for (let y = 0; y < 512; y += 128) {
      fCtx.fillRect(x + 6, y + 6, 8, 2);
      fCtx.fillRect(x + 6, y + 6, 2, 8);
    }
  }
  const floorTex = finalizeTexture(fCanvas, maxAnisotropy, 16, 19);

  // 2. Mediterranean/Brutalist weathered plaster + trim wall
  const [wCanvas, wCtx] = createCanvas(512, 512);
  const wGrad = wCtx.createLinearGradient(0, 0, 0, 512);
  wGrad.addColorStop(0, '#dfd8cc');
  wGrad.addColorStop(0.72, '#cfc6b8');
  wGrad.addColorStop(0.74, '#7d7870');
  wGrad.addColorStop(1, '#585550');
  wCtx.fillStyle = wGrad;
  wCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    wCtx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(40,35,30,0.07)';
    wCtx.fillRect(x, y, 3, 2);
  }
  // Architectural panel seams
  wCtx.strokeStyle = 'rgba(45, 45, 48, 0.28)';
  wCtx.lineWidth = 2;
  wCtx.strokeRect(8, 8, 496, 360);
  wCtx.fillStyle = '#ff4655';
  wCtx.fillRect(0, 372, 512, 6);
  const wallTex = finalizeTexture(wCanvas, maxAnisotropy, 2, 1);

  // 3. Tactical Steel / Wood Cargo Crate
  const [cCanvas, cCtx] = createCanvas(256, 256);
  cCtx.fillStyle = '#47525e';
  cCtx.fillRect(0, 0, 256, 256);
  cCtx.strokeStyle = '#242c35';
  cCtx.lineWidth = 14;
  cCtx.strokeRect(7, 7, 242, 242);
  cCtx.strokeStyle = '#333c47';
  cCtx.lineWidth = 10;
  cCtx.beginPath();
  cCtx.moveTo(14, 14);
  cCtx.lineTo(242, 242);
  cCtx.moveTo(242, 14);
  cCtx.lineTo(14, 242);
  cCtx.stroke();
  cCtx.fillStyle = '#606d7a';
  cCtx.fillRect(36, 36, 184, 184);
  cCtx.fillStyle = '#e5a93b';
  cCtx.fillRect(46, 200, 56, 8);
  const crateTex = finalizeTexture(cCanvas, maxAnisotropy, 1, 1);

  // 4. Radianite Energy Crate (Kingdom Teal & Dark Metal)
  const [rCanvas, rCtx] = createCanvas(256, 256);
  rCtx.fillStyle = '#17232c';
  rCtx.fillRect(0, 0, 256, 256);
  rCtx.strokeStyle = '#2c3d4b';
  rCtx.lineWidth = 16;
  rCtx.strokeRect(8, 8, 240, 240);
  // Glowing teal core channels
  rCtx.fillStyle = '#22c997';
  rCtx.fillRect(48, 48, 160, 160);
  rCtx.fillStyle = '#0e1922';
  rCtx.fillRect(64, 64, 128, 128);
  rCtx.fillStyle = '#38e4ae';
  rCtx.fillRect(108, 64, 40, 128);
  rCtx.fillRect(64, 108, 128, 40);
  // Rivets
  rCtx.fillStyle = '#90a4ae';
  const corners = [22, 234];
  for (const cx of corners) {
    for (const cy of corners) {
      rCtx.beginPath();
      rCtx.arc(cx, cy, 4, 0, Math.PI * 2);
      rCtx.fill();
    }
  }
  const radianiteTex = finalizeTexture(rCanvas, maxAnisotropy, 1, 1);

  // 5. Site A & B Ground Markings
  const makeSiteMarker = (letter: string, accent: string) => {
    const [sCanvas, sCtx] = createCanvas(512, 512);
    sCtx.clearRect(0, 0, 512, 512);
    sCtx.strokeStyle = accent;
    sCtx.lineWidth = 10;
    sCtx.setLineDash([28, 14]);
    sCtx.beginPath();
    sCtx.arc(256, 256, 236, 0, Math.PI * 2);
    sCtx.stroke();

    sCtx.setLineDash([]);
    sCtx.lineWidth = 3;
    sCtx.strokeStyle = 'rgba(255,255,255,0.45)';
    sCtx.beginPath();
    sCtx.arc(256, 256, 212, 0, Math.PI * 2);
    sCtx.stroke();

    sCtx.fillStyle = 'rgba(15, 25, 35, 0.35)';
    sCtx.beginPath();
    sCtx.arc(256, 256, 90, 0, Math.PI * 2);
    sCtx.fill();

    sCtx.fillStyle = accent;
    sCtx.font = 'bold 130px "Barlow Condensed", sans-serif';
    sCtx.textAlign = 'center';
    sCtx.textBaseline = 'middle';
    sCtx.fillText(letter, 256, 260);

    const tex = new THREE.CanvasTexture(sCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
    return tex;
  };

  const siteRingTexA = makeSiteMarker('A', '#ff4655');
  const siteRingTexB = makeSiteMarker('B', '#ff4655');

  return {
    floorTex,
    wallTex,
    crateTex,
    radianiteTex,
    siteRingTexA,
    siteRingTexB,
    dispose: () => {
      floorTex.dispose();
      wallTex.dispose();
      crateTex.dispose();
      radianiteTex.dispose();
      siteRingTexA.dispose();
      siteRingTexB.dispose();
    },
  };
}
