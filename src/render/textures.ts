import * as THREE from 'three';
import type { DecalStyle, Maze, WeaponType } from '../sim/types';
import type { BackdropTheme } from '../ui/storage';

/** Cohesive sky/horizon backdrop textures matching each environment's lighting mood 1:1. */
export function createBackdropTexture(theme: BackdropTheme): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;

  if (theme === 'courtyard') {
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#80B476');
    grad.addColorStop(0.5, '#6B9F63');
    grad.addColorStop(1, '#54874E');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);
  } else if (theme === 'studio') {
    const grad = g.createRadialGradient(256, 210, 40, 256, 256, 390);
    grad.addColorStop(0, '#F7F3EA');
    grad.addColorStop(0.58, '#E4EAF2');
    grad.addColorStop(1, '#CAD6E5');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);
  } else {
    const grad = g.createRadialGradient(256, 230, 50, 256, 256, 380);
    grad.addColorStop(0, '#2C374F');
    grad.addColorStop(0.6, '#1C2436');
    grad.addColorStop(1, '#121826');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Rich painterly sunlit meadow ground texture with clover clusters & tiny wildflowers. */
export function createMeadowGroundTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;

  g.fillStyle = '#588E50';
  g.fillRect(0, 0, 512, 512);

  // Warm sunlit dappled grass variation (organic blobs, no harsh stripes!)
  for (let i = 0; i < 65; i++) {
    const x = (i * 173 + 41) % 512;
    const y = (i * 251 + 89) % 512;
    const r = 26 + (i % 6) * 14;
    const patch = g.createRadialGradient(x, y, 2, x, y, r);
    patch.addColorStop(0, i % 2 === 0 ? 'rgba(168, 218, 122, 0.28)' : 'rgba(34, 78, 38, 0.24)');
    patch.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = patch;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  // Painterly grass blades
  for (let i = 0; i < 260; i++) {
    const x = (i * 97 + 13) % 512;
    const y = (i * 193 + 29) % 512;
    g.fillStyle = i % 3 === 0 ? 'rgba(222, 246, 178, 0.42)' : 'rgba(42, 86, 44, 0.32)';
    g.beginPath();
    g.roundRect(x, y, 2.6, 7.5, 1.3);
    g.fill();
  }

  // Tiny cheerful wildflowers (white daisies, buttercups, soft pink)
  const flowerCols = ['#FFFDF5', '#FDE047', '#FBCFE8'];
  for (let i = 0; i < 28; i++) {
    const x = (i * 149 + 67) % 512;
    const y = (i * 227 + 31) % 512;
    g.fillStyle = flowerCols[i % flowerCols.length]!;
    g.beginPath();
    g.arc(x, y, 2.6, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

/** Warm cobblestone border walkway texture framing the sunlit courtyard arena. */
export function createCobblePatioTexture(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 512;
  b.height = 512;
  const bg = b.getContext('2d')!;

  g.fillStyle = '#99886F';
  g.fillRect(0, 0, 512, 512);
  bg.fillStyle = '#303030';
  bg.fillRect(0, 0, 512, 512);

  const shades = ['#D8CBB3', '#CFC0A6', '#DED3BC', '#C7B69B'];
  const rows = 8;
  const cols = 8;
  const rw = 512 / cols;
  const rh = 512 / rows;

  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (rw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * rw + off + 3;
      const y = r * rh + 3;
      const w = rw - 6;
      const h = rh - 6;
      g.fillStyle = shades[(r * 5 + col * 3 + 32) % shades.length]!;
      g.beginPath();
      g.roundRect(x, y, w, h, 7);
      g.fill();

      g.strokeStyle = 'rgba(255, 252, 244, 0.45)';
      g.lineWidth = 2;
      g.stroke();

      bg.fillStyle = '#DCDCDC';
      bg.beginPath();
      bg.roundRect(x, y, w, h, 7);
      bg.fill();
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 3);

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(4, 3);

  return { map, bumpMap };
}

/** Molded tactile two-tone architectural wall texture with vertical AO gradient & subtle panel recess. */
export function createSolidWallTexture(evening: boolean): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 256;
  b.height = 128;
  const bg = b.getContext('2d')!;

  const grad = g.createLinearGradient(0, 0, 0, 128);
  if (evening) {
    grad.addColorStop(0, '#EBE4D7');
    grad.addColorStop(0.55, '#D4CBBB');
    grad.addColorStop(1, '#9E9686');
  } else {
    grad.addColorStop(0, '#627284');
    grad.addColorStop(0.5, '#495768');
    grad.addColorStop(1, '#2E3947');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);

  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, 256, 128);

  // Molded recessed architectural toy panel + bevel highlight
  g.strokeStyle = evening ? 'rgba(72, 64, 52, 0.24)' : 'rgba(18, 25, 36, 0.28)';
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(14, 18, 228, 88, 8);
  g.stroke();

  bg.strokeStyle = '#323232';
  bg.lineWidth = 4;
  bg.beginPath();
  bg.roundRect(14, 18, 228, 88, 8);
  bg.stroke();

  g.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(20, 102);
  g.lineTo(20, 22);
  g.lineTo(236, 22);
  g.stroke();

  // Tactile matte micro-grain
  for (let i = 0; i < 400; i++) {
    const x = (i * 73 + 19) % 256;
    const y = (i * 47 + 7) % 128;
    g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.05)';
    g.fillRect(x, y, 2, 2);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b);
  return { map, bumpMap };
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

/** Recessed dark-slate boost pad with vivid glowing amber chevrons. */
export function createBoostTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;

  g.fillStyle = '#263042';
  g.beginPath();
  g.roundRect(10, 10, 236, 236, 32);
  g.fill();

  g.strokeStyle = '#64748B';
  g.lineWidth = 6;
  g.beginPath();
  g.roundRect(14, 14, 228, 228, 28);
  g.stroke();

  for (let i = 0; i < 3; i++) {
    const cx = 62 + i * 58;
    g.save();
    g.strokeStyle = 'rgba(250, 204, 21, 0.4)';
    g.lineWidth = 28;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(cx - 22, 58);
    g.lineTo(cx + 22, 128);
    g.lineTo(cx - 22, 198);
    g.stroke();

    const grad = g.createLinearGradient(cx - 22, 58, cx + 22, 198);
    grad.addColorStop(0, '#FEF9C3');
    grad.addColorStop(0.5, '#FACC15');
    grad.addColorStop(1, '#F59E0B');
    g.strokeStyle = grad;
    g.lineWidth = 17;
    g.beginPath();
    g.moveTo(cx - 22, 58);
    g.lineTo(cx + 22, 128);
    g.lineTo(cx - 22, 198);
    g.stroke();
    g.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Swirling glowing energy vortex disc texture for paired portals. */
export function createPortalVortexTexture(color: 'cyan' | 'magenta'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  const main = color === 'cyan' ? '#06B6D4' : '#D946EF';
  const bright = color === 'cyan' ? '#CFFAFE' : '#FAE8FF';
  const deep = color === 'cyan' ? '#083344' : '#4A044E';

  const bg = g.createRadialGradient(128, 128, 8, 128, 128, 122);
  bg.addColorStop(0, '#FFFFFF');
  bg.addColorStop(0.28, bright);
  bg.addColorStop(0.66, main);
  bg.addColorStop(1, deep);
  g.fillStyle = bg;
  g.beginPath();
  g.arc(128, 128, 122, 0, Math.PI * 2);
  g.fill();

  g.save();
  g.translate(128, 128);
  for (let arm = 0; arm < 4; arm++) {
    g.rotate(Math.PI / 2);
    g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    g.lineWidth = 7.5;
    g.lineCap = 'round';
    g.beginPath();
    for (let t = 0.18; t <= 1; t += 0.05) {
      const r = t * 102;
      const a = t * 2.6;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (t <= 0.19) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft radial contact shadow texture for grounding tanks, crates, and trees. */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 12, 64, 64, 62);
  grad.addColorStop(0, 'rgba(22, 24, 30, 0.56)');
  grad.addColorStop(0.58, 'rgba(22, 24, 30, 0.22)');
  grad.addColorStop(1, 'rgba(22, 24, 30, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Molded decal texture applied to tank hulls. */
export function createTankDecalTexture(decal: DecalStyle, accentHex: string): THREE.CanvasTexture | null {
  if (decal === 'none') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 128);
  g.fillStyle = accentHex;
  g.strokeStyle = 'rgba(255,255,255,0.92)';
  g.lineWidth = 3.5;

  if (decal === 'star') {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? 34 : 15;
      const x = 64 + Math.cos(a) * r;
      const y = 64 + Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    g.stroke();
  } else if (decal === 'stripes') {
    g.fillRect(16, 36, 96, 18);
    g.fillRect(16, 74, 96, 18);
  } else if (decal === 'bolt') {
    g.beginPath();
    g.moveTo(74, 18);
    g.lineTo(36, 68);
    g.lineTo(62, 68);
    g.lineTo(52, 110);
    g.lineTo(94, 56);
    g.lineTo(68, 56);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (decal === 'skull') {
    g.beginPath();
    g.arc(64, 56, 28, 0, Math.PI * 2);
    g.fill();
    g.fillRect(48, 74, 32, 18);
    g.fillStyle = '#1E293B';
    g.beginPath();
    g.arc(53, 56, 7, 0, Math.PI * 2);
    g.arc(75, 56, 7, 0, Math.PI * 2);
    g.fill();
    g.fillRect(54, 80, 4, 10);
    g.fillRect(62, 80, 4, 10);
    g.fillRect(70, 80, 4, 10);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp top-face icon texture for each weapon pickup crate. */
export function createCrateIconTexture(weapon: Exclude<WeaponType, 'normal'>): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;

  const bgMap: Record<Exclude<WeaponType, 'normal'>, string> = {
    laser: '#DC2626',
    homing: '#EA580C',
    gatling: '#CA8A04',
    frag: '#7C3AED',
    mine: '#334155',
    shield: '#0284C7',
  };

  g.fillStyle = '#FFFDF7';
  g.beginPath();
  g.roundRect(4, 4, 120, 120, 22);
  g.fill();

  g.fillStyle = bgMap[weapon];
  g.beginPath();
  g.roundRect(14, 14, 100, 100, 16);
  g.fill();

  g.fillStyle = '#FFFFFF';
  g.strokeStyle = '#FFFFFF';
  g.lineWidth = 7;
  g.lineCap = 'round';
  g.lineJoin = 'round';

  if (weapon === 'laser') {
    g.beginPath();
    g.moveTo(28, 96);
    g.lineTo(66, 36);
    g.lineTo(98, 84);
    g.stroke();
    g.beginPath();
    g.arc(66, 36, 9, 0, Math.PI * 2);
    g.fill();
  } else if (weapon === 'homing') {
    g.beginPath();
    g.moveTo(88, 40);
    g.lineTo(44, 84);
    g.stroke();
    g.beginPath();
    g.moveTo(92, 36);
    g.lineTo(68, 38);
    g.lineTo(90, 60);
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(40, 88, 8, 0, Math.PI * 2);
    g.fill();
  } else if (weapon === 'gatling') {
    for (let i = 0; i < 3; i++) {
      const y = 42 + i * 22;
      g.beginPath();
      g.roundRect(30, y - 6, 46, 12, 6);
      g.fill();
      g.beginPath();
      g.arc(92, y, 6, 0, Math.PI * 2);
      g.fill();
    }
  } else if (weapon === 'frag') {
    g.beginPath();
    g.arc(64, 68, 22, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(64, 46);
    g.lineTo(76, 30);
    g.stroke();
    g.beginPath();
    g.arc(82, 26, 6, 0, Math.PI * 2);
    g.fill();
  } else if (weapon === 'mine') {
    g.beginPath();
    g.arc(64, 64, 24, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(64, 64, 10, 0, Math.PI * 2);
    g.fill();
  } else if (weapon === 'shield') {
    g.beginPath();
    g.moveTo(64, 28);
    g.lineTo(94, 42);
    g.lineTo(88, 76);
    g.lineTo(64, 98);
    g.lineTo(40, 76);
    g.lineTo(34, 42);
    g.closePath();
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Dual-layer composited floor surface:
 * 1) Rounded warm stone courtyard pavers + dynamically re-baked soft wall contact AO
 * 2) Persistent decal layer (rubber tread marks & explosion scorches) preserved when bricks break!
 */
export class FloorDecalSurface {
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;
  private readonly decalCanvas: HTMLCanvasElement;
  private readonly decalCtx: CanvasRenderingContext2D;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cellSize: number;
  private readonly pxPerUnit: number;
  private evening = false;

  constructor(cols: number, rows: number, cellSize: number, evening: boolean) {
    this.cols = cols;
    this.rows = rows;
    this.cellSize = cellSize;
    this.evening = evening;
    this.pxPerUnit = 1.25;

    const w = Math.round(cols * cellSize * this.pxPerUnit);
    const h = Math.round(rows * cellSize * this.pxPerUnit);

    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d')!;

    this.decalCanvas = document.createElement('canvas');
    this.decalCanvas.width = w;
    this.decalCanvas.height = h;
    this.decalCtx = this.decalCanvas.getContext('2d')!;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  public setEvening(evening: boolean, maze?: Maze): void {
    this.evening = evening;
    this.compose(maze);
  }

  public clearDecals(maze?: Maze): void {
    this.decalCtx.clearRect(0, 0, this.decalCanvas.width, this.decalCanvas.height);
    this.compose(maze);
  }

  public compose(maze?: Maze): void {
    const g = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cw = w / this.cols;
    const ch = h / this.rows;

    // 1. Warm rounded stone pavers (no harsh graph-paper lines!)
    g.fillStyle = this.evening ? '#20283A' : '#C2B397';
    g.fillRect(0, 0, w, h);

    const dayPavers = ['#EAE0CC', '#E4D9C3', '#EDE4D2', '#DFD3BA'];
    const duskPavers = ['#333E54', '#2E384D', '#37435A', '#2B3548'];
    const palette = this.evening ? duskPavers : dayPavers;

    for (let r = 0; r < this.rows * 2; r++) {
      for (let c = 0; c < this.cols * 2; c++) {
        const tx = c * (cw * 0.5) + 1.4;
        const ty = r * (ch * 0.5) + 1.4;
        const tw = cw * 0.5 - 2.8;
        const th = ch * 0.5 - 2.8;

        const shadeIdx = (r * 7 + c * 11 + (r ^ c)) % palette.length;
        g.fillStyle = palette[shadeIdx]!;
        g.beginPath();
        g.roundRect(tx, ty, tw, th, 5);
        g.fill();

        // Subtle sunlit top-left bevel lip on every rounded paver
        g.strokeStyle = this.evening ? 'rgba(148, 163, 184, 0.14)' : 'rgba(255, 253, 248, 0.6)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.roundRect(tx + 0.8, ty + 0.8, tw - 1.6, th - 1.6, 4.5);
        g.stroke();
      }
    }

    // Subtle tactile mineral flecks
    g.fillStyle = this.evening ? 'rgba(255,255,255,0.025)' : 'rgba(122, 102, 74, 0.045)';
    for (let i = 0; i < 650; i++) {
      const sx = (i * 197 + 31) % w;
      const sy = (i * 313 + 53) % h;
      g.fillRect(sx, sy, 2, 2);
    }

    // 2. Soft recessed perimeter ambient occlusion along all 4 outer arena walls
    const ao = 38;
    const aoCol = this.evening ? 'rgba(8, 11, 20, 0.48)' : 'rgba(58, 46, 32, 0.28)';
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

    // 3. Baked soft contact Ambient Occlusion directly underneath every active interior wall!
    if (maze) {
      const px = this.pxPerUnit;
      const cs = this.cellSize * px;
      g.save();
      g.lineCap = 'round';
      const drawWallAO = (x1: number, y1: number, x2: number, y2: number) => {
        g.strokeStyle = this.evening ? 'rgba(6, 9, 16, 0.38)' : 'rgba(36, 26, 16, 0.24)';
        g.lineWidth = 40;
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();

        g.strokeStyle = this.evening ? 'rgba(4, 6, 12, 0.58)' : 'rgba(28, 20, 12, 0.38)';
        g.lineWidth = 22;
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
  }

  public stampTread(x: number, y: number, angle: number): void {
    const px = x * this.pxPerUnit;
    const py = y * this.pxPerUnit;
    const col = this.evening ? 'rgba(12, 16, 26, 0.38)' : 'rgba(98, 84, 66, 0.25)';

    for (const ctx of [this.decalCtx, this.ctx]) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);
      ctx.fillStyle = col;
      ctx.fillRect(-2.5, -18.5, 4.5, 6);
      ctx.fillRect(-2.5, 12.5, 4.5, 6);
      ctx.restore();
    }
    this.texture.needsUpdate = true;
  }

  public stampScorch(x: number, y: number, radius: number): void {
    const px = x * this.pxPerUnit;
    const py = y * this.pxPerUnit;
    const r = radius * this.pxPerUnit;
    for (const ctx of [this.decalCtx, this.ctx]) {
      const grad = ctx.createRadialGradient(px, py, r * 0.08, px, py, r);
      grad.addColorStop(0, 'rgba(26, 20, 16, 0.56)');
      grad.addColorStop(0.5, 'rgba(58, 44, 34, 0.26)');
      grad.addColorStop(1, 'rgba(58, 44, 34, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
  }
}
