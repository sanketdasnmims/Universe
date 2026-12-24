import { type Group, MeshStandardMaterial, TorusGeometry } from 'three';
import { ModelBuilder, plating, solarCells, windows } from './ModelBuilder';

/** Tip of the docking adapter, metres. The approach runs along +x. */
export const STATION_PORT = 27.2;

/** The International Space Station. +x forward (docking port), +y along the truss, +z away from Earth. */
export function createStation(): Group {
  const skin = plating(21, 0.8);
  const foil = new MeshStandardMaterial({ ...skin, color: 0xe2dfd6, metalness: 0.35, roughness: 0.5, bumpScale: 1 });
  const cream = new MeshStandardMaterial({ ...plating(22, 0.7), color: 0xc9c3ad, metalness: 0.1, roughness: 0.8, bumpScale: 1.2 });
  const metal = new MeshStandardMaterial({ color: 0x9ea2a8, metalness: 0.85, roughness: 0.4 });
  const dark = new MeshStandardMaterial({ color: 0x2b2d31, metalness: 0.4, roughness: 0.6 });
  const white = new MeshStandardMaterial({ ...skin, color: 0xf4f4f2, metalness: 0.05, roughness: 0.6, side: 2 });
  const cells = new MeshStandardMaterial({ map: solarCells(), metalness: 0.55, roughness: 0.28, side: 2 });
  const gold = new MeshStandardMaterial({ color: 0xb3772f, metalness: 0.8, roughness: 0.35 });
  const glow = new MeshStandardMaterial({ color: 0x111111, emissive: 0xffd9a0, emissiveMap: windows(6, 0.8), emissiveIntensity: 2 });

  const b = new ModelBuilder(5);
  const module = (x: number, length: number, radius: number, material = foil, y = 0, z = 0, axis: 'x' | 'y' | 'z' = 'x') => {
    const rotation: [number, number, number] = axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'y' ? [0, 0, 0] : [Math.PI / 2, 0, 0];
    b.tube(radius, radius, length - 1, material, [x, y, z], rotation, 48);
    for (const end of [-1, 1]) {
      const d = end * (length / 2 - 0.25);
      const p: [number, number, number] = axis === 'x' ? [x + d, y, z] : axis === 'y' ? [x, y + d, z] : [x, y, z + d];
      const flip = end * (axis === 'z' ? 1 : axis === 'x' ? -1 : 1);
      b.tube(flip > 0 ? radius : radius * 0.62, flip > 0 ? radius * 0.62 : radius, 0.6, material, p, rotation, 48);
    }
    for (let i = 1; i < 4; i++) {
      const d = (i / 4 - 0.5) * (length - 1);
      const p: [number, number, number] = axis === 'x' ? [x + d, y, z] : axis === 'y' ? [x, y + d, z] : [x, y, z + d];
      b.add(new TorusGeometry(radius, 0.05, 8, 48), metal, p, axis === 'x' ? [0, Math.PI / 2, 0] : axis === 'y' ? [Math.PI / 2, 0, 0] : [0, 0, 0]);
    }
  };
  // Russian segment, aft.
  module(-25, 13, 2.0, cream);
  module(-13, 12.6, 2.0, cream);
  module(-20, 7, 1.3, cream, 0, -5, 'z');
  module(-24, 11, 2.0, cream, 0, -7.5, 'z');
  // US, European and Japanese modules, forward.
  module(-3.5, 5.5, 2.2);
  module(3.6, 8.6, 2.15);
  module(-3.5, 5.6, 2.1, foil, 5, 0, 'y');
  module(-3.5, 6.6, 2.2, foil, 0, -5.5, 'z');
  module(12.4, 7.2, 2.2);
  module(12.4, 6.9, 2.2, foil, -5.6, 0, 'y');
  module(12.4, 11.2, 2.2, foil, 7.8, 0, 'y');
  module(12.4, 4.4, 2.2, foil, 9, 4.2, 'z');
  b.box([5, 5.4, 0.4], white, [12.4, 16.4, -1]);
  // Forward docking adapter.
  b.tube(1.6, 0.95, 3.4, dark, [17.8, 0, 0], [0, 0, -Math.PI / 2]);
  b.tube(0.95, 0.95, 7, metal, [22.6, 0, 0], [0, 0, -Math.PI / 2]);
  b.tube(0.95, 1.05, 1.2, dark, [26.5, 0, 0], [0, 0, -Math.PI / 2]);
  // Cupola, airlock, robot arm.
  b.tube(1.4, 0.8, 1.2, metal, [-3.5, 0, -9.4], [-Math.PI / 2, 0, 0], 6).tube(1.1, 0.7, 0.3, glow, [-3.5, 0, -10.1], [-Math.PI / 2, 0, 0], 6);
  module(-3.5, 4.4, 1.9, foil, -4.6, 0, 'y');
  b.beam([3, 3, 7], [9, 9, 15], 0.2, white, 12).beam([9, 9, 15], [17, 6, 10], 0.2, white, 12).ball(0.42, metal, [9, 9, 15]).ball(0.42, metal, [17, 6, 10]);
  b.tube(2.02, 2.02, 0.7, glow, [-25, 0, 0], [0, 0, Math.PI / 2]);

  // Truss, radiators, and eight solar wings.
  const zt = 6;
  b.truss([3.5, -50, zt], [3.5, 50, zt], 3.6, 34, 0.13, metal);
  for (let i = 0; i < 26; i++) b.box([1.6 + (i % 3) * 0.7, 1.7, 1.4], i % 4 ? white : gold, [3.5 + ((i % 2) - 0.5) * 1.6, -46 + i * 3.7, zt]);
  b.tube(1.2, 1.2, 4, metal, [3.5, 0, 3.8], [Math.PI / 2, 0, 0]);
  for (const side of [-1, 1]) {
    for (const lane of [-1, 0, 1]) b.box([11 * 1.9, 3.1, 0.12], white, [-9.5, side * 12 + lane * 3.5, zt + 0.5]);
    for (const [y, tilt] of [[34, 0.95], [48.5, 0.95]]) {
      for (const dir of [-1, 1]) {
        const cos = Math.cos(tilt), sin = Math.sin(tilt);
        const at = (d: number): [number, number, number] => [3.5 + dir * d * cos, side * y, zt + dir * d * sin];
        b.beam(at(1), at(38), 0.22, gold);
        for (const half of [-1, 1]) {
          const [x, yy, z] = at(21);
          b.box([33, 5, 0.06], cells, [x, yy + half * 3.05, z], [0, -tilt, 0]);
        }
        b.box([0.5, 11.6, 0.3], gold, at(4)).box([0.5, 11.6, 0.3], gold, at(38));
      }
      b.box([1.2, 1.2, 3], gold, [3.5, side * y, zt]);
    }
  }
  return b.build();
}
