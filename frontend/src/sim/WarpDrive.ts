import { Vector3 } from 'three';
import { clamp, perpendicular } from '../core/math';
import { type Body, type Place, World } from './World';

/** How far out, in radii, each kind of object is best seen from. */
const VIEW_RADII: Record<string, number> = {
  star: 4.2, planet: 3.4, moon: 3.6, neutron_star: 34, black_hole: 24, nebula: 1.9, galaxy: 1.75,
};

/** Chooses an arrival point with the target lit from the side, like a film camera would. */
export function arrivalOffset(target: Body, world: World, from: Place): Vector3 {
  let radii = VIEW_RADII[target.kind] ?? 4;
  const rings = target.record.appearance.rings as { outer: number } | undefined;
  if (rings) radii = Math.max(radii, rings.outer * 2.3);
  const distance = radii * target.radius;
  const light = world.lightFor(target);
  if (light && (target.kind === 'planet' || target.kind === 'moon')) {
    const sun = World.between(target.place, light.place).normalize();
    const side = new Vector3().crossVectors(target.pole, sun).normalize();
    const lift = rings ? 0.3 : 0.16;
    return sun.multiplyScalar(0.3).addScaledVector(side, 0.92).addScaledVector(target.pole, lift).normalize().multiplyScalar(distance);
  }
  const approach = World.between(target.place, from).normalize();
  const u = perpendicular(target.pole);
  // Disks look best from a chosen height above their plane.
  const chosen = target.record.appearance.view_height;
  const height = typeof chosen === 'number' ? chosen : target.kind === 'black_hole' ? 0.115 : target.kind === 'galaxy' ? 0.55 : target.kind === 'neutron_star' ? 0.2 : 0;
  if (height) {
    const flat = approach.addScaledVector(target.pole, -approach.dot(target.pole));
    if (flat.length() < 0.1) flat.copy(u);
    return flat.normalize().multiplyScalar(Math.sqrt(1 - height * height)).addScaledVector(target.pole, height).multiplyScalar(distance);
  }
  return approach.multiplyScalar(distance);
}

/**
 * Fraction of the trip covered at time u in [0, 1]. Distance grows exponentially away from the
 * start, then shrinks exponentially towards the target, so every scale gets its share of screen time.
 */
export function warpProfile(u: number, total: number, startScale: number, endScale: number): number {
  const a = Math.min(startScale, total * 0.05), b = Math.min(endScale, total * 0.05), half = total / 2;
  const t = clamp(u);
  if (t < 0.5) return (a * ((half / a + 1) ** (2 * t) - 1)) / total;
  return 1 - (b * ((half / b + 1) ** (2 * (1 - t)) - 1)) / total;
}

export interface Jump {
  target: Body;
  start: Place;
  /** Whole path, km, from start to arrival. */
  path: Vector3;
  arrival: Place;
  total: number;
  startScale: number;
  endScale: number;
  duration: number;
}

export function planJump(from: Place, target: Body, world: World): Jump {
  const start: Place = { frame: from.frame, local: from.local.clone() };
  const arrival: Place = { frame: target.place.frame, local: target.place.local.clone().add(arrivalOffset(target, world, from)) };
  const path = World.between(start, arrival);
  const total = path.length();
  const startScale = Math.max(world.nearestSolid(start).altitude, 10);
  const endScale = target.radius * 2;
  const decades = Math.log10(Math.max(total / Math.min(startScale, endScale), 10));
  return { target, start, path, arrival, total, startScale, endScale, duration: clamp(5 + decades * 0.45, 6, 12) };
}

export function placeOnJump(jump: Jump, u: number, out: Place): void {
  const f = warpProfile(u, jump.total, jump.startScale, jump.endScale);
  // Measure from the nearer end so the last kilometres are exact.
  if (f < 0.5) {
    out.frame = jump.start.frame;
    out.local.copy(jump.start.local).addScaledVector(jump.path, f);
  } else {
    out.frame = jump.arrival.frame;
    out.local.copy(jump.arrival.local).addScaledVector(jump.path, f - 1);
  }
}
