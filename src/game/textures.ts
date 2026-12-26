import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughnessMap: THREE.CanvasTexture;
  kerbMap: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  gravelMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  brakeRotorMap: THREE.CanvasTexture;
  startFinishMap: THREE.CanvasTexture;
  gantryBannerMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  barrierMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  tex: THREE.CanvasTexture,
  maxAnisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
  wrap = true,
): THREE.CanvasTexture {
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = maxAnisotropy;
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  // 1. High-detail Asphalt Surface (aggregate grain + racing line + crisp white edge lines + dashed center)
  const [asphaltCanvas, actx] = makeCanvas(512, 512);
  actx.fillStyle = '#24272d';
  actx.fillRect(0, 0, 512, 512);

  // Darkened rubbered racing groove down the center-left/right
  const grooveGrad = actx.createLinearGradient(0, 0, 512, 0);
  grooveGrad.addColorStop(0.0, 'rgba(18, 20, 24, 0.25)');
  grooveGrad.addColorStop(0.18, 'rgba(30, 33, 39, 0.0)');
  grooveGrad.addColorStop(0.5, 'rgba(16, 17, 21, 0.35)');
  grooveGrad.addColorStop(0.82, 'rgba(30, 33, 39, 0.0)');
  grooveGrad.addColorStop(1.0, 'rgba(18, 20, 24, 0.25)');
  actx.fillStyle = grooveGrad;
  actx.fillRect(0, 0, 512, 512);

  // Asphalt mineral aggregate speckles
  const imgData = actx.getImageData(0, 0, 512, 512);
  const d = imgData.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < d.length; i += 4) {
    const grain = (rand() - 0.5) * 24;
    d[i] = Math.max(0, Math.min(255, d[i] + grain));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + grain));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + grain));
  }
  actx.putImageData(imgData, 0, 0);

  // Subtle longitudinal tire wear streaks
  actx.fillStyle = 'rgba(12, 13, 16, 0.16)';
  for (let s = 0; s < 18; s++) {
    const sx = 90 + rand() * 332;
    const sw = 2 + rand() * 6;
    actx.fillRect(sx, 0, sw, 512);
  }

  // Crisp FIA track boundary white lines
  actx.fillStyle = '#e7eaef';
  actx.fillRect(14, 0, 12, 512);
  actx.fillRect(486, 0, 12, 512);

  // Subtle dashed center reference ticks
  actx.fillStyle = 'rgba(230, 234, 240, 0.28)';
  for (let y = 0; y < 512; y += 128) {
    actx.fillRect(253, y + 20, 6, 56);
  }

  const asphaltMap = configureTexture(new THREE.CanvasTexture(asphaltCanvas), maxAnisotropy, true, 1, 1, true);

  // Asphalt Roughness Map (linear)
  const [roughCanvas, rctx] = makeCanvas(256, 256);
  rctx.fillStyle = '#b4b4b4';
  rctx.fillRect(0, 0, 256, 256);
  // Smoother rubbered racing line
  const rGrad = rctx.createLinearGradient(0, 0, 256, 0);
  rGrad.addColorStop(0.0, '#c8c8c8');
  rGrad.addColorStop(0.3, '#9a9a9a');
  rGrad.addColorStop(0.5, '#828282');
  rGrad.addColorStop(0.7, '#9a9a9a');
  rGrad.addColorStop(1.0, '#c8c8c8');
  rctx.fillStyle = rGrad;
  rctx.fillRect(0, 0, 256, 256);
  const rData = rctx.getImageData(0, 0, 256, 256);
  for (let i = 0; i < rData.data.length; i += 4) {
    const n = (rand() - 0.5) * 32;
    const v = Math.max(40, Math.min(245, rData.data[i] + n));
    rData.data[i] = v;
    rData.data[i + 1] = v;
    rData.data[i + 2] = v;
  }
  rctx.putImageData(rData, 0, 0);
  const asphaltRoughnessMap = configureTexture(new THREE.CanvasTexture(roughCanvas), maxAnisotropy, false, 1, 1, true);

  // 2. FIA Red & White Rumble Kerb Texture
  const [kerbCanvas, kctx] = makeCanvas(256, 256);
  for (let i = 0; i < 4; i++) {
    kctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#f1f5f9';
    kctx.fillRect(0, i * 64, 256, 64);
    // Scuff marks & concrete bevel shadow
    kctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
    kctx.fillRect(0, i * 64, 256, 4);
    kctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    kctx.fillRect(0, i * 64 + 4, 256, 4);
  }
  // Subtle rubber scuffs on kerb
  kctx.fillStyle = 'rgba(20, 20, 24, 0.22)';
  kctx.fillRect(18, 0, 26, 256);
  kctx.fillRect(190, 0, 14, 256);
  const kerbMap = configureTexture(new THREE.CanvasTexture(kerbCanvas), maxAnisotropy, true, 1, 1, true);

  // 3. Natural Alpine Grass Terrain Texture
  const [grassCanvas, gctx] = makeCanvas(512, 512);
  gctx.fillStyle = '#335229';
  gctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 3800; i++) {
    const gx = rand() * 512;
    const gy = rand() * 512;
    const tone = rand();
    gctx.fillStyle = tone > 0.65 ? '#3f6331' : tone > 0.3 ? '#2b4722' : '#4a6e36';
    gctx.fillRect(gx, gy, 2 + rand() * 4, 3 + rand() * 6);
  }
  const grassMap = configureTexture(new THREE.CanvasTexture(grassCanvas), maxAnisotropy, true, 48, 48, true);

  // 4. Gravel Runoff Trap Texture
  const [gravelCanvas, grctx] = makeCanvas(256, 256);
  grctx.fillStyle = '#8b8378';
  grctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const px = rand() * 256;
    const py = rand() * 256;
    const shade = Math.floor(110 + rand() * 75);
    grctx.fillStyle = `rgb(${shade + 8}, ${shade + 2}, ${shade - 8})`;
    grctx.fillRect(px, py, 2 + rand() * 3, 2 + rand() * 3);
  }
  const gravelMap = configureTexture(new THREE.CanvasTexture(gravelCanvas), maxAnisotropy, true, 1, 1, true);

  // 5. Carbon Fiber Twill Weave
  const [carbonCanvas, cctx] = makeCanvas(64, 64);
  cctx.fillStyle = '#15171b';
  cctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const diag = ((x + y) / 8) % 2 === 0;
      cctx.fillStyle = diag ? '#252930' : '#101215';
      cctx.fillRect(x, y, 7, 7);
    }
  }
  const carbonMap = configureTexture(new THREE.CanvasTexture(carbonCanvas), maxAnisotropy, true, 6, 6, true);

  // 6. Cross-Drilled Brake Rotor Texture
  const [rotorCanvas, roctx] = makeCanvas(256, 256);
  roctx.fillStyle = '#8d939e';
  roctx.fillRect(0, 0, 256, 256);
  // Concentric brushed grooves
  for (let r = 46; r < 120; r += 3) {
    roctx.strokeStyle = r % 6 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(20,22,26,0.18)';
    roctx.lineWidth = 1.5;
    roctx.beginPath();
    roctx.arc(128, 128, r, 0, Math.PI * 2);
    roctx.stroke();
  }
  // Cross-drilled cooling holes
  roctx.fillStyle = '#1b1d22';
  for (let a = 0; a < 12; a++) {
    const baseAngle = (a / 12) * Math.PI * 2;
    for (let j = 0; j < 3; j++) {
      const rad = 64 + j * 18;
      const ang = baseAngle + j * 0.09;
      roctx.beginPath();
      roctx.arc(128 + Math.cos(ang) * rad, 128 + Math.sin(ang) * rad, 3.2, 0, Math.PI * 2);
      roctx.fill();
    }
  }
  const brakeRotorMap = configureTexture(new THREE.CanvasTexture(rotorCanvas), maxAnisotropy, true, 1, 1, false);

  // 7. Start / Finish Checkered Line Texture
  const [sfCanvas, sfctx] = makeCanvas(512, 128);
  const cols = 16;
  const rows = 4;
  const cw = 512 / cols;
  const ch = 128 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      sfctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#111318';
      sfctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  const startFinishMap = configureTexture(new THREE.CanvasTexture(sfCanvas), maxAnisotropy, true, 1, 1, false);

  // 8. Start Gantry Overhead Banner
  const [banCanvas, bctx] = makeCanvas(1024, 192);
  bctx.fillStyle = '#0f131a';
  bctx.fillRect(0, 0, 1024, 192);
  bctx.fillStyle = '#e11d48';
  bctx.fillRect(0, 0, 1024, 14);
  bctx.fillRect(0, 178, 1024, 14);
  // Diagonal speed stripes
  bctx.fillStyle = '#1e293b';
  for (let x = -40; x < 180; x += 28) {
    bctx.beginPath();
    bctx.moveTo(x, 14);
    bctx.lineTo(x + 16, 14);
    bctx.lineTo(x - 14, 178);
    bctx.lineTo(x - 30, 178);
    bctx.closePath();
    bctx.fill();
  }
  for (let x = 840; x < 1060; x += 28) {
    bctx.beginPath();
    bctx.moveTo(x, 14);
    bctx.lineTo(x + 16, 14);
    bctx.lineTo(x - 14, 178);
    bctx.lineTo(x - 30, 178);
    bctx.closePath();
    bctx.fill();
  }
  bctx.fillStyle = '#f8fafc';
  bctx.font = '900 74px Inter, sans-serif';
  bctx.textAlign = 'center';
  bctx.textBaseline = 'middle';
  bctx.fillText('APEX GRAND PRIX', 512, 98);
  const gantryBannerMap = configureTexture(new THREE.CanvasTexture(banCanvas), maxAnisotropy, true, 1, 1, false);

  // 9. Soft Radial Contact Shadow Map (placed directly under car)
  const [shadCanvas, shctx] = makeCanvas(256, 256);
  const sGrad = shctx.createRadialGradient(128, 128, 22, 128, 128, 124);
  sGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0.85)');
  sGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.55)');
  sGrad.addColorStop(0.85, 'rgba(0, 0, 0, 0.18)');
  sGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  shctx.fillStyle = sGrad;
  shctx.fillRect(0, 0, 256, 256);
  const contactShadowMap = configureTexture(new THREE.CanvasTexture(shadCanvas), maxAnisotropy, true, 1, 1, false);

  // 10. Guardrail / Tecpro Barrier Texture
  const [barCanvas, barctx] = makeCanvas(512, 128);
  barctx.fillStyle = '#cbd5e1';
  barctx.fillRect(0, 0, 512, 128);
  // Corrugated steel rail ridges
  barctx.fillStyle = '#94a3b8';
  barctx.fillRect(0, 32, 512, 14);
  barctx.fillRect(0, 82, 512, 14);
  barctx.fillStyle = '#e2e8f0';
  barctx.fillRect(0, 50, 512, 24);
  // Red/white safety chevron accents
  barctx.fillStyle = '#dc2626';
  barctx.fillRect(0, 0, 128, 18);
  barctx.fillRect(256, 0, 128, 18);
  const barrierMap = configureTexture(new THREE.CanvasTexture(barCanvas), maxAnisotropy, true, 1, 1, true);

  return {
    asphaltMap,
    asphaltRoughnessMap,
    kerbMap,
    grassMap,
    gravelMap,
    carbonMap,
    brakeRotorMap,
    startFinishMap,
    gantryBannerMap,
    contactShadowMap,
    barrierMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltRoughnessMap.dispose();
      kerbMap.dispose();
      grassMap.dispose();
      gravelMap.dispose();
      carbonMap.dispose();
      brakeRotorMap.dispose();
      startFinishMap.dispose();
      gantryBannerMap.dispose();
      contactShadowMap.dispose();
      barrierMap.dispose();
    },
  };
}
