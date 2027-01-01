import { Cascade } from './field';
import type { Sea } from './spectrum';

export type Request =
  | { type: 'init'; size: number; index: number }
  | { type: 'sea'; sea: Sea }
  | { type: 'step'; time: number; dt: number; chop: number; displacement: Float32Array; surface: Float32Array };

export interface Reply {
  displacement: Float32Array;
  surface: Float32Array;
  variance: number;
}

let cascade: Cascade;
// The DOM typings describe postMessage of a window, not of a worker.
const reply = self.postMessage as unknown as (message: Reply, transfer: Transferable[]) => void;

self.onmessage = ({ data }: MessageEvent<Request>) => {
  if (data.type === 'init') {
    cascade = new Cascade(data.size, data.index);
  } else if (data.type === 'sea') {
    cascade.setSea(data.sea);
  } else {
    const { displacement, surface } = data;
    cascade.step(data.time, data.dt, data.chop, displacement, surface);
    reply({ displacement, surface, variance: cascade.variance }, [displacement.buffer, surface.buffer]);
  }
};
