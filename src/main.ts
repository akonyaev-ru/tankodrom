import '@fontsource-variable/rubik';
import './style.css';

import { Simulation, WEAPON_LABELS } from './sim/engine';
import { FIXED_DT, type ControlScheme, type PlayerConfig, type TankInput } from './sim/types';
import { COLOR_PRESETS, DECAL_STYLES, makeSkin, TURRET_STYLES } from './sim/skins';
import { BotController } from './ai/bot';
import { ToyDioramaRenderer } from './render/renderer';
import { InputManager } from './input/input';
import { SoundEngine } from './audio/sound';
import {
  BACKDROP_LABELS,
  loadProfile,
  saveProfile,
  type BackdropTheme,
  type GameModeId,
  type SavedProfile,
} from './ui/storage';

const stageEl = document.getElementById('stage')!;
const scorePillEl = document.getElementById('scorePill')!;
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
const botOptionsRowEl = document.getElementById('botOptionsRow')!;
const botCountSelect = document.getElementById('botCountSelect') as HTMLSelectElement;
const botArchetypeSelect = document.getElementById('botArchetypeSelect') as HTMLSelectElement;
const backdropSelect = document.getElementById('backdropSelect') as HTMLSelectElement;
const winScoreSelect = document.getElementById('winScoreSelect') as HTMLSelectElement;
const chkDestructible = document.getElementById('chkDestructible') as HTMLInputElement;
const chkPortals = document.getElementById('chkPortals') as HTMLInputElement;
const chkBoosts = document.getElementById('chkBoosts') as HTMLInputElement;
const chkPowerups = document.getElementById('chkPowerups') as HTMLInputElement;

const btnMute = document.getElementById('btnMute') as HTMLButtonElement;
const soundWaves = document.getElementById('soundWaves')!;
const btnBackdropHud = document.getElementById('btnBackdropHud') as HTMLButtonElement;
const btnPause = document.getElementById('btnPause') as HTMLButtonElement;
const btnResumeMatch = document.getElementById('btnResumeMatch') as HTMLButtonElement;
const btnStartMatch = document.getElementById('btnStartMatch') as HTMLButtonElement;
const btnRematch = document.getElementById('btnRematch') as HTMLButtonElement;
const btnBackToLobby = document.getElementById('btnBackToLobby') as HTMLButtonElement;
const btnOpenGarage = document.getElementById('btnOpenGarage') as HTMLButtonElement;
const btnOpenGarageHud = document.getElementById('btnOpenGarageHud') as HTMLButtonElement;
const btnOpenKeyTester = document.getElementById('btnOpenKeyTester') as HTMLButtonElement;

const garageDialog = document.getElementById('garageDialog') as HTMLDialogElement;
const garageControlsEl = document.getElementById('garageControls')!;
const garagePlayerTabs = Array.from(document.querySelectorAll<HTMLButtonElement>('#garagePlayerTabs [data-slot]'));

const keyTesterDialog = document.getElementById('keyTesterDialog') as HTMLDialogElement;
const keyClusterGridEl = document.getElementById('keyClusterGrid')!;
const liveKeysReadoutEl = document.getElementById('liveKeysReadout')!;
const gamepadStatusBoxEl = document.getElementById('gamepadStatusBox')!;

const modeTabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mode]'));

// Progressive fallback for <dialog closedby="any"> on browsers without closedBy support (Modern Web Guidance)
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

const renderer = new ToyDioramaRenderer(stageEl, profile.backdrop);
const botAI = new BotController();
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

function buildPlayersForMode(demoAttract: boolean): PlayerConfig[] {
  if (demoAttract) {
    return [
      { id: 1, name: 'Синий', isBot: true, archetype: 'tactician', control: 'bot', skin: profile.skins[0] },
      { id: 2, name: 'Красный', isBot: true, archetype: 'berserk', control: 'bot', skin: profile.skins[1] },
    ];
  }

  if (profile.mode === '1p') {
    const list: PlayerConfig[] = [
      { id: 1, name: 'Игрок 1', isBot: false, archetype: 'tactician', control: profile.controls[0], skin: profile.skins[0] },
      { id: 2, name: 'Бот 1', isBot: true, archetype: profile.botArchetype, control: 'bot', skin: profile.skins[1] },
    ];
    if (profile.botCount1P === 2) {
      list.push({ id: 3, name: 'Бот 2', isBot: true, archetype: profile.botArchetype, control: 'bot', skin: profile.skins[2] });
    }
    return list;
  }

  if (profile.mode === '2p') {
    return [
      { id: 1, name: 'Игрок 1', isBot: false, archetype: 'tactician', control: profile.controls[0], skin: profile.skins[0] },
      { id: 2, name: 'Игрок 2', isBot: false, archetype: 'tactician', control: profile.controls[1], skin: profile.skins[1] },
    ];
  }

  return [
    { id: 1, name: 'Игрок 1', isBot: false, archetype: 'tactician', control: profile.controls[0], skin: profile.skins[0] },
    { id: 2, name: 'Игрок 2', isBot: false, archetype: 'tactician', control: profile.controls[1], skin: profile.skins[1] },
    { id: 3, name: 'Игрок 3', isBot: false, archetype: 'tactician', control: profile.controls[2], skin: profile.skins[2] },
  ];
}

function initSimulation(demoAttract: boolean): void {
  const players = buildPlayersForMode(demoAttract);
  const seed = Math.floor(Math.random() * 900000) + 100000;
  const cols = players.length >= 3 ? 10 : 9;
  const rows = players.length >= 3 ? 7 : 6;
  sim = new Simulation(players, { ...profile.settings, cols, rows }, seed);
  if (demoAttract) {
    sim.state.roundPhase = 'playing';
  }
  botAI.reset();
  input.resetFireState();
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
  modeTabButtons.forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.mode === profile.mode));
  });
  botCountSelect.value = String(profile.botCount1P);
  botArchetypeSelect.value = profile.botArchetype;
  backdropSelect.value = profile.backdrop;
  btnBackdropHud.textContent = `Фон: ${BACKDROP_LABELS[profile.backdrop].split(' ')[0]}`;
  winScoreSelect.value = String(profile.settings.winScore);
  chkDestructible.checked = profile.settings.enableDestructible;
  chkPortals.checked = profile.settings.enablePortals;
  chkBoosts.checked = profile.settings.enableBoostPads;
  chkPowerups.checked = profile.settings.enablePowerups;
  botOptionsRowEl.hidden = profile.mode !== '1p';
  updateMuteButton();
  renderPlayersSetup();
}

function getControlOptions(): Array<{ value: ControlScheme; label: string }> {
  const opts: Array<{ value: ControlScheme; label: string }> = [
    { value: 'wasd', label: 'WASD + Q / Space' },
    { value: 'arrows', label: 'Стрелки + Space / Enter' },
    { value: 'ijkl', label: 'IJKL + U / O' },
    { value: 'mouse', label: 'Мышь (курсор + ЛКМ)' },
  ];
  const pads = input.getConnectedGamepads();
  for (let i = 0; i < Math.max(2, pads.length); i++) {
    const found = pads.find((p) => p.index === i);
    opts.push({
      value: `gamepad${i}` as ControlScheme,
      label: found ? `Геймпад #${i + 1} ✓` : `Геймпад #${i + 1}`,
    });
  }
  return opts;
}

function renderPlayersSetup(): void {
  const humanCount = profile.mode === '1p' ? 1 : profile.mode === '2p' ? 2 : 3;
  const controlOptions = getControlOptions();
  playersSetupListEl.innerHTML = '';

  for (let i = 0; i < humanCount; i++) {
    const row = document.createElement('div');
    row.className = 'player-row';

    const label = document.createElement('span');
    label.className = 'player-label';
    const dot = document.createElement('span');
    dot.className = 'score-dot';
    dot.style.background = profile.skins[i]!.bodyHex;
    label.append(dot, document.createTextNode(`Игрок ${i + 1}`));

    const select = document.createElement('select');
    select.className = 'toy-select';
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

function renderGarage(): void {
  garagePlayerTabs.forEach((btn) => {
    btn.setAttribute('aria-selected', String(Number(btn.dataset.slot) === garageActiveSlot));
  });

  const skin = profile.skins[garageActiveSlot]!;
  garageControlsEl.innerHTML = '';

  const buildGroup = (title: string, items: Array<{ label: string; active: boolean; dotHex?: string; onClick: () => void }>) => {
    const wrap = document.createElement('div');
    const h = document.createElement('h2');
    h.className = 'garage-section-title';
    h.textContent = title;
    const row = document.createElement('div');
    row.className = 'swatch-row';

    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-btn';
      btn.setAttribute('aria-pressed', String(item.active));
      if (item.dotHex) {
        const dot = document.createElement('span');
        dot.className = 'score-dot';
        dot.style.background = item.dotHex;
        btn.appendChild(dot);
      }
      btn.appendChild(document.createTextNode(item.label));
      btn.addEventListener('click', item.onClick);
      row.appendChild(btn);
    }
    wrap.append(h, row);
    garageControlsEl.appendChild(wrap);
  };

  buildGroup(
    'Цвет пластика',
    COLOR_PRESETS.map((c) => ({
      label: c.label,
      dotHex: c.bodyHex,
      active: skin.colorId === c.id,
      onClick: () => {
        profile.skins[garageActiveSlot] = makeSkin(c.id, skin.turretStyle, skin.decal);
        applyLiveSkin(garageActiveSlot);
        saveProfile(profile);
        renderGarage();
        renderPlayersSetup();
      },
    })),
  );

  buildGroup(
    'Форма башни',
    TURRET_STYLES.map((t) => ({
      label: t.label,
      active: skin.turretStyle === t.id,
      onClick: () => {
        profile.skins[garageActiveSlot] = { ...skin, turretStyle: t.id };
        applyLiveSkin(garageActiveSlot);
        saveProfile(profile);
        renderGarage();
      },
    })),
  );

  buildGroup(
    'Декаль на корпусе',
    DECAL_STYLES.map((d) => ({
      label: d.label,
      active: skin.decal === d.id,
      onClick: () => {
        profile.skins[garageActiveSlot] = { ...skin, decal: d.id };
        applyLiveSkin(garageActiveSlot);
        saveProfile(profile);
        renderGarage();
      },
    })),
  );
}

function applyLiveSkin(slot: number): void {
  const tank = sim.state.tanks[slot];
  if (tank) {
    tank.skin = { ...profile.skins[slot]! };
  }
}

const CLUSTERS = [
  {
    title: 'Игрок 1 (WASD)',
    keys: [
      { code: 'KeyW', label: 'W' },
      { code: 'KeyA', label: 'A' },
      { code: 'KeyS', label: 'S' },
      { code: 'KeyD', label: 'D' },
      { code: 'KeyQ', label: 'Q' },
    ],
  },
  {
    title: 'Игрок 2 (Стрелки)',
    keys: [
      { code: 'ArrowUp', label: '↑' },
      { code: 'ArrowLeft', label: '←' },
      { code: 'ArrowDown', label: '↓' },
      { code: 'ArrowRight', label: '→' },
      { code: 'Space', label: 'Space' },
    ],
  },
  {
    title: 'Игрок 3 (IJKL)',
    keys: [
      { code: 'KeyI', label: 'I' },
      { code: 'KeyJ', label: 'J' },
      { code: 'KeyK', label: 'K' },
      { code: 'KeyL', label: 'L' },
      { code: 'KeyU', label: 'U' },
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

  const pads = input.getConnectedGamepads();
  gamepadStatusBoxEl.textContent =
    pads.length > 0
      ? `Подключено геймпадов: ${pads.length} (${pads.map((p) => `#${p.index + 1} ${p.id.slice(0, 28)}`).join(', ')})`
      : 'Геймпады не обнаружены — подключи контроллер и нажми любую кнопку на нём.';
}

function refreshGamepadBadge(): void {
  const pads = input.getConnectedGamepads();
  gamepadBadgeEl.hidden = pads.length === 0;
  if (pads.length > 0) {
    gamepadBadgeEl.textContent = `Геймпад: ${pads.length}`;
  }
}

function updateMuteButton(): void {
  const muted = sound.isMuted();
  btnMute.setAttribute('aria-pressed', String(muted));
  btnMute.setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
  soundWaves.setAttribute('opacity', muted ? '0.2' : '1');
}

function updateHudDom(): void {
  // Iconic reference floating score pill (`2 : 1`)
  scorePillEl.innerHTML = '';
  sim.state.tanks.forEach((t, idx) => {
    if (idx > 0) {
      const sep = document.createElement('span');
      sep.className = 'score-sep';
      sep.textContent = ':';
      scorePillEl.appendChild(sep);
    }
    const entry = document.createElement('span');
    entry.className = 'score-entry';
    const dot = document.createElement('span');
    dot.className = 'score-dot';
    dot.style.background = t.skin.bodyHex;
    entry.append(dot, document.createTextNode(String(t.score)));
    scorePillEl.appendChild(entry);
  });

  // Bottom status chips
  playerStatusRowEl.innerHTML = '';
  for (const t of sim.state.tanks) {
    const chip = document.createElement('div');
    chip.className = t.alive ? 'status-chip' : 'status-chip status-chip--dead';
    const dot = document.createElement('span');
    dot.className = 'score-dot';
    dot.style.background = t.skin.bodyHex;
    const name = document.createElement('span');
    name.textContent = t.name;
    const wep = document.createElement('span');
    wep.className = t.weapon === 'normal' ? 'status-weapon' : 'status-weapon status-weapon--special';
    wep.textContent =
      t.weapon === 'normal'
        ? WEAPON_LABELS.normal
        : `${WEAPON_LABELS[t.weapon]}${t.weaponAmmo > 1 ? ` ×${t.weaponAmmo}` : ''}`;

    chip.append(dot, name, wep);
    if (t.shieldActive) {
      const sh = document.createElement('span');
      sh.className = 'status-shield';
      sh.textContent = 'Щит';
      chip.appendChild(sh);
    }
    playerStatusRowEl.appendChild(chip);
  }

  seedBadgeEl.textContent = `Раунд ${sim.state.roundNumber} · #${sim.state.seed}`;

  // Center banner for countdown / round winner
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
      chip.className = 'status-chip';
      const dot = document.createElement('span');
      dot.className = 'score-dot';
      dot.style.background = t.skin.bodyHex;
      chip.append(dot, document.createTextNode(`${t.name}: ${t.score}`));
      matchOverScoresEl.appendChild(chip);
    }
    matchOverOverlayEl.hidden = false;
  }
}

// Event bindings
modeTabButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    profile.mode = btn.dataset.mode as GameModeId;
    saveProfile(profile);
    syncFormFromProfile();
  });
});

botCountSelect.addEventListener('change', () => {
  profile.botCount1P = botCountSelect.value === '2' ? 2 : 1;
  saveProfile(profile);
});
botArchetypeSelect.addEventListener('change', () => {
  profile.botArchetype = botArchetypeSelect.value as SavedProfile['botArchetype'];
  saveProfile(profile);
});
backdropSelect.addEventListener('change', () => {
  profile.backdrop = backdropSelect.value as BackdropTheme;
  renderer.setBackdropTheme(profile.backdrop);
  btnBackdropHud.textContent = `Фон: ${BACKDROP_LABELS[profile.backdrop].split(' ')[0]}`;
  saveProfile(profile);
});
btnBackdropHud.addEventListener('click', () => {
  const order: BackdropTheme[] = ['courtyard', 'studio', 'evening'];
  const next = order[(order.indexOf(profile.backdrop) + 1) % order.length]!;
  profile.backdrop = next;
  backdropSelect.value = next;
  renderer.setBackdropTheme(next);
  btnBackdropHud.textContent = `Фон: ${BACKDROP_LABELS[next].split(' ')[0]}`;
  saveProfile(profile);
  (document.activeElement as HTMLElement | null)?.blur();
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
  renderGarage();
  garageDialog.showModal();
};
btnOpenGarage.addEventListener('click', openGarage);
btnOpenGarageHud.addEventListener('click', openGarage);

garagePlayerTabs.forEach((btn) => {
  btn.addEventListener('click', () => {
    garageActiveSlot = Number(btn.dataset.slot);
    renderGarage();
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

window.addEventListener('resize', () => renderer.resize());

// Start in live attract-mode diorama behind the lobby card
syncFormFromProfile();
refreshGamepadBadge();
initSimulation(true);

let lastTime = performance.now();
let accumulator = 0;
let hudTick = 0;

function frame(now: number): void {
  const frameDt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  const shouldSimulate = !paused && !garageDialog.open && !keyTesterDialog.open;
  if (shouldSimulate) {
    accumulator += frameDt;
    while (accumulator >= FIXED_DT) {
      const inputs = new Map<number, TankInput>();
      for (let i = 0; i < sim.state.tanks.length; i++) {
        const tank = sim.state.tanks[i]!;
        const cfg = sim.players[i]!;
        if (tank.isBot) {
          inputs.set(tank.id, botAI.computeInput(sim.state, tank, FIXED_DT));
        } else {
          inputs.set(
            tank.id,
            input.sampleTankInput(tank, cfg.control, (cx, cy) => renderer.screenToWorld(cx, cy)),
          );
        }
      }
      sim.step(inputs, FIXED_DT);
      const events = sim.consumeEvents();
      renderer.handleEvents(events);
      if (!inLobby) sound.handleEvents(events);
      accumulator -= FIXED_DT;
    }
  }

  // Gather live laser aim previews
  const laserPreviews = sim.state.tanks
    .filter((t) => t.alive && t.weapon === 'laser')
    .map((t) => ({ points: sim.getLaserPreview(t), color: t.skin.accentHex }));

  renderer.render(sim.state, laserPreviews, frameDt);

  hudTick += frameDt;
  if (hudTick >= 0.08) {
    hudTick = 0;
    updateHudDom();
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
