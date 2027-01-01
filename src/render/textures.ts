import * as THREE from 'three';
import type { DecalStyle, Maze, WeaponType } from '../sim/types';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

// Fast deterministic 2D hash & value noise / fBm for authentic procedural stone, clay & metal PBR maps
function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);

  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);

  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += valueNoise2D(x * freq, y * freq, seed + i * 97) * amp;
    norm += amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return val / norm;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function configureTex(tex: THREE.CanvasTexture, srgb: boolean, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Architectural honed slate-concrete PBR set for solid maze walls:
 * multi-octave stone grain, recessed precision panel seam, hex fasteners & top-edge micro-wear.
 */
export function createSolidWallPBR(): PBRTextureSet {
  const w = 512;
  const h = 256;
  const cMap = document.createElement('canvas');
  cMap.width = w;
  cMap.height = h;
  const gMap = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = w;
  cBump.height = h;
  const gBump = cBump.getContext('2d')!;

  const cRough = document.createElement('canvas');
  cRough.width = w;
  cRough.height = h;
  const gRough = cRough.getContext('2d')!;

  const mapImg = gMap.createImageData(w, h);
  const bumpImg = gBump.createImageData(w, h);
  const roughImg = gRough.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    // Vertical architectural shading gradient (lighter chamfered shoulder -> grounded deep slate base)
    const gradR = 96 * (1 - v) + 46 * v;
    const gradG = 109 * (1 - v) + 56 * v;
    const gradB = 126 * (1 - v) + 69 * v;

    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const nCoarse = fbm2D(x * 0.03, y * 0.03, 17, 4);
      const nFine = valueNoise2D(x * 0.24, y * 0.24, 91);
      const nMicro = hash2(x, y, 313);

      // Edge wear highlight near top chamfer
      const topWear = v < 0.08 ? (1 - v / 0.08) * (0.6 + nCoarse * 0.4) * 18 : 0;
      const grain = (nCoarse - 0.5) * 20 + (nFine - 0.5) * 10 + (nMicro - 0.5) * 6;

      mapImg.data[idx] = clampByte(gradR + grain + topWear);
      mapImg.data[idx + 1] = clampByte(gradG + grain + topWear);
      mapImg.data[idx + 2] = clampByte(gradB + grain + topWear);
      mapImg.data[idx + 3] = 255;

      const bVal = clampByte(132 + (nCoarse - 0.5) * 46 + (nFine - 0.5) * 26);
      bumpImg.data[idx] = bVal;
      bumpImg.data[idx + 1] = bVal;
      bumpImg.data[idx + 2] = bVal;
      bumpImg.data[idx + 3] = 255;

      const rVal = clampByte(118 + (nCoarse - 0.5) * 52 + v * 28 - topWear * 1.4);
      roughImg.data[idx] = rVal;
      roughImg.data[idx + 1] = rVal;
      roughImg.data[idx + 2] = rVal;
      roughImg.data[idx + 3] = 255;
    }
  }

  gMap.putImageData(mapImg, 0, 0);
  gBump.putImageData(bumpImg, 0, 0);
  gRough.putImageData(roughImg, 0, 0);

  // Recessed precision architectural panel + chamfered highlight + subtle center rib
  const drawPanel = (ctx: CanvasRenderingContext2D, stroke: string, lw: number, ox = 0, oy = 0) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.roundRect(24 + ox, 34 + oy, w - 48, h - 72, 14);
    ctx.stroke();
  };

  drawPanel(gMap, 'rgba(18, 24, 34, 0.45)', 5);
  drawPanel(gMap, 'rgba(218, 232, 248, 0.22)', 2.5, 2, 2);
  drawPanel(gBump, '#222222', 7);
  drawPanel(gBump, '#EAEAEA', 2, 3, 3);
  drawPanel(gRough, '#D8D8D8', 6);

  // Subtle vertical structural seam + 4 recessed corner rivets
  gMap.strokeStyle = 'rgba(18, 24, 34, 0.22)';
  gMap.lineWidth = 2;
  gMap.beginPath();
  gMap.moveTo(w * 0.5, 38);
  gMap.lineTo(w * 0.5, h - 42);
  gMap.stroke();

  gBump.strokeStyle = '#3A3A3A';
  gBump.lineWidth = 3;
  gBump.beginPath();
  gBump.moveTo(w * 0.5, 38);
  gBump.lineTo(w * 0.5, h - 42);
  gBump.stroke();

  const bolts: Array<[number, number]> = [
    [46, 56],
    [w - 46, 56],
    [46, h - 60],
    [w - 46, h - 60],
  ];
  for (const [bx, by] of bolts) {
    gMap.fillStyle = 'rgba(20, 26, 36, 0.52)';
    gMap.beginPath();
    gMap.arc(bx, by, 5.5, 0, Math.PI * 2);
    gMap.fill();
    gMap.fillStyle = 'rgba(215, 228, 242, 0.35)';
    gMap.beginPath();
    gMap.arc(bx - 1.2, by - 1.2, 2.2, 0, Math.PI * 2);
    gMap.fill();

    gBump.fillStyle = '#181818';
    gBump.beginPath();
    gBump.arc(bx, by, 6, 0, Math.PI * 2);
    gBump.fill();
  }

  return {
    map: configureTex(new THREE.CanvasTexture(cMap), true),
    bumpMap: configureTex(new THREE.CanvasTexture(cBump), false),
    roughnessMap: configureTex(new THREE.CanvasTexture(cRough), false),
  };
}

/**
 * Fine brushed anodized steel PBR set for wall caps, corner rivets & mechanical trim.
 */
export function createBrushedMetalCapPBR(): PBRTextureSet {
  const size = 256;
  const cMap = document.createElement('canvas');
  cMap.width = size;
  cMap.height = size;
  const gMap = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const gBump = cBump.getContext('2d')!;

  const cRough = document.createElement('canvas');
  cRough.width = size;
  cRough.height = size;
  const gRough = cRough.getContext('2d')!;

  const mapImg = gMap.createImageData(size, size);
  const bumpImg = gBump.createImageData(size, size);
  const roughImg = gRough.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const streakBase = (hash2(0, y, 701) - 0.5) * 18;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const fine = (valueNoise2D(x * 0.04, y * 0.85, 709) - 0.5) * 20;
      const brush = streakBase * 0.55 + fine;

      mapImg.data[idx] = clampByte(134 + brush);
      mapImg.data[idx + 1] = clampByte(146 + brush);
      mapImg.data[idx + 2] = clampByte(162 + brush);
      mapImg.data[idx + 3] = 255;

      const b = clampByte(128 + brush * 1.9);
      bumpImg.data[idx] = b;
      bumpImg.data[idx + 1] = b;
      bumpImg.data[idx + 2] = b;
      bumpImg.data[idx + 3] = 255;

      const r = clampByte(86 - brush * 1.2);
      roughImg.data[idx] = r;
      roughImg.data[idx + 1] = r;
      roughImg.data[idx + 2] = r;
      roughImg.data[idx + 3] = 255;
    }
  }

  gMap.putImageData(mapImg, 0, 0);
  gBump.putImageData(bumpImg, 0, 0);
  gRough.putImageData(roughImg, 0, 0);

  return {
    map: configureTex(new THREE.CanvasTexture(cMap), true),
    bumpMap: configureTex(new THREE.CanvasTexture(cBump), false),
    roughnessMap: configureTex(new THREE.CanvasTexture(cRough), false),
  };
}

/**
 * Tactile fired-clay terracotta PBR set for individual 3D bricks:
 * porous kiln pitting, warm clay mottling, toasted edges & matte mineral roughness.
 */
export function createClayBrickPBR(seedOffset: number, baseRgb: [number, number, number]): PBRTextureSet {
  const w = 256;
  const h = 128;
  const cMap = document.createElement('canvas');
  cMap.width = w;
  cMap.height = h;
  const gMap = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = w;
  cBump.height = h;
  const gBump = cBump.getContext('2d')!;

  const cRough = document.createElement('canvas');
  cRough.width = w;
  cRough.height = h;
  const gRough = cRough.getContext('2d')!;

  const mapImg = gMap.createImageData(w, h);
  const bumpImg = gBump.createImageData(w, h);
  const roughImg = gRough.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const ny = Math.abs((y / (h - 1)) * 2 - 1);
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const nx = Math.abs((x / (w - 1)) * 2 - 1);
      const edgeDark = Math.pow(Math.max(nx, ny), 4) * 26;

      const mottle = fbm2D(x * 0.045, y * 0.055, 200 + seedOffset * 41, 4);
      const grit = valueNoise2D(x * 0.35, y * 0.35, 311 + seedOffset * 23);
      const pore = hash2(x >> 1, y >> 1, 521 + seedOffset * 17) < 0.045 ? -28 : 0;

      const delta = (mottle - 0.5) * 40 + (grit - 0.5) * 18 + pore - edgeDark;

      mapImg.data[idx] = clampByte(baseRgb[0] + delta);
      mapImg.data[idx + 1] = clampByte(baseRgb[1] + delta * 0.62);
      mapImg.data[idx + 2] = clampByte(baseRgb[2] + delta * 0.4);
      mapImg.data[idx + 3] = 255;

      const b = clampByte(138 + (mottle - 0.5) * 55 + (grit - 0.5) * 42 + pore * 2.2 - edgeDark * 1.1);
      bumpImg.data[idx] = b;
      bumpImg.data[idx + 1] = b;
      bumpImg.data[idx + 2] = b;
      bumpImg.data[idx + 3] = 255;

      const r = clampByte(168 + (1 - mottle) * 42 - pore * 1.1);
      roughImg.data[idx] = r;
      roughImg.data[idx + 1] = r;
      roughImg.data[idx + 2] = r;
      roughImg.data[idx + 3] = 255;
    }
  }

  gMap.putImageData(mapImg, 0, 0);
  gBump.putImageData(bumpImg, 0, 0);
  gRough.putImageData(roughImg, 0, 0);

  return {
    map: configureTex(new THREE.CanvasTexture(cMap), true),
    bumpMap: configureTex(new THREE.CanvasTexture(cBump), false),
    roughnessMap: configureTex(new THREE.CanvasTexture(cRough), false),
  };
}

/**
 * Coarse sandy mortar PBR texture for the recessed brick wall core.
 */
export function createMortarPBR(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 256;
  const cMap = document.createElement('canvas');
  cMap.width = size;
  cMap.height = size;
  const gMap = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const gBump = cBump.getContext('2d')!;

  const mapImg = gMap.createImageData(size, size);
  const bumpImg = gBump.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const sand = fbm2D(x * 0.16, y * 0.16, 811, 3);
      const spec = (hash2(x, y, 829) - 0.5) * 26;
      const d = (sand - 0.5) * 28 + spec;

      mapImg.data[idx] = clampByte(74 + d);
      mapImg.data[idx + 1] = clampByte(50 + d * 0.78);
      mapImg.data[idx + 2] = clampByte(38 + d * 0.65);
      mapImg.data[idx + 3] = 255;

      const b = clampByte(128 + d * 2.4);
      bumpImg.data[idx] = b;
      bumpImg.data[idx + 1] = b;
      bumpImg.data[idx + 2] = b;
      bumpImg.data[idx + 3] = 255;
    }
  }

  gMap.putImageData(mapImg, 0, 0);
  gBump.putImageData(bumpImg, 0, 0);

  return {
    map: configureTex(new THREE.CanvasTexture(cMap), true, 2, 1),
    bumpMap: configureTex(new THREE.CanvasTexture(cBump), false, 2, 1),
  };
}

/**
 * Fine architectural honed-ceramic stone PBR set for the arena outer bumper frame.
 */
export function createCeramicRimPBR(): PBRTextureSet {
  const size = 256;
  const cMap = document.createElement('canvas');
  cMap.width = size;
  cMap.height = size;
  const gMap = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const gBump = cBump.getContext('2d')!;

  const cRough = document.createElement('canvas');
  cRough.width = size;
  cRough.height = size;
  const gRough = cRough.getContext('2d')!;

  const mapImg = gMap.createImageData(size, size);
  const bumpImg = gBump.createImageData(size, size);
  const roughImg = gRough.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const stone = fbm2D(x * 0.05, y * 0.05, 907, 4);
      const grain = (hash2(x, y, 919) - 0.5) * 7;
      const fleck = hash2(x >> 1, y >> 1, 937) < 0.014 ? -18 : 0;
      const d = (stone - 0.5) * 14 + grain + fleck;

      mapImg.data[idx] = clampByte(234 + d);
      mapImg.data[idx + 1] = clampByte(227 + d);
      mapImg.data[idx + 2] = clampByte(214 + d);
      mapImg.data[idx + 3] = 255;

      const b = clampByte(130 + (stone - 0.5) * 30 + fleck * 1.6);
      bumpImg.data[idx] = b;
      bumpImg.data[idx + 1] = b;
      bumpImg.data[idx + 2] = b;
      bumpImg.data[idx + 3] = 255;

      const r = clampByte(108 + (1 - stone) * 36);
      roughImg.data[idx] = r;
      roughImg.data[idx + 1] = r;
      roughImg.data[idx + 2] = r;
      roughImg.data[idx + 3] = 255;
    }
  }

  gMap.putImageData(mapImg, 0, 0);
  gBump.putImageData(bumpImg, 0, 0);
  gRough.putImageData(roughImg, 0, 0);

  return {
    map: configureTex(new THREE.CanvasTexture(cMap), true, 4, 1),
    bumpMap: configureTex(new THREE.CanvasTexture(cBump), false, 4, 1),
    roughnessMap: configureTex(new THREE.CanvasTexture(cRough), false, 4, 1),
  };
}

/**
 * Fine satin die-cast metallic flake roughness map for tank hulls & turrets.
 */
export function createDiecastPaintRoughness(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n = fbm2D(x * 0.08, y * 0.08, 419, 3);
      const flake = (hash2(x, y, 433) - 0.5) * 28;
      const r = clampByte(66 + (n - 0.5) * 24 + flake);
      img.data[idx] = r;
      img.data[idx + 1] = r;
      img.data[idx + 2] = r;
      img.data[idx + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return configureTex(new THREE.CanvasTexture(c), false, 2, 2);
}

/** Soft radial glow texture for additive-blended bloom sprites. */
export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.65)');
  grad.addColorStop(0.65, 'rgba(255, 255, 255, 0.16)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Swirling portal vortex energy texture (cyan or magenta). */
export function createPortalVortexTexture(color: 'cyan' | 'magenta'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;

  const grad = g.createRadialGradient(128, 128, 8, 128, 128, 120);
  if (color === 'cyan') {
    grad.addColorStop(0, 'rgba(240, 253, 255, 0.96)');
    grad.addColorStop(0.35, 'rgba(34, 211, 238, 0.85)');
    grad.addColorStop(0.75, 'rgba(8, 145, 178, 0.42)');
    grad.addColorStop(1, 'rgba(8, 145, 178, 0)');
  } else {
    grad.addColorStop(0, 'rgba(253, 244, 255, 0.96)');
    grad.addColorStop(0.35, 'rgba(232, 121, 249, 0.85)');
    grad.addColorStop(0.75, 'rgba(162, 28, 175, 0.42)');
    grad.addColorStop(1, 'rgba(162, 28, 175, 0)');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);

  g.save();
  g.translate(128, 128);
  g.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  g.lineWidth = 7;
  g.lineCap = 'round';
  for (let arm = 0; arm < 3; arm++) {
    g.save();
    g.rotate((arm * Math.PI * 2) / 3);
    g.beginPath();
    for (let t = 0.25; t < 2.25; t += 0.1) {
      const r = t * 44;
      const x = Math.cos(t * 2.15) * r;
      const y = Math.sin(t * 2.15) * r;
      if (t === 0.25) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    g.restore();
  }
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft elliptical contact shadow baked under tanks, crates, and nitro canisters. */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 14, 64, 64, 60);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.42)');
  grad.addColorStop(0.58, 'rgba(15, 23, 42, 0.18)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Clean studio weapon crate top icon texture. */
export function createCrateIconTexture(weapon: Exclude<WeaponType, 'normal'>): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;

  g.fillStyle = '#F7F4EE';
  g.fillRect(0, 0, 256, 256);

  const colors: Record<Exclude<WeaponType, 'normal'>, string> = {
    laser: '#DC2626',
    homing: '#EA580C',
    gatling: '#CA8A04',
    frag: '#E11D48',
    mine: '#334155',
    shield: '#0284C7',
  };
  const col = colors[weapon];

  g.strokeStyle = col;
  g.lineWidth = 14;
  g.strokeRect(18, 18, 220, 220);

  g.fillStyle = col;
  g.strokeStyle = col;
  g.lineCap = 'round';
  g.lineJoin = 'round';

  if (weapon === 'laser') {
    g.lineWidth = 16;
    g.beginPath();
    g.moveTo(48, 198);
    g.lineTo(132, 74);
    g.lineTo(208, 152);
    g.stroke();
    g.beginPath();
    g.arc(132, 74, 18, 0, Math.PI * 2);
    g.fill();
  } else if (weapon === 'homing') {
    g.beginPath();
    g.moveTo(192, 64);
    g.lineTo(148, 168);
    g.lineTo(118, 138);
    g.lineTo(88, 108);
    g.closePath();
    g.fill();
    g.lineWidth = 12;
    g.beginPath();
    g.moveTo(64, 192);
    g.lineTo(106, 150);
    g.stroke();
  } else if (weapon === 'gatling') {
    for (const off of [-42, 0, 42]) {
      g.beginPath();
      g.roundRect(128 + off - 14, 62, 28, 132, 14);
      g.fill();
    }
  } else if (weapon === 'frag') {
    g.beginPath();
    g.arc(128, 142, 50, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 14;
    g.beginPath();
    g.moveTo(128, 92);
    g.quadraticCurveTo(146, 56, 178, 62);
    g.stroke();
  } else if (weapon === 'mine') {
    g.beginPath();
    g.arc(128, 128, 48, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      g.lineWidth = 12;
      g.beginPath();
      g.moveTo(128 + Math.cos(a) * 44, 128 + Math.sin(a) * 44);
      g.lineTo(128 + Math.cos(a) * 76, 128 + Math.sin(a) * 76);
      g.stroke();
    }
    g.fillStyle = '#EF4444';
    g.beginPath();
    g.arc(128, 128, 18, 0, Math.PI * 2);
    g.fill();
  } else if (weapon === 'shield') {
    g.beginPath();
    g.moveTo(128, 52);
    g.lineTo(192, 78);
    g.lineTo(186, 140);
    g.quadraticCurveTo(176, 188, 128, 208);
    g.quadraticCurveTo(80, 188, 70, 140);
    g.lineTo(64, 78);
    g.closePath();
    g.fill();
  }

  return configureTex(new THREE.CanvasTexture(c), true);
}

/** Crisp hull decal sticker texture. */
export function createTankDecalTexture(decal: DecalStyle, accentHex: string): THREE.CanvasTexture | null {
  if (decal === 'none') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 128);
  g.fillStyle = '#FFFFFF';
  g.strokeStyle = accentHex;
  g.lineWidth = 5;

  if (decal === 'star') {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 48 : 20;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const x = 64 + Math.cos(a) * r;
      const y = 64 + Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    g.stroke();
  } else if (decal === 'stripes') {
    g.fillRect(24, 14, 24, 100);
    g.fillRect(80, 14, 24, 100);
  } else if (decal === 'bolt') {
    g.beginPath();
    g.moveTo(76, 14);
    g.lineTo(34, 68);
    g.lineTo(64, 68);
    g.lineTo(50, 114);
    g.lineTo(94, 58);
    g.lineTo(64, 58);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (decal === 'skull') {
    g.beginPath();
    g.arc(64, 56, 34, 0, Math.PI * 2);
    g.fill();
    g.fillRect(46, 80, 36, 22);
    g.fillStyle = '#1E293B';
    g.beginPath();
    g.arc(52, 54, 8, 0, Math.PI * 2);
    g.arc(76, 54, 8, 0, Math.PI * 2);
    g.fill();
  }

  return configureTex(new THREE.CanvasTexture(c), true);
}

let cachedStoneGrain: HTMLCanvasElement | null = null;
let cachedStoneRough: HTMLCanvasElement | null = null;

function getSharedStoneGrainTiles(): { grain: HTMLCanvasElement; rough: HTMLCanvasElement } {
  if (cachedStoneGrain && cachedStoneRough) {
    return { grain: cachedStoneGrain, rough: cachedStoneRough };
  }
  const grainSize = 256;
  const cGrain = document.createElement('canvas');
  cGrain.width = grainSize;
  cGrain.height = grainSize;
  const gGrain = cGrain.getContext('2d')!;
  const grainImg = gGrain.createImageData(grainSize, grainSize);

  const cRoughTile = document.createElement('canvas');
  cRoughTile.width = grainSize;
  cRoughTile.height = grainSize;
  const gRoughTile = cRoughTile.getContext('2d')!;
  const rTileImg = gRoughTile.createImageData(grainSize, grainSize);

  for (let y = 0; y < grainSize; y++) {
    for (let x = 0; x < grainSize; x++) {
      const idx = (y * grainSize + x) * 4;
      const u = (x / grainSize) * Math.PI * 2;
      const v = (y / grainSize) * Math.PI * 2;
      const sx = Math.cos(u) * 2.1 + Math.sin(v) * 0.55;
      const sy = Math.sin(u) * 2.1 + Math.cos(v) * 0.55;

      const vein = fbm2D(sx * 2.2 + 12, sy * 2.2 + 7, 101, 4);
      const micro = valueNoise2D(x * 0.25, y * 0.25, 211);
      const speck = hash2(x >> 1, y >> 1, 307) < 0.016 ? -24 : 0;
      const d = (vein - 0.5) * 18 + (micro - 0.5) * 10 + speck;

      grainImg.data[idx] = clampByte(241 + d);
      grainImg.data[idx + 1] = clampByte(235 + d);
      grainImg.data[idx + 2] = clampByte(224 + d);
      grainImg.data[idx + 3] = 255;

      const rv = clampByte(152 + (0.5 - vein) * 58 + (micro - 0.5) * 22);
      rTileImg.data[idx] = rv;
      rTileImg.data[idx + 1] = rv;
      rTileImg.data[idx + 2] = rv;
      rTileImg.data[idx + 3] = 255;
    }
  }
  gGrain.putImageData(grainImg, 0, 0);
  gRoughTile.putImageData(rTileImg, 0, 0);
  cachedStoneGrain = cGrain;
  cachedStoneRough = cRoughTile;
  return { grain: cGrain, rough: cRoughTile };
}

/**
 * High-resolution tactile honed travertine/limestone arena floor surface:
 * - Full PBR set (`texture` albedo + `bumpMap` + `roughnessMap`)
 * - Cached fBm mineral grain (instant round transitions)
 * - Batched decal GPU upload with generateMipmaps=false (zero frame hitches during 4P driving!)
 */
export class FloorDecalSurface {
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;
  public readonly bumpMap: THREE.CanvasTexture;
  public readonly roughnessMap: THREE.CanvasTexture;

  private readonly baseStoneCanvas: HTMLCanvasElement;
  private readonly decalCanvas: HTMLCanvasElement;
  private readonly decalCtx: CanvasRenderingContext2D;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cellSize: number;
  private readonly pxPerUnit: number;
  private dirty = false;
  private uploadCooldown = 0;

  constructor(cols: number, rows: number, cellSize: number) {
    this.cols = cols;
    this.rows = rows;
    this.cellSize = cellSize;
    this.pxPerUnit = 1.35;

    const w = Math.round(cols * cellSize * this.pxPerUnit);
    const h = Math.round(rows * cellSize * this.pxPerUnit);

    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d')!;

    this.baseStoneCanvas = document.createElement('canvas');
    this.baseStoneCanvas.width = w;
    this.baseStoneCanvas.height = h;

    this.decalCanvas = document.createElement('canvas');
    this.decalCanvas.width = w;
    this.decalCanvas.height = h;
    this.decalCtx = this.decalCanvas.getContext('2d')!;

    const cBump = document.createElement('canvas');
    cBump.width = w;
    cBump.height = h;
    const cRough = document.createElement('canvas');
    cRough.width = w;
    cRough.height = h;

    this.bakeStonePavers(this.baseStoneCanvas, cBump, cRough);

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    // Disable mipmaps on dynamically stamped floor texture so tread uploads don't stall GPU!
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;

    this.bumpMap = configureTex(new THREE.CanvasTexture(cBump), false);
    this.roughnessMap = configureTex(new THREE.CanvasTexture(cRough), false);
  }

  private bakeStonePavers(
    cBase: HTMLCanvasElement,
    cBump: HTMLCanvasElement,
    cRough: HTMLCanvasElement,
  ): void {
    const w = cBase.width;
    const h = cBase.height;
    const gBase = cBase.getContext('2d')!;
    const gBump = cBump.getContext('2d')!;
    const gRough = cRough.getContext('2d')!;

    const { grain: cGrain, rough: cRoughTile } = getSharedStoneGrainTiles();

    // Fill grout base
    gBase.fillStyle = '#C9BFA9';
    gBase.fillRect(0, 0, w, h);
    gBump.fillStyle = '#3A3A3A';
    gBump.fillRect(0, 0, w, h);
    gRough.fillStyle = '#EBEBEB';
    gRough.fillRect(0, 0, w, h);

    const patStone = gBase.createPattern(cGrain, 'repeat')!;
    const patRough = gRough.createPattern(cRoughTile, 'repeat')!;

    const cw = w / this.cols;
    const ch = h / this.rows;
    const subCols = this.cols * 2;
    const subRows = this.rows * 2;
    const twFull = cw * 0.5;
    const thFull = ch * 0.5;

    const tintPalette = [
      'rgba(255, 252, 245, 0.22)',
      'rgba(218, 206, 186, 0.16)',
      'rgba(248, 242, 232, 0.14)',
      'rgba(206, 194, 174, 0.2)',
    ];

    for (let r = 0; r < subRows; r++) {
      for (let c = 0; c < subCols; c++) {
        const tx = c * twFull + 2;
        const ty = r * thFull + 2;
        const tw = twFull - 4;
        const th = thFull - 4;
        const rad = 5.5;

        // Textured stone paver fill with random offset per tile
        gBase.save();
        gBase.beginPath();
        gBase.roundRect(tx, ty, tw, th, rad);
        gBase.clip();
        const ox = ((r * 53 + c * 97) % 180) - 90;
        const oy = ((r * 89 + c * 41) % 180) - 90;
        gBase.translate(ox, oy);
        gBase.fillStyle = patStone;
        gBase.fillRect(tx - ox, ty - oy, tw, th);
        gBase.restore();

        // Subtle per-paver natural mineral tone variation
        gBase.fillStyle = tintPalette[(r * 7 + c * 11 + (r ^ c)) % tintPalette.length]!;
        gBase.beginPath();
        gBase.roundRect(tx, ty, tw, th, rad);
        gBase.fill();

        // Crisp top-left chamfer catchlight + bottom-right micro-shadow
        gBase.strokeStyle = 'rgba(255, 254, 250, 0.62)';
        gBase.lineWidth = 1.4;
        gBase.beginPath();
        gBase.roundRect(tx + 1, ty + 1, tw - 2, th - 2, rad - 0.5);
        gBase.stroke();

        // Matching bump map (elevated stone paver, recessed grout channel)
        gBump.fillStyle = '#D8D8D8';
        gBump.beginPath();
        gBump.roundRect(tx, ty, tw, th, rad);
        gBump.fill();
        gBump.strokeStyle = '#9E9E9E';
        gBump.lineWidth = 2;
        gBump.stroke();

        // Matching roughness map (satin honed stone on tiles, matte rough grout in seams)
        gRough.save();
        gRough.beginPath();
        gRough.roundRect(tx, ty, tw, th, rad);
        gRough.clip();
        gRough.translate(ox, oy);
        gRough.fillStyle = patRough;
        gRough.fillRect(tx - ox, ty - oy, tw, th);
        gRough.restore();
      }
    }
  }

  public clearDecals(maze?: Maze): void {
    this.decalCtx.clearRect(0, 0, this.decalCanvas.width, this.decalCanvas.height);
    this.compose(maze);
  }

  public compose(maze?: Maze): void {
    const g = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    // 1. Copy pre-baked high-res limestone pavers
    g.drawImage(this.baseStoneCanvas, 0, 0);

    // 2. Soft recessed perimeter ambient occlusion along all 4 outer rails
    const ao = 48;
    const aoCol = 'rgba(42, 34, 24, 0.28)';
    const edges: Array<[number, number, number, number, number, number, number, number]> = [
      [0, 0, 0, ao, 0, 0, w, ao],
      [0, 0, ao, 0, 0, 0, ao, h],
      [0, h, 0, h - ao, 0, h - ao, w, ao],
      [w, 0, w - ao, 0, w - ao, 0, ao, h],
    ];
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of edges) {
      const gr = g.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, aoCol);
      gr.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = gr;
      g.fillRect(rx, ry, rw, rh);
    }

    // 3. Baked soft contact Ambient Occlusion directly underneath every active interior wall
    if (maze) {
      const px = this.pxPerUnit;
      const cs = this.cellSize * px;
      g.save();
      g.lineCap = 'round';
      const drawWallAO = (x1: number, y1: number, x2: number, y2: number) => {
        g.strokeStyle = 'rgba(34, 26, 18, 0.2)';
        g.lineWidth = 46;
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();

        g.strokeStyle = 'rgba(26, 20, 14, 0.36)';
        g.lineWidth = 26;
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();
      };

      for (let r = 1; r < maze.rows; r++) {
        for (let c = 0; c < maze.cols; c++) {
          const k = maze.hWalls[r]![c]!.kind;
          if (k === 'solid' || k === 'crackable') {
            drawWallAO(c * cs, r * cs, (c + 1) * cs, r * cs);
          }
        }
      }
      for (let r = 0; r < maze.rows; r++) {
        for (let c = 1; c < maze.cols; c++) {
          const k = maze.vWalls[r]![c]!.kind;
          if (k === 'solid' || k === 'crackable') {
            drawWallAO(c * cs, r * cs, c * cs, (r + 1) * cs);
          }
        }
      }
      g.restore();
    }

    // 4. Composite persistent rubber tread tracks & blast scorches on top
    g.drawImage(this.decalCanvas, 0, 0);
    this.texture.needsUpdate = true;
    this.dirty = false;
  }

  public stampTread(x: number, y: number, angle: number): void {
    const px = x * this.pxPerUnit;
    const py = y * this.pxPerUnit;
    const col = 'rgba(84, 72, 56, 0.24)';

    for (const ctx of [this.decalCtx, this.ctx]) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);
      ctx.fillStyle = col;
      ctx.fillRect(-2.5, -19.5, 4.5, 6.2);
      ctx.fillRect(-2.5, 13.3, 4.5, 6.2);
      ctx.restore();
    }
    this.dirty = true;
  }

  public stampScorch(x: number, y: number, radius: number): void {
    const px = x * this.pxPerUnit;
    const py = y * this.pxPerUnit;
    const r = radius * this.pxPerUnit;
    for (const ctx of [this.decalCtx, this.ctx]) {
      const grad = ctx.createRadialGradient(px, py, r * 0.08, px, py, r);
      grad.addColorStop(0, 'rgba(22, 18, 14, 0.56)');
      grad.addColorStop(0.5, 'rgba(54, 42, 32, 0.25)');
      grad.addColorStop(1, 'rgba(54, 42, 32, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    this.dirty = true;
  }

  /** Throttled GPU upload so 4 moving tanks batch into at most ~12 texture uploads/sec instead of 60+. */
  public flushIfDirty(dt: number): void {
    if (this.uploadCooldown > 0) {
      this.uploadCooldown -= dt;
    }
    if (this.dirty && this.uploadCooldown <= 0) {
      this.texture.needsUpdate = true;
      this.dirty = false;
      this.uploadCooldown = 0.085;
    }
  }

  public dispose(): void {
    this.texture.dispose();
    this.bumpMap.dispose();
    this.roughnessMap.dispose();
  }
}
