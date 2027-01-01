import { CASCADES, patchLength } from './field';
import type { Sea } from './spectrum';
import { Surface } from './surface';
import type { Reply, Request } from './worker';

interface Buffers {
  displacement: Float32Array;
  surface: Float32Array;
}

/**
 * Runs one worker per cascade. `request` starts the next moment of the sea and `take` swaps it in once every
 * cascade has arrived, so the drawn surface and the one the hulls float on are always the same.
 */
export class OceanEngine {
  readonly size: number;
  readonly water: Surface;
  current: Buffers[];
  /** Significant wave height of the sea as it is now, m. */
  hs = 0;
  time = 0;
  dt = 0;

  private readonly workers: Worker[];
  private spare: Buffers[];
  private readonly variance = new Float64Array(CASCADES);
  private pending = 0;
  private arrived = false;
  private nextTime = 0;
  private nextDt = 0;

  constructor(size: number, sea: Sea, onError: (message: string) => void, startTime = 0) {
    this.size = size;
    this.nextTime = startTime;
    const buffers = (): Buffers[] =>
      Array.from({ length: CASCADES }, () => ({
        displacement: new Float32Array(4 * size * size),
        surface: new Float32Array(4 * size * size),
      }));
    this.current = buffers();
    this.spare = buffers();
    this.water = new Surface([]);
    this.workers = Array.from({ length: CASCADES }, (_, index) => {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = (e) => onError(e.message || 'The wave worker failed to start.');
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        this.spare[index] = { displacement: data.displacement, surface: data.surface };
        this.variance[index] = data.variance;
        if (--this.pending === 0) this.arrived = true;
      };
      worker.postMessage({ type: 'init', size, index } satisfies Request);
      return worker;
    });
    this.setSea(sea);
  }

  setSea(sea: Sea): void {
    for (const worker of this.workers) worker.postMessage({ type: 'sea', sea } satisfies Request);
  }

  get idle(): boolean {
    return this.pending === 0 && !this.arrived;
  }

  request(dt: number, chop: number): void {
    this.nextDt = dt;
    this.nextTime += dt;
    this.pending = CASCADES;
    this.workers.forEach((worker, i) => {
      const { displacement, surface } = this.spare[i]!;
      worker.postMessage(
        { type: 'step', time: this.nextTime, dt, chop, displacement, surface } satisfies Request,
        [displacement.buffer, surface.buffer],
      );
    });
  }

  /** True when a new moment was swapped in. */
  take(): boolean {
    if (!this.arrived) return false;
    this.arrived = false;
    [this.current, this.spare] = [this.spare, this.current];
    this.time = this.nextTime;
    this.dt = this.nextDt;
    this.hs = 4 * Math.sqrt(this.variance.reduce((a, b) => a + b, 0));
    this.water.patches = this.current.map(({ displacement }, i) => ({
      size: this.size,
      length: patchLength(i),
      displacement,
    }));
    return true;
  }

  dispose(): void {
    for (const worker of this.workers) worker.terminate();
  }
}
