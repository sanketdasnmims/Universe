import { Group, MeshStandardMaterial, PointLight } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ModelBuilder, plating } from './ModelBuilder';

/** Walkway floor height above the pad, and the reach from its hinge on the tower to the hatch. */
export const ARM_HEIGHT = 87.2;
export const ARM_HINGE = -13;
const LENGTH = 8.7;

/** Crew access arm: an open walkway ending in the white room around the hatch. +x runs towards the rocket. */
export function createAccessArm(): Group {
  const worn = plating(61, 0.9);
  const steel = new MeshStandardMaterial({ ...worn, color: 0x767b83, metalness: 0.8, roughness: 0.5, bumpScale: 0.6 });
  const dark = new MeshStandardMaterial({ ...worn, color: 0x2d3036, metalness: 0.5, roughness: 0.65, bumpScale: 0.6 });
  const white = new MeshStandardMaterial({ ...plating(62, 0.3), color: 0xe8e6df, roughness: 0.6, bumpScale: 0.3 });
  const red = new MeshStandardMaterial({ color: 0x9b3322, roughness: 0.6 });
  const lamp = new MeshStandardMaterial({ color: 0, emissive: 0xffdfae, emissiveIntensity: 4.5 });
  const warm = new MeshStandardMaterial({ color: 0, emissive: 0xffc890, emissiveIntensity: 1.3 });
  const hole = new MeshStandardMaterial({ color: 0x0a0806, roughness: 1 });
  const b = new ModelBuilder(2.5);
  // Grated floor: slats you can see daylight through.
  for (let i = 0; i < 74; i++) b.box([0.022, 0.05, 2.3], steel, [0.05 + i * 0.118, -0.025, 0]);
  for (let i = -3; i <= 3; i++) b.box([LENGTH, 0.04, 0.02], dark, [LENGTH / 2, -0.05, i * 0.36]);
  for (const s of [-1, 1]) {
    b.box([LENGTH, 0.24, 0.12], dark, [LENGTH / 2, -0.1, s * 1.2]).box([LENGTH, 0.14, 0.02], red, [LENGTH / 2, 0.08, s * 1.13]);
    for (const y of [0.55, 1.08]) b.tube(0.024, 0.024, LENGTH - 2.4, steel, [(LENGTH - 2.4) / 2, y, s * 1.15], [0, 0, Math.PI / 2], 12);
    for (let i = 0; i <= 5; i++) {
      const x = 0.1 + i * 1.24;
      b.box([0.07, 2.5, 0.07], dark, [x, 1.2, s * 1.2]);
      if (i < 5) b.beam([x, 0, s * 1.24], [x + 1.24, 2.4, s * 1.24], 0.022, steel, 8);
      b.box([0.3, 0.05, 0.07], lamp, [x + 0.4, 2.36, s * 1.1]);
    }
    b.tube(0.05, 0.05, LENGTH, red, [LENGTH / 2, 2.5, s * 0.9], [0, 0, Math.PI / 2], 14).tube(0.035, 0.035, LENGTH, steel, [LENGTH / 2, 2.52, s * 0.72], [0, 0, Math.PI / 2], 14);
  }
  b.box([LENGTH, 0.07, 2.5], dark, [LENGTH / 2, 2.48, 0]);
  b.truss([0, -1.1, 0], [LENGTH, -1.1, 0], 1.7, 7, 0.06, steel);
  // White room.
  const x0 = LENGTH - 2.3;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) b.add(new RoundedBoxGeometry(1.08, 1.18, 0.12, 3, 0.04), white, [x0 + 0.58 + i * 1.12, 0.62 + j * 1.22, s * 1.24]);
    b.box([2.2, 0.04, 0.05], lamp, [x0 + 1.15, 2.3, s * 1.1]);
  }
  b.box([2.3, 0.1, 2.6], white, [x0 + 1.15, 2.5, 0]).box([2.3, 0.03, 2.3], white, [x0 + 1.15, 0.01, 0]);
  // The hatch: a deep ring, a dark throat, light beyond.
  b.ring(0.86, 0.13, steel, [LENGTH - 0.03, 1.15, 0], [0, Math.PI / 2, 0]).ring(0.72, 0.05, red, [LENGTH - 0.1, 1.15, 0], [0, Math.PI / 2, 0]);
  b.tube(0.76, 0.76, 0.5, hole, [LENGTH + 0.2, 1.15, 0], [0, 0, Math.PI / 2], 40).tube(0.44, 0.44, 0.04, warm, [LENGTH - 0.07, 1.15, 0], [0, 0, Math.PI / 2], 40);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; b.tube(0.028, 0.028, 0.1, steel, [LENGTH - 0.18, 1.15 + Math.cos(a) * 0.87, Math.sin(a) * 0.87], [0, 0, Math.PI / 2], 10); }
  b.add(new RoundedBoxGeometry(0.16, 1.6, 1.5, 4, 0.07), white, [LENGTH - 0.75, 1.15, -1.0], [0, 1.25, 0]);
  // Landing on the tower.
  b.box([8.6, 0.12, 8.4], dark, [-4.4, -0.06, 0]);
  for (const s of [-1, 1]) for (const y of [0.55, 1.08]) b.tube(0.024, 0.024, 8.4, steel, [-4.3, y, s * 4.1], [0, 0, Math.PI / 2], 12);
  b.box([2.2, 2.7, 2.4], white, [-7.4, 1.35, 0]).box([0.06, 2.2, 1.5], steel, [-6.28, 1.1, 0]).box([0.07, 0.05, 1.6], lamp, [-6.27, 2.35, 0]);
  for (const [x, z] of [[-3, 3.6], [-1.4, -3.6], [-5, -3.5]]) b.box([0.9, 1.1, 0.5], [white, dark, red][Math.abs(Math.round(x)) % 3], [x, 0.55, z]);
  const arm = new Group();
  arm.add(b.build());
  for (const x of [1.5, LENGTH - 1.2]) { const light = new PointLight(0xffd9a4, 7, 9, 2); light.position.set(x, 2.1, 0); arm.add(light); }
  arm.position.set(ARM_HINGE, ARM_HEIGHT, 0);
  return arm;
}
