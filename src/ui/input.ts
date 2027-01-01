import type { Controls } from '../vessels/vessel';

const KEYS: Record<string, [keyof Controls, number]> = {
  KeyW: ['drive', 1], ArrowUp: ['drive', 1],
  KeyS: ['drive', -1], ArrowDown: ['drive', -1],
  KeyD: ['steer', 1], ArrowRight: ['steer', 1],
  KeyA: ['steer', -1], ArrowLeft: ['steer', -1],
  KeyR: ['climb', 1],
  KeyF: ['climb', -1],
};

/** Held keys and on-screen buttons, added up. */
export class Input {
  private readonly held = new Map<string, [keyof Controls, number]>();

  constructor(pad: HTMLElement) {
    addEventListener('keydown', (e) => {
      const key = KEYS[e.code];
      if (!key || e.ctrlKey || e.metaKey || e.altKey) return;
      // Arrow keys belong to a slider while it has the focus.
      if (e.target instanceof HTMLInputElement && e.code.startsWith('Arrow')) return;
      if (e.code.startsWith('Arrow')) e.preventDefault();
      this.held.set(e.code, key);
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => this.held.clear());
    for (const button of pad.querySelectorAll<HTMLButtonElement>('button')) {
      const id = `pad-${button.dataset.axis}-${button.dataset.value}`;
      button.addEventListener('pointerdown', (e) => {
        button.setPointerCapture(e.pointerId);
        this.held.set(id, [button.dataset.axis as keyof Controls, Number(button.dataset.value)]);
      });
      for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(end, () => this.held.delete(id));
      button.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }

  read(): Controls {
    const controls: Controls = { drive: 0, steer: 0, climb: 0 };
    for (const [axis, value] of this.held.values()) controls[axis] += value;
    for (const axis of ['drive', 'steer', 'climb'] as const) controls[axis] = Math.sign(controls[axis]);
    return controls;
  }
}
