import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { CatalogRecord } from '../core/catalog';
import { C_KM_S } from '../core/units';
import { lookRotation } from '../core/math';
import { Ship, speedToThrottle, throttleToSpeed } from './Ship';
import { World } from './World';
import { placeOnJump, planJump, warpProfile } from './WarpDrive';

const world = new World(JSON.parse(readFileSync('public/data/catalog.json', 'utf8')) as CatalogRecord);
const nearEarth = () => {
  const earth = world.body('earth').place;
  return { frame: earth.frame, local: earth.local.clone().add(new Vector3(6800, 0, 0)) };
};

describe('warp profile', () => {
  it('starts, ends and never reverses', () => {
    let last = -1e-12;
    for (let i = 0; i <= 200; i++) {
      const f = warpProfile(i / 200, 1e20, 400, 1e7);
      expect(f).toBeGreaterThanOrEqual(last);
      last = f;
    }
    expect(warpProfile(0, 1e20, 400, 1e7)).toBe(0);
    expect(last).toBeCloseTo(1, 12);
  });
});

describe('jumps', () => {
  it.each(world.bodies.filter((b) => b.kind !== 'station').map((b) => b.id))('arrives in view of %s', (id) => {
    const target = world.body(id);
    const place = nearEarth();
    placeOnJump(planJump(place, target, world), 1, place);
    const radii = World.distance(place, target.place) / target.radius;
    expect(radii).toBeGreaterThan(1.2);
    expect(radii).toBeLessThan(40);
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
