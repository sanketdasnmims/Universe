import { Vector3 } from 'three';
import type { Triple } from '../core/catalog';
import { clamp, smoothstep } from '../core/math';
import { cellByte, plane } from '../core/noise';
import { type Body, World } from './World';

export type Terrain = 'craters' | 'dunes' | 'strata' | 'ice' | 'lava' | 'alpine';
export interface GroundRecord {
  terrain: Terrain;
  low: Triple;
  high: Triple;
  /** Surface gravity in g. */
  gravity: number;
  haze?: Triple;
  /** 1 hides things about three kilometres away. */
  dust?: number;
  overcast?: boolean;
  snow?: number;
  lakes?: Triple;
  heat?: number;
  geysers?: boolean;
  breathable?: boolean;
}

/** Heights in metres of each ingredient. */
interface Shape { hills: number; ridge: number; dunes: number; craters: number; terrace: number; detail: number }
const SHAPES: Record<Terrain, Shape> = {
  craters: { hills: 90, ridge: 420, dunes: 0, craters: 1, terrace: 0, detail: 1.5 },
  dunes: { hills: 60, ridge: 520, dunes: 5, craters: 0.3, terrace: 0.35, detail: 0.7 },
  strata: { hills: 120, ridge: 900, dunes: 0, craters: 0, terrace: 0.9, detail: 1.6 },
  ice: { hills: 45, ridge: 360, dunes: 0, craters: 0.15, terrace: 0.2, detail: 2.2 },
  lava: { hills: 70, ridge: 760, dunes: 0, craters: 0.35, terrace: 0.15, detail: 2.4 },
  alpine: { hills: 130, ridge: 1900, dunes: 0, craters: 0, terrace: 0.12, detail: 1.8 },
};

/** Set on lakes, metres relative to the landing site. */
export const LAKE_LEVEL = -9;

/**
 * The land around one landing site. x and z are metres across the ground, height is metres up.
 * `heightAt` here and HEIGHT_GLSL below are the same function; change them together.
 */
export class Ground {
  readonly record: GroundRecord;
  readonly shape: Shape;
  readonly seed: number;
  readonly radius: number;
  private readonly base: number;

  constructor(readonly body: Body) {
    this.record = body.record.appearance.ground as GroundRecord;
    this.shape = SHAPES[this.record.terrain];
    this.seed = [...body.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 57, 7);
    this.radius = body.radius * 1000;
    this.base = 0;
    this.base = this.heightAt(0, 0);
  }

  static has(body: Body): boolean { return 'ground' in body.record.appearance; }

  heightAt(x: number, z: number): number {
    const { shape, seed } = this;
    const away = Math.hypot(x, z);
    let hills = 0, amp = 0.5, f = 1 / 3100;
    for (let i = 0; i < 5; i++) { hills += amp * (plane(x * f, z * f, seed + i) - 0.5); amp *= 0.5; f *= 2.03; }
    let ridge = 0;
    amp = 0.55; f = 1 / 5600;
    for (let i = 0; i < 6; i++) { const n = 1 - Math.abs(plane(x * f + 9.7, z * f + 3.1, seed + 8 + i) * 2 - 1); ridge += amp * n * n; amp *= 0.47; f *= 2.11; }
    let h = hills * shape.hills + ridge * ridge * shape.ridge * smoothstep(500, 5200, away);
    if (shape.terrace > 0) {
      const step = 13, level = h / step, i = Math.floor(level);
      h += ((i + smoothstep(0.55, 0.95, level - i)) * step - h) * shape.terrace;
    }
    if (shape.dunes > 0) {
      const bend = plane(x / 210, z / 210, seed + 16) * 2.2;
      const d = plane(x / 62 + bend, z / 260, seed + 17), e = plane(x / 23 + bend * 2, z / 90, seed + 18);
      h += ((1 - Math.abs(d * 2 - 1)) ** 2 + 0.25 * (1 - Math.abs(e * 2 - 1))) * shape.dunes;
    }
    if (shape.craters > 0) {
      for (const [size, layer] of CRATERS) h += this.crater(x / size, z / size, seed + layer) * size * shape.craters;
    }
    let detail = 0;
    amp = 0.5; f = 1 / 46;
    for (let i = 0; i < 6; i++) { detail += amp * (plane(x * f, z * f, seed + 24 + i) - 0.5); amp *= 0.46; f *= 2.17; }
    h += detail * shape.detail * 1.6;
    // A calm patch to land on.
    h *= 0.22 + 0.78 * smoothstep(18, 170, away);
    return h - this.base - (away * away) / (2 * this.radius);
  }

  private crater(x: number, z: number, layer: number): number {
    const bx = Math.floor(x - 0.5), bz = Math.floor(z - 0.5);
    let h = 0;
    for (let i = 0; i < 4; i++) {
      const cx = bx + (i & 1), cz = bz + (i >> 1);
      const size = 0.08 + 0.36 * cellByte(cx, cz, layer, 3) ** 2;
      const px = cx + 0.5 + (cellByte(cx, cz, layer, 1) - 0.5) * 0.4, pz = cz + 0.5 + (cellByte(cx, cz, layer, 2) - 0.5) * 0.4;
      const d = Math.hypot(x - px, z - pz) / size;
      if (d < 1.6) h += (d < 1 ? d * d * 0.27 - 0.22 : 0.05 * ((1.6 - d) / 0.6) ** 2) * size;
    }
    return h;
  }

  /** What boots and wheels rest on: the ground, or a lake's surface. */
  standAt(x: number, z: number): number {
    const h = this.heightAt(x, z);
    return this.record.lakes ? Math.max(h, LAKE_LEVEL - 0.25) : h;
  }

  normalAt(x: number, z: number, e = 0.4, out = new Vector3()): Vector3 {
    return out.set(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e)).normalize();
  }
}

const CRATERS: [size: number, layer: number][] = [[1700, 19], [460, 20], [130, 21], [38, 22], [11, 23]];

export const HEIGHT_GLSL = /* glsl */ `
uniform float uHills, uRidge, uDunes, uCraterAmount, uTerrace, uDetail, uBase, uPlanetRadius;
uniform int uLayer;
float plane(vec2 p, int layer) {
  ivec2 i = ivec2(floor(p));
  vec2 f = p - floor(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = cell(ivec3(i, layer)).x, b = cell(ivec3(i + ivec2(1, 0), layer)).x, c = cell(ivec3(i + ivec2(0, 1), layer)).x, d = cell(ivec3(i + 1, layer)).x;
  return a + (b - a) * f.x + (c - a) * f.y + (a - b - c + d) * f.x * f.y;
}
// Features smaller than the grid can carry fade out instead of flickering.
float carry(float size, float grid) { return smoothstep(1.5, 4.0, size / grid); }
float craterAt(vec2 p, int layer) {
  ivec2 base = ivec2(floor(p - 0.5));
  float h = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 c = base + ivec2(i & 1, i >> 1);
    vec4 r = cell(ivec3(c, layer));
    float size = 0.08 + 0.36 * r.w * r.w;
    float d = distance(p, vec2(c) + 0.5 + (r.yz - 0.5) * 0.4) / size;
    if (d < 1.6) h += (d < 1.0 ? d * d * 0.27 - 0.22 : 0.05 * pow((1.6 - d) / 0.6, 2.0)) * size;
  }
  return h;
}
float landHeight(vec2 p, float grid) {
  float away = length(p), hills = 0.0, amp = 0.5, f = 1.0 / 3100.0;
  for (int i = 0; i < 5; i++) { hills += amp * (plane(p * f, uLayer + i) - 0.5) * carry(1.0 / f, grid); amp *= 0.5; f *= 2.03; }
  float ridge = 0.0;
  amp = 0.55; f = 1.0 / 5600.0;
  for (int i = 0; i < 6; i++) { float n = 1.0 - abs(plane(p * f + vec2(9.7, 3.1), uLayer + 8 + i) * 2.0 - 1.0); ridge += amp * mix(0.36, n * n, carry(1.0 / f, grid)); amp *= 0.47; f *= 2.11; }
  float h = hills * uHills + ridge * ridge * uRidge * smoothstep(500.0, 5200.0, away);
  if (uTerrace > 0.0) { float level = h / 13.0, i = floor(level); h += ((i + smoothstep(0.55, 0.95, level - i)) * 13.0 - h) * uTerrace; }
  if (uDunes > 0.0 && grid < 40.0) {
    float bend = plane(p / 210.0, uLayer + 16) * 2.2;
    float d = plane(vec2(p.x / 62.0 + bend, p.y / 260.0), uLayer + 17), e = plane(vec2(p.x / 23.0 + bend * 2.0, p.y / 90.0), uLayer + 18);
    h += (pow(1.0 - abs(d * 2.0 - 1.0), 2.0) * carry(62.0, grid) + 0.25 * (1.0 - abs(e * 2.0 - 1.0)) * carry(23.0, grid)) * uDunes;
  }
  if (uCraterAmount > 0.0) {
    h += craterAt(p / 1700.0, uLayer + 19) * 1700.0 * uCraterAmount;
    if (grid < 170.0) h += craterAt(p / 460.0, uLayer + 20) * 460.0 * uCraterAmount * carry(200.0, grid);
    if (grid < 50.0) h += craterAt(p / 130.0, uLayer + 21) * 130.0 * uCraterAmount * carry(60.0, grid);
    if (grid < 14.0) h += craterAt(p / 38.0, uLayer + 22) * 38.0 * uCraterAmount * carry(16.0, grid);
    if (grid < 4.0) h += craterAt(p / 11.0, uLayer + 23) * 11.0 * uCraterAmount * carry(5.0, grid);
  }
  float detail = 0.0;
  amp = 0.5; f = 1.0 / 46.0;
  for (int i = 0; i < 6; i++) { detail += amp * (plane(p * f, uLayer + 24 + i) - 0.5) * carry(1.0 / f, grid); amp *= 0.46; f *= 2.17; }
  h += detail * uDetail * 1.6;
  h *= 0.22 + 0.78 * smoothstep(18.0, 170.0, away);
  return h - uBase - away * away / (2.0 * uPlanetRadius);
}`;

export const groundUniforms = (g: Ground): Record<string, { value: number }> => ({
  uHills: { value: g.shape.hills }, uRidge: { value: g.shape.ridge }, uDunes: { value: g.shape.dunes }, uCraterAmount: { value: g.shape.craters },
  uTerrace: { value: g.shape.terrace }, uDetail: { value: g.shape.detail }, uBase: { value: g['base'] }, uPlanetRadius: { value: g.radius }, uLayer: { value: g.seed },
});

export interface Site { up: Vector3; east: Vector3; south: Vector3; sun: Vector3 }

/** Picks a landing site with low, raking sunlight and, on a moon, its planet in the sky. */
export function chooseSite(body: Body, world: World): Site {
  const star = world.lightFor(body);
  const sun = star ? World.between(body.place, star.place).normalize() : new Vector3(0.6, 0.45, 0.66).normalize();
  const parentId = body.record.parent;
  const parent = parentId ? World.between(body.place, world.body(parentId).place).normalize() : null;
  let best = -Infinity;
  const up = new Vector3(), trial = new Vector3();
  for (let i = 0; i < 1200; i++) {
    const z = 1 - (2 * (i + 0.5)) / 1200, a = i * 2.399963, r = Math.sqrt(1 - z * z);
    trial.set(Math.cos(a) * r, Math.sin(a) * r, z);
    let score = -Math.abs(Math.asin(clamp(trial.dot(sun), -1, 1)) - 0.36) * 3 - Math.abs(trial.dot(body.pole)) * 0.3;
    if (parent) score -= Math.abs(Math.asin(clamp(trial.dot(parent), -1, 1)) - 0.36) * 2;
    if (score > best) { best = score; up.copy(trial); }
  }
  // "South" faces the best view: the parent world, or away from the glare.
  const view = (parent ?? sun.clone().negate()).clone();
  const south = view.addScaledVector(up, -view.dot(up)).normalize().negate();
  const east = new Vector3().crossVectors(up, south);
  return { up, east, south, sun };
}
