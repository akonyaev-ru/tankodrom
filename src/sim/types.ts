export const CELL_SIZE = 100;
export const WALL_HALF = 6;
export const FIXED_DT = 1 / 60;

export const TANK_HALF_LEN = 21;
export const TANK_HALF_WID = 16.5;
export const TANK_CAPSULE_SPINE = 5.5;
export const TANK_CAPSULE_RADIUS = 16;
export const MUZZLE_LEN = 27;

export const PORTAL_RADIUS = 22;
export const BOOST_HALF_SIZE = 28;
export const CRATE_RADIUS = 16;
export const MINE_RADIUS = 12;
export const MINE_TRIGGER_RADIUS = 30;

export type WallKind = 'empty' | 'solid' | 'crackable' | 'broken';

export interface WallEdge {
  kind: WallKind;
  hp: number;
  maxHp: number;
  seed: number;
}

export interface Portal {
  id: number;
  pairId: number;
  targetId: number;
  col: number;
  row: number;
  x: number;
  y: number;
  radius: number;
  color: 'cyan' | 'magenta';
}

export interface BoostPad {
  id: number;
  col: number;
  row: number;
  x: number;
  y: number;
  dirX: number;
  dirY: number;
}

export interface Maze {
  cols: number;
  rows: number;
  cellSize: number;
  wallHalf: number;
  /** [rows + 1][cols] horizontal edges */
  hWalls: WallEdge[][];
  /** [rows][cols + 1] vertical edges */
  vWalls: WallEdge[][];
  portals: Portal[];
  boostPads: BoostPad[];
  version: number;
  seed: number;
}

export type WeaponType =
  | 'normal'
  | 'laser'
  | 'homing'
  | 'gatling'
  | 'frag'
  | 'mine'
  | 'shield';

export type BotArchetype = 'rookie' | 'tactician' | 'sniper' | 'berserk';

export type ControlScheme =
  | 'wasd'
  | 'arrows'
  | 'ijkl'
  | 'mouse'
  | 'gamepad0'
  | 'gamepad1'
  | 'gamepad2'
  | 'bot';

export type TurretStyle = 'classic' | 'heavy' | 'twin' | 'buggy';
export type DecalStyle = 'none' | 'star' | 'stripes' | 'bolt' | 'skull';

export interface TankSkin {
  colorId: string;
  bodyHex: string;
  turretHex: string;
  accentHex: string;
  turretStyle: TurretStyle;
  decal: DecalStyle;
}

export interface PlayerConfig {
  id: number;
  name: string;
  isBot: boolean;
  archetype: BotArchetype;
  control: ControlScheme;
  skin: TankSkin;
}

export interface TankInput {
  throttle: number; // -1..1
  steer: number; // -1..1
  aimAngle: number | null; // optional direct angle (mouse / twin-stick)
  fire: boolean;
  fireJustPressed: boolean;
}

export interface TankState {
  id: number;
  name: string;
  isBot: boolean;
  archetype: BotArchetype;
  skin: TankSkin;
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  alive: boolean;
  weapon: WeaponType;
  weaponAmmo: number;
  shieldActive: boolean;
  invulnTimer: number;
  fireCooldown: number;
  gatlingBurstLeft: number;
  gatlingTickTimer: number;
  recoil: number;
  portalCooldown: number;
  boostTimer: number;
  treadAccum: number;
  score: number;
}

export type ProjectileKind = 'normal' | 'gatling' | 'frag' | 'shrapnel' | 'homing';

export interface Projectile {
  id: number;
  ownerId: number;
  kind: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  radius: number;
  life: number;
  maxLife: number;
  bounces: number;
  maxBounces: number;
  selfGrace: number;
  portalCooldown: number;
  portalHops: number;
  maxPortalHops: number;
  damage: number;
  wallDamage: number;
  targetTankId: number | null;
  armed: boolean;
  trail: Array<{ x: number; y: number }>;
}

export interface Mine {
  id: number;
  ownerId: number;
  x: number;
  y: number;
  armTimer: number;
  armed: boolean;
  life: number;
}

export interface WeaponCrate {
  id: number;
  col: number;
  row: number;
  x: number;
  y: number;
  weapon: Exclude<WeaponType, 'normal'>;
  bobPhase: number;
}

export interface LaserBeamVisual {
  id: number;
  ownerId: number;
  points: Array<{ x: number; y: number; jumped?: boolean }>;
  life: number;
  maxLife: number;
  color: string;
}

export type SimEvent =
  | { type: 'shot'; tankId: number; weapon: WeaponType; x: number; y: number; angle: number }
  | { type: 'ricochet'; x: number; y: number; nx: number; ny: number; kind: ProjectileKind }
  | { type: 'wall_crack'; horiz: boolean; r: number; c: number; x: number; y: number; hp: number }
  | { type: 'wall_break'; horiz: boolean; r: number; c: number; x: number; y: number }
  | { type: 'portal'; x1: number; y1: number; x2: number; y2: number; color: 'cyan' | 'magenta'; isTank: boolean }
  | { type: 'boost'; tankId: number; x: number; y: number }
  | { type: 'pickup'; tankId: number; weapon: Exclude<WeaponType, 'normal'>; x: number; y: number }
  | { type: 'shield_break'; tankId: number; x: number; y: number }
  | { type: 'tank_destroyed'; tankId: number; killerId: number | null; x: number; y: number; colorHex: string }
  | { type: 'frag_explode'; x: number; y: number }
  | { type: 'mine_explode'; x: number; y: number }
  | { type: 'laser_fire'; ownerId: number; points: Array<{ x: number; y: number; jumped?: boolean }> }
  | { type: 'tread'; x: number; y: number; angle: number }
  | { type: 'round_end'; winnerId: number | null; matchWinnerId: number | null };

export interface MatchSettings {
  cols: number;
  rows: number;
  winScore: number; // 0 = endless
  enablePortals: boolean;
  enableDestructible: boolean;
  enableBoostPads: boolean;
  enablePowerups: boolean;
}

export interface SimState {
  seed: number;
  roundNumber: number;
  time: number;
  roundPhase: 'countdown' | 'playing' | 'round_over' | 'match_over';
  phaseTimer: number;
  roundWinnerId: number | null;
  matchWinnerId: number | null;
  maze: Maze;
  tanks: TankState[];
  projectiles: Projectile[];
  mines: Mine[];
  crates: WeaponCrate[];
  lasers: LaserBeamVisual[];
  crateSpawnTimer: number;
  nextEntityId: number;
  events: SimEvent[];
}
