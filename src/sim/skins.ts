import type { DecalStyle, TankSkin, TurretStyle } from './types';

export interface ColorPreset {
  id: string;
  label: string;
  bodyHex: string;
  turretHex: string;
  accentHex: string;
}

export const COLOR_PRESETS: readonly ColorPreset[] = [
  { id: 'cobalt', label: 'Кобальт', bodyHex: '#2563EB', turretHex: '#3B82F6', accentHex: '#93C5FD' },
  { id: 'cherry', label: 'Вишня', bodyHex: '#E11D48', turretHex: '#F43F5E', accentHex: '#FDA4AF' },
  { id: 'emerald', label: 'Изумруд', bodyHex: '#059669', turretHex: '#10B981', accentHex: '#6EE7B7' },
  { id: 'marigold', label: 'Янтарь', bodyHex: '#D97706', turretHex: '#F59E0B', accentHex: '#FDE68A' },
  { id: 'violet', label: 'Ирис', bodyHex: '#7C3AED', turretHex: '#8B5CF6', accentHex: '#DDD6FE' },
  { id: 'graphite', label: 'Графит', bodyHex: '#334155', turretHex: '#475569', accentHex: '#CBD5E1' },
];

export const TURRET_STYLES: ReadonlyArray<{ id: TurretStyle; label: string }> = [
  { id: 'classic', label: 'Классик' },
  { id: 'heavy', label: 'Тяжёлая' },
  { id: 'twin', label: 'Двустволка' },
  { id: 'buggy', label: 'Багги' },
];

export const DECAL_STYLES: ReadonlyArray<{ id: DecalStyle; label: string }> = [
  { id: 'star', label: 'Звезда' },
  { id: 'stripes', label: 'Полосы' },
  { id: 'bolt', label: 'Молния' },
  { id: 'skull', label: 'Весёлый Роджер' },
  { id: 'none', label: 'Чистый корпус' },
];

export function makeSkin(
  colorId: string,
  turretStyle: TurretStyle = 'classic',
  decal: DecalStyle = 'star',
): TankSkin {
  const preset = COLOR_PRESETS.find((c) => c.id === colorId) ?? COLOR_PRESETS[0]!;
  return {
    colorId: preset.id,
    bodyHex: preset.bodyHex,
    turretHex: preset.turretHex,
    accentHex: preset.accentHex,
    turretStyle,
    decal,
  };
}
