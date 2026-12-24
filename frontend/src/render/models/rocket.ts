import { Group, LatheGeometry, MeshStandardMaterial, Vector2 } from 'three';
import { ModelBuilder, plating, windows } from './ModelBuilder';

export interface Rocket {
  root: Group;
  booster: Group;
  ship: Group;
}
export const BOOSTER_LENGTH = 62;
export const SHIP_LENGTH = 48;
const R = 4.2;

/** "Ascender": a two-stage steel launcher. Built along +y with the booster's engines at y = 0. */
export function createRocket(): Rocket {
  const skin = plating(3, 0.45);
  const steel = new MeshStandardMaterial({ ...skin, color: 0xc9ccd2, metalness: 0.92, roughness: 0.42, bumpScale: 0.6 });
  const white = new MeshStandardMaterial({ ...skin, color: 0xe9e7e2, metalness: 0.1, roughness: 0.55, bumpScale: 0.5 });
  const dark = new MeshStandardMaterial({ ...skin, color: 0x23252b, metalness: 0.35, roughness: 0.7, bumpScale: 0.8 });
  const bell = new MeshStandardMaterial({ color: 0x54504e, metalness: 0.95, roughness: 0.32, side: 2 });
  const glass = new MeshStandardMaterial({ color: 0x0a0c10, metalness: 0.4, roughness: 0.12, emissive: 0xffc98a, emissiveMap: windows(2, 0.85), emissiveIntensity: 1.6 });
  const accent = new MeshStandardMaterial({ color: 0xc8402a, metalness: 0.2, roughness: 0.5 });

  const nozzle = (b: ModelBuilder, x: number, z: number, scale: number, y = 0) => {
    const profile = Array.from({ length: 12 }, (_, i) => new Vector2((0.28 + 0.62 * Math.sqrt(1 - (i / 11) ** 1.4)) * scale, (i / 11) * 2.3 * scale));
    b.add(new LatheGeometry(profile, 28), bell, [x, y, z]);
    b.tube(0.34 * scale, 0.5 * scale, 1.2 * scale, dark, [x, y + 2.7 * scale, z], [0, 0, 0], 16);
  };

  const b = new ModelBuilder(9);
  b.tube(R, R, BOOSTER_LENGTH - 6, steel, [0, 3 + (BOOSTER_LENGTH - 6) / 2, 0], [0, 0, 0], 72);
  b.tube(R * 1.04, R * 1.02, 4.5, dark, [0, 5, 0], [0, 0, 0], 72);
  for (const y of [18, 31, 46]) b.ring(R * 1.004, 0.09, dark, [0, y, 0], [Math.PI / 2, 0, 0]);
  b.tube(R * 1.006, R * 1.006, 1.1, accent, [0, 50.5, 0], [0, 0, 0], 72);
  b.tube(R * 1.01, R * 1.01, 2.6, dark, [0, BOOSTER_LENGTH - 1.6, 0], [0, 0, 0], 72);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    b.beam([Math.cos(a) * R, BOOSTER_LENGTH - 3, Math.sin(a) * R], [Math.cos(a + 0.13) * R, BOOSTER_LENGTH, Math.sin(a + 0.13) * R], 0.12, steel);
  }
  nozzle(b, 0, 0, 1);
  for (let i = 0; i < 8; i++) nozzle(b, Math.cos((i / 8) * Math.PI * 2) * 2.75, Math.sin((i / 8) * Math.PI * 2) * 2.75, 1);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
    // Fuel lines, landing legs folded flat, and steering vanes.
    b.beam([c * (R + 0.25), 7, s * (R + 0.25)], [c * (R + 0.25), 49, s * (R + 0.25)], 0.3, white, 12);
    b.box([1.9, 16, 0.55], dark, [Math.cos(a + 0.78) * (R + 0.2), 12, Math.sin(a + 0.78) * (R + 0.2)], [0, -(a + 0.78) + Math.PI / 2, 0]);
    b.box([0.22, 3, 3], steel, [Math.cos(a + 0.78) * (R + 1.6), 55.5, Math.sin(a + 0.78) * (R + 1.6)], [0, -(a + 0.78) + Math.PI / 2, 0]);
  }
  const booster = b.build();

  const s = new ModelBuilder(9);
  const y0 = 3;
  s.tube(R, R, 27, white, [0, y0 + 13.5, 0], [0, 0, 0], 72);
  const nose = Array.from({ length: 28 }, (_, i) => {
    const t = i / 27;
    return new Vector2(Math.max(R * Math.sqrt(1 - t ** 2.1), 0.001), y0 + 27 + t * 18);
  });
  s.add(new LatheGeometry(nose, 72), white);
  s.tube(R * 1.004, R * 1.004, 7, dark, [0, y0 + 3.5, 0], [0, 0, 0], 72);
  s.tube(R * 1.005, R * 1.005, 1.6, glass, [0, y0 + 23.5, 0], [0, 0, 0], 72);
  s.tube(R * 1.006, R * 1.006, 0.5, accent, [0, y0 + 20.6, 0], [0, 0, 0], 72);
  for (let i = 0; i < 6; i++) nozzle(s, Math.cos((i / 6) * Math.PI * 2) * 2.4, Math.sin((i / 6) * Math.PI * 2) * 2.4, 1.05, -0.4);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4, c = Math.cos(a), z = Math.sin(a);
    s.box([4.4, 8.5, 0.4], dark, [c * (R + 1.5), y0 + 5, z * (R + 1.5)], [0, -a, 0.18]);
    s.box([0.9, 1.2, 0.7], steel, [c * (R + 0.2), y0 + 30, z * (R + 0.2)], [0, -a, 0]);
  }
  // Docking ring under the tip.
  s.tube(1.0, 0.8, 1.1, steel, [0, y0 + 45, 0], [0, 0, 0], 32);
  s.ring(0.85, 0.12, dark, [0, y0 + 45.6, 0], [Math.PI / 2, 0, 0]);
  const ship = s.build();
  ship.position.y = BOOSTER_LENGTH;

  const root = new Group();
  root.add(booster, ship);
  return { root, booster, ship };
}
