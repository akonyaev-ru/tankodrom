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
    grad.addColorStop(0, '#85B67C');
    grad.addColorStop(0.5, '#72A56B');
    grad.addColorStop(1, '#5D8F58');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);
  } else if (theme === 'studio') {
    const grad = g.createRadialGradient(256, 220, 40, 256, 256, 380);
    grad.addColorStop(0, '#F5F1E8');
    grad.addColorStop(0.6, '#E4E9F0');
    grad.addColorStop(1, '#CED8E5');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);
  } else {
    // Cohesive warm dusk — arena floor ALSO switches to dusk slate so nothing clashes!
    const grad = g.createRadialGradient(256, 230, 50, 256, 256, 380);
    grad.addColorStop(0, '#2B354B');
    grad.addColorStop(0.6, '#1E2638');
    grad.addColorStop(1, '#141A28');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Sunlit dappled stylized meadow ground texture for the `courtyard` theme. */
export function createMeadowGroundTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;

  g.fillStyle = '#75A86C';
  g.fillRect(0, 0, 512, 512);

  // Soft sunlit dappled patches & subtle mowed bands
  for (let y = 0; y < 512; y += 64) {
    g.fillStyle = y % 128 === 0 ? 'rgba(255, 248, 210, 0.06)' : 'rgba(32, 74, 38, 0.05)';
    g.fillRect(0, y, 512, 64);
  }
  for (let i = 0; i < 42; i++) {
    const x = (i * 173 + 41) % 512;
    const y = (i * 251 + 89) % 512;
    const r = 24 + (i % 5) * 14;
    const patch = g.createRadialGradient(x, y, 2, x, y, r);
    patch.addColorStop(0, i % 2 === 0 ? 'rgba(202, 238, 165, 0.22)' : 'rgba(54, 104, 52, 0.16)');
    patch.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = patch;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // Tiny painterly grass flecks
  for (let i = 0; i < 180; i++) {
    const x = (i * 97 + 13) % 512;
    const y = (i * 193 + 29) % 512;
    g.fillStyle = i % 3 === 0 ? 'rgba(225, 248, 185, 0.35)' : 'rgba(45, 92, 48, 0.28)';
    g.fillRect(x, y, 3, 7);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  return tex;
}

/** Molded tactile painted-stone / ABS solid wall texture with subtle vertical AO gradient & panel seam. */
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
    grad.addColorStop(0, '#E4DDD0');
    grad.addColorStop(0.55, '#CFC6B6');
    grad.addColorStop(1, '#9E9687');
  } else {
    grad.addColorStop(0, '#6B7A8C');
    grad.addColorStop(0.5, '#596778');
    grad.addColorStop(1, '#3E4A58');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);

  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, 256, 128);

  // Subtle recessed architectural toy panel inset & bolt rivets
  g.strokeStyle = evening ? 'rgba(80, 72, 60, 0.22)' : 'rgba(20, 28, 38, 0.24)';
  g.lineWidth = 3;
  g.strokeRect(14, 18, 228, 90);
  bg.strokeStyle = '#383838';
  bg.lineWidth = 4;
  bg.strokeRect(14, 18, 228, 90);

  g.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(16, 106);
  g.lineTo(16, 20);
  g.lineTo(240, 20);
  g.stroke();

  // Subtle tactile matte noise specks
  for (let i = 0; i < 350; i++) {
    const x = (i * 73 + 19) % 256;
    const y = (i * 47 + 7) % 128;
    g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
    g.fillRect(x, y, 2, 2);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b);
  return { map, bumpMap };
}

/** Soft radial glow texture for additive-blended bloom on bullets, sparks, portals, and flashes. */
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

  g.fillStyle = '#2B3547';
  g.beginPath();
  g.roundRect(10, 10, 236, 236, 30);
  g.fill();

  g.strokeStyle = '#64748B';
  g.lineWidth = 6;
  g.beginPath();
  g.roundRect(14, 14, 228, 228, 26);
  g.stroke();

  for (let i = 0; i < 3; i++) {
    const cx = 62 + i * 58;
    g.save();
    g.strokeStyle = 'rgba(250, 204, 21, 0.35)';
    g.lineWidth = 28;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(cx - 22, 58);
    g.lineTo(cx + 22, 128);
    g.lineTo(cx - 22, 198);
    g.stroke();

    const grad = g.createLinearGradient(cx - 22, 58, cx + 22, 198);
    grad.addColorStop(0, '#FEF08A');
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
  const bright = color === 'cyan' ? '#A5F3FC' : '#F5D0FE';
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
    g.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    g.lineWidth = 7;
    g.lineCap = 'round';
    g.beginPath();
    for (let t = 0.2; t <= 1; t += 0.05) {
      const r = t * 102;
      const a = t * 2.55;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (t <= 0.21) g.moveTo(x, y);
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
  grad.addColorStop(0, 'rgba(24, 24, 30, 0.54)');
  grad.addColorStop(0.58, 'rgba(24, 24, 30, 0.22)');
  grad.addColorStop(1, 'rgba(24, 24, 30, 0)');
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
 * 1) Base tile layer + dynamically re-baked soft Ambient Occlusion creases under every active wall/post
 * 2) Persistent decal layer (rubber tread marks & explosion scorches) preserved cleanly when bricks shatter!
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

  /** Re-bakes base tiles + crisp grounded wall Ambient Occlusion + overlays live tread/scorch decals. */
  public compose(maze?: Maze): void {
    const g = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cw = w / this.cols;
    const ch = h / this.rows;

    // 1. Cohesive tiles matched to current environment mood
    const tileA = this.evening ? '#333D52' : '#ECE3D0';
    const tileB = this.evening ? '#2E374B' : '#E5DBC6';
    const grout = this.evening ? 'rgba(15, 20, 32, 0.5)' : 'rgba(154, 138, 112, 0.34)';
    const hi = this.evening ? 'rgba(148, 163, 184, 0.14)' : 'rgba(255, 253, 246, 0.52)';

    for (let r = 0; r < this.rows * 2; r++) {
      for (let c = 0; c < this.cols * 2; c++) {
        const tx = c * (cw * 0.5);
        const ty = r * (ch * 0.5);
        const tw = cw * 0.5;
        const th = ch * 0.5;
        g.fillStyle = (r + c) % 2 === 0 ? tileA : tileB;
        g.fillRect(tx, ty, tw, th);

        g.strokeStyle = grout;
        g.lineWidth = 1.4;
        g.strokeRect(tx + 0.7, ty + 0.7, tw - 1.4, th - 1.4);

        g.strokeStyle = hi;
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(tx + 2, ty + th - 2);
        g.lineTo(tx + 2, ty + 2);
        g.lineTo(tx + tw - 2, ty + 2);
        g.stroke();
      }
    }

    // Subtle micro-speck tactile surface finish
    g.fillStyle = this.evening ? 'rgba(255,255,255,0.025)' : 'rgba(120, 102, 76, 0.04)';
    for (let i = 0; i < 600; i++) {
      const sx = (i * 197 + 31) % w;
      const sy = (i * 313 + 53) % h;
      g.fillRect(sx, sy, 2, 2);
    }

    // 2. Soft recessed perimeter ambient occlusion along all 4 outer arena walls
    const ao = 34;
    const aoCol = this.evening ? 'rgba(8, 11, 20, 0.45)' : 'rgba(62, 52, 38, 0.24)';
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
        // Wide soft contact halo
        g.strokeStyle = this.evening ? 'rgba(6, 9, 16, 0.34)' : 'rgba(54, 42, 28, 0.16)';
        g.lineWidth = 34;
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();

        // Tight dark base crease right where wall meets floor
        g.strokeStyle = this.evening ? 'rgba(4, 6, 12, 0.55)' : 'rgba(44, 34, 22, 0.28)';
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
    const col = this.evening ? 'rgba(12, 16, 26, 0.36)' : 'rgba(98, 84, 66, 0.24)';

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
