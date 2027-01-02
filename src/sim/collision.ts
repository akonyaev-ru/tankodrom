import {
  TANK_CAPSULE_RADIUS,
  TANK_CAPSULE_SPINE,
  TANK_HALF_LEN,
  TANK_HALF_WID,
  type Maze,
  type TankState,
  type Portal,
} from './types';
import { computeTankStats } from './tankStats';

export interface WallSegment {
  horiz: boolean;
  r: number;
  c: number;
  kind: 'solid' | 'crackable';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SweepHit {
  t: number; // fraction in [0, 1]
  x: number;
  y: number;
  nx: number;
  ny: number;
  kind: 'wall' | 'portal' | 'tank';
  wall?: WallSegment;
  portal?: Portal;
  tankId?: number;
}

const EPS = 1e-4;

/** Collects active solid/crackable wall segments overlapping a bounding box. */
export function queryNearbyWalls(
  maze: Maze,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  pad: number,
): WallSegment[] {
  const cs = maze.cellSize;
  const c0 = Math.max(0, Math.floor((minX - pad) / cs));
  const c1 = Math.min(maze.cols - 1, Math.floor((maxX + pad) / cs));
  const r0 = Math.max(0, Math.floor((minY - pad) / cs));
  const r1 = Math.min(maze.rows - 1, Math.floor((maxY + pad) / cs));

  const out: WallSegment[] = [];

  const hr0 = Math.max(0, r0);
  const hr1 = Math.min(maze.rows, r1 + 1);
  for (let r = hr0; r <= hr1; r++) {
    const rowArr = maze.hWalls[r]!;
    for (let c = c0; c <= c1; c++) {
      const edge = rowArr[c]!;
      if (edge.kind === 'solid' || edge.kind === 'crackable') {
        out.push({
          horiz: true,
          r,
          c,
          kind: edge.kind,
          x1: c * cs,
          y1: r * cs,
          x2: (c + 1) * cs,
          y2: r * cs,
        });
      }
    }
  }

  const vc0 = Math.max(0, c0);
  const vc1 = Math.min(maze.cols, c1 + 1);
  for (let r = r0; r <= r1; r++) {
    const rowArr = maze.vWalls[r]!;
    for (let c = vc0; c <= vc1; c++) {
      const edge = rowArr[c]!;
      if (edge.kind === 'solid' || edge.kind === 'crackable') {
        out.push({
          horiz: false,
          r,
          c,
          kind: edge.kind,
          x1: c * cs,
          y1: r * cs,
          x2: c * cs,
          y2: (r + 1) * cs,
        });
      }
    }
  }

  return out;
}

/** Ray-vs-circle intersection returning earliest t in [0, 1] and outward normal. */
function sweepPointVsCircle(
  x0: number,
  y0: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  r: number,
): { t: number; nx: number; ny: number } | null {
  const fx = x0 - cx;
  const fy = y0 - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return null;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;

  // Already overlapping: push out only if moving inward
  if (c <= 0) {
    const dist = Math.hypot(fx, fy);
    if (dist < 1e-8) return null;
    const nx = fx / dist;
    const ny = fy / dist;
    if (dx * nx + dy * ny < 0) {
      return { t: 0, nx, ny };
    }
    return null;
  }

  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0 || t > 1) return null;
  const hx = x0 + dx * t - cx;
  const hy = y0 + dy * t - cy;
  const len = Math.hypot(hx, hy) || 1;
  return { t, nx: hx / len, ny: hy / len };
}

/**
 * Exact swept circle (radius `entityR`) vs orthogonal capsule wall segment `(x1,y1)-(x2,y2)`
 * with wall half-thickness `maze.wallHalf`.
 * Minkowski sum = stadium of radius `R = wallHalf + entityR` around the segment!
 */
function sweepCircleVsWall(
  x0: number,
  y0: number,
  dx: number,
  dy: number,
  wall: WallSegment,
  R: number,
): { t: number; nx: number; ny: number } | null {
  let bestT = 2;
  let bestNx = 0;
  let bestNy = 0;

  if (wall.horiz) {
    const wy = wall.y1;
    // Test top & bottom flat faces (y = wy - R and y = wy + R) for x in [x1, x2]
    if (Math.abs(dy) > 1e-9) {
      for (const side of [-1, 1] as const) {
        const planeY = wy + side * R;
        // Must approach from outside
        if (dy * side >= 0) continue;
        const t = (planeY - y0) / dy;
        if (t >= 0 && t <= 1 && t < bestT) {
          const hx = x0 + dx * t;
          if (hx >= wall.x1 - EPS && hx <= wall.x2 + EPS) {
            bestT = t;
            bestNx = 0;
            bestNy = side;
          }
        }
      }
    }
    // Also handle starting slightly inside the flat slab and moving deeper
    if (x0 >= wall.x1 && x0 <= wall.x2 && Math.abs(y0 - wy) < R) {
      const side = y0 >= wy ? 1 : -1;
      if (dy * side < 0 && 0 < bestT) {
        bestT = 0;
        bestNx = 0;
        bestNy = side;
      }
    }
  } else {
    const wx = wall.x1;
    if (Math.abs(dx) > 1e-9) {
      for (const side of [-1, 1] as const) {
        const planeX = wx + side * R;
        if (dx * side >= 0) continue;
        const t = (planeX - x0) / dx;
        if (t >= 0 && t <= 1 && t < bestT) {
          const hy = y0 + dy * t;
          if (hy >= wall.y1 - EPS && hy <= wall.y2 + EPS) {
            bestT = t;
            bestNx = side;
            bestNy = 0;
          }
        }
      }
    }
    if (y0 >= wall.y1 && y0 <= wall.y2 && Math.abs(x0 - wx) < R) {
      const side = x0 >= wx ? 1 : -1;
      if (dx * side < 0 && 0 < bestT) {
        bestT = 0;
        bestNx = side;
        bestNy = 0;
      }
    }
  }

  // Test the two rounded endpoint posts
  const hitA = sweepPointVsCircle(x0, y0, dx, dy, wall.x1, wall.y1, R);
  if (hitA && hitA.t < bestT) {
    bestT = hitA.t;
    bestNx = hitA.nx;
    bestNy = hitA.ny;
  }
  const hitB = sweepPointVsCircle(x0, y0, dx, dy, wall.x2, wall.y2, R);
  if (hitB && hitB.t < bestT) {
    bestT = hitB.t;
    bestNx = hitB.nx;
    bestNy = hitB.ny;
  }

  if (bestT <= 1) {
    return { t: bestT, nx: bestNx, ny: bestNy };
  }
  return null;
}

/** Ray-vs-OBB (tank body expanded by projectile radius) using exact local-space slab test. */
export function sweepCircleVsTankOBB(
  x0: number,
  y0: number,
  dx: number,
  dy: number,
  tank: TankState,
  projRadius: number,
): { t: number; nx: number; ny: number } | null {
  const cos = Math.cos(tank.angle);
  const sin = Math.sin(tank.angle);
  // Transform segment into tank-local coordinates
  const rx = x0 - tank.x;
  const ry = y0 - tank.y;
  const lx0 = rx * cos + ry * sin;
  const ly0 = -rx * sin + ry * cos;
  const ldx = dx * cos + dy * sin;
  const ldy = -dx * sin + dy * cos;

  const scale = computeTankStats(tank.skin).hitboxScale;
  const hx = TANK_HALF_LEN * scale + projRadius - 1.5; // slight forgiving margin
  const hy = TANK_HALF_WID * scale + projRadius - 1.5;

  let tMin = 0;
  let tMax = 1;
  let hitAxis = -1;
  let hitSign = 0;

  // X slab
  if (Math.abs(ldx) < 1e-9) {
    if (lx0 < -hx || lx0 > hx) return null;
  } else {
    let t1 = (-hx - lx0) / ldx;
    let t2 = (hx - lx0) / ldx;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitAxis = 0;
      hitSign = sign;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Y slab
  if (Math.abs(ldy) < 1e-9) {
    if (ly0 < -hy || ly0 > hy) return null;
  } else {
    let t1 = (-hy - ly0) / ldy;
    let t2 = (hy - ly0) / ldy;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitAxis = 1;
      hitSign = sign;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (tMin < 0 || tMin > 1) return null;
  // Local normal -> world normal
  const lnx = hitAxis === 0 ? hitSign : 0;
  const lny = hitAxis === 1 ? hitSign : 0;
  let nx = lnx * cos - lny * sin;
  let ny = lnx * sin + lny * cos;
  if (hitAxis === -1) {
    // Started inside OBB
    const len = Math.hypot(rx, ry) || 1;
    nx = rx / len;
    ny = ry / len;
  }
  return { t: tMin, nx, ny };
}

/**
 * Single swept CCD query along (x0, y0) -> (x0 + dx, y0 + dy) against maze walls,
 * optional portals, and optional tanks.
 */
export function sweepSegment(
  maze: Maze,
  x0: number,
  y0: number,
  dx: number,
  dy: number,
  radius: number,
  options?: {
    checkPortals?: boolean;
    tanks?: readonly TankState[];
    ignoreTankId?: number | null;
  },
): SweepHit | null {
  const minX = Math.min(x0, x0 + dx);
  const maxX = Math.max(x0, x0 + dx);
  const minY = Math.min(y0, y0 + dy);
  const maxY = Math.max(y0, y0 + dy);
  const R = maze.wallHalf + radius;

  const walls = queryNearbyWalls(maze, minX, minY, maxX, maxY, R + 2);
  let best: SweepHit | null = null;

  for (const wall of walls) {
    const hit = sweepCircleVsWall(x0, y0, dx, dy, wall, R);
    if (hit && (!best || hit.t < best.t)) {
      best = {
        t: hit.t,
        x: x0 + dx * hit.t,
        y: y0 + dy * hit.t,
        nx: hit.nx,
        ny: hit.ny,
        kind: 'wall',
        wall,
      };
    }
  }

  if (options?.checkPortals) {
    for (const portal of maze.portals) {
      const hit = sweepPointVsCircle(x0, y0, dx, dy, portal.x, portal.y, portal.radius * 0.72 + radius * 0.4);
      if (hit && (!best || hit.t < best.t)) {
        best = {
          t: hit.t,
          x: x0 + dx * hit.t,
          y: y0 + dy * hit.t,
          nx: hit.nx,
          ny: hit.ny,
          kind: 'portal',
          portal,
        };
      }
    }
  }

  if (options?.tanks) {
    for (const tank of options.tanks) {
      if (!tank.alive) continue;
      if (options.ignoreTankId !== undefined && options.ignoreTankId === tank.id) continue;
      const hit = sweepCircleVsTankOBB(x0, y0, dx, dy, tank, radius);
      if (hit && (!best || hit.t < best.t)) {
        best = {
          t: hit.t,
          x: x0 + dx * hit.t,
          y: y0 + dy * hit.t,
          nx: hit.nx,
          ny: hit.ny,
          kind: 'tank',
          tankId: tank.id,
        };
      }
    }
  }

  return best;
}

export interface TracePoint {
  x: number;
  y: number;
  jumped?: boolean;
}

export interface RayTraceResult {
  points: TracePoint[];
  hitTankId: number | null;
  hitWall: WallSegment | null;
  hitSelf: boolean;
  bounces: number;
  portalHops: number;
}

/**
 * Shared multi-bounce ray tracer used by:
 * 1) Laser weapon aim preview & firing
 * 2) AI ricochet aiming & bullet danger prediction!
 * Guarantees zero infinite loops via hard `maxSegments` budget.
 */
export function traceRay(
  maze: Maze,
  startX: number,
  startY: number,
  dirX: number,
  dirY: number,
  maxDistance: number,
  maxSegments: number,
  radius: number,
  tanks: readonly TankState[],
  ownerTankId: number | null,
  stopOnCrackable = false,
): RayTraceResult {
  const len = Math.hypot(dirX, dirY) || 1;
  let vx = dirX / len;
  let vy = dirY / len;
  let cx = startX;
  let cy = startY;
  let remDist = maxDistance;
  let bounces = 0;
  let portalHops = 0;
  let ignoreSelf = true;
  let ignorePortalId = -1;

  const points: TracePoint[] = [{ x: cx, y: cy }];

  for (let seg = 0; seg < maxSegments && remDist > 1; seg++) {
    const hit = sweepSegment(maze, cx, cy, vx * remDist, vy * remDist, radius, {
      checkPortals: true,
      tanks,
      ignoreTankId: ignoreSelf ? ownerTankId : null,
    });

    if (!hit) {
      points.push({ x: cx + vx * remDist, y: cy + vy * remDist });
      return { points, hitTankId: null, hitWall: null, hitSelf: false, bounces, portalHops };
    }

    const travel = Math.hypot(hit.x - cx, hit.y - cy);
    remDist = Math.max(0, remDist - travel);
    points.push({ x: hit.x, y: hit.y });

    if (hit.kind === 'tank') {
      return {
        points,
        hitTankId: hit.tankId ?? null,
        hitWall: null,
        hitSelf: ownerTankId !== null && hit.tankId === ownerTankId,
        bounces,
        portalHops,
      };
    }

    if (hit.kind === 'portal' && hit.portal) {
      if (hit.portal.id === ignorePortalId) {
        // Step slightly past current portal trigger
        cx = hit.x + vx * (hit.portal.radius + 4);
        cy = hit.y + vy * (hit.portal.radius + 4);
        ignorePortalId = -1;
        continue;
      }
      const dest = maze.portals.find((p) => p.id === hit.portal!.targetId);
      if (!dest) break;
      portalHops++;
      ignoreSelf = false;
      ignorePortalId = dest.id;
      cx = dest.x + vx * (dest.radius + radius + 3);
      cy = dest.y + vy * (dest.radius + radius + 3);
      points.push({ x: cx, y: cy, jumped: true });
      continue;
    }

    if (hit.kind === 'wall' && hit.wall) {
      if (stopOnCrackable && hit.wall.kind === 'crackable') {
        return { points, hitTankId: null, hitWall: hit.wall, hitSelf: false, bounces, portalHops };
      }
      const dot = vx * hit.nx + vy * hit.ny;
      vx -= 2 * dot * hit.nx;
      vy -= 2 * dot * hit.ny;
      const nlen = Math.hypot(vx, vy) || 1;
      vx /= nlen;
      vy /= nlen;
      cx = hit.x + hit.nx * 0.25;
      cy = hit.y + hit.ny * 0.25;
      bounces++;
      ignoreSelf = false;
      ignorePortalId = -1;
    }
  }

  return { points, hitTankId: null, hitWall: null, hitSelf: false, bounces, portalHops };
}

/**
 * Resolves tank capsule (front + rear rounded circles along tank spine) vs maze walls.
 * Provides smooth corner sliding and rotation nudge so turning near walls never snags.
 */
export function resolveTankWalls(maze: Maze, tank: TankState): boolean {
  const scale = computeTankStats(tank.skin).hitboxScale;
  const capRadius = TANK_CAPSULE_RADIUS * scale;
  const capSpine = TANK_CAPSULE_SPINE * scale;
  const pad = maze.wallHalf + capRadius;
  const maxReach = capSpine + pad + 4;
  const walls = queryNearbyWalls(
    maze,
    tank.x - maxReach,
    tank.y - maxReach,
    tank.x + maxReach,
    tank.y + maxReach,
    4,
  );

  let collided = false;
  const cos = Math.cos(tank.angle);
  const sin = Math.sin(tank.angle);
  const offsets = [-capSpine, 0, capSpine];

  // 3 solver iterations cleanly handle tight corners
  for (let iter = 0; iter < 3; iter++) {
    let movedThisIter = false;
    for (const off of offsets) {
      const px = tank.x + cos * off;
      const py = tank.y + sin * off;
      for (const wall of walls) {
        let cx: number;
        let cy: number;
        if (wall.horiz) {
          cx = Math.max(wall.x1, Math.min(wall.x2, px));
          cy = wall.y1;
        } else {
          cx = wall.x1;
          cy = Math.max(wall.y1, Math.min(wall.y2, py));
        }
        const dx = px - cx;
        const dy = py - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 < pad * pad) {
          const d = Math.sqrt(d2);
          let nx: number;
          let ny: number;
          if (d > 1e-6) {
            nx = dx / d;
            ny = dy / d;
          } else {
            nx = wall.horiz ? 0 : 1;
            ny = wall.horiz ? 1 : 0;
          }
          const push = pad - d + 0.02;
          tank.x += nx * push;
          tank.y += ny * push;
          collided = true;
          movedThisIter = true;
        }
      }
    }
    if (!movedThisIter) break;
  }

  // Hard clamp inside outer arena boundaries
  const minBound = maze.wallHalf + capRadius + 0.5;
  const maxX = maze.cols * maze.cellSize - minBound;
  const maxY = maze.rows * maze.cellSize - minBound;
  tank.x = Math.max(minBound, Math.min(maxX, tank.x));
  tank.y = Math.max(minBound, Math.min(maxY, tank.y));

  return collided;
}

/** Resolves elastic separation between two alive tanks so they never overlap or glue together. */
export function resolveTankPair(a: TankState, b: TankState): void {
  if (!a.alive || !b.alive) return;
  const rA = TANK_CAPSULE_RADIUS * computeTankStats(a.skin).hitboxScale + 2;
  const rB = TANK_CAPSULE_RADIUS * computeTankStats(b.skin).hitboxScale + 2;
  const minDist = rA + rB;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d2 = dx * dx + dy * dy;
  if (d2 < minDist * minDist && d2 > 1e-8) {
    const d = Math.sqrt(d2);
    const push = (minDist - d) * 0.5;
    const nx = dx / d;
    const ny = dy / d;
    a.x -= nx * push;
    a.y -= ny * push;
    b.x += nx * push;
    b.y += ny * push;
  }
}

/** Clamps a point cleanly inside a cell if needed. */
export function worldToCell(maze: Maze, x: number, y: number): { col: number; row: number } {
  return {
    col: Math.max(0, Math.min(maze.cols - 1, Math.floor(x / maze.cellSize))),
    row: Math.max(0, Math.min(maze.rows - 1, Math.floor(y / maze.cellSize))),
  };
}
