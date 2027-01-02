import type { HullStyle, TankSkin, TrackStyle, TurretStyle } from './types';

export interface ComputedTankStats {
  maxHp: number;
  moveSpeedMult: number;
  turnSpeedMult: number;
  reverseMult: number;
  hitboxScale: number;
  visualScale: number;
  startShield: boolean;
  shieldInvulnBonus: number;
  turboDurationBonus: number;
  pickupRadiusMult: number;
  fireCooldownMult: number;
  bulletSpeedMult: number;
  bulletWallDamage: number;
  bulletMaxBouncesBonus: number;
  bulletMaxActiveBonus: number;
  bulletRadiusMult: number;
  tacticalAimBounces: number; // > 0 grants permanent laser-sight preview on normal shots!
  // Normalized 0..100 display bars for the Apple Liquid Glass 3D Garage
  bars: {
    speed: number;
    agility: number;
    firepower: number;
    armor: number;
  };
  perks: string[];
}

export const HULL_PERK_SUMMARY: Record<HullStyle, string> = {
  classic: '2 HP · +1 снаряд в залпе и +8% темп',
  heavy: '3 HP · медленнее, но держит 3 попадания',
  assault: '1 HP · +22% скорость, +10% темп, Турбо +1.5с',
  modern: '2 HP · постоянный лазерный прицел (1 рикошет)',
};

export const TURRET_PERK_SUMMARY: Record<TurretStyle, string> = {
  classic: 'Универсальная · +2 рикошета пуль',
  heavy: 'Ломает кирпич с 1 выстрела · крупный снаряд',
  assault: 'Скорострельность +35% · +2 пули в залпе',
  modern: 'Скорость снарядов +28% · дальний бой',
};

export const TRACK_PERK_SUMMARY: Record<TrackStyle, string> = {
  standard: 'Быстрый задний ход (90%) · поворот +5%',
  wide: 'Поворот +16% · скорость +8%',
  armored: '+1 HP брони · магнит бонусов +35%',
};

/**
 * Pure deterministic stat & perk combiner for modular 3D tank parts (Hull + Turret + Tracks).
 * Guarantees clear, fun gameplay trade-offs between nimble 1-HP light tanks, 2-HP mediums, and 3–4 HP juggernauts!
 */
export function computeTankStats(skin: TankSkin): ComputedTankStats {
  let maxHp = 2;
  let moveSpeedMult = 1.0;
  let turnSpeedMult = 1.0;
  let reverseMult = 0.78;
  let hitboxScale = 1.0;
  let visualScale = 1.0;
  const startShield = false;
  let shieldInvulnBonus = 0;
  let turboDurationBonus = 0;
  let pickupRadiusMult = 1.0;
  let fireCooldownMult = 1.0;
  let bulletSpeedMult = 1.0;
  let bulletWallDamage = 1;
  let bulletMaxBouncesBonus = 0;
  let bulletMaxActiveBonus = 0;
  let bulletRadiusMult = 1.0;
  let tacticalAimBounces = 0;

  const perks: string[] = [];

  // 1. Hull modifiers
  switch (skin.hullStyle) {
    case 'classic':
      maxHp = 2;
      bulletMaxActiveBonus += 1;
      fireCooldownMult *= 0.92;
      perks.push('2 HP · +1 пуля · темп +8%');
      break;
    case 'heavy':
      maxHp = 3;
      moveSpeedMult *= 0.84;
      turnSpeedMult *= 0.88;
      hitboxScale = 1.05;
      visualScale = 1.07;
      perks.push('3 HP · тяжёлая броня');
      break;
    case 'assault':
      maxHp = 1;
      moveSpeedMult *= 1.22;
      turnSpeedMult *= 1.22;
      fireCooldownMult *= 0.9;
      hitboxScale = 0.88;
      visualScale = 0.9;
      turboDurationBonus += 1.5;
      perks.push('1 HP · +22% скорость · Турбо +1.5с');
      break;
    case 'modern':
      maxHp = 2;
      moveSpeedMult *= 1.03;
      turnSpeedMult *= 1.04;
      tacticalAimBounces = 1;
      perks.push('2 HP · прицел с 1 рикошетом');
      break;
  }

  // 2. Turret modifiers
  switch (skin.turretStyle) {
    case 'classic':
      bulletMaxBouncesBonus += 2;
      perks.push('+2 рикошета снарядов');
      break;
    case 'heavy':
      fireCooldownMult *= 1.22;
      bulletWallDamage = 2;
      bulletRadiusMult = 1.25;
      perks.push('Кирпич с 1 выстрела · крупный снаряд');
      break;
    case 'assault':
      fireCooldownMult *= 0.65;
      bulletSpeedMult *= 0.94;
      bulletMaxActiveBonus += 2;
      bulletMaxBouncesBonus -= 3;
      perks.push('Скорострельность +35%');
      break;
    case 'modern':
      fireCooldownMult *= 1.06;
      bulletSpeedMult *= 1.28;
      perks.push('Скорость пуль +28%');
      break;
  }

  // 3. Track modifiers
  switch (skin.trackStyle) {
    case 'standard':
      reverseMult = 0.9;
      turnSpeedMult *= 1.05;
      perks.push('Задний ход 90% · +5% поворот');
      break;
    case 'wide':
      moveSpeedMult *= 1.08;
      turnSpeedMult *= 1.16;
      perks.push('Вездеход: +16% манёвренность');
      break;
    case 'armored':
      maxHp += 1;
      moveSpeedMult *= 0.92;
      shieldInvulnBonus += 0.35;
      pickupRadiusMult = 1.35;
      perks.push('+1 HP · магнит бонусов +35%');
      break;
  }

  const clampPct = (v: number) => Math.max(18, Math.min(100, Math.round(v)));

  const speedBar = clampPct(((moveSpeedMult - 0.72) / (1.36 - 0.72)) * 85 + 15);
  const agilityBar = clampPct(((turnSpeedMult - 0.78) / (1.46 - 0.78)) * 85 + 15);
  const firepowerScore =
    (1 / fireCooldownMult) * 32 +
    bulletSpeedMult * 26 +
    (bulletWallDamage > 1 ? 26 : 8) +
    (tacticalAimBounces > 0 ? 12 : 0) +
    bulletMaxActiveBonus * 4;
  const firepowerBar = clampPct(firepowerScore);
  const armorBar = clampPct((maxHp / 4) * 100);

  return {
    maxHp,
    moveSpeedMult,
    turnSpeedMult,
    reverseMult,
    hitboxScale,
    visualScale,
    startShield,
    shieldInvulnBonus,
    turboDurationBonus,
    pickupRadiusMult,
    fireCooldownMult,
    bulletSpeedMult,
    bulletWallDamage,
    bulletMaxBouncesBonus,
    bulletMaxActiveBonus,
    bulletRadiusMult,
    tacticalAimBounces,
    bars: {
      speed: speedBar,
      agility: agilityBar,
      firepower: firepowerBar,
      armor: armorBar,
    },
    perks,
  };
}
