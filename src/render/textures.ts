import * as THREE from 'three';
import type { DecalStyle, WeaponType } from '../sim/types';

/** Procedural warm honey-birch woodgrain texture matching the tabletop frame in the reference. */
export function createBirchWoodTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;

  const grad = g.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#CFA675');
  grad.addColorStop(0.5, '#C49764');
  grad.addColorStop(1, '#CC9F6E');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 200; i++) {
    const y = (i / 200) * 512;
    g.strokeStyle = i % 3 === 0 ? 'rgba(116, 74, 34, 0.22)' : 'rgba(255, 232, 198, 0.16)';
    g.lineWidth = 1 + (i % 4) * 0.9;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 48) {
      const wave = Math.sin(x * 0.014 + i * 0.42) * 3.8;
      g.lineTo(x, y + wave);
    }
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

/** Procedural rich terracotta brick albedo + bump map (intact and cracked versions). */
export function createBrickTextures(cracked: boolean): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 256;
  const h = 128;

  const albedo = document.createElement('canvas');
  albedo.width = w;
  albedo.height = h;
  const ag = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = w;
  bump.height = h;
  const bg = bump.getContext('2d')!;

  // Deep dark mortar base for crisp LEGO/toy brick separation
  ag.fillStyle = '#3E1A0C';
  ag.fillRect(0, 0, w, h);
  bg.fillStyle = '#181818';
  bg.fillRect(0, 0, w, h);

  const rows = 4;
  const cols = 4;
  const rh = h / rows;
  const cw = w / cols;
  const mortar = 5;

  const shades = ['#B85028', '#C55A2F', '#A64622', '#BC532B', '#AE4A25'];

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + offset + mortar * 0.5;
      const y = r * rh + mortar * 0.5;
      const bw = cw - mortar;
      const bh = rh - mortar;
      const shade = shades[(r * 7 + c * 3 + 16) % shades.length]!;

      ag.fillStyle = shade;
      ag.beginPath();
      ag.roundRect(x, y, bw, bh, 3.5);
      ag.fill();

      // Subtle bevel highlight + bottom shade per brick
      ag.fillStyle = 'rgba(255, 200, 160, 0.24)';
      ag.fillRect(x + 2, y + 1.5, bw - 4, 3);
      ag.fillStyle = 'rgba(42, 14, 5, 0.28)';
      ag.fillRect(x + 2, y + bh - 4, bw - 4, 3);

      bg.fillStyle = '#E2E2E2';
      bg.beginPath();
      bg.roundRect(x, y, bw, bh, 3.5);
      bg.fill();
    }
  }

  if (cracked) {
    const drawCrack = (ctx: CanvasRenderingContext2D, color: string, width: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(w * 0.24, 0);
      ctx.lineTo(w * 0.35, h * 0.34);
      ctx.lineTo(w * 0.5, h * 0.48);
      ctx.lineTo(w * 0.42, h * 0.8);
      ctx.lineTo(w * 0.56, h);
      ctx.moveTo(w * 0.5, h * 0.48);
      ctx.lineTo(w * 0.72, h * 0.32);
      ctx.lineTo(w * 0.8, h * 0.65);
      ctx.moveTo(w * 0.35, h * 0.34);
      ctx.lineTo(w * 0.14, h * 0.58);
      ctx.stroke();
    };
    drawCrack(ag, '#1C0903', 6);
    drawCrack(ag, '#461C0D', 2.4);
    drawCrack(bg, '#000000', 8);
  }

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

/** Top-cap brick row texture so horizontal & vertical brick tops look like crisp 2-course brick ledges. */
export function createBrickTopTexture(cracked: boolean): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;

  g.fillStyle = '#3E1A0C';
  g.fillRect(0, 0, w, h);

  const cols = 4;
  const cw = w / cols;
  const mortar = 5;
  const shades = ['#C95F34', '#BA522A', '#CE6438', '#B64F27'];

  for (let i = 0; i < cols; i++) {
    const x = i * cw + mortar * 0.5;
    g.fillStyle = shades[i % shades.length]!;
    g.beginPath();
    g.roundRect(x, 4, cw - mortar, h - 8, 4);
    g.fill();
    g.fillStyle = 'rgba(255, 212, 178, 0.25)';
    g.fillRect(x + 3, 6, cw - mortar - 6, 4);
  }

  if (cracked) {
    g.strokeStyle = '#1E0A04';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(w * 0.42, 0);
    g.lineTo(w * 0.5, h * 0.5);
    g.lineTo(w * 0.46, h);
    g.moveTo(w * 0.5, h * 0.5);
    g.lineTo(w * 0.65, h * 0.28);
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp golden-yellow chevron boost pad texture matching docs/reference-visual.jpg. */
export function createBoostTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 256);

  for (let i = 0; i < 3; i++) {
    const cx = 56 + i * 62;
    g.save();
    // Dark amber outline / grounded shadow
    g.strokeStyle = 'rgba(138, 86, 8, 0.62)';
    g.lineWidth = 30;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(cx - 24, 52);
    g.lineTo(cx + 24, 130);
    g.lineTo(cx - 24, 208);
    g.stroke();

    // Vivid golden chevron fill
    const grad = g.createLinearGradient(cx - 24, 50, cx + 24, 206);
    grad.addColorStop(0, '#FEF08A');
    grad.addColorStop(0.45, '#FACC15');
    grad.addColorStop(1, '#EAB308');
    g.strokeStyle = grad;
    g.lineWidth = 22;
    g.beginPath();
    g.moveTo(cx - 24, 50);
    g.lineTo(cx + 24, 128);
    g.lineTo(cx - 24, 206);
    g.stroke();

    g.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(cx - 22, 54);
    g.lineTo(cx + 20, 128);
    g.lineTo(cx - 22, 202);
    g.stroke();
    g.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft radial contact shadow texture for grounding tanks & crates cleanly on the tray floor. */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 10, 64, 64, 62);
  grad.addColorStop(0, 'rgba(38, 28, 16, 0.48)');
  grad.addColorStop(0.58, 'rgba(38, 28, 16, 0.22)');
  grad.addColorStop(1, 'rgba(38, 28, 16, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

/** Creates a crisp molded decal texture applied to the top of a tank's hull. */
export function createTankDecalTexture(decal: DecalStyle, accentHex: string): THREE.CanvasTexture | null {
  if (decal === 'none') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 128);
  g.fillStyle = accentHex;
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 3;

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

/** Creates an unmistakable top-face icon texture for each weapon pickup crate. */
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

/** Persistent floor canvas with warm molded cream ABS tiles, subtle inner tray AO vignette, tread tracks & blast scorches. */
export class FloorDecalSurface {
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;
  private readonly cols: number;
  private readonly rows: number;
  private readonly worldW: number;
  private readonly worldH: number;
  private readonly pxPerUnit: number;

  constructor(cols: number, rows: number, cellSize: number) {
    this.cols = cols;
    this.rows = rows;
    this.worldW = cols * cellSize;
    this.worldH = rows * cellSize;
    this.pxPerUnit = 1.25;

    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.round(this.worldW * this.pxPerUnit);
    this.canvas.height = Math.round(this.worldH * this.pxPerUnit);
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;

    this.resetBase();
  }

  public resetBase(): void {
    const g = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cw = w / this.cols;
    const ch = h / this.rows;

    // Rich warm cream ABS tray floor (matches docs/reference-visual.jpg)
    g.fillStyle = '#E4D8BE';
    g.fillRect(0, 0, w, h);

    for (let r = 0; r < this.rows * 2; r++) {
      for (let c = 0; c < this.cols * 2; c++) {
        const tx = c * (cw * 0.5);
        const ty = r * (ch * 0.5);
        const tw = cw * 0.5;
        const th = ch * 0.5;
        g.fillStyle = (r + c) % 2 === 0 ? '#E6DAC2' : '#E1D4BA';
        g.fillRect(tx, ty, tw, th);

        // Crisp recessed molded tile seam
        g.strokeStyle = 'rgba(148, 129, 100, 0.52)';
        g.lineWidth = 1.8;
        g.strokeRect(tx + 0.9, ty + 0.9, tw - 1.8, th - 1.8);

        g.strokeStyle = 'rgba(255, 250, 238, 0.45)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(tx + 2.5, ty + th - 2.5);
        g.lineTo(tx + 2.5, ty + 2.5);
        g.lineTo(tx + tw - 2.5, ty + 2.5);
        g.stroke();
      }
    }

    // Soft recessed ambient occlusion shadow along all 4 inner edges of the plastic tray
    const aoDepth = 36;
    const topGrad = g.createLinearGradient(0, 0, 0, aoDepth);
    topGrad.addColorStop(0, 'rgba(92, 74, 48, 0.28)');
    topGrad.addColorStop(1, 'rgba(92, 74, 48, 0)');
    g.fillStyle = topGrad;
    g.fillRect(0, 0, w, aoDepth);

    const leftGrad = g.createLinearGradient(0, 0, aoDepth, 0);
    leftGrad.addColorStop(0, 'rgba(92, 74, 48, 0.24)');
    leftGrad.addColorStop(1, 'rgba(92, 74, 48, 0)');
    g.fillStyle = leftGrad;
    g.fillRect(0, 0, aoDepth, h);

    const botGrad = g.createLinearGradient(0, h, 0, h - aoDepth * 0.7);
    botGrad.addColorStop(0, 'rgba(92, 74, 48, 0.16)');
    botGrad.addColorStop(1, 'rgba(92, 74, 48, 0)');
    g.fillStyle = botGrad;
    g.fillRect(0, h - aoDepth * 0.7, w, aoDepth * 0.7);

    const rightGrad = g.createLinearGradient(w, 0, w - aoDepth * 0.7, 0);
    rightGrad.addColorStop(0, 'rgba(92, 74, 48, 0.16)');
    rightGrad.addColorStop(1, 'rgba(92, 74, 48, 0)');
    g.fillStyle = rightGrad;
    g.fillRect(w - aoDepth * 0.7, 0, aoDepth * 0.7, h);

    this.texture.needsUpdate = true;
  }

  public stampTread(x: number, y: number, angle: number): void {
    const g = this.ctx;
    const px = x * this.pxPerUnit;
    const py = y * this.pxPerUnit;
    g.save();
    g.translate(px, py);
    g.rotate(angle);
    g.fillStyle = 'rgba(104, 88, 66, 0.28)';
    g.fillRect(-2.5, -19, 4.5, 6.5);
    g.fillRect(-2.5, 12.5, 4.5, 6.5);
    g.restore();
    this.texture.needsUpdate = true;
  }

  public stampScorch(x: number, y: number, radius: number): void {
    const g = this.ctx;
    const px = x * this.pxPerUnit;
    const py = y * this.pxPerUnit;
    const r = radius * this.pxPerUnit;
    const grad = g.createRadialGradient(px, py, r * 0.08, px, py, r);
    grad.addColorStop(0, 'rgba(42, 30, 20, 0.52)');
    grad.addColorStop(0.5, 'rgba(72, 54, 38, 0.26)');
    grad.addColorStop(1, 'rgba(72, 54, 38, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(px, py, r, 0, Math.PI * 2);
    g.fill();
    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
  }
}
