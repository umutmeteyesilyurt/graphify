import { Settings, type ActionName } from './Settings';

/**
 * Keyboard / mouse input with action mapping and pointer lock.
 * `pressed` = went down this frame, `held` = currently down.
 */
export class Input {
  private down = new Set<string>();
  private justDown = new Set<string>();
  private justUp = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  locked = false;
  enabled = true;
  /** Set when a key is captured for rebinding. */
  captureNext: ((code: string) => void) | null = null;
  private canvas: HTMLElement;
  onLockChange: ((locked: boolean) => void) | null = null;

  constructor(canvas: HTMLElement) {
    this.canvas = canvas;
    window.addEventListener('keydown', (e) => {
      if (this.captureNext) {
        e.preventDefault();
        const fn = this.captureNext;
        this.captureNext = null;
        fn(e.code);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (this.locked && (e.code === 'Tab' || e.code.startsWith('Control') || e.code === 'Space' || e.code === 'AltLeft')) e.preventDefault();
      if (!this.down.has(e.code)) this.justDown.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.justUp.add(e.code);
    });
    window.addEventListener('mousedown', (e) => {
      if (this.captureNext) {
        const fn = this.captureNext;
        this.captureNext = null;
        fn('Mouse' + e.button);
        e.preventDefault();
        return;
      }
      const code = 'Mouse' + e.button;
      if (!this.locked) return;
      if (!this.down.has(code)) this.justDown.add(code);
      this.down.add(code);
    });
    window.addEventListener('mouseup', (e) => {
      const code = 'Mouse' + e.button;
      this.down.delete(code);
      this.justUp.add(code);
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // guard against browser spikes on lock
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    window.addEventListener(
      'wheel',
      (e) => {
        if (this.locked) this.wheel += Math.sign(e.deltaY);
      },
      { passive: true },
    );
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => this.down.clear());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) this.down.clear();
      this.onLockChange?.(this.locked);
    });
  }

  requestLock(): void {
    if (document.pointerLockElement === this.canvas) return;
    try {
      const p = (this.canvas as any).requestPointerLock?.({ unadjustedMovement: true });
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          try {
            (this.canvas as any).requestPointerLock?.();
          } catch {
            /* ignore */
          }
        });
      }
    } catch {
      /* ignore */
    }
  }

  exitLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  key(code: string): boolean {
    return this.enabled && this.down.has(code);
  }
  keyPressed(code: string): boolean {
    return this.enabled && this.justDown.has(code);
  }

  held(a: ActionName): boolean {
    return this.enabled && this.down.has(Settings.data.keys[a]);
  }
  pressed(a: ActionName): boolean {
    return this.enabled && this.justDown.has(Settings.data.keys[a]);
  }
  released(a: ActionName): boolean {
    return this.justUp.has(Settings.data.keys[a]);
  }

  get fire(): boolean {
    return this.enabled && this.down.has('Mouse0');
  }
  get firePressed(): boolean {
    return this.enabled && this.justDown.has('Mouse0');
  }
  get alt(): boolean {
    return this.enabled && this.down.has('Mouse2');
  }
  get altPressed(): boolean {
    return this.enabled && this.justDown.has('Mouse2');
  }

  /** Inject synthetic key state (used by automated tests). */
  simulate(code: string, isDown: boolean): void {
    if (isDown) {
      if (!this.down.has(code)) this.justDown.add(code);
      this.down.add(code);
    } else {
      this.down.delete(code);
      this.justUp.add(code);
    }
  }

  endFrame(): void {
    this.justDown.clear();
    this.justUp.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
  }
}

export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    Space: 'BOŞLUK', ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT', ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL',
    AltLeft: 'L-ALT', Tab: 'TAB', Mouse0: 'SOL TIK', Mouse1: 'ORTA TIK', Mouse2: 'SAĞ TIK', Mouse3: 'FARE 4', Mouse4: 'FARE 5',
    Escape: 'ESC', CapsLock: 'CAPS', Backquote: '`', Enter: 'ENTER',
  };
  return map[code] ?? code;
}
