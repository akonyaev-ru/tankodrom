import {
  CRATE_RADIUS,
  FIXED_DT,
  MINE_RADIUS,
  MINE_TRIGGER_RADIUS,
  MUZZLE_LEN,
  NITRO_DURATION,
  NITRO_RADIUS,
  TANK_CAPSULE_RADIUS,
  type MatchSettings,
  type Mine,
  type PlayerConfig,
  type Projectile,
  type SimEvent,
  type SimState,
  type TankInput,
  type TankState,
  type WeaponType,
} from './types';
import { SeededRNG } from './prng';
import { cellCenter, generateMaze } from './maze';
import {
  resolveTankPair,
  resolveTankWalls,
  sweepSegment,
  traceRay,
  worldToCell,
  type WallSegment,
} from './collision';
import { computeFlowField, getFlowWaypoint, type FlowField } from './flowfield';
import { computeTankStats } from './tankStats';

const POWERUP_POOL: ReadonlyArray<Exclude<WeaponType, 'normal'>> = [
  'laser',
  'homing',
  'gatling',
  'frag',
  'mine',
  'shield',
];

export const WEAPON_LABELS: Record<WeaponType, string> = {
  normal: 'Рикошет',
  laser: 'Лазер',
  homing: 'Ракета',
  gatling: 'Гатлинг',
  frag: 'Бомба',
  mine: 'Мина',
  shield: 'Щит',
};

const TANK_MOVE_SPEED = 174;
const TANK_TURN_SPEED = 4.95;
const MAX_NORMAL_BULLETS_PER_TANK = 5;
const MAX_BOUNCES_PER_STEP = 8;

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export class Simulation {
  public state: SimState;
  public settings: MatchSettings;
  public players: PlayerConfig[];
  private rng: SeededRNG;
  private homingFields = new Map<number, { cellKey: number; field: FlowField }>();
  private roundEndGraceTimer = 0;

  constructor(players: PlayerConfig[], settings: MatchSettings, seed = 1337) {
    this.players = players.map((p) => ({ ...p, skin: { ...p.skin } }));
    this.settings = { ...settings };
    this.rng = new SeededRNG(seed);
    this.state = this.createInitialState(seed);
    if (this.settings.enableBoostPads) {
      this.spawnNitro();
    }
    if (this.settings.enablePowerups) {
      this.spawnCrate();
      this.spawnCrate();
    }
  }

  private createInitialState(seed: number): SimState {
    const { maze, spawns } = generateMaze(this.settings, seed, this.players.length);
    const tanks: TankState[] = this.players.map((cfg, idx) => {
      const sp = spawns[idx] ?? { x: 50, y: 50, angle: 0 };
      const stats = computeTankStats(cfg.skin);
      return {
        id: cfg.id,
        name: cfg.name,
        skin: { ...cfg.skin },
        x: sp.x,
        y: sp.y,
        angle: sp.angle,
        vx: 0,
        vy: 0,
        alive: true,
        hp: stats.maxHp,
        maxHp: stats.maxHp,
        hitFlashTimer: 0,
        weapon: 'normal',
        weaponAmmo: 0,
        shieldActive: stats.startShield,
        invulnTimer: 0,
        fireCooldown: 0.14,
        gatlingBurstLeft: 0,
        gatlingTickTimer: 0,
        recoil: 0,
        portalCooldown: 0,
        boostTimer: 0,
        treadAccum: 0,
        score: 0,
      };
    });

    return {
      seed,
      roundNumber: 1,
      time: 0,
      roundPhase: 'countdown',
      phaseTimer: 0.85,
      roundWinnerId: null,
      matchWinnerId: null,
      maze,
      tanks,
      projectiles: [],
      mines: [],
      crates: [],
      nitros: [],
      lasers: [],
      crateSpawnTimer: 3.4,
      nitroSpawnTimer: 5.5,
      nextEntityId: 1,
      events: [],
    };
  }

  public startNextRound(customSeed?: number): void {
    const nextSeed = customSeed ?? ((this.state.seed * 1664525 + 1013904223) >>> 0);
    this.rng = new SeededRNG(nextSeed);
    const scores = new Map(this.state.tanks.map((t) => [t.id, t.score]));
    const { maze, spawns } = generateMaze(this.settings, nextSeed, this.players.length);
    this.homingFields.clear();
    this.roundEndGraceTimer = 0;

    this.state.seed = nextSeed;
    this.state.roundNumber++;
    this.state.maze = maze;
    this.state.projectiles = [];
    this.state.mines = [];
    this.state.crates = [];
    this.state.nitros = [];
    this.state.lasers = [];
    this.state.roundPhase = 'countdown';
    this.state.phaseTimer = 0.85;
    this.state.roundWinnerId = null;
    this.state.crateSpawnTimer = 3.2;
    this.state.nitroSpawnTimer = 5.5;

    this.state.tanks.forEach((t, idx) => {
      const sp = spawns[idx] ?? { x: 50, y: 50, angle: 0 };
      const stats = computeTankStats(t.skin);
      t.x = sp.x;
      t.y = sp.y;
      t.angle = sp.angle;
      t.vx = 0;
      t.vy = 0;
      t.alive = true;
      t.hp = stats.maxHp;
      t.maxHp = stats.maxHp;
      t.hitFlashTimer = 0;
      t.weapon = 'normal';
      t.weaponAmmo = 0;
      t.shieldActive = stats.startShield;
      t.invulnTimer = 0;
      t.fireCooldown = 0.14;
      t.gatlingBurstLeft = 0;
      t.gatlingTickTimer = 0;
      t.recoil = 0;
      t.portalCooldown = 0;
      t.boostTimer = 0;
      t.treadAccum = 0;
      t.score = scores.get(t.id) ?? 0;
    });

    if (this.settings.enableBoostPads) {
      this.spawnNitro();
    }
    if (this.settings.enablePowerups) {
      this.spawnCrate();
      this.spawnCrate();
    }
  }

  public consumeEvents(): SimEvent[] {
    const ev = this.state.events;
    this.state.events = [];
    return ev;
  }

  /** Advance simulation by one fixed step (`FIXED_DT = 1/60`). */
  public step(inputs: ReadonlyMap<number, TankInput>, dt = FIXED_DT): void {
    const st = this.state;
    st.time += dt;

    // Fade laser visuals
    for (const laser of st.lasers) {
      laser.life -= dt;
    }
    st.lasers = st.lasers.filter((l) => l.life > 0);

    if (st.roundPhase === 'countdown') {
      st.phaseTimer -= dt;
      if (st.phaseTimer <= 0) {
        st.roundPhase = 'playing';
        st.phaseTimer = 0;
      }
      return;
    }

    if (st.roundPhase === 'round_over') {
      st.phaseTimer -= dt;
      this.updateProjectiles(dt);
      if (st.phaseTimer <= 0) {
        this.startNextRound();
      }
      return;
    }

    if (st.roundPhase === 'match_over') {
      this.updateProjectiles(dt);
      return;
    }

    // 1. Update tanks (movement, portals, boost pads, pickups, firing)
    for (const tank of st.tanks) {
      if (!tank.alive) continue;
      const inp = inputs.get(tank.id);
      this.updateTank(tank, inp, dt);
    }

    // 2. Tank-vs-tank separation
    for (let i = 0; i < st.tanks.length; i++) {
      for (let j = i + 1; j < st.tanks.length; j++) {
        resolveTankPair(st.tanks[i]!, st.tanks[j]!);
      }
    }
    for (const tank of st.tanks) {
      if (tank.alive) resolveTankWalls(st.maze, tank);
    }

    // 3. Projectiles (swept CCD, ricochets, portals, crackable walls, tank/mine hits)
    this.updateProjectiles(dt);

    // 4. Mines
    this.updateMines(dt);

    // 5. Power-up crate spawning (up to 4 crates for 4P arenas)
    if (this.settings.enablePowerups) {
      st.crateSpawnTimer -= dt;
      const maxCrates = st.tanks.length >= 4 ? 4 : 3;
      if (st.crateSpawnTimer <= 0 && st.crates.length < maxCrates) {
        this.spawnCrate();
        st.crateSpawnTimer = this.rng.range(4.4, 6.8);
      }
      for (const c of st.crates) {
        c.bobPhase += dt * 3.2;
      }
    }

    // 5b. Collectible 3D Nitro Canister spawning (independent of weapon crates!)
    if (this.settings.enableBoostPads) {
      st.nitroSpawnTimer -= dt;
      const maxNitros = st.tanks.length >= 3 ? 2 : 1;
      if (st.nitroSpawnTimer <= 0 && st.nitros.length < maxNitros) {
        this.spawnNitro();
        st.nitroSpawnTimer = this.rng.range(6.2, 9.2);
      }
      for (const n of st.nitros) {
        n.bobPhase += dt * 3.8;
      }
    }

    // 6. Round end check (0.75s tie window when 1 tank remains so mid-flight lethal bullets can still tie!)
    const aliveTanks = st.tanks.filter((t) => t.alive);
    if (st.tanks.length >= 2 && aliveTanks.length <= 1) {
      if (aliveTanks.length === 1 && this.roundEndGraceTimer <= 0) {
        this.roundEndGraceTimer = 0.75;
      } else {
        if (aliveTanks.length === 1) {
          this.roundEndGraceTimer -= dt;
        } else {
          this.roundEndGraceTimer = 0;
        }
        if (this.roundEndGraceTimer <= 0) {
          this.roundEndGraceTimer = 0;
          const winner = aliveTanks[0] ?? null;
          if (winner) winner.score++;
          st.roundWinnerId = winner ? winner.id : null;

          if (this.settings.winScore > 0 && winner && winner.score >= this.settings.winScore) {
            st.roundPhase = 'match_over';
            st.matchWinnerId = winner.id;
            st.phaseTimer = 0;
          } else {
            st.roundPhase = 'round_over';
            st.phaseTimer = 2.0;
          }
          st.events.push({
            type: 'round_end',
            winnerId: st.roundWinnerId,
            matchWinnerId: st.matchWinnerId,
          });
        }
      }
    } else {
      this.roundEndGraceTimer = 0;
    }
  }

  private updateTank(tank: TankState, inp: TankInput | undefined, dt: number): void {
    const st = this.state;
    tank.fireCooldown = Math.max(0, tank.fireCooldown - dt);
    tank.invulnTimer = Math.max(0, tank.invulnTimer - dt);
    tank.hitFlashTimer = Math.max(0, tank.hitFlashTimer - dt);
    tank.portalCooldown = Math.max(0, tank.portalCooldown - dt);
    tank.boostTimer = Math.max(0, tank.boostTimer - dt);
    tank.recoil = Math.max(0, tank.recoil - dt * 28);

    // Continuous gatling burst
    if (tank.gatlingBurstLeft > 0) {
      tank.gatlingTickTimer -= dt;
      if (tank.gatlingTickTimer <= 0) {
        tank.gatlingBurstLeft--;
        tank.gatlingTickTimer = 0.068;
        this.spawnBullet(tank, 'gatling', this.rng.range(-0.14, 0.14));
      }
    }

    const stats = computeTankStats(tank.skin);
    const throttle = inp ? Math.max(-1, Math.min(1, inp.throttle)) : 0;
    const steer = inp ? Math.max(-1, Math.min(1, inp.steer)) : 0;

    const boostMult = tank.boostTimer > 0 ? 1.56 : 1.0;
    const turnBoostMult = tank.boostTimer > 0 ? 1.24 : 1.0;
    let effectiveThrottle = throttle;

    if (inp && inp.aimAngle !== null) {
      // Zero-lag directional snap steering (gamepad stick / mouse):
      // pivots sharply at 1.48x speed and prevents driving the wrong way when reversing stick!
      const diff = wrapAngle(inp.aimAngle - tank.angle);
      const maxStep = TANK_TURN_SPEED * stats.turnSpeedMult * turnBoostMult * 1.48 * dt;
      const step = Math.max(-maxStep, Math.min(maxStep, diff));
      tank.angle = wrapAngle(tank.angle + step);
      if (throttle > 0) {
        const align = Math.cos(diff);
        effectiveThrottle = align > 0.12 ? throttle * (0.42 + 0.58 * align) : 0;
      }
    } else {
      tank.angle = wrapAngle(tank.angle + steer * TANK_TURN_SPEED * stats.turnSpeedMult * turnBoostMult * dt);
    }

    const speed =
      TANK_MOVE_SPEED *
      stats.moveSpeedMult *
      boostMult *
      (effectiveThrottle < 0 ? stats.reverseMult : 1.0);

    const dx = Math.cos(tank.angle) * effectiveThrottle * speed * dt;
    const dy = Math.sin(tank.angle) * effectiveThrottle * speed * dt;

    const prevX = tank.x;
    const prevY = tank.y;
    tank.x += dx;
    tank.y += dy;
    resolveTankWalls(st.maze, tank);

    tank.vx = (tank.x - prevX) / dt;
    tank.vy = (tank.y - prevY) / dt;

    // Tread decals
    const moved = Math.hypot(tank.x - prevX, tank.y - prevY);
    tank.treadAccum += moved;
    if (tank.treadAccum >= 11) {
      tank.treadAccum = 0;
      st.events.push({ type: 'tread', x: tank.x, y: tank.y, angle: tank.angle });
    }

    // Portal teleport for tank
    if (tank.portalCooldown <= 0) {
      for (const p of st.maze.portals) {
        if (Math.hypot(tank.x - p.x, tank.y - p.y) < p.radius * 0.85) {
          const dest = st.maze.portals.find((o) => o.id === p.targetId);
          if (dest) {
            // Check if another alive tank stands right on the destination -> nudge away safely
            const sx = p.x;
            const sy = p.y;
            tank.x = dest.x;
            tank.y = dest.y;
            tank.portalCooldown = 0.9;
            resolveTankWalls(st.maze, tank);
            st.events.push({
              type: 'portal',
              x1: sx,
              y1: sy,
              x2: dest.x,
              y2: dest.y,
              color: p.color,
              isTank: true,
            });
          }
          break;
        }
      }
    }

    // Crate pickups (armored tracks widen pickup magnet radius!)
    const pickupDistCrate = (TANK_CAPSULE_RADIUS + CRATE_RADIUS) * stats.pickupRadiusMult;
    for (let i = st.crates.length - 1; i >= 0; i--) {
      const crate = st.crates[i]!;
      if (Math.hypot(tank.x - crate.x, tank.y - crate.y) < pickupDistCrate) {
        this.applyPickup(tank, crate.weapon);
        st.events.push({
          type: 'pickup',
          tankId: tank.id,
          weapon: crate.weapon,
          x: crate.x,
          y: crate.y,
        });
        st.crates.splice(i, 1);
      }
    }

    // Collectible 3D Turbo Lightning pickups (Light hull grants +1.5s Turbo duration!)
    const pickupDistNitro = (TANK_CAPSULE_RADIUS + NITRO_RADIUS) * stats.pickupRadiusMult;
    for (let i = st.nitros.length - 1; i >= 0; i--) {
      const nitro = st.nitros[i]!;
      if (Math.hypot(tank.x - nitro.x, tank.y - nitro.y) < pickupDistNitro) {
        tank.boostTimer = NITRO_DURATION + stats.turboDurationBonus;
        st.events.push({ type: 'boost', tankId: tank.id, x: nitro.x, y: nitro.y });
        st.nitros.splice(i, 1);
      }
    }

    // Firing & manual frag detonation
    if (inp?.fireJustPressed) {
      // If tank has an active frag bomb in flight, detonate it!
      const activeFrag = st.projectiles.find((p) => p.ownerId === tank.id && p.kind === 'frag');
      if (activeFrag) {
        this.detonateFrag(activeFrag);
        return;
      }
      this.tryFire(tank);
    }
  }

  private applyPickup(tank: TankState, weapon: Exclude<WeaponType, 'normal'>): void {
    if (weapon === 'shield') {
      tank.shieldActive = true;
      return;
    }
    tank.weapon = weapon;
    switch (weapon) {
      case 'laser':
        tank.weaponAmmo = 1;
        break;
      case 'homing':
        tank.weaponAmmo = 1;
        break;
      case 'gatling':
        tank.weaponAmmo = 1;
        break;
      case 'frag':
        tank.weaponAmmo = 1;
        break;
      case 'mine':
        tank.weaponAmmo = 2;
        break;
    }
  }

  public tryFire(tank: TankState): boolean {
    if (!tank.alive || tank.fireCooldown > 0) return false;
    const st = this.state;

    if (tank.weapon === 'laser') {
      this.fireLaser(tank);
      tank.weaponAmmo--;
      if (tank.weaponAmmo <= 0) tank.weapon = 'normal';
      tank.fireCooldown = 0.45;
      tank.recoil = 7;
      return true;
    }

    if (tank.weapon === 'gatling') {
      tank.gatlingBurstLeft = 14;
      tank.gatlingTickTimer = 0;
      tank.weaponAmmo--;
      if (tank.weaponAmmo <= 0) tank.weapon = 'normal';
      tank.fireCooldown = 0.55;
      return true;
    }

    if (tank.weapon === 'homing') {
      this.spawnBullet(tank, 'homing', 0);
      tank.weaponAmmo--;
      if (tank.weaponAmmo <= 0) tank.weapon = 'normal';
      tank.fireCooldown = 0.45;
      return true;
    }

    if (tank.weapon === 'frag') {
      this.spawnBullet(tank, 'frag', 0);
      tank.weaponAmmo--;
      if (tank.weaponAmmo <= 0) tank.weapon = 'normal';
      tank.fireCooldown = 0.35;
      return true;
    }

    if (tank.weapon === 'mine') {
      const mx = tank.x - Math.cos(tank.angle) * 24;
      const my = tank.y - Math.sin(tank.angle) * 24;
      // Do not plant directly in center of a portal
      const blockedByPortal = st.maze.portals.some((p) => Math.hypot(mx - p.x, my - p.y) < p.radius + 8);
      if (blockedByPortal) return false;
      const mine: Mine = {
        id: st.nextEntityId++,
        ownerId: tank.id,
        x: mx,
        y: my,
        armTimer: 1.2,
        armed: false,
        life: 32,
      };
      st.mines.push(mine);
      st.events.push({ type: 'shot', tankId: tank.id, weapon: 'mine', x: mx, y: my, angle: tank.angle });
      tank.weaponAmmo--;
      if (tank.weaponAmmo <= 0) tank.weapon = 'normal';
      tank.fireCooldown = 0.35;
      return true;
    }

    // Normal ricochet bullet (affected by modular Hull & Turret stats!)
    const stats = computeTankStats(tank.skin);
    const maxActive = Math.max(3, MAX_NORMAL_BULLETS_PER_TANK + stats.bulletMaxActiveBonus);
    const activeNormal = st.projectiles.filter(
      (p) => p.ownerId === tank.id && p.kind === 'normal',
    ).length;
    if (activeNormal >= maxActive) return false;

    this.spawnBullet(tank, 'normal', 0);
    tank.fireCooldown = 0.17 * stats.fireCooldownMult;
    return true;
  }

  /**
   * Spawns a projectile with anti-spawn-through-wall protection:
   * sweeps from tank center to muzzle so firing flush against a wall never tunnels behind it!
   */
  public spawnBullet(
    tank: TankState,
    kind: Projectile['kind'],
    angleOffset: number,
  ): Projectile {
    const st = this.state;
    const angle = tank.angle + angleOffset;
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);

    const stats = computeTankStats(tank.skin);
    const spec =
      kind === 'gatling'
        ? { speed: 440, r: 3.4, life: 2.2, maxBounces: 2, grace: 0.12, wallDmg: 0.5 }
        : kind === 'frag'
          ? { speed: 290, r: 7.2, life: 1.65, maxBounces: 6, grace: 0.22, wallDmg: 2 }
          : kind === 'homing'
            ? { speed: 245, r: 6.2, life: 7.5, maxBounces: 2, grace: 0.35, wallDmg: 2 }
            : {
                speed: 350 * stats.bulletSpeedMult,
                r: 5.2 * stats.bulletRadiusMult,
                life: 5.5,
                maxBounces: Math.max(4, 9 + stats.bulletMaxBouncesBonus),
                grace: 0.13,
                wallDmg: stats.bulletWallDamage,
              };

    // Anti-spawn-through-wall AND point-blank enemy sweep from tank center to muzzle tip
    const muzzleHit = sweepSegment(
      st.maze,
      tank.x,
      tank.y,
      dirX * MUZZLE_LEN,
      dirY * MUZZLE_LEN,
      spec.r,
      { tanks: st.tanks, ignoreTankId: tank.id },
    );

    let spawnX = tank.x + dirX * MUZZLE_LEN;
    let spawnY = tank.y + dirY * MUZZLE_LEN;
    let vx = dirX * spec.speed;
    let vy = dirY * spec.speed;
    let bounces = 0;
    let grace = spec.grace;
    let consumedAtMuzzle = false;

    if (muzzleHit && muzzleHit.kind === 'tank' && muzzleHit.tankId !== undefined) {
      spawnX = muzzleHit.x;
      spawnY = muzzleHit.y;
      const victim = st.tanks.find((t) => t.id === muzzleHit.tankId);
      if (victim && victim.alive) {
        const dmg = kind === 'homing' || kind === 'frag' ? 2 : 1;
        this.hitTank(victim, tank.id, dmg);
      }
      consumedAtMuzzle = true;
    } else if (muzzleHit && muzzleHit.kind === 'wall') {
      spawnX = muzzleHit.x + muzzleHit.nx * 1.2;
      spawnY = muzzleHit.y + muzzleHit.ny * 1.2;
      if (muzzleHit.wall && muzzleHit.wall.kind === 'crackable') {
        // Brick walls absorb shots cleanly — ZERO ricochet off brick walls!
        this.damageWall(muzzleHit.wall, spec.wallDmg);
        consumedAtMuzzle = true;
      } else {
        const dot = vx * muzzleHit.nx + vy * muzzleHit.ny;
        if (dot < 0) {
          vx -= 2 * dot * muzzleHit.nx;
          vy -= 2 * dot * muzzleHit.ny;
          const nlen = Math.hypot(vx, vy) || 1;
          vx = (vx / nlen) * spec.speed;
          vy = (vy / nlen) * spec.speed;
          bounces = 1;
          // Keep brief muzzle grace so firing near a solid wall doesn't explode inside your own nose on frame 0
          grace = Math.max(0.11, spec.grace * 0.8);
          st.events.push({
            type: 'ricochet',
            x: muzzleHit.x,
            y: muzzleHit.y,
            nx: muzzleHit.nx,
            ny: muzzleHit.ny,
            kind,
          });
        }
      }
    }

    const proj: Projectile = {
      id: st.nextEntityId++,
      ownerId: tank.id,
      kind,
      x: spawnX,
      y: spawnY,
      vx,
      vy,
      speed: spec.speed,
      radius: spec.r,
      life: consumedAtMuzzle ? 0 : spec.life,
      maxLife: spec.life,
      bounces,
      maxBounces: spec.maxBounces,
      selfGrace: grace,
      portalCooldown: 0,
      portalHops: 0,
      maxPortalHops: 6,
      damage: kind === 'homing' || kind === 'frag' ? 2 : 1,
      wallDamage: spec.wallDmg,
      targetTankId: null,
      armed: kind !== 'homing',
      trail: [{ x: spawnX, y: spawnY }],
    };

    tank.recoil = kind === 'gatling' ? 3.5 : 6.5;
    st.events.push({
      type: 'shot',
      tankId: tank.id,
      weapon: kind === 'shrapnel' ? 'frag' : kind,
      x: spawnX,
      y: spawnY,
      angle,
    });

    if (consumedAtMuzzle) {
      if (kind === 'frag') {
        proj.life = 0.01;
        this.detonateFrag(proj);
      }
      return proj;
    }

    st.projectiles.push(proj);
    return proj;
  }

  private fireLaser(tank: TankState): void {
    const st = this.state;
    const dirX = Math.cos(tank.angle);
    const dirY = Math.sin(tank.angle);
    const muzzleHit = sweepSegment(st.maze, tank.x, tank.y, dirX * MUZZLE_LEN, dirY * MUZZLE_LEN, 2);
    const sx = muzzleHit ? muzzleHit.x + muzzleHit.nx * 0.4 : tank.x + dirX * MUZZLE_LEN;
    const sy = muzzleHit ? muzzleHit.y + muzzleHit.ny * 0.4 : tank.y + dirY * MUZZLE_LEN;

    const trace = traceRay(
      st.maze,
      sx,
      sy,
      dirX,
      dirY,
      1900,
      10,
      2.5,
      st.tanks,
      tank.id,
      true,
    );

    st.lasers.push({
      id: st.nextEntityId++,
      ownerId: tank.id,
      points: trace.points,
      life: 0.34,
      maxLife: 0.34,
      color: tank.skin.accentHex,
    });
    st.events.push({ type: 'laser_fire', ownerId: tank.id, points: trace.points });
    st.events.push({ type: 'shot', tankId: tank.id, weapon: 'laser', x: sx, y: sy, angle: tank.angle });

    if (trace.hitWall && trace.hitWall.kind === 'crackable') {
      this.damageWall(trace.hitWall, 2);
    }

    if (trace.hitTankId !== null) {
      const victim = st.tanks.find((t) => t.id === trace.hitTankId);
      if (victim && victim.alive) {
        if (!trace.hitSelf || trace.bounces > 0 || trace.portalHops > 0) {
          this.hitTank(victim, tank.id, 2);
        }
      }
    }

    // Check if laser intersects any mine along its segments
    for (let i = 0; i < trace.points.length - 1; i++) {
      const a = trace.points[i]!;
      const b = trace.points[i + 1]!;
      if (b.jumped) continue;
      for (const mine of [...st.mines]) {
        if (this.pointSegmentDist(mine.x, mine.y, a.x, a.y, b.x, b.y) < MINE_RADIUS + 4) {
          this.detonateMine(mine);
        }
      }
    }
  }

  /** Computes the live aiming preview ray for a laser OR a Modern MBT hull with tactical laser sight! */
  public getLaserPreview(tank: TankState): Array<{ x: number; y: number; jumped?: boolean }> {
    if (!tank.alive) return [];
    const stats = computeTankStats(tank.skin);
    const isLaser = tank.weapon === 'laser';
    if (!isLaser && stats.tacticalAimBounces <= 0) return [];

    const dirX = Math.cos(tank.angle);
    const dirY = Math.sin(tank.angle);
    const muzzleHit = sweepSegment(this.state.maze, tank.x, tank.y, dirX * MUZZLE_LEN, dirY * MUZZLE_LEN, 2);
    const sx = muzzleHit ? muzzleHit.x + muzzleHit.nx * 0.4 : tank.x + dirX * MUZZLE_LEN;
    const sy = muzzleHit ? muzzleHit.y + muzzleHit.ny * 0.4 : tank.y + dirY * MUZZLE_LEN;
    const maxLen = isLaser ? 1600 : 420;
    const maxBounces = isLaser ? 6 : stats.tacticalAimBounces;
    const trace = traceRay(this.state.maze, sx, sy, dirX, dirY, maxLen, maxBounces, 2.5, this.state.tanks, tank.id, true);
    return trace.points;
  }

  private updateProjectiles(dt: number): void {
    const st = this.state;

    for (const proj of [...st.projectiles]) {
      if (proj.life <= 0) continue;
      proj.life -= dt;
      proj.selfGrace = Math.max(0, proj.selfGrace - dt);
      proj.portalCooldown = Math.max(0, proj.portalCooldown - dt);

      if (proj.kind === 'homing') {
        if (proj.selfGrace <= 0) proj.armed = true;
        this.steerHomingMissile(proj, dt);
      }

      if (proj.life <= 0) {
        if (proj.kind === 'frag') {
          this.detonateFrag(proj);
        }
        continue;
      }

      let remDt = dt;
      let stepsThisTick = 0;

      while (remDt > 1e-6 && proj.life > 0 && stepsThisTick < MAX_BOUNCES_PER_STEP) {
        stepsThisTick++;
        const dx = proj.vx * remDt;
        const dy = proj.vy * remDt;

        const hit = sweepSegment(st.maze, proj.x, proj.y, dx, dy, proj.radius, {
          checkPortals: proj.portalCooldown <= 0 && proj.portalHops < proj.maxPortalHops,
          tanks: st.tanks,
          ignoreTankId: proj.selfGrace > 0 ? proj.ownerId : null,
        });

        // Also check mine hits along segment
        const hitSegEndX = hit ? hit.x : proj.x + dx;
        const hitSegEndY = hit ? hit.y : proj.y + dy;
        for (const mine of [...st.mines]) {
          if (this.pointSegmentDist(mine.x, mine.y, proj.x, proj.y, hitSegEndX, hitSegEndY) < MINE_RADIUS + proj.radius) {
            proj.life = 0;
            this.detonateMine(mine);
            break;
          }
        }
        if (proj.life <= 0) break;

        if (!hit) {
          proj.x += dx;
          proj.y += dy;
          break;
        }

        const usedDt = remDt * hit.t;
        remDt = Math.max(0, remDt - usedDt);

        if (hit.kind === 'tank' && hit.tankId !== undefined) {
          proj.x = hit.x;
          proj.y = hit.y;
          const victim = st.tanks.find((t) => t.id === hit.tankId);
          if (victim && victim.alive) {
            if (proj.kind === 'frag') {
              this.hitTank(victim, proj.ownerId, 2);
              this.detonateFrag(proj);
            } else {
              proj.life = 0;
              this.hitTank(victim, proj.ownerId, proj.damage);
            }
          }
          break;
        }

        if (hit.kind === 'portal' && hit.portal) {
          const dest = st.maze.portals.find((p) => p.id === hit.portal!.targetId);
          if (dest) {
            const spd = Math.hypot(proj.vx, proj.vy) || proj.speed;
            const nx = proj.vx / spd;
            const ny = proj.vy / spd;
            const sx = hit.portal.x;
            const sy = hit.portal.y;
            const exitDist = dest.radius + proj.radius + 3;
            const exitCheck = sweepSegment(st.maze, dest.x, dest.y, nx * exitDist, ny * exitDist, proj.radius);
            if (exitCheck && exitCheck.kind === 'wall') {
              proj.x = exitCheck.x + exitCheck.nx * 0.5;
              proj.y = exitCheck.y + exitCheck.ny * 0.5;
            } else {
              proj.x = dest.x + nx * exitDist;
              proj.y = dest.y + ny * exitDist;
            }
            proj.portalCooldown = 0.16;
            proj.portalHops++;
            proj.selfGrace = 0;
            proj.trail = [{ x: proj.x, y: proj.y }];
            st.events.push({
              type: 'portal',
              x1: sx,
              y1: sy,
              x2: dest.x,
              y2: dest.y,
              color: hit.portal.color,
              isTank: false,
            });
            continue;
          }
        }

        if (hit.kind === 'wall' && hit.wall) {
          proj.x = hit.x + hit.nx * 0.12;
          proj.y = hit.y + hit.ny * 0.12;

          if (hit.wall.kind === 'crackable') {
            // Brick walls ALWAYS absorb the impact — never ricochet off brick walls!
            this.damageWall(hit.wall, proj.wallDamage);
            if (proj.kind === 'frag') {
              this.detonateFrag(proj);
            } else {
              proj.life = 0;
            }
            break;
          }

          // Exact reflection with forced speed renormalization (zero float drift)
          const dot = proj.vx * hit.nx + proj.vy * hit.ny;
          proj.vx -= 2 * dot * hit.nx;
          proj.vy -= 2 * dot * hit.ny;
          const nspd = Math.hypot(proj.vx, proj.vy) || 1;
          proj.vx = (proj.vx / nspd) * proj.speed;
          proj.vy = (proj.vy / nspd) * proj.speed;
          proj.bounces++;
          proj.selfGrace = 0;

          st.events.push({
            type: 'ricochet',
            x: hit.x,
            y: hit.y,
            nx: hit.nx,
            ny: hit.ny,
            kind: proj.kind,
          });

          if (proj.bounces > proj.maxBounces) {
            if (proj.kind === 'frag') this.detonateFrag(proj);
            else proj.life = 0;
            break;
          }
        }
      }

      // Safety fuse if trapped in a micro-corner
      if (stepsThisTick >= MAX_BOUNCES_PER_STEP) {
        proj.life = 0;
      }

      // Keep bullet strictly inside world bounds
      const maxW = st.maze.cols * st.maze.cellSize;
      const maxH = st.maze.rows * st.maze.cellSize;
      if (
        !Number.isFinite(proj.x) ||
        !Number.isFinite(proj.y) ||
        proj.x < 0 ||
        proj.x > maxW ||
        proj.y < 0 ||
        proj.y > maxH
      ) {
        proj.life = 0;
      }

      if (proj.life > 0) {
        proj.trail.push({ x: proj.x, y: proj.y });
        if (proj.trail.length > 10) proj.trail.shift();
      }
    }

    st.projectiles = st.projectiles.filter((p) => p.life > 0);
  }

  private steerHomingMissile(proj: Projectile, dt: number): void {
    const st = this.state;
    // Always lock onto the nearest alive ENEMY tank (never U-turn into own shooter while an enemy lives!)
    let target: TankState | null = null;
    let bestD = Infinity;
    for (const t of st.tanks) {
      if (!t.alive || t.id === proj.ownerId) continue;
      const d = Math.hypot(t.x - proj.x, t.y - proj.y);
      if (d < bestD) {
        bestD = d;
        target = t;
      }
    }
    if (!target) return;

    const mCell = worldToCell(st.maze, proj.x, proj.y);
    const tCell = worldToCell(st.maze, target.x, target.y);

    let aimX = target.x;
    let aimY = target.y;

    if (mCell.col !== tCell.col || mCell.row !== tCell.row) {
      const cellKey = tCell.row * st.maze.cols + tCell.col;
      let cached = this.homingFields.get(target.id);
      if (!cached || cached.cellKey !== cellKey || cached.field.mazeVersion !== st.maze.version) {
        cached = {
          cellKey,
          field: computeFlowField(st.maze, tCell.col, tCell.row, 2.2),
        };
        this.homingFields.set(target.id, cached);
      }
      const wp = getFlowWaypoint(st.maze, cached.field, mCell.col, mCell.row);
      if (wp) {
        aimX = wp.x;
        aimY = wp.y;
      }
    }

    const curAngle = Math.atan2(proj.vy, proj.vx);
    const wantAngle = Math.atan2(aimY - proj.y, aimX - proj.x);
    const diff = wrapAngle(wantAngle - curAngle);
    const maxTurn = 5.6 * dt;
    const nextAngle = curAngle + Math.max(-maxTurn, Math.min(maxTurn, diff));
    proj.vx = Math.cos(nextAngle) * proj.speed;
    proj.vy = Math.sin(nextAngle) * proj.speed;
  }

  private detonateFrag(bomb: Projectile): void {
    if (bomb.life <= 0) return;
    bomb.life = 0;
    const st = this.state;
    st.events.push({ type: 'frag_explode', x: bomb.x, y: bomb.y });

    // Break adjacent crackable walls within blast radius
    this.blastNearbyCrackables(bomb.x, bomb.y, 64);

    // Spawn 10 fast bouncing shrapnel pellets
    const count = 10;
    const baseAngle = this.rng.range(0, Math.PI * 2);
    for (let i = 0; i < count; i++) {
      const a = baseAngle + (i / count) * Math.PI * 2;
      const spd = 390;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const shrap: Projectile = {
        id: st.nextEntityId++,
        ownerId: bomb.ownerId,
        kind: 'shrapnel',
        x: bomb.x + dx * 4,
        y: bomb.y + dy * 4,
        vx: dx * spd,
        vy: dy * spd,
        speed: spd,
        radius: 3.5,
        life: 1.05,
        maxLife: 1.05,
        bounces: 0,
        maxBounces: 2,
        selfGrace: 0.06,
        portalCooldown: 0.08,
        portalHops: 0,
        maxPortalHops: 3,
        damage: 1,
        wallDamage: 1,
        targetTankId: null,
        armed: true,
        trail: [{ x: bomb.x, y: bomb.y }],
      };
      st.projectiles.push(shrap);
    }
  }

  private updateMines(dt: number): void {
    const st = this.state;
    for (const mine of [...st.mines]) {
      if (mine.life <= 0) continue;
      mine.life -= dt;
      if (!mine.armed) {
        mine.armTimer -= dt;
        if (mine.armTimer <= 0) mine.armed = true;
        continue;
      }

      for (const tank of st.tanks) {
        if (!tank.alive) continue;
        if (Math.hypot(tank.x - mine.x, tank.y - mine.y) < MINE_TRIGGER_RADIUS) {
          this.detonateMine(mine);
          break;
        }
      }
    }
    st.mines = st.mines.filter((m) => m.life > 0);
  }

  private detonateMine(mine: Mine): void {
    if (mine.life <= 0) return;
    mine.life = 0;
    const st = this.state;
    st.events.push({ type: 'mine_explode', x: mine.x, y: mine.y });

    const blastR = 62;
    this.blastNearbyCrackables(mine.x, mine.y, blastR);

    for (const tank of st.tanks) {
      if (!tank.alive) continue;
      if (Math.hypot(tank.x - mine.x, tank.y - mine.y) < blastR) {
        this.hitTank(tank, mine.ownerId, 2);
      }
    }

    // Chain-detonate nearby mines
    for (const other of [...st.mines]) {
      if (other.id !== mine.id && other.life > 0 && Math.hypot(other.x - mine.x, other.y - mine.y) < blastR) {
        this.detonateMine(other);
      }
    }
  }

  private blastNearbyCrackables(x: number, y: number, radius: number): void {
    const m = this.state.maze;
    const cs = m.cellSize;
    for (let r = 1; r < m.rows; r++) {
      for (let c = 0; c < m.cols; c++) {
        const edge = m.hWalls[r]![c]!;
        if (edge.kind !== 'crackable') continue;
        const wx = (c + 0.5) * cs;
        const wy = r * cs;
        if (Math.hypot(wx - x, wy - y) < radius + cs * 0.35) {
          this.damageWall({ horiz: true, r, c, kind: 'crackable', x1: c * cs, y1: wy, x2: (c + 1) * cs, y2: wy }, 2);
        }
      }
    }
    for (let r = 0; r < m.rows; r++) {
      for (let c = 1; c < m.cols; c++) {
        const edge = m.vWalls[r]![c]!;
        if (edge.kind !== 'crackable') continue;
        const wx = c * cs;
        const wy = (r + 0.5) * cs;
        if (Math.hypot(wx - x, wy - y) < radius + cs * 0.35) {
          this.damageWall({ horiz: false, r, c, kind: 'crackable', x1: wx, y1: r * cs, x2: wx, y2: (r + 1) * cs }, 2);
        }
      }
    }
  }

  public damageWall(wall: WallSegment, amount: number): boolean {
    const m = this.state.maze;
    const edge = wall.horiz ? m.hWalls[wall.r]![wall.c]! : m.vWalls[wall.r]![wall.c]!;
    if (edge.kind !== 'crackable') return false;

    edge.hp -= amount;
    const mx = (wall.x1 + wall.x2) * 0.5;
    const my = (wall.y1 + wall.y2) * 0.5;

    if (edge.hp <= 0) {
      edge.kind = 'broken';
      edge.hp = 0;
      m.version++;
      this.homingFields.clear();
      this.state.events.push({ type: 'wall_break', horiz: wall.horiz, r: wall.r, c: wall.c, x: mx, y: my });
      return true;
    } else {
      m.version++;
      this.state.events.push({
        type: 'wall_crack',
        horiz: wall.horiz,
        r: wall.r,
        c: wall.c,
        x: mx,
        y: my,
        hp: edge.hp,
      });
      return false;
    }
  }

  private hitTank(victim: TankState, killerId: number | null, damage = 1): void {
    if (!victim.alive || victim.invulnTimer > 0) return;

    if (victim.shieldActive) {
      const stats = computeTankStats(victim.skin);
      victim.shieldActive = false;
      victim.invulnTimer = 0.38 + stats.shieldInvulnBonus;
      this.state.events.push({ type: 'shield_break', tankId: victim.id, x: victim.x, y: victim.y });
      return;
    }

    victim.hp = Math.max(0, victim.hp - Math.max(1, damage));

    if (victim.hp > 0) {
      // Short 0.10s anti-double-tick grace prevents same-tick shrapnel double hits while letting rapid-fire & gatling land cleanly!
      victim.invulnTimer = 0.1;
      victim.hitFlashTimer = 0.22;
      this.state.events.push({
        type: 'tank_hit',
        tankId: victim.id,
        attackerId: killerId,
        x: victim.x,
        y: victim.y,
        damage,
        hp: victim.hp,
        maxHp: victim.maxHp,
      });
      return;
    }

    victim.alive = false;
    victim.gatlingBurstLeft = 0;
    this.state.events.push({
      type: 'tank_destroyed',
      tankId: victim.id,
      killerId,
      x: victim.x,
      y: victim.y,
      colorHex: victim.skin.bodyHex,
    });
  }

  private spawnCrate(): void {
    const st = this.state;
    const { cols, rows } = st.maze;
    const candidates: Array<{ c: number; r: number }> = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const pos = cellCenter(c, r, st.maze.cellSize);
        const busy =
          st.crates.some((k) => k.col === c && k.row === r) ||
          st.nitros.some((n) => n.col === c && n.row === r) ||
          st.maze.portals.some((p) => p.col === c && p.row === r) ||
          st.tanks.some((t) => t.alive && Math.hypot(t.x - pos.x, t.y - pos.y) < 75);
        if (!busy) candidates.push({ c, r });
      }
    }

    if (candidates.length === 0) return;
    const chosen = this.rng.pick(candidates);
    const pos = cellCenter(chosen.c, chosen.r, st.maze.cellSize);
    st.crates.push({
      id: st.nextEntityId++,
      col: chosen.c,
      row: chosen.r,
      x: pos.x,
      y: pos.y,
      weapon: this.rng.pick(POWERUP_POOL),
      bobPhase: this.rng.range(0, Math.PI * 2),
    });
  }

  public spawnNitro(): void {
    const st = this.state;
    const { cols, rows } = st.maze;
    const candidates: Array<{ c: number; r: number }> = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const pos = cellCenter(c, r, st.maze.cellSize);
        const busy =
          st.crates.some((k) => k.col === c && k.row === r) ||
          st.nitros.some((n) => n.col === c && n.row === r) ||
          st.maze.portals.some((p) => p.col === c && p.row === r) ||
          st.tanks.some((t) => t.alive && Math.hypot(t.x - pos.x, t.y - pos.y) < 85);
        if (!busy) candidates.push({ c, r });
      }
    }

    if (candidates.length === 0) return;
    const chosen = this.rng.pick(candidates);
    const pos = cellCenter(chosen.c, chosen.r, st.maze.cellSize);
    st.nitros.push({
      id: st.nextEntityId++,
      col: chosen.c,
      row: chosen.r,
      x: pos.x,
      y: pos.y,
      bobPhase: this.rng.range(0, Math.PI * 2),
    });
  }

  private pointSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-8) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }
}
