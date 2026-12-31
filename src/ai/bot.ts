import { MUZZLE_LEN, TANK_CAPSULE_RADIUS, type BotArchetype, type SimState, type TankInput, type TankState } from '../sim/types';
import { computeFlowField, getFlowWaypoint, type FlowField } from '../sim/flowfield';
import { traceRay, worldToCell } from '../sim/collision';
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
    decisionHz: 5,
    maxAimBounces: 0,
    aimRayCount: 16,
    aimJitterRad: 0.22,
    reactionDelay: 0.42,
    dodgeEnabled: false,
    crackableCost: 4.5,
    preferCrates: 0.5,
  },
  tactician: {
    label: 'Тактик',
    description: 'Использует порталы, уклоняется и бьёт с 1 рикошетом',
    decisionHz: 8,
    maxAimBounces: 1,
    aimRayCount: 28,
    aimJitterRad: 0.09,
    reactionDelay: 0.24,
    dodgeEnabled: true,
    crackableCost: 2.2,
    preferCrates: 1.2,
  },
  sniper: {
    label: 'Снайпер',
    description: 'Рассчитывает до 2 рикошетов и охотится за лазером',
    decisionHz: 10,
    maxAimBounces: 2,
    aimRayCount: 40,
    aimJitterRad: 0.045,
    reactionDelay: 0.16,
    dodgeEnabled: true,
    crackableCost: 2.5,
    preferCrates: 1.5,
  },
  berserk: {
    label: 'Берсерк',
    description: 'Проламывает кирпичные стены и идёт в плотный прессинг',
    decisionHz: 10,
    maxAimBounces: 1,
    aimRayCount: 32,
    aimJitterRad: 0.08,
    reactionDelay: 0.14,
    dodgeEnabled: true,
    crackableCost: 1.25,
    preferCrates: 1.0,
  },
};

interface BotMemory {
  thinkTimer: number;
  shootHoldTimer: number;
  desiredAngle: number | null;
  wantFire: boolean;
  dodgeVec: { x: number; y: number } | null;
  waypoint: { x: number; y: number; viaCrackable: boolean } | null;
  lastPosX: number;
  lastPosY: number;
  stuckTimer: number;
  unstuckTimer: number;
  unstuckDir: number;
  cachedField: { goalKey: number; mazeVersion: number; field: FlowField } | null;
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Multi-bot AI controller operating on read-only SimState and reusing `traceRay` + `FlowField`
 * from `src/sim/` so AI physics match arena geometry 1:1.
 */
export class BotController {
  private memories = new Map<number, BotMemory>();
  private rng = new SeededRNG(424242);

  public reset(): void {
    this.memories.clear();
  }

  private getMemory(tank: TankState): BotMemory {
    let mem = this.memories.get(tank.id);
    if (!mem) {
      mem = {
        thinkTimer: 0,
        shootHoldTimer: 0,
        desiredAngle: null,
        wantFire: false,
        dodgeVec: null,
        waypoint: null,
        lastPosX: tank.x,
        lastPosY: tank.y,
        stuckTimer: 0,
        unstuckTimer: 0,
        unstuckDir: 1,
        cachedField: null,
      };
      this.memories.set(tank.id, mem);
    }
    return mem;
  }

  public computeInput(state: SimState, tank: TankState, dt: number): TankInput {
    const empty: TankInput = { throttle: 0, steer: 0, aimAngle: null, fire: false, fireJustPressed: false };
    if (!tank.alive || state.roundPhase !== 'playing') return empty;

    const profile = BOT_PROFILES[tank.archetype];
    const mem = this.getMemory(tank);

    // Trigger remote frag bomb detonation if our frag bomb is right next to an enemy!
    const myFrag = state.projectiles.find((p) => p.ownerId === tank.id && p.kind === 'frag');
    if (myFrag) {
      const nearEnemy = state.tanks.some(
        (e) => e.alive && e.id !== tank.id && Math.hypot(e.x - myFrag.x, e.y - myFrag.y) < 72,
      );
      const safeFromSelf = Math.hypot(tank.x - myFrag.x, tank.y - myFrag.y) > 78;
      if (nearEnemy && safeFromSelf) {
        return { throttle: 0.4, steer: 0, aimAngle: null, fire: true, fireJustPressed: true };
      }
    }

    // Anti-stuck detector
    if (mem.unstuckTimer > 0) {
      mem.unstuckTimer -= dt;
      return { throttle: -0.85, steer: mem.unstuckDir, aimAngle: null, fire: false, fireJustPressed: false };
    }
    const moved = Math.hypot(tank.x - mem.lastPosX, tank.y - mem.lastPosY);
    if (moved < 20 * dt) {
      mem.stuckTimer += dt;
      if (mem.stuckTimer > 0.7) {
        mem.stuckTimer = 0;
        mem.unstuckTimer = 0.38;
        mem.unstuckDir = this.rng.next() < 0.5 ? -1 : 1;
      }
    } else {
      mem.stuckTimer = Math.max(0, mem.stuckTimer - dt * 2);
    }
    mem.lastPosX = tank.x;
    mem.lastPosY = tank.y;

    // Periodic strategic thinking (5-10 Hz) while steering stays smooth at 60 Hz
    mem.thinkTimer -= dt;
    if (mem.thinkTimer <= 0) {
      mem.thinkTimer = 1 / profile.decisionHz;
      this.think(state, tank, profile, mem);
    }

    // 1. Highest priority: dodge incoming bullet
    if (mem.dodgeVec) {
      const dodgeAngle = Math.atan2(mem.dodgeVec.y, mem.dodgeVec.x);
      const diff = wrapAngle(dodgeAngle - tank.angle);
      const goReverse = Math.abs(diff) > Math.PI * 0.65;
      const steerTarget = goReverse ? wrapAngle(dodgeAngle + Math.PI - tank.angle) : diff;
      return {
        throttle: goReverse ? -1 : 1,
        steer: Math.max(-1, Math.min(1, steerTarget * 3.5)),
        aimAngle: null,
        fire: false,
        fireJustPressed: false,
      };
    }

    // 2. If bot has a valid firing solution -> turn to aim & fire after reactionDelay
    if (mem.desiredAngle !== null && mem.wantFire) {
      const diff = wrapAngle(mem.desiredAngle - tank.angle);
      const steer = Math.max(-1, Math.min(1, diff * 4.2));
      if (Math.abs(diff) < 0.14 + profile.aimJitterRad * 0.5) {
        mem.shootHoldTimer += dt;
        if (mem.shootHoldTimer >= profile.reactionDelay) {
          mem.shootHoldTimer = 0;
          mem.wantFire = false;
          return { throttle: 0.15, steer, aimAngle: null, fire: true, fireJustPressed: true };
        }
      }
      return { throttle: 0.25, steer, aimAngle: null, fire: false, fireJustPressed: false };
    }

    mem.shootHoldTimer = Math.max(0, mem.shootHoldTimer - dt);

    // 3. Follow Flow Field waypoint
    if (mem.waypoint) {
      const wpAngle = Math.atan2(mem.waypoint.y - tank.y, mem.waypoint.x - tank.x);
      const diff = wrapAngle(wpAngle - tank.angle);
      const steer = Math.max(-1, Math.min(1, diff * 3.4));
      const throttle = Math.abs(diff) > 1.15 ? 0.25 : 0.95;

      // If next step is blocked by a crackable wall, shoot it open!
      let fireWall = false;
      if (mem.waypoint.viaCrackable && Math.abs(diff) < 0.22 && tank.fireCooldown <= 0) {
        fireWall = true;
      }

      return { throttle, steer, aimAngle: null, fire: fireWall, fireJustPressed: fireWall };
    }

    return empty;
  }

  private think(state: SimState, tank: TankState, profile: ArchetypeProfile, mem: BotMemory): void {
    mem.dodgeVec = null;
    mem.desiredAngle = null;
    mem.wantFire = false;

    // A. Danger check: inspect nearby projectiles using shared traceRay
    if (profile.dodgeEnabled) {
      for (const proj of state.projectiles) {
        if (proj.ownerId === tank.id && proj.selfGrace > 0.05) continue;
        const dist = Math.hypot(proj.x - tank.x, proj.y - tank.y);
        if (dist > 340) continue;

        const lookDist = Math.min(360, proj.speed * 0.95);
        const trace = traceRay(
          state.maze,
          proj.x,
          proj.y,
          proj.vx,
          proj.vy,
          lookDist,
          3,
          proj.radius,
          state.tanks,
          null,
          false,
        );

        if (trace.hitTankId === tank.id && trace.points.length >= 2) {
          const last = trace.points[trace.points.length - 1]!;
          const prev = trace.points[trace.points.length - 2]!;
          const bdx = last.x - prev.x;
          const bdy = last.y - prev.y;
          const blen = Math.hypot(bdx, bdy) || 1;
          // Choose perpendicular escape side that is further from walls
          const px1 = -bdy / blen;
          const py1 = bdx / blen;
          const c1 = traceRay(state.maze, tank.x, tank.y, px1, py1, 70, 1, TANK_CAPSULE_RADIUS, [], null);
          const c2 = traceRay(state.maze, tank.x, tank.y, -px1, -py1, 70, 1, TANK_CAPSULE_RADIUS, [], null);
          const d1 = c1.points.length >= 2 ? Math.hypot(c1.points[1]!.x - tank.x, c1.points[1]!.y - tank.y) : 0;
          const d2 = c2.points.length >= 2 ? Math.hypot(c2.points[1]!.x - tank.x, c2.points[1]!.y - tank.y) : 0;
          mem.dodgeVec = d1 >= d2 ? { x: px1, y: py1 } : { x: -px1, y: -py1 };
          return;
        }
      }
    }

    // B. Find nearest alive enemy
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

    // C. Check if a power-up crate is closer & desirable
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

    // D. Update Flow Field navigation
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
    mem.waypoint = wp ? { x: wp.x, y: wp.y, viaCrackable: wp.viaCrackable } : { x: goalX, y: goalY, viaCrackable: false };

    // E. Special weapon usage: homing missile & mine
    if (tank.weapon === 'homing' && tank.fireCooldown <= 0 && nearestDist > 110) {
      mem.desiredAngle = Math.atan2(mem.waypoint.y - tank.y, mem.waypoint.x - tank.x);
      mem.wantFire = true;
      return;
    }
    if (tank.weapon === 'mine' && tank.fireCooldown <= 0 && nearestDist < 220) {
      mem.desiredAngle = tank.angle;
      mem.wantFire = true;
      return;
    }

    // F. Ricochet / direct firing solution via fan of candidate rays
    if (tank.fireCooldown > 0.05) return;

    const directAngle = Math.atan2(nearestEnemy.y - tank.y, nearestEnemy.x - tank.x);
    const candidateAngles: number[] = [directAngle];
    for (let i = 0; i < profile.aimRayCount; i++) {
      candidateAngles.push((i / profile.aimRayCount) * Math.PI * 2);
    }

    const maxSegs = Math.max(1, profile.maxAimBounces + 1);
    const maxDist = tank.weapon === 'laser' ? 1400 : 880;
    let bestAngle: number | null = null;
    let bestScore = Infinity;

    for (const a of candidateAngles) {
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
        tank.weapon === 'laser' ? 2.5 : 5,
        state.tanks,
        tank.id,
        tank.weapon === 'laser',
      );

      if (trace.hitSelf) continue;
      if (trace.hitTankId !== null && trace.hitTankId !== tank.id) {
        if (trace.bounces <= profile.maxAimBounces) {
          // Prefer direct shots over multi-bounce and smaller turn angle
          const turnCost = Math.abs(wrapAngle(a - tank.angle));
          const shotScore = trace.bounces * 2.5 + turnCost;
          if (shotScore < bestScore) {
            bestScore = shotScore;
            bestAngle = a;
          }
        }
      }
    }

    if (bestAngle !== null) {
      // Apply human-like aim jitter so the bot feels fair & fun to fight
      const jitter = (this.rng.next() * 2 - 1) * profile.aimJitterRad;
      mem.desiredAngle = wrapAngle(bestAngle + jitter);
      mem.wantFire = true;
    }
  }
}
