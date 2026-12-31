import {
  CELL_SIZE,
  MINE_TRIGGER_RADIUS,
  MUZZLE_LEN,
  TANK_CAPSULE_RADIUS,
  type BotArchetype,
  type SimState,
  type TankInput,
  type TankState,
} from '../sim/types';
import { computeFlowField, getFlowWaypoint, type FlowField } from '../sim/flowfield';
import { sweepSegment, traceRay, worldToCell } from '../sim/collision';
import { SeededRNG } from '../sim/prng';

export interface ArchetypeProfile {
  label: string;
  description: string;
  decisionHz: number;
  maxAimBounces: number;
  aimRayCount: number;
  aimJitterRad: number;
  reactionDelay: number;
  dodgeEnabled: boolean;
  crackableCost: number;
  preferCrates: number;
}

export const BOT_PROFILES: Record<BotArchetype, ArchetypeProfile> = {
  rookie: {
    label: 'Новичок',
    description: 'Стреляет по прямой, не рикошетит, прощает ошибки',
    decisionHz: 6,
    maxAimBounces: 0,
    aimRayCount: 16,
    aimJitterRad: 0.18,
    reactionDelay: 0.36,
    dodgeEnabled: false,
    crackableCost: 6.5,
    preferCrates: 0.5,
  },
  tactician: {
    label: 'Тактик',
    description: 'Использует порталы, уклоняется и бьёт с 1 рикошетом',
    decisionHz: 9,
    maxAimBounces: 1,
    aimRayCount: 28,
    aimJitterRad: 0.08,
    reactionDelay: 0.2,
    dodgeEnabled: true,
    crackableCost: 2.6,
    preferCrates: 1.2,
  },
  sniper: {
    label: 'Снайпер',
    description: 'Рассчитывает до 2 рикошетов и охотится за лазером',
    decisionHz: 10,
    maxAimBounces: 2,
    aimRayCount: 40,
    aimJitterRad: 0.04,
    reactionDelay: 0.15,
    dodgeEnabled: true,
    crackableCost: 3.0,
    preferCrates: 1.5,
  },
  berserk: {
    label: 'Берсерк',
    description: 'Проламывает кирпичные стены и идёт в плотный прессинг',
    decisionHz: 10,
    maxAimBounces: 1,
    aimRayCount: 32,
    aimJitterRad: 0.07,
    reactionDelay: 0.13,
    dodgeEnabled: true,
    crackableCost: 1.5,
    preferCrates: 1.0,
  },
};

interface BotMemory {
  lastSeed: number;
  thinkTimer: number;
  shootHoldTimer: number;
  desiredAngle: number | null;
  wantFire: boolean;
  waypoint: { x: number; y: number; viaCrackable: boolean; nextCol: number; nextRow: number } | null;
  lastPosX: number;
  lastPosY: number;
  stuckTimer: number;
  unstuckTimer: number;
  unstuckDir: number;
  backupTimer: number;
  cachedField: { goalKey: number; mazeVersion: number; field: FlowField } | null;
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function pointSegDistance(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-8) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * Multi-bot AI controller operating on read-only SimState and reusing `traceRay` + `FlowField`
 * from `src/sim/`.
 * - 60 Hz active bullet-corridor & self-ricochet avoidance
 * - Doorway-centered corridor steering (no corner-post grinding)
 * - Strict anti-self-kill verification before every shot & safe angled crackable-wall breaching
 */
export class BotController {
  private memories = new Map<number, BotMemory>();
  private rng = new SeededRNG(424242);

  public reset(): void {
    this.memories.clear();
  }

  private getMemory(state: SimState, tank: TankState): BotMemory {
    let mem = this.memories.get(tank.id);
    if (!mem || mem.lastSeed !== state.maze.seed) {
      mem = {
        lastSeed: state.maze.seed,
        thinkTimer: 0,
        shootHoldTimer: 0,
        desiredAngle: null,
        wantFire: false,
        waypoint: null,
        lastPosX: tank.x,
        lastPosY: tank.y,
        stuckTimer: 0,
        unstuckTimer: 0,
        unstuckDir: 1,
        backupTimer: 0,
        cachedField: null,
      };
      this.memories.set(tank.id, mem);
    }
    return mem;
  }

  /**
   * 60 Hz continuous danger scan: checks whether any bullet (including own bounced bullets)
   * will pass close to the tank's current or near-future position, and returns a clean escape vector.
   */
  private computeBulletDodge(
    state: SimState,
    tank: TankState,
    dodgeEnemyBullets: boolean,
  ): { x: number; y: number } | null {
    const predX = tank.x + tank.vx * 0.22;
    const predY = tank.y + tank.vy * 0.22;

    let closestThreatDist = Infinity;
    let bestEscape: { x: number; y: number } | null = null;

    // 0. Avoid armed mines (both enemy and own!)
    for (const mine of state.mines) {
      if (!mine.armed && mine.armTimer > 0.35) continue;
      const dx = tank.x - mine.x;
      const dy = tank.y - mine.y;
      const d = Math.hypot(dx, dy);
      if (d < MINE_TRIGGER_RADIUS + 26 && d > 1e-4) {
        return { x: dx / d, y: dy / d };
      }
    }

    // 0b. Do not step into a portal if any bullet is currently camping its exit portal!
    if (tank.portalCooldown <= 0) {
      for (const p of state.maze.portals) {
        const dx = tank.x - p.x;
        const dy = tank.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d < p.radius + 26 && d > 1e-4) {
          const dest = state.maze.portals.find((o) => o.id === p.targetId);
          if (dest) {
            const exitDanger = state.projectiles.some((pr) => Math.hypot(pr.x - dest.x, pr.y - dest.y) < 185);
            if (exitDanger) {
              return { x: dx / d, y: dy / d };
            }
          }
        }
      }
    }

    for (const proj of state.projectiles) {
      const isOwn = proj.ownerId === tank.id;
      if (!isOwn && !dodgeEnemyBullets) continue;
      // Ignore own unbounced bullet flying away from us!
      const toTankX = tank.x - proj.x;
      const toTankY = tank.y - proj.y;
      const movingToward = proj.vx * toTankX + proj.vy * toTankY > 0;
      if (isOwn && proj.bounces === 0 && proj.portalHops === 0 && !movingToward) continue;
      if (isOwn && proj.selfGrace > 0.04) continue;

      const curDist = Math.hypot(toTankX, toTankY);
      const nearPortal = state.maze.portals.some((p) => Math.hypot(proj.x - p.x, proj.y - p.y) < 120);
      if (curDist > 340 && !nearPortal) continue;

      const lookDist = Math.min(390, proj.speed * 1.05);
      const trace = traceRay(
        state.maze,
        proj.x,
        proj.y,
        proj.vx,
        proj.vy,
        lookDist,
        3,
        proj.radius,
        [],
        null,
        false,
      );

      const dangerRadius = TANK_CAPSULE_RADIUS + proj.radius + 17;

      for (let i = 0; i < trace.points.length - 1; i++) {
        const a = trace.points[i]!;
        const b = trace.points[i + 1]!;
        if (b.jumped) continue;

        const dCur = pointSegDistance(tank.x, tank.y, a.x, a.y, b.x, b.y);
        const dPred = pointSegDistance(predX, predY, a.x, a.y, b.x, b.y);
        const dMin = Math.min(dCur, dPred);

        if (dMin < dangerRadius && curDist < closestThreatDist) {
          closestThreatDist = curDist;
          const bdx = b.x - a.x;
          const bdy = b.y - a.y;
          const blen = Math.hypot(bdx, bdy) || 1;
          const px1 = -bdy / blen;
          const py1 = bdx / blen;

          // Pick perpendicular side AWAY from the bullet line (never cross across the bullet's path!)
          const c1 = traceRay(state.maze, tank.x, tank.y, px1, py1, 78, 1, TANK_CAPSULE_RADIUS, [], null);
          const c2 = traceRay(state.maze, tank.x, tank.y, -px1, -py1, 78, 1, TANK_CAPSULE_RADIUS, [], null);
          const d1 = c1.points.length >= 2 ? Math.hypot(c1.points[1]!.x - tank.x, c1.points[1]!.y - tank.y) : 0;
          const d2 = c2.points.length >= 2 ? Math.hypot(c2.points[1]!.x - tank.x, c2.points[1]!.y - tank.y) : 0;

          const signedOffset = (tank.x - a.x) * px1 + (tank.y - a.y) * py1;
          if (Math.max(d1, d2) < 24) {
            bestEscape = { x: bdx / blen, y: bdy / blen };
          } else if (signedOffset >= 0 && d1 >= 28) {
            bestEscape = { x: px1, y: py1 };
          } else if (signedOffset < 0 && d2 >= 28) {
            bestEscape = { x: -px1, y: -py1 };
          } else {
            bestEscape = d1 >= d2 ? { x: px1, y: py1 } : { x: -px1, y: -py1 };
          }
          break;
        }
      }
    }

    return bestEscape;
  }

  /**
   * Validates that firing along `angle` won't immediately ricochet back into the bot.
   */
  private isShotSafeFromSelf(
    state: SimState,
    tank: TankState,
    angle: number,
    projRadius = 5.2,
    forBreachingWall = false,
  ): boolean {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);

    // Extra clearance for wide-spread gatling & explosive frag bomb
    const extraClear =
      tank.weapon === 'gatling' || tank.weapon === 'frag'
        ? 62
        : forBreachingWall
          ? 8
          : 18;
    const anglesToCheck = tank.weapon === 'gatling' ? [angle - 0.16, angle, angle + 0.16] : [angle];

    for (const a of anglesToCheck) {
      const adx = Math.cos(a);
      const ady = Math.sin(a);
      const closeWall = sweepSegment(
        state.maze,
        tank.x,
        tank.y,
        adx * (MUZZLE_LEN + extraClear),
        ady * (MUZZLE_LEN + extraClear),
        projRadius,
      );
      if (closeWall && closeWall.kind === 'wall') {
        const isCrackable = closeWall.wall?.kind === 'crackable';
        if (forBreachingWall && isCrackable) {
          // Safe as long as muzzle itself is not embedded inside the wall
          const embedded = sweepSegment(state.maze, tank.x, tank.y, adx * (MUZZLE_LEN + 4), ady * (MUZZLE_LEN + 4), projRadius);
          if (embedded && embedded.kind === 'wall') return false;
          continue;
        }
        const isBreakingHit =
          tank.weapon === 'normal' &&
          isCrackable &&
          (closeWall.wall!.horiz
            ? state.maze.hWalls[closeWall.wall!.r]![closeWall.wall!.c]!.hp <= 1
            : state.maze.vWalls[closeWall.wall!.r]![closeWall.wall!.c]!.hp <= 1);
        if (!isBreakingHit) return false;
      }
    }

    // 2. Trace multi-bounce trajectory from muzzle (matching exact fireLaser reach for lasers!)
    const sx = tank.x + dx * MUZZLE_LEN;
    const sy = tank.y + dy * MUZZLE_LEN;
    const isLaser = tank.weapon === 'laser';
    const trace = traceRay(
      state.maze,
      sx,
      sy,
      dx,
      dy,
      isLaser ? 1900 : 540,
      isLaser ? 10 : 3,
      projRadius,
      state.tanks,
      tank.id,
      isLaser,
    );
    if (trace.hitSelf) return false;

    // 3. Reject immediate return bounce (segment 1) that comes straight back into our tank
    if (trace.points.length >= 3) {
      const a = trace.points[1]!;
      const b = trace.points[2]!;
      if (!b.jumped && pointSegDistance(tank.x, tank.y, a.x, a.y, b.x, b.y) < TANK_CAPSULE_RADIUS + projRadius + 10) {
        return false;
      }
    }

    return true;
  }

  public computeInput(state: SimState, tank: TankState, dt: number): TankInput {
    const empty: TankInput = { throttle: 0, steer: 0, aimAngle: null, fire: false, fireJustPressed: false };
    if (!tank.alive || state.roundPhase !== 'playing') return empty;

    const profile = BOT_PROFILES[tank.archetype];
    const mem = this.getMemory(state, tank);

    // Hold steady & back off gently while an active gatling burst is spraying so we never turn into a wall!
    if (tank.gatlingBurstLeft > 0) {
      return { throttle: -0.3, steer: 0, aimAngle: null, fire: false, fireJustPressed: false };
    }

    // 0. Trigger remote frag bomb detonation if near enemy & far from self
    const myFrag = state.projectiles.find((p) => p.ownerId === tank.id && p.kind === 'frag');
    if (myFrag) {
      const nearEnemy = state.tanks.some(
        (e) => e.alive && e.id !== tank.id && Math.hypot(e.x - myFrag.x, e.y - myFrag.y) < 76,
      );
      const safeFromSelf = Math.hypot(tank.x - myFrag.x, tank.y - myFrag.y) > 86;
      if (nearEnemy && safeFromSelf) {
        return { throttle: 0.35, steer: 0, aimAngle: null, fire: true, fireJustPressed: true };
      }
    }

    // 1. 60 Hz active bullet avoidance (highest priority — prevents driving into own or enemy ricochets!)
    const dodgeVec = this.computeBulletDodge(state, tank, profile.dodgeEnabled);
    if (dodgeVec) {
      const dodgeAngle = Math.atan2(dodgeVec.y, dodgeVec.x);
      const diff = wrapAngle(dodgeAngle - tank.angle);
      const goReverse = Math.abs(diff) > Math.PI * 0.62;
      const steerTarget = goReverse ? wrapAngle(dodgeAngle + Math.PI - tank.angle) : diff;
      return {
        throttle: goReverse ? -1 : 1,
        steer: Math.max(-1, Math.min(1, steerTarget * 4.2)),
        aimAngle: null,
        fire: false,
        fireJustPressed: false,
      };
    }

    // Brief tactical backup (e.g. stepping back after firing at a crackable wall)
    if (mem.backupTimer > 0) {
      mem.backupTimer -= dt;
      return { throttle: -0.9, steer: 0.25 * mem.unstuckDir, aimAngle: null, fire: false, fireJustPressed: false };
    }

    // Anti-stuck detector
    if (mem.unstuckTimer > 0) {
      mem.unstuckTimer -= dt;
      return { throttle: -0.85, steer: mem.unstuckDir, aimAngle: null, fire: false, fireJustPressed: false };
    }
    const moved = Math.hypot(tank.x - mem.lastPosX, tank.y - mem.lastPosY);
    if (moved < 18 * dt && !mem.wantFire) {
      mem.stuckTimer += dt;
      if (mem.stuckTimer > 0.55) {
        mem.stuckTimer = 0;
        mem.unstuckTimer = 0.36;
        mem.unstuckDir = this.rng.next() < 0.5 ? -1 : 1;
      }
    } else {
      mem.stuckTimer = Math.max(0, mem.stuckTimer - dt * 2.5);
    }
    mem.lastPosX = tank.x;
    mem.lastPosY = tank.y;

    // Periodic strategic thinking (6-10 Hz)
    mem.thinkTimer -= dt;
    if (mem.thinkTimer <= 0) {
      mem.thinkTimer = 1 / profile.decisionHz;
      this.think(state, tank, profile, mem);
    }

    // 2. Aim & fire if we have a verified safe firing solution
    if (mem.desiredAngle !== null && mem.wantFire) {
      const diff = wrapAngle(mem.desiredAngle - tank.angle);
      const steer = Math.max(-1, Math.min(1, diff * 4.5));
      if (Math.abs(diff) < 0.14 + profile.aimJitterRad * 0.45) {
        mem.shootHoldTimer += dt;
        if (mem.shootHoldTimer >= profile.reactionDelay) {
          mem.shootHoldTimer = 0;
          mem.wantFire = false;
          const safe =
            tank.weapon === 'mine' ||
            tank.weapon === 'homing' ||
            this.isShotSafeFromSelf(state, tank, tank.angle, tank.weapon === 'laser' ? 2.5 : 5.2);
          if (safe) {
            return { throttle: 0.08, steer, aimAngle: null, fire: true, fireJustPressed: true };
          }
          mem.backupTimer = 0.28;
        }
      }
      return { throttle: 0.1, steer, aimAngle: null, fire: false, fireJustPressed: false };
    }

    mem.shootHoldTimer = Math.max(0, mem.shootHoldTimer - dt);

    // 3. Corridor-centered Flow Field navigation
    if (mem.waypoint) {
      const myCell = worldToCell(state.maze, tank.x, tank.y);
      const myCenterX = (myCell.col + 0.5) * CELL_SIZE;
      const myCenterY = (myCell.row + 0.5) * CELL_SIZE;

      let targetX = mem.waypoint.x;
      let targetY = mem.waypoint.y;
      const dCol = mem.waypoint.nextCol - myCell.col;
      const dRow = mem.waypoint.nextRow - myCell.row;

      if (Math.abs(dCol) + Math.abs(dRow) === 1) {
        if (dCol !== 0 && Math.abs(tank.y - myCenterY) > 15) {
          targetX = myCenterX + dCol * 28;
          targetY = myCenterY;
        } else if (dRow !== 0 && Math.abs(tank.x - myCenterX) > 15) {
          targetX = myCenterX;
          targetY = myCenterY + dRow * 28;
        }
      }

      const wpAngle = Math.atan2(targetY - tank.y, targetX - tank.x);
      const diff = wrapAngle(wpAngle - tank.angle);
      const steer = Math.max(-1, Math.min(1, diff * 3.8));

      // Safe crackable-wall breaching: shoot angled from distance >= 38, then step back
      if (mem.waypoint.viaCrackable && tank.weapon !== 'mine' && tank.weapon !== 'frag') {
        const wallDist = Math.hypot(mem.waypoint.x - tank.x, mem.waypoint.y - tank.y) - CELL_SIZE * 0.5;
        if (wallDist < 38) {
          mem.backupTimer = 0.28;
          return { throttle: -0.9, steer: 0, aimAngle: null, fire: false, fireJustPressed: false };
        }
        const ownNormal = state.projectiles.filter((p) => p.ownerId === tank.id && p.kind === 'normal').length;
        const angledAim = wrapAngle(wpAngle + 0.34 * mem.unstuckDir);
        const aimDiff = wrapAngle(angledAim - tank.angle);
        const aimSteer = Math.max(-1, Math.min(1, aimDiff * 4.2));
        if (
          ownNormal === 0 &&
          Math.abs(aimDiff) < 0.16 &&
          tank.fireCooldown <= 0 &&
          this.isShotSafeFromSelf(state, tank, tank.angle, 5.2, true)
        ) {
          mem.backupTimer = 0.24;
          return { throttle: -0.35, steer: aimSteer, aimAngle: null, fire: true, fireJustPressed: true };
        }
        return { throttle: 0, steer: aimSteer, aimAngle: null, fire: false, fireJustPressed: false };
      }

      const ahead = sweepSegment(
        state.maze,
        tank.x,
        tank.y,
        Math.cos(tank.angle) * 44,
        Math.sin(tank.angle) * 44,
        TANK_CAPSULE_RADIUS * 0.85,
      );
      const blockedAhead = ahead !== null && ahead.kind === 'wall';

      let throttle = Math.abs(diff) > 1.05 ? 0.12 : 0.96;
      if (blockedAhead && Math.abs(diff) > 0.35) {
        throttle = -0.15;
      }

      return { throttle, steer, aimAngle: null, fire: false, fireJustPressed: false };
    }

    return empty;
  }

  private think(state: SimState, tank: TankState, profile: ArchetypeProfile, mem: BotMemory): void {
    mem.desiredAngle = null;
    mem.wantFire = false;

    const enemies = state.tanks.filter((t) => t.alive && t.id !== tank.id);
    if (enemies.length === 0) return;

    let nearestEnemy = enemies[0]!;
    let nearestDist = Infinity;
    for (const e of enemies) {
      const d = Math.hypot(e.x - tank.x, e.y - tank.y);
      if (d < nearestDist) {
        nearestDist = d;
        nearestEnemy = e;
      }
    }

    // Power-up crate attraction
    let goalX = nearestEnemy.x;
    let goalY = nearestEnemy.y;
    if (tank.weapon === 'normal' && state.crates.length > 0 && profile.preferCrates > 0.6) {
      for (const crate of state.crates) {
        const cd = Math.hypot(crate.x - tank.x, crate.y - tank.y);
        const bonus = crate.weapon === 'laser' && tank.archetype === 'sniper' ? 0.65 : 1.0;
        if (cd * bonus < nearestDist * 0.78 * profile.preferCrates) {
          goalX = crate.x;
          goalY = crate.y;
          break;
        }
      }
    }

    // Flow Field navigation
    const goalCell = worldToCell(state.maze, goalX, goalY);
    const goalKey = goalCell.row * state.maze.cols + goalCell.col;
    if (
      !mem.cachedField ||
      mem.cachedField.goalKey !== goalKey ||
      mem.cachedField.mazeVersion !== state.maze.version
    ) {
      mem.cachedField = {
        goalKey,
        mazeVersion: state.maze.version,
        field: computeFlowField(state.maze, goalCell.col, goalCell.row, profile.crackableCost),
      };
    }

    const myCell = worldToCell(state.maze, tank.x, tank.y);
    const wp = getFlowWaypoint(state.maze, mem.cachedField.field, myCell.col, myCell.row);
    if (wp) {
      const nCell = worldToCell(state.maze, wp.x, wp.y);
      mem.waypoint = { x: wp.x, y: wp.y, viaCrackable: wp.viaCrackable, nextCol: nCell.col, nextRow: nCell.row };
    } else {
      mem.waypoint = { x: goalX, y: goalY, viaCrackable: false, nextCol: goalCell.col, nextRow: goalCell.row };
    }

    // Special weapons
    if (tank.weapon === 'homing' && tank.fireCooldown <= 0 && nearestDist > 110) {
      const a = Math.atan2(mem.waypoint.y - tank.y, mem.waypoint.x - tank.x);
      if (this.isShotSafeFromSelf(state, tank, a, 6.2)) {
        mem.desiredAngle = a;
        mem.wantFire = true;
        return;
      }
    }
    if (tank.weapon === 'mine' && tank.fireCooldown <= 0 && nearestDist < 220) {
      mem.desiredAngle = tank.angle;
      mem.wantFire = true;
      return;
    }

    // Ricochet / direct firing scan (strictly self-safety verified!)
    if (tank.fireCooldown > 0.05) return;

    // Disciplined bullet economy: 1 active normal bullet at a time keeps corridors clean & eliminates self-ricochets!
    if (tank.weapon === 'normal') {
      const ownActive = state.projectiles.filter((p) => p.ownerId === tank.id && p.kind === 'normal').length;
      if (ownActive >= 1) return;
    }

    const directAngle = Math.atan2(nearestEnemy.y - tank.y, nearestEnemy.x - tank.x);
    const candidateAngles: number[] = [directAngle];
    for (let i = 0; i < profile.aimRayCount; i++) {
      candidateAngles.push((i / profile.aimRayCount) * Math.PI * 2);
    }

    const maxSegs = Math.max(1, profile.maxAimBounces + 1);
    const maxDist = tank.weapon === 'laser' ? 1400 : 860;
    const rad = tank.weapon === 'laser' ? 2.5 : 5.2;
    let bestAngle: number | null = null;
    let bestScore = Infinity;

    for (const a of candidateAngles) {
      if (!this.isShotSafeFromSelf(state, tank, a, rad)) continue;

      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const sx = tank.x + dx * MUZZLE_LEN;
      const sy = tank.y + dy * MUZZLE_LEN;
      const trace = traceRay(
        state.maze,
        sx,
        sy,
        dx,
        dy,
        maxDist,
        maxSegs,
        rad,
        state.tanks,
        tank.id,
        tank.weapon === 'laser',
      );

      if (trace.hitSelf) continue;
      if (trace.hitTankId !== null && trace.hitTankId !== tank.id) {
        if (trace.bounces <= profile.maxAimBounces) {
          const turnCost = Math.abs(wrapAngle(a - tank.angle));
          const shotScore = trace.bounces * 2.6 + turnCost;
          if (shotScore < bestScore) {
            bestScore = shotScore;
            bestAngle = a;
          }
        }
      }
    }

    if (bestAngle !== null) {
      const jitter = (this.rng.next() * 2 - 1) * profile.aimJitterRad;
      const finalAngle = wrapAngle(bestAngle + jitter);
      if (this.isShotSafeFromSelf(state, tank, finalAngle, rad)) {
        mem.desiredAngle = finalAngle;
        mem.wantFire = true;
      }
    }
  }
}
