export const CELL_SIZE = 100;
export const WALL_HALF = 7;
export const FIXED_DT = 1 / 60;

export const TANK_HALF_LEN = 21;
export const TANK_HALF_WID = 16.5;
export const TANK_CAPSULE_SPINE = 5;
export const TANK_CAPSULE_RADIUS = 16.5;
export const MUZZLE_LEN = 27;

export const PORTAL_RADIUS = 22;
export const NITRO_RADIUS = 16;
export const NITRO_DURATION = 4.0;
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

export interface NitroPickup {
  id: number;
  col: number;
  row: number;
  x: number;
  y: number;
  bobPhase: number;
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

export type ControlScheme =
  | 'wasd'
  | 'arrows'
  | 'ijkl'
  | 'tfgh'
  | 'numpad'
  | 'mouse'
  | 'gamepad0'
  | 'gamepad1'
  | 'gamepad2'
  | 'gamepad3';

export type HullStyle = 'classic' | 'heavy' | 'assault' | 'modern';
export type TurretStyle = 'classic' | 'heavy' | 'assault' | 'modern';
export type TrackStyle = 'standard' | 'wide' | 'armored';
export type DecalStyle = 'none' | 'star' | 'stripes' | 'bolt' | 'skull';

export interface TankSkin {
  colorId: string;
  bodyHex: string;
  turretHex: string;
  accentHex: string;
  hullStyle: HullStyle;
  turretStyle: TurretStyle;
  trackStyle: TrackStyle;
  decal: DecalStyle;
}

export interface PlayerConfig {
  id: number;
  name: string;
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
  skin: TankSkin;
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  alive: boolean;
  hp: number;
  maxHp: number;
  hitFlashTimer: number;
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
  | { type: 'tank_hit'; tankId: number; attackerId: number | null; x: number; y: number; damage: number; hp: number; maxHp: number }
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
  nitros: NitroPickup[];
  lasers: LaserBeamVisual[];
  crateSpawnTimer: number;
  nitroSpawnTimer: number;
  nextEntityId: number;
  events: SimEvent[];
}
