import type { HullStyle, TankSkin, TrackStyle, TurretStyle } from './types';

export interface ComputedTankStats {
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
  classic: 'Баланс · +1 снаряд в залпе',
  heavy: 'Медленнее · щит на старте раунда',
  assault: 'Быстрый и компактный · Турбо +1.5с',
  modern: 'Лазерный прицел (1 рикошет) всегда',
};

export const TURRET_PERK_SUMMARY: Record<TurretStyle, string> = {
  classic: 'Универсальная · +2 рикошета пуль',
  heavy: 'Ломает кирпич с 1 выстрела',
  assault: 'Скорострельность +35% · +2 пули',
  modern: 'Скорость снарядов +28%',
};

export const TRACK_PERK_SUMMARY: Record<TrackStyle, string> = {
  standard: 'Баланс · быстрый задний ход',
  wide: 'Поворот +18% · скорость +8%',
  armored: 'Магнит бонусов +35% · защита щита',
};

/**
 * Pure deterministic stat & perk combiner for modular 3D tank parts (Hull + Turret + Tracks).
 * Guarantees clear, fun gameplay trade-offs between nimble light tanks, heavy juggernauts, and snipers!
 */
export function computeTankStats(skin: TankSkin): ComputedTankStats {
  let moveSpeedMult = 1.0;
  let turnSpeedMult = 1.0;
  let reverseMult = 0.78;
  let hitboxScale = 1.0;
  let visualScale = 1.0;
  let startShield = false;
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
      bulletMaxActiveBonus += 1;
      perks.push('+1 пуля в залпе');
      break;
    case 'heavy':
      moveSpeedMult *= 0.84;
      turnSpeedMult *= 0.88;
      hitboxScale = 1.05;
      visualScale = 1.07;
      startShield = true;
      perks.push('Щит на старте раунда');
      break;
    case 'assault':
      moveSpeedMult *= 1.22;
      turnSpeedMult *= 1.22;
      hitboxScale = 0.88;
      visualScale = 0.9;
      turboDurationBonus += 1.5;
      perks.push('Компактный · +22% скорости · Турбо +1.5с');
      break;
    case 'modern':
      moveSpeedMult *= 1.05;
      turnSpeedMult *= 1.04;
      tacticalAimBounces = 1;
      perks.push('Прицел с 1 рикошетом');
      break;
  }

  // 2. Turret modifiers
  switch (skin.turretStyle) {
    case 'classic':
      bulletMaxBouncesBonus += 2;
      perks.push('+2 рикошета снарядов');
      break;
    case 'heavy':
      fireCooldownMult *= 1.32;
      bulletWallDamage = 2;
      bulletRadiusMult = 1.2;
      perks.push('Пробивает кирпич с 1 выстрела');
      break;
    case 'assault':
      fireCooldownMult *= 0.65;
      bulletMaxActiveBonus += 2;
      bulletMaxBouncesBonus -= 3;
      perks.push('Скорострельность +35%');
      break;
    case 'modern':
      bulletSpeedMult *= 1.28;
      perks.push('Скорость пуль +28%');
      break;
  }

  // 3. Track modifiers
  switch (skin.trackStyle) {
    case 'standard':
      reverseMult = 0.86;
      perks.push('Быстрый задний ход');
      break;
    case 'wide':
      moveSpeedMult *= 1.08;
      turnSpeedMult *= 1.18;
      perks.push('Вездеход: +18% манёвренность');
      break;
    case 'armored':
      moveSpeedMult *= 0.95;
      shieldInvulnBonus += 0.35;
      pickupRadiusMult = 1.35;
      perks.push('Магнит бонусов +35%');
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
  const armorBar = clampPct(
    (startShield ? 54 : 22) +
      (skin.trackStyle === 'armored' ? 28 : skin.trackStyle === 'standard' ? 10 : 6) +
      (skin.hullStyle === 'heavy' ? 16 : skin.hullStyle === 'modern' ? 12 : skin.hullStyle === 'classic' ? 8 : 0),
  );

  return {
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
