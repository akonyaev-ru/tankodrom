import type { ControlScheme, TankInput, TankState } from '../sim/types';

export interface ConnectedGamepadInfo {
  index: number;
  id: string;
}

const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Slash', 'Enter', 'ShiftRight',
  'KeyI', 'KeyJ', 'KeyK', 'KeyL', 'KeyU', 'KeyO',
  'KeyT', 'KeyF', 'KeyG', 'KeyH', 'KeyR', 'KeyY',
  'Numpad8', 'Numpad4', 'Numpad5', 'Numpad6', 'Numpad0', 'NumpadEnter', 'Numpad2',
]);

/**
 * Unified 2–4 player PC input manager:
 * - Layout-independent KeyboardEvent.code (works identically on RU/EN layouts)
 * - 5 keyboard clusters (WASD, Arrows, IJKL, TFGH, Numpad) + Mouse + up to 4 Gamepads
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

  /** Returns the Nth connected gamepad (0-based), immune to sparse OS slots like [null, Gamepad(1)]. */
  private getGamepadBySlot(slotIndex: number): Gamepad | null {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let count = 0;
    for (const p of pads) {
      if (p && p.connected) {
        if (count === slotIndex) return p;
        count++;
      }
    }
    return null;
  }

  /** Live debug readout of stick/button activity for the Key & Gamepad Tester dialog. */
  public getGamepadLiveSummary(): Array<{ slot: number; id: string; activeButtons: number[]; ax: number; ay: number }> {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const out: Array<{ slot: number; id: string; activeButtons: number[]; ax: number; ay: number }> = [];
    let slot = 0;
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const activeButtons: number[] = [];
      for (let i = 0; i < p.buttons.length; i++) {
        if (p.buttons[i]?.pressed || (p.buttons[i]?.value ?? 0) > 0.35) {
          activeButtons.push(i);
        }
      }
      out.push({
        slot,
        id: p.id,
        activeButtons,
        ax: +(p.axes[0] ?? 0).toFixed(2),
        ay: +(p.axes[1] ?? 0).toFixed(2),
      });
      slot++;
    }
    return out;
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
      fire = has('Slash') || has('Enter') || has('ShiftRight') || has('Period');
    } else if (scheme === 'ijkl') {
      if (has('KeyI')) throttle += 1;
      if (has('KeyK')) throttle -= 1;
      if (has('KeyJ')) steer -= 1;
      if (has('KeyL')) steer += 1;
      fire = has('KeyU') || has('KeyO');
    } else if (scheme === 'tfgh') {
      if (has('KeyT')) throttle += 1;
      if (has('KeyG')) throttle -= 1;
      if (has('KeyF')) steer -= 1;
      if (has('KeyH')) steer += 1;
      fire = has('KeyR') || has('KeyY');
    } else if (scheme === 'numpad') {
      if (has('Numpad8')) throttle += 1;
      if (has('Numpad5') || has('Numpad2')) throttle -= 1;
      if (has('Numpad4')) steer -= 1;
      if (has('Numpad6')) steer += 1;
      fire = has('Numpad0') || has('NumpadEnter');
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
          throttle = Math.min(1, (dist - 38) / 90);
        }
      }
      fire = this.mouseDown;
    } else if (scheme.startsWith('gamepad')) {
      const slotIdx = Number(scheme.replace('gamepad', ''));
      const pad = this.getGamepadBySlot(slotIdx);
      if (pad && pad.connected) {
        const deadzone = 0.18;
        const ax = Math.abs(pad.axes[0] ?? 0) > deadzone ? (pad.axes[0] ?? 0) : 0;
        const ay = Math.abs(pad.axes[1] ?? 0) > deadzone ? (pad.axes[1] ?? 0) : 0;
        const mag = Math.hypot(ax, ay);

        // Left stick: intuitive 360° directional driving (or Right stick aim if tilted)
        if (mag > deadzone) {
          aimAngle = Math.atan2(ay, ax);
          throttle = Math.min(1, mag);
        }

        // Optional Right stick aiming override
        const rx = Math.abs(pad.axes[2] ?? 0) > deadzone ? (pad.axes[2] ?? 0) : 0;
        const ry = Math.abs(pad.axes[3] ?? 0) > deadzone ? (pad.axes[3] ?? 0) : 0;
        if (Math.hypot(rx, ry) > deadzone) {
          aimAngle = Math.atan2(ry, rx);
        }

        // LT / L2 = reverse
        const lt = pad.buttons[6]?.value ?? 0;
        if (lt > 0.25) {
          throttle = -lt;
        }

        // D-Pad classic tank controls
        if (pad.buttons[12]?.pressed) throttle = 1;
        if (pad.buttons[13]?.pressed) throttle = -1;
        if (pad.buttons[14]?.pressed) steer = -1;
        if (pad.buttons[15]?.pressed) steer = 1;

        // Fire on A/Cross (0), B/Circle (1), X/Square (2), RB/R1 (5), or RT/R2 trigger (7)!
        const rt = pad.buttons[7]?.value ?? 0;
        fire = Boolean(
          pad.buttons[0]?.pressed ||
            pad.buttons[1]?.pressed ||
            pad.buttons[2]?.pressed ||
            pad.buttons[5]?.pressed ||
            rt > 0.35,
        );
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
