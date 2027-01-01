import { makeSkin } from '../sim/skins';
import type { ControlScheme, MatchSettings, TankSkin } from '../sim/types';

const STORAGE_KEY = 'tankodrom_profile_v5';

export type PlayerCountMode = 2 | 3 | 4;

export interface SavedProfile {
  playerCount: PlayerCountMode;
  controls: [ControlScheme, ControlScheme, ControlScheme, ControlScheme];
  skins: [TankSkin, TankSkin, TankSkin, TankSkin];
  settings: MatchSettings;
  muted: boolean;
}

export function createDefaultProfile(): SavedProfile {
  return {
    playerCount: 2,
    controls: ['wasd', 'arrows', 'ijkl', 'tfgh'],
    skins: [
      makeSkin('cobalt', 'classic', 'star'),
      makeSkin('cherry', 'classic', 'stripes'),
      makeSkin('emerald', 'twin', 'bolt'),
      makeSkin('marigold', 'heavy', 'skull'),
    ],
    settings: {
      cols: 9,
      rows: 6,
      winScore: 5,
      enablePortals: true,
      enableDestructible: true,
      enableBoostPads: true,
      enablePowerups: true,
    },
    muted: false,
  };
}

export function loadProfile(): SavedProfile {
  const fallback = createDefaultProfile();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SavedProfile>;
    return {
      playerCount: parsed.playerCount === 3 || parsed.playerCount === 4 ? parsed.playerCount : 2,
      controls:
        Array.isArray(parsed.controls) && parsed.controls.length === 4
          ? [parsed.controls[0]!, parsed.controls[1]!, parsed.controls[2]!, parsed.controls[3]!]
          : fallback.controls,
      skins:
        Array.isArray(parsed.skins) && parsed.skins.length === 4
          ? [parsed.skins[0]!, parsed.skins[1]!, parsed.skins[2]!, parsed.skins[3]!]
          : fallback.skins,
      settings: {
        ...fallback.settings,
        ...(parsed.settings ?? {}),
      },
      muted: Boolean(parsed.muted),
    };
  } catch {
    return fallback;
  }
}

export function saveProfile(profile: SavedProfile): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore quota / private browsing errors gracefully
  }
}
