import { Quaternion, Vector3 } from 'three';
import { clamp, lerp, perpendicular, smoothstep } from '../core/math';
import { type Body, type Place, World } from './World';

/** How far out, in radii, each kind of object is best seen from. */
const VIEW_RADII: Record<string, number> = {
  star: 4.2, planet: 3.4, moon: 3.6, neutron_star: 34, black_hole: 24, nebula: 1.9, galaxy: 1.75, wormhole: 7,
};
/** Closest approach of a slingshot, in radii. */
const PERIAPSIS: Record<string, number> = { planet: 1.62, moon: 1.75, star: 2.4, neutron_star: 40, black_hole: 9 };

const ringsOf = (body: Body): number => (body.record.appearance.rings as { outer: number } | undefined)?.outer ?? 0;

/** Chooses an arrival point with the target lit from the side, like a film camera would. */
export function arrivalOffset(target: Body, world: World, from: Place): Vector3 {
  let radii = VIEW_RADII[target.kind] ?? 4;
  const rings = ringsOf(target);
  if (rings) radii = Math.max(radii, rings * 2.3);
  const distance = radii * target.radius;
  const light = world.lightFor(target);
  if (light && (target.kind === 'planet' || target.kind === 'moon')) {
    const sun = World.between(target.place, light.place).normalize();
    const side = new Vector3().crossVectors(target.pole, sun).normalize();
    return sun.multiplyScalar(0.3).addScaledVector(side, 0.92).addScaledVector(target.pole, rings ? 0.3 : 0.16).normalize().multiplyScalar(distance);
  }
  const approach = World.between(target.place, from).normalize();
  // Disks look best from a chosen height above their plane.
  const chosen = target.record.appearance.view_height;
  const height = typeof chosen === 'number' ? chosen : target.kind === 'black_hole' ? 0.115 : target.kind === 'galaxy' ? 0.55 : target.kind === 'neutron_star' ? 0.2 : 0;
  if (height) {
    const flat = approach.addScaledVector(target.pole, -approach.dot(target.pole));
    if (flat.length() < 0.1) flat.copy(perpendicular(target.pole));
    return flat.normalize().multiplyScalar(Math.sqrt(1 - height * height)).addScaledVector(target.pole, height).multiplyScalar(distance);
  }
  return approach.multiplyScalar(distance);
}

/**
 * Distance covered and distance left at time u in [0, 1]. Distance grows exponentially away from
 * the start, then shrinks exponentially towards the end, so every scale gets its share of time.
 * Both are returned because near the end only the second is exact.
 */
export function warpProfile(u: number, total: number, startScale: number, endScale: number): { done: number; left: number } {
  const a = Math.min(startScale, total * 0.05), b = Math.min(endScale, total * 0.05), half = total / 2;
  const t = clamp(u);
  if (t < 0.5) {
    const done = a * ((half / a + 1) ** (2 * t) - 1);
    return { done, left: total - done };
  }
  const left = b * ((half / b + 1) ** (2 * (1 - t)) - 1);
  return { done: total - left, left };
}

export type Leg = 'turn' | 'slingshot' | 'warp' | 'orbit' | 'arrived';
export interface Pose {
  leg: Leg;
  /** Progress through the current leg, 0..1. */
  u: number;
  place: Place;
  /** Direction of travel, and which way is up for a comfortable bank. */
  heading: Vector3;
  up: Vector3;
}

interface Swing { body: Body; n: Vector3; t: Vector3; r0: number; rp: number; from: number; sweep: number }
interface Detour { side: Vector3; amount: number; width: number; at: number; fromStart: boolean }

const TURN = 2.4, SWING = 12, ORBIT = 7.5;

/**
 * A complete trip: swing around the world you are leaving, warp clear of everything in between,
 * and curl into orbit around where you are going. The path never enters a body.
 */
export class Voyage {
  private readonly swing: Swing | null;
  private readonly start: Place;
  private readonly entry: Place;
  private readonly dir: Vector3;
  private readonly total: number;
  private readonly detours: Detour[] = [];
  private readonly startScale: number;
  private readonly endScale: number;
  private readonly finalOffset: Vector3;
  private readonly entryOffset: Vector3;
  readonly durations: Record<Exclude<Leg, 'arrived'>, number>;
  readonly duration: number;

  constructor(private readonly from: Place, readonly target: Body, world: World) {
    const { body, altitude } = world.nearestSolid(from);
    const near = altitude + body.radius < body.radius * 90 && body.kind in PERIAPSIS;
    this.finalOffset = arrivalOffset(target, world, from);
    const entryRadius = Math.max(this.finalOffset.length() * 1.7, target.radius * 5);
    const local = near && body === target;

    // The exit point depends on the direction of the warp and the direction on the exit point: settle both.
    let swing: Swing | null = null;
    let start: Place = { frame: from.frame, local: from.local.clone() };
    const dir = World.between(from, target.place).normalize();
    const entry: Place = { frame: target.place.frame, local: new Vector3() };
    this.entryOffset = new Vector3();
    for (let i = 0; i < 12; i++) {
      if (near && !local) {
        swing = Voyage.planSwing(from, body, dir);
        start = { frame: body.place.frame, local: body.place.local.clone().addScaledVector(swing.n, swing.rp) };
      }
      this.entryOffset.copy(dir).multiplyScalar(-entryRadius);
      entry.local.copy(target.place.local).add(this.entryOffset);
      World.between(start, entry, dir).normalize();
    }
    if (local) this.entryOffset.copy(World.between(target.place, from));
    this.swing = swing;
    this.start = start;
    this.entry = entry;
    this.dir = dir;
    this.total = local ? 0 : World.between(start, entry).length();
    this.startScale = swing ? swing.rp * 0.6 : Math.max(altitude, 10);
    this.endScale = entryRadius * 0.6;
    if (!local) this.planDetours(world);
    const decades = Math.log10(Math.max(this.total / Math.min(this.startScale, this.endScale), 10));
    this.durations = { turn: TURN, slingshot: swing ? SWING : 0, warp: local ? 0 : clamp(4.5 + decades * 0.42, 6, 11), orbit: local ? 2 * ORBIT : ORBIT };
    this.duration = Object.values(this.durations).reduce((a, b) => a + b, 0);
  }

  private static planSwing(from: Place, body: Body, t: Vector3): Swing {
    const p = World.between(body.place, from);
    const r0 = p.length();
    const rp = Math.min(Math.max(PERIAPSIS[body.kind] * body.radius, ringsOf(body) * 1.12 * body.radius), Math.max(r0, body.radius * 1.3));
    const n = p.clone().addScaledVector(t, -p.dot(t));
    if (n.length() < 0.12 * r0) n.copy(perpendicular(t));
    n.normalize();
    // Passing on either side is possible; prefer a generous sweep that still feels purposeful.
    const angle = (side: number) => Math.atan2(p.dot(t), p.dot(n) * side);
    const sweep = (side: number) => ((-angle(side) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const side = Math.abs(sweep(1) - 3.5) <= Math.abs(sweep(-1) - 3.5) ? 1 : -1;
    // `p` may sit out of this plane when it is nearly in line with the target; blend handles that.
    return { body, n: n.clone().multiplyScalar(side), t: t.clone(), r0, rp, from: angle(side), sweep: sweep(side) };
  }

  /** Steers around anything the straight line would hit. */
  private planDetours(world: World): void {
    for (const body of world.bodies) {
      if (['galaxy', 'nebula', 'station'].includes(body.kind)) continue;
      const clear = body.radius * (body.kind === 'black_hole' ? 6 : 1.8);
      for (const fromStart of [true, false]) {
        const v = World.between(fromStart ? this.start : this.entry, body.place);
        const at = v.dot(this.dir) * (fromStart ? 1 : -1);
        if (at < 0 || at > this.total / 2) continue;
        const off = v.addScaledVector(this.dir, -v.dot(this.dir));
        const miss = off.length();
        if (miss >= clear) continue;
        const side = miss > 1e-3 * body.radius ? off.divideScalar(-miss) : perpendicular(this.dir);
        this.detours.push({ side, amount: clear - miss, width: clear * 3, at, fromStart });
      }
    }
  }

  private swingAt(s: number): { r: number; angle: number } {
    const { r0, rp, from, sweep } = this.swing!;
    const eased = s ** 1.55;
    return { r: rp + (r0 - rp) * (1 - eased) ** 2.4, angle: from + sweep * eased };
  }

  private positionOnSwing(s: number, out: Vector3): Vector3 {
    const { n, t, body } = this.swing!;
    const { r, angle } = this.swingAt(s);
    out.copy(n).multiplyScalar(Math.cos(angle) * r).addScaledVector(t, Math.sin(angle) * r);
    // Start exactly where the ship is, even if that is slightly out of the plane.
    const away = World.between(body.place, this.from);
    const planned = this.swingAt(0);
    away.addScaledVector(n, -Math.cos(planned.angle) * planned.r).addScaledVector(t, -Math.sin(planned.angle) * planned.r);
    out.addScaledVector(away, (1 - smoothstep(0, 0.45, s)));
    const length = out.length();
    return length < Math.min(r, this.swing!.rp) ? out.multiplyScalar(Math.min(r, this.swing!.rp) / length) : out;
  }

  private positionInOrbit(s: number, out: Vector3): Vector3 {
    const a = this.entryOffset.clone().normalize(), b = this.finalOffset.clone().normalize();
    // Asked to go where it already is, the ship makes one full lap.
    const angle = a.angleTo(b) + (this.total ? 0 : 2 * Math.PI);
    let axis = new Vector3().crossVectors(a, b);
    axis = axis.length() < 1e-3 ? this.target.pole.clone().addScaledVector(a, -this.target.pole.dot(a)) : axis;
    if (axis.length() < 1e-3) axis = perpendicular(a);
    axis.normalize();
    const eased = 1 - (1 - s) ** 2.1;
    const r = lerp(this.entryOffset.length(), this.finalOffset.length(), 1 - (1 - s) ** 2.6);
    return out.copy(a).applyQuaternion(new Quaternion().setFromAxisAngle(axis, angle * eased)).multiplyScalar(r);
  }

  /** The world the slingshot goes around, if any. */
  get leaving(): Body | null { return this.swing?.body ?? null; }

  /** Where the ship is, t seconds after setting off. */
  at(t: number): Pose {
    const { turn, slingshot, warp, orbit } = this.durations;
    const heading = new Vector3(), up = new Vector3(0, 0, 1), next = new Vector3();
    const place: Place = { frame: this.from.frame, local: new Vector3() };
    if (t < turn + slingshot) {
      const s = slingshot ? clamp((t - turn) / slingshot) : 0;
      if (!this.swing) {
        place.local.copy(this.from.local);
        return { leg: 'turn', u: clamp(t / turn), place, heading: this.total ? heading.copy(this.dir) : this.positionInOrbit(0.02, heading).sub(this.positionInOrbit(0, next)).normalize(), up };
      }
      const { body } = this.swing;
      place.frame = body.place.frame;
      const p = this.positionOnSwing(s, new Vector3());
      heading.copy(this.positionOnSwing(Math.min(s + 0.004, 1), next)).sub(this.positionOnSwing(Math.min(s, 0.996), new Vector3())).normalize();
      up.copy(p).normalize();
      place.local.copy(body.place.local).add(p);
      return { leg: t < turn ? 'turn' : 'slingshot', u: t < turn ? t / turn : s, place, heading, up };
    }
    const tw = t - turn - slingshot;
    if (tw < warp) {
      const { done, left } = warpProfile(tw / warp, this.total, this.startScale, this.endScale);
      const first = done < left;
      const base = first ? this.start : this.entry;
      place.frame = base.frame;
      place.local.copy(base.local).addScaledVector(this.dir, first ? done : -left);
      for (const d of this.detours) {
        const along = d.fromStart ? done : left;
        const bump = Math.exp(-(((along - d.at) / d.width) ** 2)) * smoothstep(0, d.width * 0.5, Math.min(done, left) + Math.min(d.at, 0));
        place.local.addScaledVector(d.side, d.amount * bump);
      }
      if (this.swing) up.copy(this.swing.n);
      return { leg: 'warp', u: tw / warp, place, heading: heading.copy(this.dir), up };
    }
    const s = clamp((tw - warp) / orbit);
    const p = this.positionInOrbit(s, new Vector3());
    place.frame = this.target.place.frame;
    place.local.copy(this.target.place.local).add(p);
    const a = Math.min(s, 0.995);
    heading.copy(this.positionInOrbit(a + 0.005, next)).sub(this.positionInOrbit(a, new Vector3())).normalize();
    up.copy(this.target.pole);
    return { leg: s >= 1 ? 'arrived' : 'orbit', u: s, place, heading, up };
  }
}
