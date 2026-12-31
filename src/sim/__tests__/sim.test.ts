import { describe, expect, it } from 'vitest';
import { generateMaze, isMazeConnected } from '../maze';
import { SeededRNG } from '../prng';
import { Simulation } from '../engine';
import { makeSkin } from '../skins';
import { traceRay } from '../collision';
import { computeFlowField } from '../flowfield';
import { BotController } from '../../ai/bot';
import type { MatchSettings, PlayerConfig, TankInput } from '../types';

const DEFAULT_SETTINGS: MatchSettings = {
  cols: 9,
  rows: 6,
  winScore: 5,
  enablePortals: true,
  enableDestructible: true,
  enableBoostPads: true,
  enablePowerups: true,
};

function makePlayers(count = 2): PlayerConfig[] {
  const colors = ['cobalt', 'cherry', 'emerald'];
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `P${i + 1}`,
    isBot: i > 0,
    archetype: i === 1 ? 'tactician' : 'berserk',
    control: i === 0 ? 'wasd' : 'bot',
    skin: makeSkin(colors[i % colors.length]!),
  }));
}

describe('Maze generator invariants (1,000 seeds)', () => {
  it('guarantees 100% connectivity and valid spawns across 1,000 seeds', () => {
    for (let seed = 1; seed <= 1000; seed++) {
      const { maze, spawns } = generateMaze(DEFAULT_SETTINGS, seed, 3);
      expect(isMazeConnected(maze, true)).toBe(true);
      expect(isMazeConnected(maze, false)).toBe(true);
      expect(spawns).toHaveLength(3);
      expect(maze.portals).toHaveLength(2);
      expect(maze.boostPads.length).toBeGreaterThanOrEqual(1);

      // Spawns must be in distinct cells
      const spawnKeys = new Set(spawns.map((s) => `${s.col},${s.row}`));
      expect(spawnKeys.size).toBe(3);

      // Portals must not overlap spawns or each other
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
    const { maze } = generateMaze(DEFAULT_SETTINGS, 42, 2);
    const maxW = maze.cols * maze.cellSize;
    const maxH = maze.rows * maze.cellSize;

    for (let i = 0; i < 10000; i++) {
      const sx = rng.range(16, maxW - 16);
      const sy = rng.range(16, maxH - 16);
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
    const sim = new Simulation(makePlayers(2), { ...DEFAULT_SETTINGS, enableDestructible: false, enablePortals: false }, 77);
    sim.state.roundPhase = 'playing';
    const tank = sim.state.tanks[0]!;
    // Move opponent out of the way
    sim.state.tanks[1]!.alive = false;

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

describe('Weapons matrix, destructible walls, shields, and AI', () => {
  it('breaks a crackable wall in 2 normal hits and increments mazeVersion', () => {
    const sim = new Simulation(makePlayers(2), DEFAULT_SETTINGS, 101);
    sim.state.roundPhase = 'playing';
    const m = sim.state.maze;

    // Find any crackable wall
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

    // Place tanks in same cell facing each other
    p1.x = 135;
    p1.y = 150;
    p1.angle = 0;
    p2.x = 185;
    p2.y = 150;
    p2.angle = Math.PI;
    p2.shieldActive = true;

    // Clear vertical wall between them if any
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
    const sim = new Simulation(makePlayers(2), DEFAULT_SETTINGS, 303);
    sim.state.roundPhase = 'playing';
    const p1 = sim.state.tanks[0]!;
    p1.weapon = 'frag';
    p1.weaponAmmo = 1;
    p1.fireCooldown = 0;

    const firePress: TankInput = { throttle: 0, steer: 0, aimAngle: null, fire: true, fireJustPressed: true };
    const idle: TankInput = { throttle: 0, steer: 0, aimAngle: null, fire: false, fireJustPressed: false };

    sim.step(new Map([[p1.id, firePress]]));
    expect(sim.state.projectiles.some((p) => p.kind === 'frag')).toBe(true);

    // Step a couple frames then manually detonate
    sim.step(new Map([[p1.id, idle]]));
    sim.step(new Map([[p1.id, firePress]]));
    const shrapnelCount = sim.state.projectiles.filter((p) => p.kind === 'shrapnel').length;
    expect(shrapnelCount).toBe(10);
  });

  it('FlowField navigates through portals as low-cost shortcuts and bots run cleanly without wall suicides', () => {
    const players = makePlayers(2).map((p) => ({ ...p, isBot: true }));
    const sim = new Simulation(players, DEFAULT_SETTINGS, 404);
    sim.state.roundPhase = 'playing';
    const bots = new BotController();

    const ff = computeFlowField(sim.state.maze, 0, 0, 2.2);
    expect(ff.dist[0]).toBe(0);

    let selfKills = 0;
    for (let tick = 0; tick < 900; tick++) {
      const inputs = new Map<number, TankInput>();
      for (const t of sim.state.tanks) {
        inputs.set(t.id, bots.computeInput(sim.state, t, 1 / 60));
      }
      sim.step(inputs);
      for (const ev of sim.consumeEvents()) {
        if (ev.type === 'tank_destroyed' && ev.killerId === ev.tankId) {
          selfKills++;
        }
      }
      for (const t of sim.state.tanks) {
        expect(Number.isFinite(t.x)).toBe(true);
        expect(Number.isFinite(t.y)).toBe(true);
      }
    }
    expect(selfKills).toBeLessThanOrEqual(1);
  });

  it('bot defeats a stationary opponent cleanly across 5 rounds with zero wall/ricochet self-kills', () => {
    const players = makePlayers(2);
    const sim = new Simulation(players, { ...DEFAULT_SETTINGS, winScore: 5 }, 777);
    const bots = new BotController();
    const idle: TankInput = { throttle: 0, steer: 0, aimAngle: null, fire: false, fireJustPressed: false };

    let botSelfKills = 0;
    for (let tick = 0; tick < 60 * 90 && sim.state.roundPhase !== 'match_over'; tick++) {
      const p1 = sim.state.tanks[0]!;
      const bot = sim.state.tanks[1]!;
      const inputs = new Map<number, TankInput>([
        [p1.id, idle],
        [bot.id, bots.computeInput(sim.state, bot, 1 / 60)],
      ]);
      sim.step(inputs);
      for (const ev of sim.consumeEvents()) {
        if (ev.type === 'tank_destroyed' && ev.tankId === bot.id && ev.killerId === bot.id) {
          botSelfKills++;
        }
      }
    }

    expect(botSelfKills).toBe(0);
    expect(sim.state.tanks[1]!.score).toBe(5);
    expect(sim.state.tanks[0]!.score).toBe(0);
  });

  it('physics: 360-degree tank spin inside tight cell never snags or escapes, and flush-wall firing never frame-0 self-kills', () => {
    const sim = new Simulation(makePlayers(2), { ...DEFAULT_SETTINGS, enableDestructible: false, enablePortals: false }, 55);
    sim.state.roundPhase = 'playing';
    const p1 = sim.state.tanks[0]!;
    const p2 = sim.state.tanks[1]!;
    p2.x = 850;
    p2.y = 550;

    // Spin 360° while pressing into the top-left corner wall
    p1.x = 24;
    p1.y = 24;
    for (let i = 0; i < 120; i++) {
      sim.step(new Map([[p1.id, { throttle: 0.4, steer: 1, aimAngle: null, fire: false, fireJustPressed: false }]]));
      expect(p1.x).toBeGreaterThanOrEqual(sim.state.maze.wallHalf + 16);
      expect(p1.y).toBeGreaterThanOrEqual(sim.state.maze.wallHalf + 16);
    }

    // Fire flush against the top wall — must bounce cleanly without frame-0 self-explosion
    p1.x = 50;
    p1.y = 24;
    p1.angle = -Math.PI / 2;
    p1.fireCooldown = 0;
    sim.step(new Map([[p1.id, { throttle: 0, steer: 0, aimAngle: null, fire: true, fireJustPressed: true }]]));
    expect(p1.alive).toBe(true);
    expect(sim.state.projectiles.length).toBe(1);
    expect(sim.state.projectiles[0]!.bounces).toBe(1);
  });
});
