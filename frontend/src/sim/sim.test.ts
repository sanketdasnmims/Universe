import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { CatalogRecord } from '../core/catalog';
import { C_KM_S } from '../core/units';
import { lookRotation } from '../core/math';
import { Ship, speedToThrottle, throttleToSpeed } from './Ship';
import { Voyage, warpProfile } from './Voyage';
import { type Place, World } from './World';

const world = new World(JSON.parse(readFileSync('public/data/catalog.json', 'utf8')) as CatalogRecord);
const nearEarth = () => {
  const earth = world.body('earth').place;
  return { frame: earth.frame, local: earth.local.clone().add(new Vector3(6800, 0, 0)) };
};

describe('warp profile', () => {
  it('starts, ends and never reverses', () => {
    let last = -1e-12;
    for (let i = 0; i <= 200; i++) {
      const { done, left } = warpProfile(i / 200, 1e20, 400, 1e7);
      expect(done).toBeGreaterThanOrEqual(last);
      expect(done + left).toBeCloseTo(1e20, -6);
      last = done;
    }
    expect(warpProfile(0, 1e20, 400, 1e7).done).toBe(0);
    expect(warpProfile(1, 1e20, 400, 1e7).left).toBe(0);
  });
});

const targets = world.bodies.filter((b) => b.kind !== 'station');
const solid = targets.filter((b) => !['galaxy', 'nebula', 'wormhole'].includes(b.kind));
const viewFrom = (id: string): Place => new Voyage(nearEarth(), world.body(id), world).at(1e9).place;

describe('voyages', () => {
  const origins: [string, Place][] = [['low Earth orbit', nearEarth()], ...['earth', 'saturn', 'moon', 'sun', 'sagittarius-a', 'trappist-1e', 'andromeda', 'gate-saturn'].map((id): [string, Place] => [id, viewFrom(id)])];
  it.each(origins)('from %s reach everything without touching anything', (_, origin) => {
    for (const target of targets) {
      const voyage = new Voyage(origin, target, world);
      const steps = 700;
      let before: Vector3 | null = null;
      for (let i = 0; i <= steps; i++) {
        const { place, heading, leg } = voyage.at((voyage.duration * i) / steps);
        for (const body of solid) {
          const radii = World.distance(place, body.place) / body.radius;
          if (radii < 1.05) throw new Error(`${target.id}: ${leg} passes ${radii.toFixed(2)} radii from ${body.id}`);
        }
        expect(heading.length()).toBeCloseTo(1, 5);
        if (before && leg !== 'warp') expect(heading.angleTo(before)).toBeLessThan(0.45);
        before = leg === 'warp' ? null : heading.clone();
      }
      const radii = World.distance(voyage.at(1e9).place, target.place) / target.radius;
      expect(radii).toBeGreaterThan(1.2);
      expect(radii).toBeLessThan(40);
    }
  });
  it('leaves the slingshot already pointing at the destination', () => {
    const voyage = new Voyage(viewFrom('jupiter'), world.body('andromeda'), world);
    const end = voyage.at(voyage.durations.turn + voyage.durations.slingshot - 0.01);
    const warp = voyage.at(voyage.durations.turn + voyage.durations.slingshot + 0.01);
    expect(end.leg).toBe('slingshot');
    expect(warp.leg).toBe('warp');
    expect(end.heading.angleTo(warp.heading)).toBeLessThan(0.05);
  });
});

describe('ship', () => {
  it('maps throttle and speed both ways', () => {
    expect(throttleToSpeed(speedToThrottle(C_KM_S))).toBeCloseTo(C_KM_S, 3);
  });
  it('cannot be flown into a planet, even at light speed', () => {
    const ship = new Ship(world, nearEarth());
    const earth = world.body('earth');
    ship.rotation.copy(lookRotation(World.between(ship.place, earth.place), new Vector3(0, 0, 1)));
    ship.throttle = speedToThrottle(C_KM_S);
    for (let i = 0; i < 1200; i++) ship.fly(1 / 60);
    expect(World.distance(ship.place, earth.place)).toBeGreaterThan(earth.radius);
  });
});
