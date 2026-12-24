import { Matrix3, Vector3 } from 'three';
import type { BodyRecord, CatalogRecord } from '../core/catalog';
import { KM_PER_LY } from '../core/units';
import { perpendicular } from '../core/math';

/** A star system, nebula or galaxy core that positions are measured from. */
export interface Frame {
  id: string;
  name: string;
  origin: Vector3; // km from the Sun
}

/**
 * A point in the universe. Doubles hold ~16 digits: enough for millimetres near a frame's origin,
 * nowhere near enough for millimetres measured from the Sun once you are in another galaxy.
 */
export interface Place {
  frame: Frame;
  local: Vector3; // km
}

export class Body {
  readonly place: Place;
  readonly pole: Vector3;
  /** Rotation about the pole, radians. */
  spin = 0;
  constructor(
    readonly record: BodyRecord,
    frame: Frame,
  ) {
    this.place = { frame, local: new Vector3(...record.position_km) };
    this.pole = new Vector3(...record.pole);
  }
  get id() { return this.record.id; }
  get kind() { return this.record.kind; }
  get radius() { return this.record.radius_km; }

  /** Columns are the body's x, y and pole axes in world space. */
  axes(out = new Matrix3()): Matrix3 {
    const u = perpendicular(this.pole);
    const v = new Vector3().crossVectors(this.pole, u);
    const c = Math.cos(this.spin), s = Math.sin(this.spin);
    const x = u.clone().multiplyScalar(c).addScaledVector(v, s);
    const y = v.multiplyScalar(c).addScaledVector(u, -s);
    return out.set(x.x, y.x, this.pole.x, x.y, y.y, this.pole.y, x.z, y.z, this.pole.z);
  }
}

export class World {
  readonly frames = new Map<string, Frame>();
  readonly bodies: Body[] = [];
  private readonly byId = new Map<string, Body>();

  constructor(catalog: CatalogRecord) {
    for (const s of catalog.systems) {
      this.frames.set(s.id, { id: s.id, name: s.name, origin: new Vector3(...s.position_ly).multiplyScalar(KM_PER_LY) });
    }
    for (const record of catalog.bodies) {
      const body = new Body(record, this.frames.get(record.system)!);
      this.bodies.push(body);
      this.byId.set(body.id, body);
    }
  }

  body(id: string): Body {
    const body = this.byId.get(id);
    if (!body) throw new Error(`Unknown body: ${id}`);
    return body;
  }

  /** Vector in km from one place to another, exact when both share a frame. */
  static between(from: Place, to: Place, out = new Vector3()): Vector3 {
    out.copy(to.local).sub(from.local);
    if (from.frame !== to.frame) out.add(to.frame.origin).sub(from.frame.origin);
    return out;
  }

  static distance(from: Place, to: Place): number {
    return World.between(from, to).length();
  }

  /** Re-expresses a place in the frame whose origin is closest, keeping it exact on arrival. */
  rebase(place: Place): void {
    let best = place.frame;
    let bestDistance = place.local.length();
    const offset = new Vector3();
    for (const frame of this.frames.values()) {
      const d = offset.copy(place.local).add(place.frame.origin).sub(frame.origin).length();
      if (d < bestDistance * 0.5) { best = frame; bestDistance = d; }
    }
    if (best !== place.frame) {
      place.local.add(place.frame.origin).sub(best.origin);
      place.frame = best;
    }
  }

  /** The solid body whose surface is nearest; galaxies and nebulae can be flown through. */
  nearestSolid(place: Place): { body: Body; altitude: number } {
    let nearest = this.bodies[0], altitude = Infinity;
    for (const body of this.bodies) {
      if (body.kind === 'galaxy' || body.kind === 'nebula' || body.kind === 'station' || body.kind === 'wormhole') continue;
      const a = World.distance(place, body.place) - body.radius;
      if (a < altitude) { altitude = a; nearest = body; }
    }
    return { body: nearest, altitude };
  }

  /** The star that lights a body: the brightest-looking one in its own system. */
  lightFor(body: Body): Body | null {
    let best: Body | null = null, bestFlux = 0;
    for (const star of this.bodies) {
      if (star.kind !== 'star' || star.place.frame !== body.place.frame || star === body) continue;
      const flux = (star.radius / World.distance(body.place, star.place)) ** 2;
      if (flux > bestFlux) { bestFlux = flux; best = star; }
    }
    return best;
  }

  advance(dt: number): void {
    for (const body of this.bodies) {
      // Worlds turn 60 times faster than life, so rotation is just visible.
      if (body.kind === 'planet' || body.kind === 'moon') body.spin += (dt * 60 * 2 * Math.PI) / (body.record.day_hours * 3600);
    }
  }
}
