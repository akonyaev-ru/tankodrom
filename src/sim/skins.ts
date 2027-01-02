import type { DecalStyle, HullStyle, TankSkin, TrackStyle, TurretStyle } from './types';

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

export const HULL_STYLES: ReadonlyArray<{ id: HullStyle; label: string }> = [
  { id: 'classic', label: 'Т-34/85' },
  { id: 'heavy', label: 'Осадный' },
  { id: 'assault', label: 'Абрамс' },
  { id: 'modern', label: 'Altay ОБТ' },
];

export const TURRET_STYLES: ReadonlyArray<{ id: TurretStyle; label: string }> = [
  { id: 'classic', label: '85мм Классик' },
  { id: 'heavy', label: 'Осадная' },
  { id: 'assault', label: 'Двустволка' },
  { id: 'modern', label: '120мм ОБТ' },
];

export const TRACK_STYLES: ReadonlyArray<{ id: TrackStyle; label: string }> = [
  { id: 'standard', label: 'Катки Т-34' },
  { id: 'wide', label: 'Вездеходные' },
  { id: 'armored', label: 'Бронеэкраны' },
];

export const DECAL_STYLES: ReadonlyArray<{ id: DecalStyle; label: string }> = [
  { id: 'star', label: 'Звезда' },
  { id: 'stripes', label: 'Полосы' },
  { id: 'bolt', label: 'Молния' },
  { id: 'skull', label: 'Череп' },
  { id: 'none', label: 'Нет' },
];

export function makeSkin(
  colorId: string,
  hullStyle: HullStyle = 'classic',
  turretStyle: TurretStyle = 'classic',
  trackStyle: TrackStyle = 'standard',
  decal: DecalStyle = 'none',
): TankSkin {
  const preset = COLOR_PRESETS.find((c) => c.id === colorId) ?? COLOR_PRESETS[0]!;
  return {
    colorId: preset.id,
    bodyHex: preset.bodyHex,
    turretHex: preset.turretHex,
    accentHex: preset.accentHex,
    hullStyle,
    turretStyle,
    trackStyle,
    decal,
  };
}
