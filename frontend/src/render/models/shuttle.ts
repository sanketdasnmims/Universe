import { BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, SpotLight } from 'three';
import { clamp } from '../../core/math';
import { Plume } from '../effects/Exhaust';
import { ModelBuilder, plating } from './ModelBuilder';

interface Rib { z: number; w: number; h: number; y: number; n: number }
/** Skins a hull over superellipse ribs, optionally only between two angles (turns, 0 = right, 0.25 = top). */
export function loft(ribs: Rib[], from = 0, to = 1, around = 64, grow = 0, along = 6): BufferGeometry {
  const position: number[] = [], index: number[] = [];
  const rows: Rib[] = [];
  for (let i = 0; i < ribs.length - 1; i++) for (let k = 0; k < along; k++) {
    // Catmull-Rom between ribs, for a smooth skin.
    const t = k / along, [a, b, c, d] = [ribs[Math.max(i - 1, 0)], ribs[i], ribs[i + 1], ribs[Math.min(i + 2, ribs.length - 1)]];
    const mix = (key: keyof Rib) => 0.5 * (2 * b[key] + (c[key] - a[key]) * t + (2 * a[key] - 5 * b[key] + 4 * c[key] - d[key]) * t * t + (3 * b[key] - a[key] - 3 * c[key] + d[key]) * t ** 3);
    rows.push({ z: b.z + (c.z - b.z) * t, w: Math.max(mix('w'), 0.01), h: Math.max(mix('h'), 0.01), y: mix('y'), n: mix('n') });
  }
  rows.push(ribs[ribs.length - 1]);
  for (const r of rows) for (let j = 0; j <= around; j++) {
    const a = (from + ((to - from) * j) / around) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    position.push(Math.sign(c) * Math.abs(c) ** (2 / r.n) * (r.w / 2 + grow), r.y + Math.sign(s) * Math.abs(s) ** (2 / r.n) * (r.h / 2 + grow), r.z);
  }
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < around; j++) {
    const a = i * (around + 1) + j, b = a + around + 1;
    index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // Join the seam so light runs across it.
  if (to - from === 1) {
    const n = g.getAttribute('normal');
    for (let i = 0; i < rows.length; i++) { const a = i * (around + 1), b = a + around; const v = [n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)]; const l = Math.hypot(...v) || 1; n.setXYZ(a, v[0] / l, v[1] / l, v[2] / l); n.setXYZ(b, v[0] / l, v[1] / l, v[2] / l); }
  }
  return g;
}

const RIBS: Rib[] = [
  { z: 7.6, w: 0.5, h: 0.3, y: -0.25, n: 2 }, { z: 7.1, w: 2.0, h: 0.95, y: -0.15, n: 2.2 }, { z: 6.0, w: 3.1, h: 1.7, y: 0.05, n: 2.6 }, { z: 4.4, w: 3.9, h: 2.5, y: 0.35, n: 3 },
  { z: 2.4, w: 4.4, h: 2.95, y: 0.5, n: 3.4 }, { z: -1.5, w: 4.6, h: 3.05, y: 0.5, n: 3.6 }, { z: -5, w: 4.5, h: 2.9, y: 0.5, n: 3.6 }, { z: -6.6, w: 4.1, h: 2.5, y: 0.55, n: 3.4 },
];
/** Height of the hull's reference line when standing on its legs. */
export const SHUTTLE_STANDS = 2.62;

export interface Shuttle {
  root: Group;
  /** `thrust` 0..1; `gear` 0 stowed .. 1 down; `hover` 0 engines aft .. 1 engines down; `ramp` 0 closed .. 1 open. */
  update(state: { thrust: number; gear: number; hover: number; ramp: number; vacuum: number; lights: boolean }, time: number): void;
}

/** "Sparrow": a sixteen-metre lander. Nose along +z. */
export function createShuttle(): Shuttle {
  const skin = plating(41, 0.75), dirty = plating(42, 1.2);
  const white = new MeshStandardMaterial({ ...skin, color: 0xdad7cf, metalness: 0.12, roughness: 0.58, bumpScale: 1.4 });
  const belly = new MeshStandardMaterial({ ...dirty, color: 0x26272b, metalness: 0.2, roughness: 0.8, bumpScale: 2 });
  const metal = new MeshStandardMaterial({ ...dirty, color: 0x8b8e94, metalness: 0.9, roughness: 0.38, bumpScale: 1 });
  const glass = new MeshStandardMaterial({ color: 0x05080c, metalness: 0.7, roughness: 0.05 });
  const frame = new MeshStandardMaterial({ color: 0x3a3c41, metalness: 0.7, roughness: 0.45 });
  const accent = new MeshStandardMaterial({ ...skin, color: 0xb5452c, metalness: 0.2, roughness: 0.6 });
  const lamp = new MeshStandardMaterial({ color: 0x000000, emissive: 0xfff0d8, emissiveIntensity: 7 });
  const strip = new MeshStandardMaterial({ color: 0, emissive: 0xffd9a8, emissiveIntensity: 1.6 });
  const dimRoom = new MeshStandardMaterial({ color: 0x8c8a84, emissive: 0xffd2a0, emissiveIntensity: 0.12, roughness: 0.8, side: DoubleSide });

  const b = new ModelBuilder(5);
  b.add(loft(RIBS, 0.98, 1.52), white);
  b.add(loft(RIBS, 0.52, 0.98), belly);
  b.add(loft(RIBS.slice(4, 6), 0.985, 1.515, 48, 0.02).scale(1, 1, 0.12).translate(0, 0, -1.9), accent);
  // Cockpit glazing: six panes set in a dark surround.
  const nose = RIBS.slice(1, 5);
  b.add(loft(nose, 0.075, 0.425, 48, 0.012).scale(1, 1, 0.56).translate(0, 0, 2.55), frame);
  for (const [a, z] of [[0.1, 0.19], [0.2, 0.3], [0.31, 0.4]]) b.add(loft(nose, a, z, 16, 0.03).scale(1, 1, 0.47).translate(0, 0, 3.03), glass);
  for (const s of [-1, 1]) for (const z of [1.2, -0.6, -2.4]) b.box([0.05, 0.62, 0.95], glass, [s * 2.29, 0.95, z]).box([0.04, 0.8, 1.13], frame, [s * 2.275, 0.95, z]);
  // Stub wings, tail and spine.
  for (const s of [-1, 1]) {
    b.box([3.0, 0.24, 3.4], white, [s * 3.3, 0.55, -3.1], [0, s * 0.16, s * -0.06]);
    b.box([2.8, 0.1, 0.5], metal, [s * 3.35, 0.55, -4.95], [0, s * 0.1, s * -0.06]);
    b.box([0.2, 1.9, 1.9], white, [s * 1.5, 2.35, -5.4], [0.42, 0, s * -0.25]);
    b.box([0.22, 0.35, 0.9], accent, [s * 1.75, 3.15, -5.85], [0.42, 0, s * -0.25]);
    b.box([0.5, 0.18, 0.12], lamp, [s * 0.95, -0.55, 6.62]);
  }
  b.box([1.1, 0.3, 6.4], metal, [0, 2.05, -2]).box([0.7, 0.24, 2.2], frame, [0, 2.18, -0.6]);
  for (let i = 0; i < 26; i++) b.box([0.12 + (i % 4) * 0.09, 0.1, 0.2 + (i % 3) * 0.2], i % 5 ? metal : frame, [((i * 37) % 9) * 0.1 - 0.4, 2.24, 1 - i * 0.24]);
  // Rear bay.
  b.box([3.0, 2.2, 0.08], dimRoom, [0, 0.45, -4.2]).box([3.0, 0.08, 2.4], dimRoom, [0, -0.72, -5.4]).box([3.0, 0.08, 2.4], dimRoom, [0, 1.6, -5.4]);
  for (const s of [-1, 1]) b.box([0.08, 2.3, 2.4], dimRoom, [s * 1.5, 0.45, -5.4]);
  const root = new Group();
  const hull = b.build();
  root.add(hull);

  const ramp = new Group();
  ramp.position.set(0, -0.72, -6.6);
  ramp.add(new ModelBuilder(3).box([2.7, 0.14, 3.2], metal, [0, 0, -1.6]).box([2.3, 0.05, 3.0], belly, [0, 0.09, -1.6]).box([0.035, 0.03, 3.0], strip, [1.28, 0.09, -1.6]).box([0.035, 0.03, 3.0], strip, [-1.28, 0.09, -1.6]).build());
  root.add(ramp);

  // Four engine pods that swivel from flight to hover.
  const pods = [[-4.9, 0.45, -3.3], [4.9, 0.45, -3.3], [-2.7, 0.15, 3.2], [2.7, 0.15, 3.2]].map(([x, y, z], i) => {
    const big = i < 2, r = big ? 0.86 : 0.46;
    const pod = new Group();
    pod.position.set(x, y, z);
    const p = new ModelBuilder(4);
    p.tube(r * 0.95, r * 0.72, r * 1.3, white, [0, r * 1.05, 0], [0, 0, 0], 40).tube(r, r * 0.95, r * 1.2, metal, [0, -r * 0.2, 0], [0, 0, 0], 40);
    p.tube(r * 0.88, r * 0.78, r * 0.5, belly, [0, -r * 1.0, 0], [0, 0, 0], 40).ring(r * 0.98, 0.04, accent, [0, r * 0.42, 0], [Math.PI / 2, 0, 0]);
    p.tube(r * 0.7, r * 0.7, 0.05, frame, [0, r * 1.72, 0], [0, 0, 0], 32);
    pod.add(p.build());
    const plume = new Plume(r * 0.62, big ? 9 : 5);
    plume.root.position.y = -r * 1.2;
    pod.add(plume.root);
    root.add(pod);
    return { pod, plume };
  });

  const legs = [[-1.7, 3.4], [1.7, 3.4], [-1.9, -4.4], [1.9, -4.4]].map(([x, z]) => {
    const leg = new Group();
    leg.position.set(x, -0.7, z);
    const s = Math.sign(x);
    leg.add(new ModelBuilder(3).beam([0, 0, 0], [s * 0.75, -1.5, 0], 0.12, metal, 16).beam([s * 0.4, -0.8, 0], [s * 0.86, -1.72, 0], 0.075, white, 16).beam([0, 0, 0.7], [s * 0.55, -1.1, 0], 0.05, frame, 10)
      .tube(0.36, 0.26, 0.14, belly, [s * 0.88, -1.84, 0], [0, 0, 0], 28).tube(0.3, 0.36, 0.05, metal, [s * 0.88, -1.75, 0], [0, 0, 0], 28).build());
    root.add(leg);
    return leg;
  });

  const beams = [-0.95, 0.95].map((x) => {
    const light = new SpotLight(0xfff0dc, 0, 160, 0.42, 0.7, 1.6);
    light.position.set(x, -0.6, 6.7);
    light.target.position.set(x * 2, -9, 18);
    root.add(light, light.target);
    return light;
  });
  root.traverse((o) => { if (o instanceof Mesh) o.castShadow = o.receiveShadow = true; });

  return {
    root,
    update({ thrust, gear, hover, ramp: open, vacuum, lights }, time) {
      for (const { pod, plume } of pods) {
        pod.rotation.x = (Math.PI / 2) * (1 - clamp(hover));
        plume.update(thrust, vacuum, time);
      }
      legs.forEach((leg) => { leg.scale.y = 0.05 + 0.95 * clamp(gear); leg.visible = gear > 0.02; });
      ramp.rotation.x = 1.5 - clamp(open) * 2.02;
      lamp.emissiveIntensity = lights ? 9 : 0.5;
      for (const l of beams) l.intensity = lights ? 240 : 0;
    },
  };
}
