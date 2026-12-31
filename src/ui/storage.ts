import { makeSkin } from '../sim/skins';
import type { BotArchetype, ControlScheme, MatchSettings, TankSkin } from '../sim/types';

const STORAGE_KEY = 'tankodrom_profile_v3';

export type GameModeId = '1p' | '2p' | '3p';
export type BackdropTheme = 'courtyard' | 'studio' | 'evening';

export const BACKDROP_LABELS: Record<BackdropTheme, string> = {
  courtyard: 'Солнечный полигон',
  studio: 'Светлая студия',
  evening: 'Вечерний полигон',
};

export interface SavedProfile {
  mode: GameModeId;
  backdrop: BackdropTheme;
  botCount1P: 1 | 2;
  botArchetype: BotArchetype;
  controls: [ControlScheme, ControlScheme, ControlScheme];
  skins: [TankSkin, TankSkin, TankSkin];
  settings: MatchSettings;
  muted: boolean;
}

export function createDefaultProfile(): SavedProfile {
  return {
    mode: '1p',
    backdrop: 'courtyard',
    botCount1P: 1,
    botArchetype: 'tactician',
    controls: ['wasd', 'arrows', 'ijkl'],
    skins: [
      makeSkin('cobalt', 'classic', 'star'),
      makeSkin('cherry', 'classic', 'stripes'),
      makeSkin('emerald', 'twin', 'bolt'),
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
      mode: parsed.mode === '2p' || parsed.mode === '3p' ? parsed.mode : '1p',
      backdrop:
        parsed.backdrop === 'studio' || parsed.backdrop === 'evening' ? parsed.backdrop : 'courtyard',
      botCount1P: parsed.botCount1P === 2 ? 2 : 1,
      botArchetype:
        parsed.botArchetype === 'rookie' ||
        parsed.botArchetype === 'tactician' ||
        parsed.botArchetype === 'sniper' ||
        parsed.botArchetype === 'berserk'
          ? parsed.botArchetype
          : 'tactician',
      controls:
        Array.isArray(parsed.controls) && parsed.controls.length === 3
          ? [parsed.controls[0]!, parsed.controls[1]!, parsed.controls[2]!]
          : fallback.controls,
      skins:
        Array.isArray(parsed.skins) && parsed.skins.length === 3
          ? [parsed.skins[0]!, parsed.skins[1]!, parsed.skins[2]!]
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
