import { Matrix4, Quaternion, Vector3 } from 'three';

export const clamp = (x: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent smoothing factor. */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

const matrix = new Matrix4();
/** Orientation whose -z points along `forward`, as cameras and ships use here. */
export function lookRotation(forward: Vector3, up: Vector3, out = new Quaternion()): Quaternion {
  const safeUp = Math.abs(forward.dot(up)) > 0.999 * forward.length() * up.length() ? perpendicular(forward) : up;
  return out.setFromRotationMatrix(matrix.lookAt(new Vector3(), forward, safeUp));
}

export function perpendicular(v: Vector3): Vector3 {
  const axis = Math.abs(v.z) < 0.9 * v.length() ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
  return axis.cross(v).normalize();
}

/** Small seeded generator, so procedural models look the same every run. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
