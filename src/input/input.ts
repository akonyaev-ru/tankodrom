import type { ControlScheme, TankInput, TankState } from '../sim/types';

export interface ConnectedGamepadInfo {
  index: number;
  id: string;
}

const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Slash', 'Enter',
  'KeyI', 'KeyJ', 'KeyK', 'KeyL', 'KeyU', 'KeyO',
]);

/**
 * Unified PC input manager:
 * - Layout-independent KeyboardEvent.code (works identically on RU/EN layouts)
 * - Optional Mouse aim + drive for P1
 * - Hot-plug Gamepad API with deadzone (0.18)
 * - Live active key set exposed for the built-in Anti-Ghosting tester dialog
 */
export class InputManager {
  public readonly pressedCodes = new Set<string>();
  private readonly prevFire = new Map<number, boolean>();
  private mouseClientX = 0;
  private mouseClientY = 0;
  private mouseDown = false;
  private mouseRightDown = false;
  public activeGameplay = false;
  private onGamepadChange?: () => void;

  constructor(canvasEl: HTMLElement, onGamepadChange?: () => void) {
    this.onGamepadChange = onGamepadChange;

    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);

    canvasEl.addEventListener('pointermove', (e) => {
      this.mouseClientX = e.clientX;
      this.mouseClientY = e.clientY;
    });
    canvasEl.addEventListener('pointerdown', (e) => {
      this.mouseClientX = e.clientX;
      this.mouseClientY = e.clientY;
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) this.mouseRightDown = true;
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.mouseRightDown = false;
    });
    canvasEl.addEventListener('contextmenu', (e) => {
      if (this.activeGameplay) e.preventDefault();
    });

    window.addEventListener('gamepadconnected', () => this.onGamepadChange?.());
    window.addEventListener('gamepaddisconnected', () => this.onGamepadChange?.());
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.pressedCodes.add(e.code);
    // Only prevent default on arrow/space keys during active gameplay so dialogs stay keyboard-accessible!
    if (this.activeGameplay && GAME_KEYS.has(e.code)) {
      e.preventDefault();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.pressedCodes.delete(e.code);
  };

  private handleBlur = (): void => {
    this.pressedCodes.clear();
    this.mouseDown = false;
    this.mouseRightDown = false;
  };

  public getConnectedGamepads(): ConnectedGamepadInfo[] {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const res: ConnectedGamepadInfo[] = [];
    for (const p of pads) {
      if (p && p.connected) {
        res.push({ index: p.index, id: p.id });
      }
    }
    return res;
  }

  public sampleTankInput(
    tank: TankState,
    scheme: ControlScheme,
    screenToWorld: (cx: number, cy: number) => { x: number; y: number } | null,
  ): TankInput {
    let throttle = 0;
    let steer = 0;
    let aimAngle: number | null = null;
    let fire = false;

    const has = (code: string) => this.pressedCodes.has(code);

    if (scheme === 'wasd') {
      if (has('KeyW')) throttle += 1;
      if (has('KeyS')) throttle -= 1;
      if (has('KeyA')) steer -= 1;
      if (has('KeyD')) steer += 1;
      fire = has('KeyQ') || has('KeyE') || has('Space');
    } else if (scheme === 'arrows') {
      if (has('ArrowUp')) throttle += 1;
      if (has('ArrowDown')) throttle -= 1;
      if (has('ArrowLeft')) steer -= 1;
      if (has('ArrowRight')) steer += 1;
      fire = has('Space') || has('Slash') || has('Enter') || has('ShiftRight');
    } else if (scheme === 'ijkl') {
      if (has('KeyI')) throttle += 1;
      if (has('KeyK')) throttle -= 1;
      if (has('KeyJ')) steer -= 1;
      if (has('KeyL')) steer += 1;
      fire = has('KeyU') || has('KeyO');
    } else if (scheme === 'mouse') {
      const worldPt = screenToWorld(this.mouseClientX, this.mouseClientY);
      if (worldPt) {
        const dx = worldPt.x - tank.x;
        const dy = worldPt.y - tank.y;
        const dist = Math.hypot(dx, dy);
        aimAngle = Math.atan2(dy, dx);
        if (this.mouseRightDown || has('KeyW')) {
          throttle = 1;
        } else if (has('KeyS')) {
          throttle = -1;
        } else if (dist > 38) {
          // Gentle follow-cursor drive
          throttle = Math.min(1, (dist - 38) / 90);
        }
      }
      fire = this.mouseDown || has('Space');
    } else if (scheme.startsWith('gamepad')) {
      const padIdx = Number(scheme.replace('gamepad', ''));
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads[padIdx];
      if (pad && pad.connected) {
        const deadzone = 0.18;
        const ax = Math.abs(pad.axes[0] ?? 0) > deadzone ? (pad.axes[0] ?? 0) : 0;
        const ay = Math.abs(pad.axes[1] ?? 0) > deadzone ? (pad.axes[1] ?? 0) : 0;
        const rt = pad.buttons[7]?.value ?? 0;
        const lt = pad.buttons[6]?.value ?? 0;

        if (rt > 0.1 || lt > 0.1) {
          throttle = rt - lt;
          steer = ax;
        } else if (Math.hypot(ax, ay) > deadzone) {
          aimAngle = Math.atan2(ay, ax);
          throttle = Math.min(1, Math.hypot(ax, ay));
        }

        // D-pad fallback
        if (pad.buttons[12]?.pressed) throttle = 1;
        if (pad.buttons[13]?.pressed) throttle = -1;
        if (pad.buttons[14]?.pressed) steer = -1;
        if (pad.buttons[15]?.pressed) steer = 1;

        fire = Boolean(pad.buttons[0]?.pressed || pad.buttons[5]?.pressed || pad.buttons[2]?.pressed);
      }
    }

    const wasFiring = this.prevFire.get(tank.id) ?? false;
    const fireJustPressed = fire && !wasFiring;
    this.prevFire.set(tank.id, fire);

    return { throttle, steer, aimAngle, fire, fireJustPressed };
  }

  public resetFireState(): void {
    this.prevFire.clear();
  }
}
