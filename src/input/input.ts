// Ввод: клавиатура, геймпад, сенсорные кнопки -> логический InputFrame.

import type { InputFrame } from '../core/game';

export class InputManager {
  keys = new Set<string>();
  pending = new Set<string>();
  touchKeys = new Set<string>();
  touchPending = new Set<string>();
  prevButtons: boolean[] = [];

  keyDown(e: KeyboardEvent): void {
    const code = e.code;
    this.keys.add(code);
    switch (code) {
      case 'KeyA': this.pending.add('fire'); break;
      case 'KeyT': this.pending.add('target'); break;
      case 'KeyF': this.pending.add('launchMissile'); break;
      case 'KeyU': this.pending.add('disarmMissile'); break;
      case 'KeyE': this.pending.add('ecm'); break;
      case 'KeyW': this.pending.add('energyBomb'); break;
      case 'KeyQ': this.pending.add('escapePod'); break;
      case 'KeyC': this.pending.add('autoDock'); break;
      case 'KeyY': this.pending.add('cloak'); break;
      case 'KeyH':
        if (this.keys.has('KeyG')) this.pending.add('galacticJump');
        else this.pending.add('jump');
        break;
      case 'Digit1': this.pending.add('view0'); break;
      case 'Digit2': this.pending.add('view1'); break;
      case 'Digit3': this.pending.add('view2'); break;
      case 'Digit4': this.pending.add('view3'); break;
      case 'Digit5': this.pending.add('view4'); break;
      default: break;
    }
  }

  keyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  clearKeys(): void {
    this.keys.clear();
    this.touchKeys.clear();
  }

  clearPending(): void {
    this.pending.clear();
  }

  touchDown(name: string): void {
    if (name.startsWith('cmd:')) {
      this.touchPending.add(name.slice(4));
    } else {
      this.touchKeys.add(name);
    }
  }

  touchUp(name: string): void {
    this.touchKeys.delete(name);
  }

  private held(...codes: string[]): boolean {
    for (const c of codes) {
      if (this.keys.has(c) || this.touchKeys.has(c)) return true;
    }
    return false;
  }

  private once(name: string): boolean {
    if (this.pending.delete(name)) return true;
    if (this.touchPending.delete(name)) return true;
    return false;
  }

  poll(): InputFrame {
    // --- клавиатура + сенсор
    let yaw = 0;
    if (this.held('ArrowRight', 'KeyM', 'TouchYawR')) yaw += 1;
    if (this.held('ArrowLeft', 'KeyN', 'TouchYawL')) yaw -= 1;
    let pitch = 0;
    if (this.held('ArrowUp', 'KeyS', 'TouchPitchU')) pitch += 1;
    if (this.held('ArrowDown', 'KeyX', 'TouchPitchD')) pitch -= 1;
    let accelerate = this.held('Space', 'TouchAccel') ? 1 : 0;
    let brake = this.held('ShiftLeft', 'ShiftRight', 'TouchBrake') ? 1 : 0;

    // --- геймпад
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    let gpFire = false;
    let gpFast = false;
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const dz = 0.18;
      const ax0 = pad.axes[0] ?? 0;
      const ax1 = pad.axes[1] ?? 0;
      if (Math.abs(ax0) > dz) yaw = Math.max(-1, Math.min(1, yaw + ax0));
      if (Math.abs(ax1) > dz) pitch = Math.max(-1, Math.min(1, pitch - ax1));
      const b = pad.buttons;
      const rt = b[7]?.value ?? 0;
      const lt = b[6]?.value ?? 0;
      if (rt > 0.1) accelerate = Math.max(accelerate, rt);
      if (lt > 0.1) brake = Math.max(brake, lt);
      const pressed = (i: number) => !!b[i]?.pressed;
      const was = (i: number) => !!this.prevButtons[i];
      if (pressed(0) && !was(0)) gpFire = true;
      if (pressed(2) && !was(2)) this.pending.add('target');
      if (pressed(1) && !was(1)) this.pending.add('launchMissile');
      if (pressed(3) && !was(3)) this.pending.add('ecm');
      if (pressed(4) && !was(4)) this.pending.add('autoDock');
      if (pressed(5) && !was(5)) this.pending.add('jump');
      if (pressed(8)) gpFast = true;
      if (pressed(12) && !was(12)) this.pending.add('view0');
      if (pressed(13) && !was(13)) this.pending.add('view1');
      if (pressed(14) && !was(14)) this.pending.add('view2');
      if (pressed(15) && !was(15)) this.pending.add('view3');
      this.prevButtons = b.map((btn) => btn.pressed);
      break;
    }

    const frame: InputFrame = {
      yaw: Math.max(-1, Math.min(1, yaw)),
      pitch: Math.max(-1, Math.min(1, pitch)),
      accelerate: Math.max(0, Math.min(1, accelerate)),
      brake: Math.max(0, Math.min(1, brake)),
      fire: this.once('fire') || gpFire,
      target: this.once('target'),
      launchMissile: this.once('launchMissile'),
      disarmMissile: this.once('disarmMissile'),
      ecm: this.once('ecm'),
      energyBomb: this.once('energyBomb'),
      escapePod: this.once('escapePod'),
      autoDock: this.once('autoDock'),
      cloak: this.once('cloak'),
      jump: this.once('jump'),
      galacticJump: this.once('galacticJump'),
      // J-двигатель работает, пока клавиша/кнопка удерживается (как VIEW_FAST_BIT в оригинале)
      fastTravel: this.held('KeyJ', 'TouchFast') || gpFast || this.once('fastTravel'),
    };
    for (let i = 0; i < 5; i++) {
      if (this.once(`view${i}`)) frame.view = i;
    }
    return frame;
  }

  /** Очистить одноразовые поля (для дополнительных шагов фиксированного цикла). */
  static axesOnly(f: InputFrame): InputFrame {
    return {
      yaw: f.yaw, pitch: f.pitch, accelerate: f.accelerate, brake: f.brake,
      fire: false,
    };
  }
}

export function emptyInput(): InputFrame {
  return { yaw: 0, pitch: 0, accelerate: 0, brake: 0, fire: false };
}
