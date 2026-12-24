import { seeded } from './math';

/** 64^3 random RGBA bytes. The same bytes feed the GPU, so physics can stand on what shaders draw. */
export const NOISE_BYTES: Uint8Array = (() => {
  const random = seeded(42);
  const data = new Uint8Array(64 ** 3 * 4);
  for (let i = 0; i < data.length; i++) data[i] = random() * 256;
  return data;
})();

export const cellByte = (x: number, y: number, z: number, channel: number): number =>
  NOISE_BYTES[(((z & 63) * 64 + (y & 63)) * 64 + (x & 63)) * 4 + channel] / 255;

/** Smooth 2D noise on one layer of the table; matches `plane()` in Ground's shader code. */
export function plane(x: number, y: number, layer: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = cellByte(ix, iy, layer, 0), b = cellByte(ix + 1, iy, layer, 0), c = cellByte(ix, iy + 1, layer, 0), d = cellByte(ix + 1, iy + 1, layer, 0);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
