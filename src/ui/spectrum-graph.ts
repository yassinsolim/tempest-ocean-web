import { peakPeriod, spectrum1d } from '../ocean/spectrum';

const MAX_HZ = 0.5;
const TICKS = [0.1, 0.2, 0.3, 0.4];

/** Draws wave energy against frequency. */
export function drawSpectrum(canvas: HTMLCanvasElement, wind: number): void {
  const c = canvas.getContext('2d')!;
  const ratio = Math.min(2, devicePixelRatio);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === 0) return;
  if (canvas.width !== Math.round(width * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, width, height);
  const floor = height - 15;
  const values = Array.from({ length: width + 1 }, (_, x) => spectrum1d(((x / width) * MAX_HZ) * 2 * Math.PI, wind));
  const most = Math.max(...values, 1e-9);
  const y = (v: number): number => floor - (v / most) * (floor - 14);

  c.font = '10px ui-monospace, Consolas, monospace';
  c.textAlign = 'center';
  c.lineWidth = 1;
  for (const hz of TICKS) {
    const x = Math.round((hz / MAX_HZ) * width) + 0.5;
    c.strokeStyle = 'rgb(160 200 205 / 0.14)';
    c.beginPath();
    c.moveTo(x, 4);
    c.lineTo(x, floor);
    c.stroke();
    c.fillStyle = 'rgb(200 222 224 / 0.75)';
    c.fillText(hz.toFixed(1), x, height - 3);
  }
  const line = new Path2D();
  values.forEach((v, x) => (x ? line.lineTo(x, y(v)) : line.moveTo(x, y(v))));
  const area = new Path2D(line);
  area.lineTo(width, floor);
  area.lineTo(0, floor);
  c.fillStyle = 'rgb(70 200 180 / 0.22)';
  c.fill(area);
  c.strokeStyle = '#7fe0cc';
  c.lineWidth = 1.5;
  c.stroke(line);

  const peak = 1 / peakPeriod(wind);
  const px = (peak / MAX_HZ) * width;
  c.setLineDash([3, 3]);
  c.strokeStyle = '#ffb56b';
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(px, 12);
  c.lineTo(px, floor);
  c.stroke();
  c.setLineDash([]);
  c.fillStyle = '#ffb56b';
  c.textAlign = px > width - 60 ? 'right' : 'left';
  c.fillText(`${peak.toFixed(3)} Hz`, px + (px > width - 60 ? -5 : 5), 12);
}
