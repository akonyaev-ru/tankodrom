import '@fontsource-variable/rubik';
import './style.css';

import { Simulation, WEAPON_LABELS } from './sim/engine';
import { FIXED_DT, NITRO_DURATION, type ControlScheme, type PlayerConfig, type TankInput } from './sim/types';
import { COLOR_PRESETS, HULL_STYLES, makeSkin, TRACK_STYLES, TURRET_STYLES } from './sim/skins';
import {
  computeTankStats,
  HULL_PERK_SUMMARY,
  TRACK_PERK_SUMMARY,
  TURRET_PERK_SUMMARY,
} from './sim/tankStats';
import { ToyDioramaRenderer } from './render/renderer';
import { GarageTankPreview } from './render/garagePreview';
import { preloadTankCatalog } from './render/tankCatalog';
import { InputManager } from './input/input';
import { SoundEngine } from './audio/sound';
import {
  loadProfile,
  saveProfile,
  type PlayerCountMode,
  type SavedProfile,
} from './ui/storage';

const stageEl = document.getElementById('stage')!;
const scoreBarEl = document.getElementById('scoreBar')!;
const playerStatusRowEl = document.getElementById('playerStatusRow')!;
const seedBadgeEl = document.getElementById('seedBadge')!;
const gamepadBadgeEl = document.getElementById('gamepadBadge')!;
const centerBannerEl = document.getElementById('centerBanner')!;

const lobbyOverlayEl = document.getElementById('lobbyOverlay')!;
const matchOverOverlayEl = document.getElementById('matchOverOverlay')!;
const matchOverTitleEl = document.getElementById('matchOverTitle')!;
const matchOverSummaryEl = document.getElementById('matchOverSummary')!;
const matchOverScoresEl = document.getElementById('matchOverScores')!;

const playersSetupListEl = document.getElementById('playersSetupList')!;
const winScoreSelect = document.getElementById('winScoreSelect') as HTMLSelectElement;
const chkDestructible = document.getElementById('chkDestructible') as HTMLInputElement;
const chkPortals = document.getElementById('chkPortals') as HTMLInputElement;
const chkBoosts = document.getElementById('chkBoosts') as HTMLInputElement;
const chkPowerups = document.getElementById('chkPowerups') as HTMLInputElement;

const btnMute = document.getElementById('btnMute') as HTMLButtonElement;
const soundWaves = document.getElementById('soundWaves')!;
const btnPause = document.getElementById('btnPause') as HTMLButtonElement;
const btnResumeMatch = document.getElementById('btnResumeMatch') as HTMLButtonElement;
const btnStartMatch = document.getElementById('btnStartMatch') as HTMLButtonElement;
const btnRematch = document.getElementById('btnRematch') as HTMLButtonElement;
const btnBackToLobby = document.getElementById('btnBackToLobby') as HTMLButtonElement;
const btnOpenGarage = document.getElementById('btnOpenGarage') as HTMLButtonElement;
const btnOpenGarageHud = document.getElementById('btnOpenGarageHud') as HTMLButtonElement;
const btnOpenKeyTester = document.getElementById('btnOpenKeyTester') as HTMLButtonElement;

const garageDialog = document.getElementById('garageDialog') as HTMLDialogElement;
const garage3dStageEl = document.getElementById('garage3dStage')!;
const garageStatsPanelEl = document.getElementById('garageStatsPanel')!;
const btnGarageRecoil = document.getElementById('btnGarageRecoil') as HTMLButtonElement;
const garageControlsEl = document.getElementById('garageControls')!;
const garagePlayerTabs = Array.from(document.querySelectorAll<HTMLButtonElement>('#garagePlayerTabs [data-slot]'));

const keyTesterDialog = document.getElementById('keyTesterDialog') as HTMLDialogElement;
const keyClusterGridEl = document.getElementById('keyClusterGrid')!;
const liveKeysReadoutEl = document.getElementById('liveKeysReadout')!;
const gamepadStatusBoxEl = document.getElementById('gamepadStatusBox')!;

const playerCountButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-players]'));

// Progressive fallback for <dialog closedby="any">
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e: PointerEvent, dialog: HTMLDialogElement) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of [garageDialog, keyTesterDialog]) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

const profile: SavedProfile = loadProfile();
const sound = new SoundEngine();
sound.setMuted(profile.muted);

const renderer = new ToyDioramaRenderer(stageEl);
let garagePreview: GarageTankPreview | null = null;
function ensureGaragePreview(): GarageTankPreview {
  if (!garagePreview) {
    garagePreview = new GarageTankPreview(garage3dStageEl);
  }
  return garagePreview;
}

// Preload all 11 real CC0 Quaternius modular 3D tank GLBs and refresh arena/garage meshes seamlessly!
void preloadTankCatalog().then(() => {
  renderer.invalidateTankMeshes();
  if (garageDialog.open && garagePreview) {
    garagePreview.setSkin(profile.skins[garageActiveSlot]!, false);
  }
});

const input = new InputManager(renderer.renderer.domElement, () => {
  refreshGamepadBadge();
  renderPlayersSetup();
  renderKeyTester();
});

let sim: Simulation;
let inLobby = true;
let paused = false;
let hasActiveMatch = false;
let garageActiveSlot = 0;

function buildPlayers(count: PlayerCountMode): PlayerConfig[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `Игрок ${i + 1}`,
    control: profile.controls[i]!,
    skin: profile.skins[i]!,
  }));
}

function getMazeDimensions(playerCount: PlayerCountMode): { cols: number; rows: number } {
  if (playerCount === 4) return { cols: 11, rows: 7 };
  if (playerCount === 3) return { cols: 10, rows: 7 };
  return { cols: 9, rows: 6 };
}

function initSimulation(showcasePreview: boolean): void {
  const count = profile.playerCount;
  const players = buildPlayers(count);
  const seed = Math.floor(Math.random() * 900000) + 100000;
  const { cols, rows } = getMazeDimensions(count);
  sim = new Simulation(players, { ...profile.settings, cols, rows }, seed);
  if (showcasePreview) {
    sim.state.roundPhase = 'playing';
  }
  input.resetFireState();
  lastHudSignature = '';
  updateHudDom();
}

function startLiveMatch(): void {
  sound.unlock();
  (document.activeElement as HTMLElement | null)?.blur();
  input.pressedCodes.clear();
  inLobby = false;
  paused = false;
  hasActiveMatch = true;
  input.activeGameplay = true;
  lobbyOverlayEl.hidden = true;
  matchOverOverlayEl.hidden = true;
  btnResumeMatch.hidden = false;
  initSimulation(false);
}

function openLobby(asPause: boolean): void {
  inLobby = true;
  paused = asPause;
  input.activeGameplay = false;
  lobbyOverlayEl.hidden = false;
  matchOverOverlayEl.hidden = true;
  btnResumeMatch.hidden = !hasActiveMatch;
  renderPlayersSetup();
}

function resumeMatch(): void {
  if (!hasActiveMatch) return;
  sound.unlock();
  (document.activeElement as HTMLElement | null)?.blur();
  input.pressedCodes.clear();
  inLobby = false;
  paused = false;
  input.activeGameplay = true;
  lobbyOverlayEl.hidden = true;
}

function syncFormFromProfile(): void {
  playerCountButtons.forEach((btn) => {
    btn.setAttribute('aria-selected', String(Number(btn.dataset.players) === profile.playerCount));
  });
  winScoreSelect.value = String(profile.settings.winScore);
  chkDestructible.checked = profile.settings.enableDestructible;
  chkPortals.checked = profile.settings.enablePortals;
  chkBoosts.checked = profile.settings.enableBoostPads;
  chkPowerups.checked = profile.settings.enablePowerups;
  updateMuteButton();
  renderPlayersSetup();
}

function getControlOptions(): Array<{ value: ControlScheme; label: string }> {
  const opts: Array<{ value: ControlScheme; label: string }> = [
    { value: 'wasd', label: 'WASD + Q / Space' },
    { value: 'arrows', label: 'Стрелки + Enter / /' },
    { value: 'ijkl', label: 'IJKL + U / O' },
    { value: 'tfgh', label: 'TFGH + R / Y' },
    { value: 'numpad', label: 'Numpad 8456 + 0' },
    { value: 'mouse', label: 'Мышь (курсор + ЛКМ)' },
  ];
  const pads = input.getConnectedGamepads();
  for (let i = 0; i < 4; i++) {
    const found = pads[i];
    opts.push({
      value: `gamepad${i}` as ControlScheme,
      label: found ? `Геймпад #${i + 1} ✓ (${found.id.slice(0, 14)})` : `Геймпад #${i + 1}`,
    });
  }
  return opts;
}

function renderPlayersSetup(): void {
  const controlOptions = getControlOptions();
  playersSetupListEl.innerHTML = '';

  for (let i = 0; i < profile.playerCount; i++) {
    const row = document.createElement('div');
    row.className = 'player-row';

    const label = document.createElement('span');
    label.className = 'player-label';
    const dot = document.createElement('span');
    dot.className = 'color-gem';
    dot.style.background = profile.skins[i]!.bodyHex;
    label.append(dot, document.createTextNode(`Игрок ${i + 1}`));

    const select = document.createElement('select');
    select.className = 'glass-select';
    select.setAttribute('aria-label', `Управление игрока ${i + 1}`);
    for (const opt of controlOptions) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      if (profile.controls[i] === opt.value) o.selected = true;
      select.appendChild(o);
    }
    select.addEventListener('change', () => {
      profile.controls[i] = select.value as ControlScheme;
      saveProfile(profile);
    });

    row.append(label, select);
    playersSetupListEl.appendChild(row);
  }
}

function renderGarage(celebrate = false): void {
  garagePlayerTabs.forEach((btn) => {
    btn.setAttribute('aria-selected', String(Number(btn.dataset.slot) === garageActiveSlot));
  });

  const skin = profile.skins[garageActiveSlot]!;
  if (garageDialog.open || garagePreview) {
    ensureGaragePreview().setSkin(skin, celebrate);
  }
  const stats = computeTankStats(skin);

  // Render live Apple Glass stat bars & active perk badges under the 3D tank preview
  garageStatsPanelEl.innerHTML = '';
  const barsGrid = document.createElement('div');
  barsGrid.className = 'stat-bars-grid';
  const statDefs: Array<{ label: string; val: number; display: string }> = [
    { label: 'Скорость', val: stats.bars.speed, display: String(stats.bars.speed) },
    { label: 'Манёвренность', val: stats.bars.agility, display: String(stats.bars.agility) },
    { label: 'Огневая мощь', val: stats.bars.firepower, display: String(stats.bars.firepower) },
    { label: 'Здоровье', val: stats.bars.armor, display: `${stats.maxHp} HP` },
  ];
  for (const sd of statDefs) {
    const row = document.createElement('div');
    row.className = 'stat-row';
    const head = document.createElement('div');
    head.className = 'stat-row-head';
    head.innerHTML = `<span>${sd.label}</span><span class="tabular-nums">${sd.display}</span>`;
    const track = document.createElement('div');
    track.className = 'stat-track';
    const fill = document.createElement('div');
    fill.className = 'stat-fill';
    fill.style.width = `${sd.val}%`;
    track.appendChild(fill);
    row.append(head, track);
    barsGrid.appendChild(row);
  }
  const perksRow = document.createElement('div');
  perksRow.className = 'perk-pills-row';
  for (const pk of stats.perks) {
    const pill = document.createElement('span');
    pill.className = 'perk-pill';
    pill.textContent = pk;
    perksRow.appendChild(pill);
  }
  garageStatsPanelEl.append(barsGrid, perksRow);

  garageControlsEl.innerHTML = '';

  const buildGroup = (
    title: string,
    perkSummary: string | null,
    items: Array<{ label: string; active: boolean; dotHex?: string; onClick: () => void }>,
  ) => {
    const wrap = document.createElement('div');
    wrap.className = 'garage-group';
    const head = document.createElement('div');
    head.className = 'garage-section-head';
    const h = document.createElement('h2');
    h.className = 'garage-section-title';
    h.textContent = title;
    head.appendChild(h);
    if (perkSummary) {
      const p = document.createElement('span');
      p.className = 'garage-section-perk';
      p.textContent = perkSummary;
      head.appendChild(p);
    }
    const row = document.createElement('div');
    row.className = 'swatch-grid';

    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-btn';
      btn.setAttribute('aria-pressed', String(item.active));
      if (item.dotHex) {
        const dot = document.createElement('span');
        dot.className = 'color-gem';
        dot.style.background = item.dotHex;
        btn.appendChild(dot);
      }
      btn.appendChild(document.createTextNode(item.label));
      btn.addEventListener('click', item.onClick);
      row.appendChild(btn);
    }
    wrap.append(head, row);
    garageControlsEl.appendChild(wrap);
  };

  buildGroup(
    'Окраска корпуса',
    null,
    COLOR_PRESETS.map((c) => ({
      label: c.label,
      dotHex: c.bodyHex,
      active: skin.colorId === c.id,
      onClick: () => {
        profile.skins[garageActiveSlot] = makeSkin(
          c.id,
          skin.hullStyle,
          skin.turretStyle,
          skin.trackStyle,
          skin.decal,
        );
        applyLiveSkin(garageActiveSlot);
        saveProfile(profile);
        renderGarage(true);
        renderPlayersSetup();
      },
    })),
  );

  buildGroup(
    '3D-корпус',
    HULL_PERK_SUMMARY[skin.hullStyle],
    HULL_STYLES.map((h) => ({
      label: h.label,
      active: skin.hullStyle === h.id,
      onClick: () => {
        profile.skins[garageActiveSlot] = { ...skin, hullStyle: h.id };
        applyLiveSkin(garageActiveSlot);
        saveProfile(profile);
        renderGarage(true);
      },
    })),
  );

  buildGroup(
    'Башня и орудие',
    TURRET_PERK_SUMMARY[skin.turretStyle],
    TURRET_STYLES.map((t) => ({
      label: t.label,
      active: skin.turretStyle === t.id,
      onClick: () => {
        profile.skins[garageActiveSlot] = { ...skin, turretStyle: t.id };
        applyLiveSkin(garageActiveSlot);
        saveProfile(profile);
        renderGarage(true);
      },
    })),
  );

  buildGroup(
    'Гусеницы',
    TRACK_PERK_SUMMARY[skin.trackStyle],
    TRACK_STYLES.map((tr) => ({
      label: tr.label,
      active: skin.trackStyle === tr.id,
      onClick: () => {
        profile.skins[garageActiveSlot] = { ...skin, trackStyle: tr.id };
        applyLiveSkin(garageActiveSlot);
        saveProfile(profile);
        renderGarage(true);
      },
    })),
  );
}

function applyLiveSkin(slot: number): void {
  const tank = sim.state.tanks[slot];
  if (tank) {
    tank.skin = { ...profile.skins[slot]! };
    const stats = computeTankStats(tank.skin);
    tank.maxHp = stats.maxHp;
    if (inLobby || sim.state.roundPhase === 'countdown') {
      tank.hp = stats.maxHp;
    } else {
      tank.hp = Math.min(tank.hp, tank.maxHp);
    }
  }
}

const CLUSTERS = [
  {
    title: 'Игрок 1 · WASD + Q',
    keys: [
      { code: 'KeyW', label: 'W' },
      { code: 'KeyA', label: 'A' },
      { code: 'KeyS', label: 'S' },
      { code: 'KeyD', label: 'D' },
      { code: 'KeyQ', label: 'Q' },
    ],
  },
  {
    title: 'Игрок 2 · Стрелки + Enter',
    keys: [
      { code: 'ArrowUp', label: '↑' },
      { code: 'ArrowLeft', label: '←' },
      { code: 'ArrowDown', label: '↓' },
      { code: 'ArrowRight', label: '→' },
      { code: 'Enter', label: 'Enter' },
    ],
  },
  {
    title: 'Игрок 3 · IJKL + U',
    keys: [
      { code: 'KeyI', label: 'I' },
      { code: 'KeyJ', label: 'J' },
      { code: 'KeyK', label: 'K' },
      { code: 'KeyL', label: 'L' },
      { code: 'KeyU', label: 'U' },
    ],
  },
  {
    title: 'Игрок 4 · TFGH + R',
    keys: [
      { code: 'KeyT', label: 'T' },
      { code: 'KeyF', label: 'F' },
      { code: 'KeyG', label: 'G' },
      { code: 'KeyH', label: 'H' },
      { code: 'KeyR', label: 'R' },
    ],
  },
];

function renderKeyTester(): void {
  keyClusterGridEl.innerHTML = '';
  for (const cl of CLUSTERS) {
    const card = document.createElement('div');
    card.className = 'cluster-card';
    const h = document.createElement('h2');
    h.className = 'cluster-title';
    h.textContent = cl.title;
    const caps = document.createElement('div');
    caps.className = 'key-caps';
    for (const k of cl.keys) {
      const span = document.createElement('span');
      span.className = input.pressedCodes.has(k.code) ? 'key-cap key-cap--active' : 'key-cap';
      span.textContent = k.label;
      caps.appendChild(span);
    }
    card.append(h, caps);
    keyClusterGridEl.appendChild(card);
  }

  const activeList = Array.from(input.pressedCodes);
  liveKeysReadoutEl.innerHTML =
    activeList.length > 0
      ? `Одновременно нажато клавиш: <strong>${activeList.length}</strong> (${activeList.join(', ')})`
      : 'Нажато клавиш: <strong>0</strong> — попробуй зажать 6+ клавиш одновременно';

  const livePads = input.getGamepadLiveSummary();
  gamepadStatusBoxEl.textContent =
    livePads.length > 0
      ? livePads
          .map(
            (p) =>
              `Геймпад #${p.slot + 1} (${p.id.slice(0, 26)}) · стик (${p.ax}, ${p.ay}) · кнопки: ${p.activeButtons.length ? p.activeButtons.join(', ') : '—'}`,
          )
          .join(' | ')
      : 'Геймпады не обнаружены — подключи по Bluetooth/USB и нажми любую кнопку на джойстике (браузер активирует его по первому нажатию).';
}

function refreshGamepadBadge(): void {
  const pads = input.getConnectedGamepads();
  gamepadBadgeEl.hidden = pads.length === 0;
  if (pads.length > 0) {
    gamepadBadgeEl.textContent = `Геймпадов: ${pads.length}`;
  }
}

function updateMuteButton(): void {
  const muted = sound.isMuted();
  btnMute.setAttribute('aria-pressed', String(muted));
  btnMute.setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
  soundWaves.setAttribute('opacity', muted ? '0.2' : '1');
}

let lastHudSignature = '';

function updateHudDom(): void {
  const sig = [
    inLobby ? 1 : 0,
    sim.state.roundNumber,
    sim.state.seed,
    sim.state.roundPhase,
    sim.state.roundWinnerId ?? '',
    sim.state.matchWinnerId ?? '',
    ...sim.state.tanks.map(
      (t) =>
        `${t.id}:${t.score}:${t.alive ? 1 : 0}:${t.hp}/${t.maxHp}:${t.weapon}:${t.weaponAmmo}:${t.shieldActive ? 1 : 0}:${t.boostTimer > 0 ? t.boostTimer.toFixed(1) : 0}:${t.skin.bodyHex}`,
    ),
  ].join('|');
  if (sig === lastHudSignature) return;
  lastHudSignature = sig;

  scoreBarEl.innerHTML = '';
  sim.state.tanks.forEach((t, idx) => {
    if (idx > 0) {
      const sep = document.createElement('span');
      sep.className = 'score-sep';
      scoreBarEl.appendChild(sep);
    }
    const entry = document.createElement('span');
    entry.className = 'score-entry';
    const dot = document.createElement('span');
    dot.className = 'color-gem';
    dot.style.background = t.skin.bodyHex;
    entry.append(dot, document.createTextNode(String(t.score)));
    scoreBarEl.appendChild(entry);
  });

  playerStatusRowEl.innerHTML = '';
  for (const t of sim.state.tanks) {
    const card = document.createElement('div');
    card.className = t.alive ? 'status-card' : 'status-card status-card--dead';

    const gem = document.createElement('span');
    gem.className = 'color-gem';
    gem.style.background = t.skin.bodyHex;

    const name = document.createElement('span');
    name.className = 'status-name';
    name.textContent = t.name;

    const hpWrap = document.createElement('span');
    hpWrap.className = 'status-hp-pips';
    hpWrap.setAttribute('aria-label', `Здоровье ${t.hp} из ${t.maxHp}`);
    const hpState =
      t.hp <= 0 ? 'empty' : t.hp === t.maxHp ? 'full' : t.hp === 1 ? 'crit' : 'warn';
    for (let i = 0; i < t.maxHp; i++) {
      const pip = document.createElement('span');
      pip.className =
        i < t.hp ? `hp-pip hp-pip--${hpState}` : 'hp-pip hp-pip--empty';
      hpWrap.appendChild(pip);
    }

    const wep = document.createElement('span');
    wep.className = t.weapon === 'normal' ? 'status-weapon' : 'status-weapon status-weapon--special';
    wep.textContent =
      t.weapon === 'normal'
        ? WEAPON_LABELS.normal
        : `${WEAPON_LABELS[t.weapon]}${t.weaponAmmo > 1 ? ` ×${t.weaponAmmo}` : ''}`;

    card.append(gem, name, hpWrap, wep);

    if (t.shieldActive) {
      const sh = document.createElement('span');
      sh.className = 'status-badge-shield';
      sh.textContent = 'Щит';
      card.appendChild(sh);
    }

    if (t.boostTimer > 0) {
      const nb = document.createElement('span');
      nb.className = 'status-badge-nitro';
      nb.textContent = `⚡ ${t.boostTimer.toFixed(1)}с`;
      card.appendChild(nb);

      const bar = document.createElement('span');
      bar.className = 'status-nitro-bar';
      const maxBoostDur = NITRO_DURATION + computeTankStats(t.skin).turboDurationBonus;
      const frac = Math.max(0, Math.min(1, t.boostTimer / maxBoostDur));
      bar.style.transform = `scaleX(${frac.toFixed(3)})`;
      card.appendChild(bar);
    }

    playerStatusRowEl.appendChild(card);
  }

  seedBadgeEl.textContent = `Раунд ${sim.state.roundNumber} · #${sim.state.seed}`;

  if (!inLobby && sim.state.roundPhase === 'countdown') {
    centerBannerEl.hidden = false;
    centerBannerEl.textContent = `Раунд ${sim.state.roundNumber} — К бою!`;
  } else if (!inLobby && sim.state.roundPhase === 'round_over') {
    centerBannerEl.hidden = false;
    const winner = sim.state.tanks.find((t) => t.id === sim.state.roundWinnerId);
    centerBannerEl.textContent = winner ? `Раунд за ${winner.name}!` : 'Ничья!';
  } else {
    centerBannerEl.hidden = true;
  }

  if (!inLobby && sim.state.roundPhase === 'match_over' && matchOverOverlayEl.hidden) {
    input.activeGameplay = false;
    const winner = sim.state.tanks.find((t) => t.id === sim.state.matchWinnerId);
    matchOverTitleEl.textContent = winner ? `Победил ${winner.name}!` : 'Матч завершён';
    matchOverSummaryEl.textContent = `Сыграно раундов: ${sim.state.roundNumber}`;
    matchOverScoresEl.innerHTML = '';
    for (const t of sim.state.tanks) {
      const chip = document.createElement('div');
      chip.className = 'status-card';
      const gem = document.createElement('span');
      gem.className = 'color-gem';
      gem.style.background = t.skin.bodyHex;
      chip.append(gem, document.createTextNode(`${t.name}: ${t.score}`));
      matchOverScoresEl.appendChild(chip);
    }
    matchOverOverlayEl.hidden = false;
  }
}

// Event bindings
playerCountButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const n = Number(btn.dataset.players) as PlayerCountMode;
    profile.playerCount = n;
    saveProfile(profile);
    syncFormFromProfile();
    if (!hasActiveMatch) {
      initSimulation(true);
    }
  });
});

winScoreSelect.addEventListener('change', () => {
  profile.settings.winScore = Number(winScoreSelect.value);
  saveProfile(profile);
});
chkDestructible.addEventListener('change', () => {
  profile.settings.enableDestructible = chkDestructible.checked;
  saveProfile(profile);
});
chkPortals.addEventListener('change', () => {
  profile.settings.enablePortals = chkPortals.checked;
  saveProfile(profile);
});
chkBoosts.addEventListener('change', () => {
  profile.settings.enableBoostPads = chkBoosts.checked;
  saveProfile(profile);
});
chkPowerups.addEventListener('change', () => {
  profile.settings.enablePowerups = chkPowerups.checked;
  saveProfile(profile);
});

btnStartMatch.addEventListener('click', startLiveMatch);
btnRematch.addEventListener('click', startLiveMatch);
btnBackToLobby.addEventListener('click', () => openLobby(false));
btnResumeMatch.addEventListener('click', resumeMatch);
btnPause.addEventListener('click', () => {
  if (inLobby && hasActiveMatch) resumeMatch();
  else openLobby(true);
});

btnMute.addEventListener('click', () => {
  sound.unlock();
  const next = !sound.isMuted();
  sound.setMuted(next);
  profile.muted = next;
  saveProfile(profile);
  updateMuteButton();
});

const openGarage = () => {
  const preview = ensureGaragePreview();
  renderGarage(false);
  garageDialog.showModal();
  requestAnimationFrame(() => {
    preview.setSkin(profile.skins[garageActiveSlot]!, false);
    preview.start();
  });
};
btnOpenGarage.addEventListener('click', openGarage);
btnOpenGarageHud.addEventListener('click', openGarage);

garageDialog.addEventListener('close', () => {
  garagePreview?.stop();
});

// Ensure all dialog close/submit buttons work cleanly across every browser engine
for (const dlg of [garageDialog, keyTesterDialog]) {
  dlg.querySelectorAll('form[method="dialog"] button[type="submit"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      dlg.close();
    });
  });
}

btnGarageRecoil.addEventListener('click', () => {
  sound.unlock();
  garagePreview?.triggerRecoilPreview();
});

garagePlayerTabs.forEach((btn) => {
  btn.addEventListener('click', () => {
    garageActiveSlot = Number(btn.dataset.slot);
    renderGarage(true);
  });
});

btnOpenKeyTester.addEventListener('click', () => {
  renderKeyTester();
  keyTesterDialog.showModal();
});

window.addEventListener('keydown', (e) => {
  if (keyTesterDialog.open) renderKeyTester();
  if (e.code === 'Escape' && !garageDialog.open && !keyTesterDialog.open && hasActiveMatch) {
    if (inLobby) resumeMatch();
    else openLobby(true);
  }
});
window.addEventListener('keyup', () => {
  if (keyTesterDialog.open) renderKeyTester();
});

window.addEventListener('resize', () => {
  renderer.resize();
  if (garageDialog.open) garagePreview?.resize();
});

syncFormFromProfile();
refreshGamepadBadge();
initSimulation(true);

let lastTime = performance.now();
let accumulator = 0;
let hudTick = 0;
let gamepadPollTick = 0;
let lastGamepadCount = -1;
const prevTankPoses = new Map<number, { x: number; y: number; angle: number }>();

function frame(now: number): void {
  const frameDt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  // Poll Gamepad API so already-paired controllers appear automatically as soon as any button is pressed
  gamepadPollTick += frameDt;
  if (gamepadPollTick >= 0.35) {
    gamepadPollTick = 0;
    const padCount = input.getConnectedGamepads().length;
    if (padCount !== lastGamepadCount) {
      lastGamepadCount = padCount;
      refreshGamepadBadge();
      if (inLobby) renderPlayersSetup();
    }
    if (keyTesterDialog.open) renderKeyTester();
  }

  const shouldSimulate = !inLobby && !paused && !garageDialog.open && !keyTesterDialog.open;
  if (shouldSimulate) {
    accumulator += frameDt;
    while (accumulator >= FIXED_DT) {
      for (const t of sim.state.tanks) {
        prevTankPoses.set(t.id, { x: t.x, y: t.y, angle: t.angle });
      }
      const inputs = new Map<number, TankInput>();
      for (let i = 0; i < sim.state.tanks.length; i++) {
        const tank = sim.state.tanks[i]!;
        const cfg = sim.players[i]!;
        inputs.set(
          tank.id,
          input.sampleTankInput(tank, cfg.control, (cx, cy) => renderer.screenToWorld(cx, cy)),
        );
      }
      sim.step(inputs, FIXED_DT);
      const events = sim.consumeEvents();
      renderer.handleEvents(events);
      sound.handleEvents(events);
      accumulator -= FIXED_DT;
    }
  } else {
    sim.state.time += frameDt;
    for (const n of sim.state.nitros) n.bobPhase += frameDt * 3.8;
    for (const c of sim.state.crates) c.bobPhase += frameDt * 3.2;
  }

  // Include both Laser pickups AND Modern MBT hulls with built-in 1-bounce tactical sight!
  const laserPreviews = sim.state.tanks
    .filter((t) => t.alive && (t.weapon === 'laser' || computeTankStats(t.skin).tacticalAimBounces > 0))
    .map((t) => ({ points: sim.getLaserPreview(t), color: t.skin.accentHex }));

  const interpAlpha = shouldSimulate ? Math.max(0, Math.min(1, accumulator / FIXED_DT)) : 1;
  renderer.render(sim.state, laserPreviews, frameDt, shouldSimulate ? prevTankPoses : undefined, interpAlpha);

  hudTick += frameDt;
  if (hudTick >= 0.08) {
    hudTick = 0;
    updateHudDom();
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
