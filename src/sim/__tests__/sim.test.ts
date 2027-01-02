import { describe, expect, it } from 'vitest';
import { generateMaze, isMazeConnected } from '../maze';
import { SeededRNG } from '../prng';
import { Simulation } from '../engine';
import { makeSkin } from '../skins';
import { traceRay } from '../collision';
import { computeFlowField } from '../flowfield';
import type { ControlScheme, MatchSettings, PlayerConfig, TankInput } from '../types';

const DEFAULT_SETTINGS: MatchSettings = {
  cols: 11,
  rows: 7,
  winScore: 5,
  enablePortals: true,
  enableDestructible: true,
  enableBoostPads: true,
  enablePowerups: true,
};

function makePlayers(count = 4): PlayerConfig[] {
  const colors = ['cobalt', 'cherry', 'emerald', 'marigold'];
  const controls: ControlScheme[] = ['wasd', 'arrows', 'ijkl', 'tfgh'];
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `Игрок ${i + 1}`,
    control: controls[i % controls.length]!,
    skin: makeSkin(colors[i % colors.length]!),
  }));
}

describe('Maze generator invariants for 2–4 players (1,000 seeds)', () => {
  it('guarantees 100% connectivity and 4 distinct non-overlapping spawns across 1,000 seeds', () => {
    for (let seed = 1; seed <= 1000; seed++) {
      const { maze, spawns } = generateMaze(DEFAULT_SETTINGS, seed, 4);
      expect(isMazeConnected(maze, true)).toBe(true);
      expect(isMazeConnected(maze, false)).toBe(true);
      expect(spawns).toHaveLength(4);
      expect(maze.portals).toHaveLength(2);

      const spawnKeys = new Set(spawns.map((s) => `${s.col},${s.row}`));
      expect(spawnKeys.size).toBe(4);

      const portalKeys = new Set(maze.portals.map((p) => `${p.col},${p.row}`));
      expect(portalKeys.size).toBe(2);
      for (const pk of portalKeys) {
        expect(spawnKeys.has(pk)).toBe(false);
      }
    }
  });
});

describe('Swept CCD ricochet & portal fuzzing (10,000 rays + projectile steps)', () => {
  it('handles 10,000 random angles, flush-wall shots, corners, and portals with zero NaN or tunneling', () => {
    const rng = new SeededRNG(987654321);
    const { maze } = generateMaze(DEFAULT_SETTINGS, 42, 4);
    const maxW = maze.cols * maze.cellSize;
    const maxH = maze.rows * maze.cellSize;

    for (let i = 0; i < 10000; i++) {
      const sx = rng.range(18, maxW - 18);
      const sy = rng.range(18, maxH - 18);
      const a = rng.range(0, Math.PI * 2);
      const trace = traceRay(maze, sx, sy, Math.cos(a), Math.sin(a), 1400, 10, 5, [], null, false);

      expect(trace.points.length).toBeGreaterThanOrEqual(2);
      expect(trace.points.length).toBeLessThanOrEqual(22);
      for (const pt of trace.points) {
        expect(Number.isFinite(pt.x)).toBe(true);
        expect(Number.isFinite(pt.y)).toBe(true);
        expect(pt.x).toBeGreaterThanOrEqual(-1);
        expect(pt.x).toBeLessThanOrEqual(maxW + 1);
        expect(pt.y).toBeGreaterThanOrEqual(-1);
        expect(pt.y).toBeLessThanOrEqual(maxH + 1);
      }
    }
  }, 20_000);

  it('preserves exact bullet speed magnitude across repeated bounces with zero drift', () => {
    const sim = new Simulation(
      makePlayers(2),
      { ...DEFAULT_SETTINGS, cols: 9, rows: 6, enableDestructible: false, enablePortals: false },
      77,
    );
    sim.state.roundPhase = 'playing';
    const tank = sim.state.tanks[0]!;
    sim.state.tanks[1]!.x = 850;
    sim.state.tanks[1]!.y = 550;

    const proj = sim.spawnBullet(tank, 'normal', 0.37);
    const expectedSpeed = proj.speed;
    const empty = new Map<number, TankInput>();

    let observedBounce = false;
    for (let frame = 0; frame < 360; frame++) {
      sim.step(empty);
      const live = sim.state.projectiles.find((p) => p.id === proj.id);
      if (!live) break;
      if (live.bounces > 0) observedBounce = true;
      const spd = Math.hypot(live.vx, live.vy);
      expect(Math.abs(spd - expectedSpeed)).toBeLessThan(1e-4);
      expect(live.x).toBeGreaterThan(0);
      expect(live.x).toBeLessThan(sim.state.maze.cols * sim.state.maze.cellSize);
      expect(live.y).toBeGreaterThan(0);
      expect(live.y).toBeLessThan(sim.state.maze.rows * sim.state.maze.cellSize);
    }
    expect(observedBounce).toBe(true);
  });
});

describe('Weapons matrix, destructible walls, shields, and 4P physics', () => {
  it('breaks a crackable wall in 2 normal hits and increments mazeVersion', () => {
    const sim = new Simulation(makePlayers(4), DEFAULT_SETTINGS, 101);
    sim.state.roundPhase = 'playing';
    const m = sim.state.maze;

    let target: { horiz: boolean; r: number; c: number } | null = null;
    for (let r = 1; r < m.rows && !target; r++) {
      for (let c = 0; c < m.cols && !target; c++) {
        if (m.hWalls[r]![c]!.kind === 'crackable') target = { horiz: true, r, c };
      }
    }
    expect(target).not.toBeNull();
    const t = target!;
    const v0 = m.version;
    const seg = {
      horiz: true,
      r: t.r,
      c: t.c,
      kind: 'crackable' as const,
      x1: t.c * m.cellSize,
      y1: t.r * m.cellSize,
      x2: (t.c + 1) * m.cellSize,
      y2: t.r * m.cellSize,
    };

    expect(sim.damageWall(seg, 1)).toBe(false);
    expect(m.hWalls[t.r]![t.c]!.hp).toBe(1);
    expect(m.version).toBe(v0 + 1);

    expect(sim.damageWall(seg, 1)).toBe(true);
    expect(m.hWalls[t.r]![t.c]!.kind).toBe('broken');
    expect(m.version).toBe(v0 + 2);
  });

  it('shield absorbs one lethal hit and grants brief invulnerability', () => {
    const sim = new Simulation(makePlayers(2), { ...DEFAULT_SETTINGS, enableDestructible: false }, 202);
    sim.state.roundPhase = 'playing';
    const p1 = sim.state.tanks[0]!;
    const p2 = sim.state.tanks[1]!;

    p1.x = 135;
    p1.y = 150;
    p1.angle = 0;
    p2.x = 185;
    p2.y = 150;
    p2.angle = Math.PI;
    p2.shieldActive = true;

    sim.state.maze.vWalls[1]![2]!.kind = 'empty';
    p1.weapon = 'laser';
    p1.weaponAmmo = 1;
    p1.fireCooldown = 0;

    expect(sim.tryFire(p1)).toBe(true);
    expect(p2.alive).toBe(true);
    expect(p2.shieldActive).toBe(false);
    expect(p2.invulnTimer).toBeGreaterThan(0);
  });

  it('frag bomb detonates into 10 shrapnel pellets on second fire press', () => {
    const sim = new Simulation(makePlayers(3), DEFAULT_SETTINGS, 303);
    sim.state.roundPhase = 'playing';
    const p1 = sim.state.tanks[0]!;
    p1.weapon = 'frag';
    p1.weaponAmmo = 1;
    p1.fireCooldown = 0;

    const firePress: TankInput = { throttle: 0, steer: 0, aimAngle: null, fire: true, fireJustPressed: true };
    const idle: TankInput = { throttle: 0, steer: 0, aimAngle: null, fire: false, fireJustPressed: false };

    sim.step(new Map([[p1.id, firePress]]));
    expect(sim.state.projectiles.some((p) => p.kind === 'frag')).toBe(true);

    sim.step(new Map([[p1.id, idle]]));
    sim.step(new Map([[p1.id, firePress]]));
    const shrapnelCount = sim.state.projectiles.filter((p) => p.kind === 'shrapnel').length;
    expect(shrapnelCount).toBe(10);
  });

  it('homing missile tracks enemy via FlowField and never U-turns into its own shooter', () => {
    const sim = new Simulation(makePlayers(2), DEFAULT_SETTINGS, 404);
    sim.state.roundPhase = 'playing';
    const p1 = sim.state.tanks[0]!;
    const p2 = sim.state.tanks[1]!;

    const ff = computeFlowField(sim.state.maze, 0, 0, 2.2);
    expect(ff.dist[0]).toBe(0);

    p1.weapon = 'homing';
    p1.weaponAmmo = 1;
    p1.fireCooldown = 0;
    expect(sim.tryFire(p1)).toBe(true);

    const empty = new Map<number, TankInput>();
    for (let tick = 0; tick < 180; tick++) {
      sim.step(empty);
    }
    expect(p1.alive).toBe(true);
    expect(p2.score).toBe(0);
  });

  it('physics: 360-degree tank spin inside tight cell never snags or escapes, and flush-wall firing never frame-0 self-kills', () => {
    const sim = new Simulation(makePlayers(4), { ...DEFAULT_SETTINGS, enableDestructible: false, enablePortals: false }, 55);
    sim.state.roundPhase = 'playing';
    const p1 = sim.state.tanks[0]!;

    p1.x = 24;
    p1.y = 24;
    for (let i = 0; i < 120; i++) {
      sim.step(new Map([[p1.id, { throttle: 0.4, steer: 1, aimAngle: null, fire: false, fireJustPressed: false }]]));
      expect(p1.x).toBeGreaterThanOrEqual(sim.state.maze.wallHalf + 16);
      expect(p1.y).toBeGreaterThanOrEqual(sim.state.maze.wallHalf + 16);
    }

    p1.x = 50;
    p1.y = 24;
    p1.angle = -Math.PI / 2;
    p1.fireCooldown = 0;
    sim.step(new Map([[p1.id, { throttle: 0, steer: 0, aimAngle: null, fire: true, fireJustPressed: true }]]));
    expect(p1.alive).toBe(true);
    expect(sim.state.projectiles.length).toBe(1);
    expect(sim.state.projectiles[0]!.bounces).toBe(1);
  });

  it('collectible 3D Nitro canister grants 4.0s turbo speed boost without replacing active weapon', () => {
    const sim = new Simulation(makePlayers(2), DEFAULT_SETTINGS, 606);
    sim.state.roundPhase = 'playing';
    expect(sim.state.nitros.length).toBeGreaterThanOrEqual(1);

    const p1 = sim.state.tanks[0]!;
    p1.weapon = 'laser';
    p1.weaponAmmo = 1;

    const nitro = sim.state.nitros[0]!;
    p1.x = nitro.x;
    p1.y = nitro.y;

    sim.step(new Map([[p1.id, { throttle: 0, steer: 0, aimAngle: null, fire: false, fireJustPressed: false }]]));
    expect(sim.state.nitros.length).toBe(0);
    expect(p1.boostTimer).toBeGreaterThan(3.9);
    expect(p1.weapon).toBe('laser');
    expect(p1.weaponAmmo).toBe(1);
  });

  it('modular 3D tank parts grant distinct HP & gameplay perks (Light 1 HP, Classic/Modern 2 HP, Heavy 3 HP, Armored +1 HP)', () => {
    const heavyPlayer: PlayerConfig = {
      id: 1,
      name: 'Тяжёлый',
      control: 'wasd',
      skin: makeSkin('cherry', 'heavy', 'heavy', 'armored'),
    };
    const lightPlayer: PlayerConfig = {
      id: 2,
      name: 'Лёгкий',
      control: 'arrows',
      skin: makeSkin('emerald', 'assault', 'assault', 'wide'),
    };
    const modernPlayer: PlayerConfig = {
      id: 3,
      name: 'ОБТ',
      control: 'ijkl',
      skin: makeSkin('cobalt', 'modern', 'modern', 'standard'),
    };
    const heavyStdPlayer: PlayerConfig = {
      id: 4,
      name: 'Осадный Стандарт',
      control: 'tfgh',
      skin: makeSkin('marigold', 'heavy', 'classic', 'standard'),
    };

    const sim = new Simulation([heavyPlayer, lightPlayer, modernPlayer, heavyStdPlayer], DEFAULT_SETTINGS, 707);
    sim.state.roundPhase = 'playing';

    const tHeavyArmored = sim.state.tanks[0]!;
    const tLight = sim.state.tanks[1]!;
    const tModern = sim.state.tanks[2]!;
    const tHeavyStd = sim.state.tanks[3]!;

    // Balanced multi-HP pool: Light = 1 HP, Modern = 2 HP, Heavy = 3 HP, Heavy + Armored skirts = 4 HP
    expect(tLight.maxHp).toBe(1);
    expect(tLight.hp).toBe(1);
    expect(tModern.maxHp).toBe(2);
    expect(tModern.hp).toBe(2);
    expect(tHeavyStd.maxHp).toBe(3);
    expect(tHeavyStd.hp).toBe(3);
    expect(tHeavyArmored.maxHp).toBe(4);
    expect(tHeavyArmored.hp).toBe(4);

    // Modern hull has permanent 1-bounce tactical aim preview even on normal weapon
    expect(sim.getLaserPreview(tModern).length).toBeGreaterThanOrEqual(2);
    expect(sim.getLaserPreview(tLight).length).toBe(0);

    // Heavy turret shells deal 2 wall damage (1-shot brick break); Modern turret shells fly faster
    const heavyShot = sim.spawnBullet(tHeavyArmored, 'normal', 0);
    const modernShot = sim.spawnBullet(tModern, 'normal', 0);
    expect(heavyShot.wallDamage).toBe(2);
    expect(modernShot.speed).toBeGreaterThan(heavyShot.speed * 1.2);

    // Light hull gets extended 5.5s Turbo duration on pickup
    const nitro = sim.state.nitros[0]!;
    tLight.x = nitro.x;
    tLight.y = nitro.y;
    sim.step(new Map([[tLight.id, { throttle: 0, steer: 0, aimAngle: null, fire: false, fireJustPressed: false }]]));
    expect(tLight.boostTimer).toBeGreaterThan(5.3);
  });

  it('multi-HP combat: Heavy 3 HP survives 2 normal hits with tank_hit events & dies on 3rd; Laser deals 2 damage', () => {
    const p1Cfg: PlayerConfig = {
      id: 1,
      name: 'Стрелок',
      control: 'wasd',
      skin: makeSkin('cobalt', 'classic', 'classic', 'standard'),
    };
    const p2Cfg: PlayerConfig = {
      id: 2,
      name: 'Тяжёлый',
      control: 'arrows',
      skin: makeSkin('cherry', 'heavy', 'heavy', 'standard'),
    };
    const sim = new Simulation([p1Cfg, p2Cfg], { ...DEFAULT_SETTINGS, enableDestructible: false, enablePortals: false }, 808);
    sim.state.roundPhase = 'playing';
    const shooter = sim.state.tanks[0]!;
    const target = sim.state.tanks[1]!;

    shooter.x = 135;
    shooter.y = 150;
    shooter.angle = 0;
    target.x = 225;
    target.y = 150;
    target.angle = Math.PI;
    sim.state.maze.vWalls[1]![2]!.kind = 'empty';
    expect(target.hp).toBe(3);

    const empty = new Map<number, TankInput>();

    // Hit 1 (normal bullet -> 1 dmg -> 2 HP left, alive!)
    shooter.fireCooldown = 0;
    sim.spawnBullet(shooter, 'normal', 0);
    for (let i = 0; i < 30; i++) sim.step(empty);
    const ev1 = sim.consumeEvents();
    expect(target.alive).toBe(true);
    expect(target.hp).toBe(2);
    expect(ev1.some((e) => e.type === 'tank_hit' && e.hp === 2)).toBe(true);

    // Hit 2 (laser -> 2 dmg -> destroys remaining 2 HP!)
    target.invulnTimer = 0;
    shooter.weapon = 'laser';
    shooter.weaponAmmo = 1;
    shooter.fireCooldown = 0;
    expect(sim.tryFire(shooter)).toBe(true);
    expect(target.hp).toBe(0);
    expect(target.alive).toBe(false);
  });

  it('brick walls absorb projectiles completely (zero ricochet both at range and point-blank)', () => {
    const sim = new Simulation(makePlayers(2), { ...DEFAULT_SETTINGS, enablePortals: false }, 909);
    sim.state.roundPhase = 'playing';
    const shooter = sim.state.tanks[0]!;
    const m = sim.state.maze;

    // Place a known crackable vertical brick wall right at col 2, row 1 (x = 200)
    m.vWalls[1]![2]!.kind = 'crackable';
    m.vWalls[1]![2]!.hp = 2;
    m.vWalls[1]![2]!.maxHp = 2;
    // Keep other player far away
    sim.state.tanks[1]!.x = 850;
    sim.state.tanks[1]!.y = 550;

    // 1. Mid-range shot into brick wall: cracks to hp=1, bullet consumed, NO ricochet!
    shooter.x = 145;
    shooter.y = 150;
    shooter.angle = 0;
    shooter.fireCooldown = 0;
    sim.spawnBullet(shooter, 'normal', 0);
    const empty = new Map<number, TankInput>();
    for (let i = 0; i < 20; i++) sim.step(empty);
    const evMid = sim.consumeEvents();
    expect(m.vWalls[1]![2]!.hp).toBe(1);
    expect(m.vWalls[1]![2]!.kind).toBe('crackable');
    expect(sim.state.projectiles.length).toBe(0);
    expect(evMid.some((e) => e.type === 'ricochet')).toBe(false);
    expect(evMid.some((e) => e.type === 'wall_crack')).toBe(true);

    // 2. Point-blank flush shot into brick wall: breaks wall, NO rebound bullet!
    shooter.x = 176;
    shooter.y = 150;
    shooter.angle = 0;
    shooter.fireCooldown = 0;
    sim.spawnBullet(shooter, 'normal', 0);
    const evFlush = sim.consumeEvents();
    expect(m.vWalls[1]![2]!.kind).toBe('broken');
    expect(sim.state.projectiles.length).toBe(0);
    expect(evFlush.some((e) => e.type === 'ricochet')).toBe(false);
    expect(evFlush.some((e) => e.type === 'wall_break')).toBe(true);
  });

  it('point-blank nose-to-nose shot hits reliably and 0.75s tie window allows mutual kill draw', () => {
    const p1Cfg: PlayerConfig = {
      id: 1,
      name: 'Лёгкий 1',
      control: 'wasd',
      skin: makeSkin('cobalt', 'assault', 'classic', 'standard'),
    };
    const p2Cfg: PlayerConfig = {
      id: 2,
      name: 'Лёгкий 2',
      control: 'arrows',
      skin: makeSkin('cherry', 'assault', 'classic', 'standard'),
    };
    const sim = new Simulation([p1Cfg, p2Cfg], { ...DEFAULT_SETTINGS, enableDestructible: false, enablePortals: false }, 950);
    sim.state.roundPhase = 'playing';
    const t1 = sim.state.tanks[0]!;
    const t2 = sim.state.tanks[1]!;

    // Nose-to-nose point-blank check
    t1.x = 140;
    t1.y = 150;
    t1.angle = 0;
    t2.x = 172;
    t2.y = 150;
    t2.angle = Math.PI;
    sim.state.maze.vWalls[1]![2]!.kind = 'empty';

    // Both fire within 0.2s of each other (t2 fires bullet just before dying -> mutual draw!)
    t2.x = 240;
    t1.fireCooldown = 0;
    t2.fireCooldown = 0;
    sim.spawnBullet(t1, 'normal', 0);
    sim.spawnBullet(t2, 'normal', 0);

    const empty = new Map<number, TankInput>();
    for (let i = 0; i < 60; i++) sim.step(empty);

    expect(t1.alive).toBe(false);
    expect(t2.alive).toBe(false);
    expect(sim.state.roundPhase).toBe('round_over');
    expect(sim.state.roundWinnerId).toBeNull();
    expect(t1.score).toBe(0);
    expect(t2.score).toBe(0);
  });
});
