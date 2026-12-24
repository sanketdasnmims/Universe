import { clamp } from '../core/math';
import type { Steering } from '../sim/Ship';

/** Keyboard, mouse and touch, reduced to what a pilot means by them. */
export class Input {
  private readonly keys = new Set<string>();
  private drag: { id: number; x: number; y: number; startX: number; startY: number; time: number } | null = null;
  private readonly look = { x: 0, y: 0 };
  get dragging(): boolean { return this.drag !== null; }
  private wheel = 0;
  onKey: (code: string) => void = () => {};
  onTap: (x: number, y: number) => void = () => {};
  private readonly abort = new AbortController();

  constructor(surface: HTMLElement) {
    const { signal } = this.abort;
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code.startsWith('Arrow') || (e.code === 'Space' && !(e.target instanceof HTMLButtonElement))) e.preventDefault();
      if (!e.repeat) this.onKey(e.code);
      this.keys.add(e.code);
    }, { signal });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), { signal });
    window.addEventListener('blur', () => this.keys.clear(), { signal });
    // A clicked button must not swallow the next press of Space, which stops the ship.
    window.addEventListener('click', (e) => {
      if (e.detail > 0 && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
    }, { signal });
    surface.addEventListener('pointerdown', (e) => {
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, time: performance.now() };
      surface.setPointerCapture(e.pointerId);
    }, { signal });
    surface.addEventListener('pointermove', (e) => {
      if (this.drag?.id !== e.pointerId) return;
      this.look.x += e.clientX - this.drag.x;
      this.look.y += e.clientY - this.drag.y;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
    }, { signal });
    const end = (e: PointerEvent) => {
      if (this.drag?.id !== e.pointerId) return;
      const { startX, startY, time } = this.drag;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) < 6 && performance.now() - time < 400) this.onTap(e.clientX, e.clientY);
      this.drag = null;
    };
    surface.addEventListener('pointerup', end, { signal });
    surface.addEventListener('pointercancel', () => { this.drag = null; }, { signal });
    surface.addEventListener('wheel', (e) => { e.preventDefault(); this.wheel += Math.sign(e.deltaY); }, { signal, passive: false });
  }

  private axis(plus: string[], minus: string[]): number {
    return Number(plus.some((k) => this.keys.has(k))) - Number(minus.some((k) => this.keys.has(k)));
  }
  held(...codes: string[]): boolean { return codes.some((c) => this.keys.has(c)); }
  /** Walking or driving: x is right, y is ahead. */
  get stride(): { x: number; y: number } {
    if (this.pad) return this.pad;
    return { x: this.axis(['KeyD'], ['KeyA']), y: this.axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']) };
  }
  /** Arrow keys turn the head for anyone not using a mouse. */
  get turn(): number { return this.axis(['ArrowLeft'], ['ArrowRight']); }
  /** On-screen stick for touch, in the same units as `stride`. */
  pad: { x: number; y: number } | null = null;
  get throttle(): number { return this.axis(['KeyW'], ['KeyS']); }
  get steering(): Steering {
    // Holding the mouse away from where it went down keeps turning, like a stick.
    const stick = this.drag ? { x: clamp((this.drag.x - this.drag.startX) / 220, -1, 1), y: clamp((this.drag.y - this.drag.startY) / 220, -1, 1) } : { x: 0, y: 0 };
    return {
      pitch: clamp(this.axis(['ArrowUp'], ['ArrowDown']) - stick.y, -1, 1) * 0.7,
      yaw: clamp(this.axis(['ArrowLeft', 'KeyA'], ['ArrowRight', 'KeyD']) - stick.x, -1, 1) * 0.7,
      roll: this.axis(['KeyQ'], ['KeyE']) * 0.9,
    };
  }
  /** Mouse travel since last asked, for looking around. */
  takeLook(): { x: number; y: number; zoom: number } {
    const out = { ...this.look, zoom: this.wheel };
    this.look.x = this.look.y = this.wheel = 0;
    return out;
  }
  dispose(): void { this.abort.abort(); }
}
