import {
  type BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Group, LatheGeometry, type Material, Mesh, MeshStandardMaterial, PointLight, RepeatWrapping, SRGBColorSpace, type Texture, Vector2, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { clamp, seeded } from '../../core/math';
import { Astronaut } from './Astronaut';
import { ModelBuilder, plating } from './ModelBuilder';
import { SHUTTLE_STANDS, createShuttle } from './shuttle';

export type RoomId = 'bridge' | 'lounge' | 'crew' | 'hangar' | 'core' | 'engines';
export interface Room {
  id: RoomId;
  label: string;
  text: string;
  /** Where you stand when you arrive, and which way you face. */
  spawn: { x: number; z: number; yaw: number } | null;
  /** Lamp positions. */
  lamps: [number, number, number][];
  warmth: number;
  /** Where the outside tour looks, and from where. */
  outside: { at: [number, number, number]; from: [number, number, number] };
}

const FLOOR = -1.2;
export const DECK = FLOOR;

/** Ship axes throughout: nose along -z, so this deck plan fits inside the hull that starship.ts builds. */
export const ROOMS: Room[] = [
  { id: 'bridge', label: 'Bridge', text: 'Where the ship is flown. Everything ahead of you is glass.', spawn: { x: 0, z: -84.2, yaw: Math.PI }, lamps: [[-3, 1.7, -86], [3, 1.7, -86], [0, 1.6, -91]], warmth: 0.15, outside: { at: [0, 1, -90], from: [-34, 17, -122] } },
  { id: 'lounge', label: 'Observation deck', text: 'Two walls of windows, and nothing between you and the view.', spawn: { x: 0, z: -75.5, yaw: Math.PI / 2 }, lamps: [[-3.6, 1.8, -78.5], [3.6, 1.8, -78.5], [-3.6, 1.8, -72.5], [3.6, 1.8, -72.5]], warmth: 0.75, outside: { at: [0, 0, -74], from: [-46, 10, -92] } },
  { id: 'crew', label: 'Crew deck', text: 'Bunks, a galley, and the longest commute in history.', spawn: { x: 0, z: -58.6, yaw: Math.PI }, lamps: [[0, 1.8, -66], [0, 1.8, -60.5]], warmth: 0.9, outside: { at: [0, 0, -62], from: [38, 20, -78] } },
  { id: 'hangar', label: 'Hangar', text: 'Home of the Sparrow. The suits by the door are for you.', spawn: { x: 6.4, z: -39, yaw: -0.5 }, lamps: [[-5, 5, -36], [5, 5, -36], [-5, 5, -26], [5, 5, -26]], warmth: 0.35, outside: { at: [0, 1, -30], from: [-52, 13, -58] } },
  { id: 'core', label: 'Field generator', text: 'It bends the space around the two great rings. Do not lean on the rail.', spawn: { x: 0, z: -4.4, yaw: 0 }, lamps: [[-4, 4.8, 1], [4, 4.8, 8]], warmth: 0.1, outside: { at: [0, 0, 2], from: [-92, 40, -46] } },
  { id: 'engines', label: 'Main engines', text: 'Three fusion engines for everything slower than light. No way in: it is far too hot.', spawn: null, lamps: [], warmth: 0, outside: { at: [0, 0, 88], from: [-40, 24, 142] } },
];

type Rect = [x0: number, x1: number, z0: number, z1: number];
const WALK: Rect[] = [
  [-4.6, 4.6, -92.4, -82.6], [-1, 1, -83.4, -80.8], [-6.6, 6.6, -81.5, -69.6], [-1, 1, -70.4, -67.8], [-3.1, 3.1, -68.5, -57.6], [-0.85, 0.85, -58.4, -39.8],
  [-8, 8, -40.5, -20.6], [-0.85, 0.85, -21.4, -4.8], [-5.5, 5.5, -5.5, 13.4],
];
const BLOCKED: Rect[] = [
  [-4.6, 4.6, -92.4, -90.6], [-0.75, 0.75, -87.6, -85.9], [-3.6, -2.1, -90.8, -88.6], [2.1, 3.6, -90.8, -88.6],
  [-2.2, 2.2, -77.6, -73.6], [-3.6, 3.6, -38.6, -21.8], [-5.8, 5.8, -34.4, -30.6], [-2.6, 2.6, 1.4, 6.6],
];
/** Whether a person can stand here. */
export function canStand(x: number, z: number): boolean {
  return WALK.some(([a, b, c, d]) => x >= a && x <= b && z >= c && z <= d) && !BLOCKED.some(([a, b, c, d]) => x > a && x < b && z > c && z < d);
}
export function roomAt(z: number): RoomId {
  return z < -82 ? 'bridge' : z < -69 ? 'lounge' : z < -49 ? 'crew' : z < -13 ? 'hangar' : 'core';
}

export interface Interior {
  root: Group;
  /** Materials that should mirror the room they are in. */
  shiny: MeshStandardMaterial[];
  update(time: number, near: RoomId, charge: number, screen: { title: string; lines: string[] }): void;
}

function canvas(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void): CanvasTexture {
  const element = document.createElement('canvas');
  element.width = width; element.height = height;
  draw(element.getContext('2d')!);
  const t = new CanvasTexture(element);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function instruments(seed: number): Texture {
  return canvas(1024, 512, (c) => {
    const random = seeded(seed);
    c.fillStyle = '#020508'; c.fillRect(0, 0, 1024, 512);
    c.font = '500 17px "Barlow Condensed", sans-serif';
    for (let px = 0; px < 4; px++) {
      const x = px * 256 + 12, warm = random() < 0.35, ink = warm ? '255,176,96' : '150,214,255';
      c.strokeStyle = `rgba(${ink},0.28)`; c.strokeRect(x, 12, 232, 488);
      const style = Math.floor(random() * 4);
      c.strokeStyle = `rgba(${ink},0.9)`; c.fillStyle = `rgba(${ink},0.85)`; c.lineWidth = 1.6;
      if (style === 0) for (let k = 0; k < 4; k++) {
        c.beginPath();
        for (let i = 0; i <= 200; i += 4) c.lineTo(x + 16 + i, 90 + k * 110 + Math.sin(i * (0.05 + k * 0.03) + random()) * 22 * random() - random() * 6);
        c.stroke();
      } else if (style === 1) {
        for (let r = 20; r < 108; r += 21) { c.globalAlpha = 0.5; c.beginPath(); c.arc(x + 116, 190, r, 0, 7); c.stroke(); }
        c.globalAlpha = 1;
        for (let i = 0; i < 26; i++) { const a = random() * 7, r = random() * 100; c.fillRect(x + 116 + Math.cos(a) * r, 190 + Math.sin(a) * r, 3, 3); }
      } else if (style === 2) for (let i = 0; i < 20; i++) { c.globalAlpha = 0.25 + random() * 0.7; c.fillRect(x + 16, 40 + i * 21, 30 + random() * 170, 11); }
      else for (let i = 0; i < 9; i++) for (let j = 0; j < 6; j++) { c.globalAlpha = random() < 0.3 ? 1 : 0.18; c.fillRect(x + 18 + j * 34, 38 + i * 32, 27, 22); }
      c.globalAlpha = 0.7;
      for (let i = 0; i < 5; i++) c.fillText(`${['PRS', 'FLD', 'TMP', 'NAV', 'O2', 'HDG', 'CRE'][Math.floor(random() * 7)]}  ${(random() * 999).toFixed(1)}`, x + 16, 398 + i * 21);
      c.globalAlpha = 1;
    }
  });
}

/** Woven cloth: a tiny bump and colour weave. */
const weave = (() => {
  let made: Texture | null = null;
  return () => {
    made ??= canvas(128, 128, (c) => {
      c.fillStyle = '#888'; c.fillRect(0, 0, 128, 128);
      for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { c.fillStyle = (x + y) % 2 ? '#b8b8b8' : '#5c5c5c'; c.fillRect(x * 4, y * 4, 3.4, 3.4); }
    });
    made.wrapS = made.wrapT = RepeatWrapping;
    return made;
  };
})();

export function createInterior(): Interior {
  const soft = plating(51, 0.22), worn = plating(52, 0.8);
  const panel = new MeshStandardMaterial({ map: soft.map, roughnessMap: soft.roughnessMap, color: 0xdedbd3, roughness: 0.78, metalness: 0.02 });
  const trim = new MeshStandardMaterial({ map: worn.map, roughnessMap: worn.roughnessMap, bumpMap: worn.bumpMap, bumpScale: 0.5, color: 0x2a2c31, roughness: 0.62, metalness: 0.45 });
  const steel = new MeshStandardMaterial({ map: worn.map, roughnessMap: worn.roughnessMap, color: 0x9a9da3, roughness: 0.42, metalness: 0.9 });
  const deck = new MeshStandardMaterial({ map: worn.map, bumpMap: worn.bumpMap, bumpScale: 0.6, roughnessMap: worn.roughnessMap, color: 0x54565b, roughness: 0.6, metalness: 0.35 });
  const cloth = new MeshStandardMaterial({ color: 0x4d5560, bumpMap: weave(), bumpScale: 0.7, roughness: 0.96 });
  const leather = new MeshStandardMaterial({ color: 0x6d452c, roughness: 0.55 });
  const rug = new MeshStandardMaterial({ color: 0x5c4436, bumpMap: weave(), bumpScale: 1, roughness: 1 });
  const wood = new MeshStandardMaterial({ color: 0x7c5637, roughness: 0.5, map: soft.map });
  const accent = new MeshStandardMaterial({ color: 0xb5452c, roughness: 0.6, metalness: 0.1 });
  const glass = new MeshStandardMaterial({ color: 0x000000, transparent: true, opacity: 0.05, roughness: 0.02, metalness: 0, side: DoubleSide, depthWrite: false });
  const warmStrip = new MeshStandardMaterial({ color: 0, emissive: 0xffc48a, emissiveIntensity: 1.7 });
  const coolStrip = new MeshStandardMaterial({ color: 0, emissive: 0xd6e8ff, emissiveIntensity: 1.9 });
  const redStrip = new MeshStandardMaterial({ color: 0, emissive: 0xff3a22, emissiveIntensity: 2 });
  const plant = new MeshStandardMaterial({ color: 0x2f5b2c, roughness: 0.75, side: DoubleSide });
  const screens = [71, 72, 73].map((seed) => { const map = instruments(seed); return new MeshStandardMaterial({ color: 0, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 1.15, roughness: 0.12 }); });
  const shiny = [panel, trim, steel, deck, cloth, leather, rug, wood, accent, plant, ...screens];

  const b = new ModelBuilder(3.2);
  const root = new Group();
  type P = [number, number, number];
  const slab = (size: P, material: Material, at: P, rotation: P = [0, 0, 0], round = 0.05) => b.add(new RoundedBoxGeometry(...size, 3, Math.min(round, Math.min(...size) * 0.45)), material, at, rotation);
  /** A flat screen with its own picture, facing `yaw` (0 = towards +z), tilted back by `tilt`. */
  const screen = (w: number, h: number, at: P, yaw: number, tilt = 0, which = 0, part = 0) => {
    const holder = new Group();
    holder.position.set(...at);
    holder.rotation.set(-tilt, yaw, 0, 'YXZ');
    const geometry: BufferGeometry = new RoundedBoxGeometry(w, h, 0.03, 2, 0.012);
    const p = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
    for (let i = 0; i < p.count; i++) uv.setXY(i, part / 4 + (p.getX(i) / w + 0.5) * clamp((w / h) * 0.5, 0.25, 1), p.getY(i) / h + 0.5);
    holder.add(new Mesh(geometry, screens[which % 3]), new Mesh(new RoundedBoxGeometry(w + 0.07, h + 0.07, 0.05, 2, 0.02).translate(0, 0, -0.025), trim));
    root.add(holder);
  };

  /** Padded wall made of tiles with dark seams. `side` is the wall's x; tiles skip the given openings along z. */
  const sideWall = (x: number, z0: number, z1: number, y0: number, y1: number, holes: [z0: number, z1: number, y0: number, y1: number][] = []) => {
    const inward = -Math.sign(x), n = Math.max(1, Math.round((z1 - z0) / 1.25)), rows = Math.max(1, Math.round((y1 - y0) / 1.05));
    const dz = (z1 - z0) / n, dy = (y1 - y0) / rows;
    for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) {
      const z = z0 + (i + 0.5) * dz, y = y0 + (j + 0.5) * dy;
      if (holes.some((h) => z > h[0] && z < h[1] && y > h[2] && y < h[3])) continue;
      slab([0.14, dy - 0.035, dz - 0.035], panel, [x - inward * 0.02, y, z], [0, 0, 0], 0.045);
      b.box([0.12, dy, dz], trim, [x - inward * 0.12, y, z]);
      if ((i * 7 + j * 3) % 11 === 0) slab([0.05, 0.22, 0.34], trim, [x + inward * 0.065, y, z], [0, 0, 0], 0.02);
    }
    b.box([0.09, 0.12, z1 - z0], trim, [x + inward * 0.05, y0 + 0.06, (z0 + z1) / 2]);
  };
  /** Bulkhead across the ship with a doorway in the middle. */
  const bulkhead = (z: number, half: number, y0: number, y1: number, door = true) => {
    const gap = door ? 1.05 : 0, top = 1.15;
    for (const s of [-1, 1]) {
      const w = half - gap, n = Math.max(1, Math.round(w / 1.3)), rows = Math.max(1, Math.round((y1 - y0) / 1.05));
      for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) slab([w / n - 0.035, (y1 - y0) / rows - 0.035, 0.34], panel, [s * (gap + (i + 0.5) * (w / n)), y0 + (j + 0.5) * ((y1 - y0) / rows), z], [0, 0, 0], 0.045);
      b.box([w, y1 - y0, 0.24], trim, [s * (gap + w / 2), (y0 + y1) / 2, z]);
      if (door) { slab([0.16, top - y0 + 0.1, 0.62], trim, [s * (gap - 0.04), (y0 + top) / 2, z]); b.box([0.03, top - y0 - 0.3, 0.05], coolStrip, [s * (gap - 0.13), (y0 + top) / 2, z]); }
    }
    if (door) { slab([2.2, 0.18, 0.62], trim, [0, top + 0.05, z]); if (y1 > top + 0.3) slab([2.1, y1 - top - 0.16, 0.34], panel, [0, (y1 + top) / 2 + 0.07, z]); }
  };
  const floor = (half: number, z0: number, z1: number, y = FLOOR) => {
    const n = Math.max(1, Math.round((z1 - z0) / 1.5)), m = Math.max(1, Math.round((half * 2) / 1.5));
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) slab([(half * 2) / m - 0.02, 0.1, (z1 - z0) / n - 0.02], deck, [-half + (j + 0.5) * ((half * 2) / m), y - 0.05, z0 + (i + 0.5) * ((z1 - z0) / n)], [0, 0, 0], 0.012);
    b.box([half * 2, 0.1, z1 - z0], trim, [0, y - 0.13, (z0 + z1) / 2]);
  };
  const ceiling = (half: number, z0: number, z1: number, y: number, strip: Material, lanes: number[]) => {
    const n = Math.max(1, Math.round((z1 - z0) / 1.6)), m = Math.max(1, Math.round((half * 2) / 1.6));
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) slab([(half * 2) / m - 0.05, 0.12, (z1 - z0) / n - 0.05], panel, [-half + (j + 0.5) * ((half * 2) / m), y + 0.06, z0 + (i + 0.5) * ((z1 - z0) / n)], [0, 0, 0], 0.04);
    b.box([half * 2, 0.1, z1 - z0], trim, [0, y + 0.16, (z0 + z1) / 2]);
    for (const x of lanes) { slab([0.3, 0.09, z1 - z0 - 0.5], trim, [x, y - 0.02, (z0 + z1) / 2]); b.box([0.13, 0.03, z1 - z0 - 0.8], strip, [x, y - 0.075, (z0 + z1) / 2]); }
  };
  const chair = (x: number, z: number, yaw: number, cover: Material = cloth) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (dx: number, y: number, dz: number): P => [x + dx * c + dz * s, FLOOR + y, z - dx * s + dz * c];
    slab([0.62, 0.16, 0.6], cover, at(0, 0.5, 0), [0, yaw, 0], 0.07);
    slab([0.6, 0.86, 0.15], cover, at(0, 0.98, -0.3), [-0.16, yaw, 0], 0.07);
    slab([0.36, 0.22, 0.13], cover, at(0, 1.5, -0.39), [-0.12, yaw, 0], 0.06);
    slab([0.66, 0.9, 0.06], trim, at(0, 0.96, -0.39), [-0.16, yaw, 0], 0.03);
    for (const k of [-1, 1]) { slab([0.1, 0.07, 0.5], trim, at(k * 0.38, 0.74, -0.02), [0, yaw, 0], 0.03); slab([0.06, 0.26, 0.08], steel, at(k * 0.38, 0.6, -0.2), [0, yaw, 0]); }
    b.tube(0.07, 0.07, 0.4, steel, at(0, 0.25, 0), [0, 0, 0], 20).tube(0.3, 0.26, 0.05, trim, at(0, 0.03, 0), [0, 0, 0], 28);
  };

  // --- Bridge ----------------------------------------------------------------------------------
  floor(5, -94, -82);
  ceiling(5, -89.4, -82, 2.1, coolStrip, [-3.1, 3.1]);
  sideWall(-5, -90.8, -82, FLOOR, 2.1); sideWall(5, -90.8, -82, FLOOR, 2.1);
  bulkhead(-81.95, 7.4, FLOOR, 2.3);
  // Forward glazing: five raked panes, plus triangular quarter lights.
  for (let i = -2; i <= 2; i++) slab([0.12, 5.0, 0.2], trim, [(i - 0.5) * 2, 0.75, -91.95], [-0.78, 0, 0], 0.04);
  slab([0.12, 5.0, 0.2], trim, [5, 0.75, -91.95], [-0.78, 0, 0], 0.04);
  slab([10.2, 0.22, 0.3], trim, [0, 2.2, -89.9]); slab([10.2, 0.3, 0.4], trim, [0, -0.75, -93.75]);
  b.box([10, 5.0, 0.02], glass, [0, 0.72, -91.95], [-0.78, 0, 0]);
  for (const s of [-1, 1]) { b.box([0.02, 3.2, 3.6], glass, [s * 5, 0.5, -92.4]); slab([0.2, 0.2, 3.4], trim, [s * 5, -1.05, -92.4]); }
  // Consoles.
  slab([8.6, 0.5, 1.1], trim, [0, FLOOR + 0.62, -91.5], [0.12, 0, 0], 0.08); slab([8.4, 0.08, 1.0], panel, [0, FLOOR + 0.93, -91.5], [0.3, 0, 0], 0.03);
  slab([8.2, 0.6, 0.5], panel, [0, FLOOR + 0.3, -91.7], [0, 0, 0], 0.08);
  for (let i = 0; i < 5; i++) screen(1.45, 0.56, [-3.3 + i * 1.65, FLOOR + 1.02, -91.42], 0, 1.18, i, i % 4);
  for (const s of [-1, 1]) {
    chair(s * 2.85, -89.7, Math.PI);
    slab([0.7, 0.95, 5.6], trim, [s * 4.6, FLOOR + 0.48, -86.4], [0, 0, 0], 0.07); slab([0.75, 0.05, 5.6], panel, [s * 4.55, FLOOR + 0.99, -86.4], [0, 0, s * 0.12]);
    for (let i = 0; i < 3; i++) { screen(1.4, 0.75, [s * 4.86, FLOOR + 1.72, -88.2 + i * 1.8], -s * Math.PI / 2, 0.12, i + 1, (i + 1) % 4); screen(1.2, 0.36, [s * 4.5, FLOOR + 1.04, -88.2 + i * 1.8], -s * Math.PI / 2, 1.25, i, (i * 2) % 4); }
  }
  chair(0, -86.7, Math.PI, leather);
  for (const s of [-1, 1]) { slab([0.22, 0.5, 0.7], trim, [s * 0.62, FLOOR + 0.62, -87.05], [0, 0, 0], 0.05); screen(0.3, 0.2, [s * 0.62, FLOOR + 0.95, -87.3], 0, 0.9, 0, 1); }
  slab([3.2, 0.12, 3.4], deck, [0, FLOOR + 0.02, -86.6]); b.box([3.0, 0.02, 0.05], warmStrip, [0, FLOOR + 0.03, -84.85]);
  for (let i = 0; i < 60; i++) { const k = (i * 37) % 60; b.box([0.05, 0.025, 0.05], k % 7 ? steel : k % 2 ? redStrip : coolStrip, [-4 + (i % 30) * 0.275, FLOOR + 1.14 + (i > 29 ? -0.05 : 0), -91.02 + (i > 29 ? 0.12 : 0)]); }

  // --- Observation deck ----------------------------------------------------------------------------
  floor(7.1, -81.7, -69.3);
  ceiling(6.2, -81.6, -69.4, 2.3, warmStrip, [-4.6, 0, 4.6]);
  bulkhead(-69.15, 7.2, FLOOR, 2.3);
  for (const s of [-1, 1]) {
    slab([0.5, 0.42, 12.2], panel, [s * 7.0, FLOOR + 0.2, -75.5], [0, 0, 0], 0.08); slab([0.62, 0.08, 12.2], wood, [s * 6.98, FLOOR + 0.45, -75.5], [0, 0, 0], 0.03);
    slab([1.1, 0.25, 12.2], panel, [s * 6.6, 2.25, -75.5], [0, 0, s * 0.35], 0.08);
    for (let i = 0; i <= 5; i++) slab([0.2, 3.3, 0.13], trim, [s * 7.12, 0.55, -81.4 + i * 2.36], [0, 0, s * 0.12], 0.05);
    slab([0.14, 0.14, 12.2], steel, [s * 6.72, FLOOR + 1.12, -75.5], [0, 0, 0], 0.07);
    b.box([0.02, 3.3, 11.9], glass, [s * 7.16, 0.55, -75.5], [0, 0, s * 0.12]);
    b.box([0.04, 0.04, 11.6], warmStrip, [s * 6.62, FLOOR + 0.38, -75.5]);
    // Low sofas facing out.
    for (const z of [-78.9, -72.2]) {
      const x = s * 3.7;
      slab([1.0, 0.4, 2.7], cloth, [x, FLOOR + 0.28, z], [0, 0, 0], 0.12); slab([0.28, 0.62, 2.7], cloth, [x - s * 0.5, FLOOR + 0.62, z], [0, 0, s * 0.14], 0.12);
      for (const k of [-0.68, 0.68]) slab([0.84, 0.16, 1.28], cloth, [x + s * 0.06, FLOOR + 0.52, z + k], [0, 0, 0], 0.07);
      slab([1.05, 0.5, 0.2], cloth, [x, FLOOR + 0.42, z + 1.42], [0, 0, 0], 0.08); slab([1.05, 0.5, 0.2], cloth, [x, FLOOR + 0.42, z - 1.42], [0, 0, 0], 0.08);
    }
  }
  slab([6.0, 0.03, 9.4], rug, [0, FLOOR + 0.015, -75.6], [0, 0, 0], 0.012);
  slab([3.6, 0.09, 1.5], wood, [0, FLOOR + 0.74, -75.6], [0, 0, 0], 0.04); for (const x of [-1.4, 1.4]) slab([0.12, 0.7, 1.1], trim, [x, FLOOR + 0.36, -75.6]);
  for (const [x, z, y] of [[-1.3, -77.0, Math.PI], [1.3, -77.0, Math.PI], [-1.3, -74.2, 0], [1.3, -74.2, 0]]) chair(x, z, y + Math.PI, leather);
  for (const [x, z] of [[-0.9, -75.4], [0.7, -75.8]]) b.tube(0.045, 0.05, 0.11, panel, [x, FLOOR + 0.84, z], [0, 0, 0], 20);
  // Planters.
  const random = seeded(3);
  for (const [x, z] of [[-6.1, -70.3], [6.1, -70.3], [-6.1, -80.9], [6.1, -80.9]]) {
    b.add(new LatheGeometry([[0.24, 0], [0.33, 0.1], [0.36, 0.5], [0.33, 0.52], [0.3, 0.45]].map(([r, y]) => new Vector2(r, y)), 32), panel, [x, FLOOR, z]);
    for (let i = 0; i < 46; i++) {
      const a = random() * 6.28, lean = 0.25 + random() * 0.8, l = 0.45 + random() * 0.55;
      b.add(new CylinderGeometry(0.004, 0.035, l, 4, 1).scale(1, 1, 0.18), plant, [x + Math.cos(a) * Math.sin(lean) * l * 0.5, FLOOR + 0.48 + Math.cos(lean) * l * 0.5, z + Math.sin(a) * Math.sin(lean) * l * 0.5], [Math.sin(a) * lean, 0, -Math.cos(a) * lean]);
    }
  }

  // --- Crew deck ---------------------------------------------------------------------------------------
  floor(4.6, -69, -57); ceiling(4.6, -69, -57, 2.1, warmStrip, [0]);
  bulkhead(-56.9, 4.7, FLOOR, 2.1);
  for (const s of [-1, 1]) sideWall(s * 4.7, -69, -57, FLOOR, 2.1);
  for (let i = 0; i < 4; i++) for (const level of [0, 1]) {
    // Bunks to port, two high.
    const z = -67.3 + i * 2.55, y = FLOOR + 0.1 + level * 1.55;
    slab([1.5, 0.14, 2.3], trim, [-3.95, y + 0.28, z]); slab([1.35, 0.17, 2.15], cloth, [-3.95, y + 0.42, z], [0, 0, 0], 0.08);
    slab([1.0, 0.12, 0.5], panel, [-3.95, y + 0.56, z - 0.75], [0, 0, 0], 0.055); slab([1.38, 0.1, 1.3], i % 2 ? rug : leather, [-3.95, y + 0.52, z + 0.4], [0, 0, 0], 0.05);
    for (const e of [-1, 1]) slab([1.6, 1.5, 0.12], panel, [-3.95, y + 0.75, z + e * 1.24], [0, 0, 0], 0.05);
    b.box([0.04, 0.04, 1.5], warmStrip, [-4.55, y + 1.3, z]); screen(0.5, 0.3, [-4.58, y + 0.95, z + 0.1], Math.PI / 2, 0, i, i % 4);
  }
  // Galley to starboard.
  slab([0.75, 0.9, 7.6], panel, [4.2, FLOOR + 0.45, -62.6], [0, 0, 0], 0.05); slab([0.85, 0.06, 7.7], wood, [4.16, FLOOR + 0.95, -62.6]);
  for (let i = 0; i < 6; i++) { slab([0.45, 0.72, 1.16], panel, [4.4, FLOOR + 2.55, -65.8 + i * 1.25], [0, 0, 0], 0.04); slab([0.03, 0.03, 0.4], steel, [4.16, FLOOR + 2.3, -65.8 + i * 1.25]); slab([0.02, 0.62, 1.1], trim, [3.82, FLOOR + 0.47, -65.8 + i * 1.25]); }
  b.box([0.05, 0.03, 7.2], warmStrip, [4.25, FLOOR + 2.16, -62.6]);
  for (let i = 0; i < 9; i++) b.tube(0.05 + (i % 3) * 0.02, 0.05 + (i % 3) * 0.02, 0.14 + (i % 4) * 0.07, [steel, panel, accent, leather][i % 4], [4.25 + (i % 2) * 0.12, FLOOR + 1.08 + (i % 4) * 0.035, -65.6 + i * 0.63], [0, 0, 0], 18);

  // --- Passageways -----------------------------------------------------------------------------------------
  for (const [z0, z1] of [[-56.7, -40.7], [-20.3, -5.9]]) {
    floor(1.1, z0, z1);
    const n = Math.round((z1 - z0) / 2);
    for (let i = 0; i <= n; i++) {
      const z = z0 + (i * (z1 - z0)) / n;
      for (const s of [-1, 1]) { slab([0.16, 2.5, 0.22], trim, [s * 1.36, 0.0, z], [0, 0, 0], 0.05); slab([0.16, 0.85, 0.22], trim, [s * 1.06, 1.42, z], [0, 0, s * 0.85], 0.05); }
      slab([1.7, 0.16, 0.22], trim, [0, 1.7, z], [0, 0, 0], 0.05); b.box([1.3, 0.03, 0.07], i % 2 ? coolStrip : warmStrip, [0, 1.6, z]);
      if (i === n) continue;
      const m = z + (z1 - z0) / n / 2, l = (z1 - z0) / n - 0.26;
      for (const s of [-1, 1]) {
        slab([0.1, 1.0, l], panel, [s * 1.42, FLOOR + 0.55, m], [0, 0, 0], 0.04);
        if (i % 2) slab([0.1, 1.15, l], panel, [s * 1.42, 0.52, m], [0, 0, 0], 0.04); else b.box([0.02, 1.15, l], glass, [s * 1.44, 0.52, m]);
        slab([0.09, 0.8, l], panel, [s * 1.12, 1.48, m], [0, 0, s * 0.85], 0.04); b.tube(0.022, 0.022, l, steel, [s * 1.3, FLOOR + 1.02, m], [Math.PI / 2, 0, 0], 12);
        for (let k = 0; k < 3; k++) b.tube(0.03, 0.03, l + 0.3, k === 1 ? accent : steel, [s * (0.55 + k * 0.09), 1.62, m], [Math.PI / 2, 0, 0], 12);
      }
      slab([1.0, 0.08, l], panel, [0, 1.74, m]);
    }
  }

  // --- Hangar ---------------------------------------------------------------------------------------------------
  floor(8.6, -40.6, -20.4); ceiling(8.6, -40.6, -20.4, 5.7, coolStrip, [-6, -2, 2, 6]);
  const view: [number, number, number, number][] = [[-37.4, -23.6, 1.2, 4.4]];
  for (const s of [-1, 1]) {
    sideWall(s * 8.7, -40.6, -20.4, FLOOR, 5.7, view);
    for (let i = 0; i <= 5; i++) slab([0.28, 3.4, 0.22], trim, [s * 8.68, 2.8, -37.5 + i * 2.8]);
    b.box([0.02, 3.3, 14], glass, [s * 8.74, 2.8, -30.5]); for (const y of [1.1, 4.5]) slab([0.3, 0.2, 14.2], trim, [s * 8.66, y, -30.5]);
    b.box([0.07, 0.01, 17], warmStrip, [s * 6.4, FLOOR + 0.012, -30.4]);
  }
  bulkhead(-40.7, 8.7, FLOOR, 5.7); bulkhead(-20.3, 8.7, FLOOR, 5.7);
  for (let i = 0; i < 5; i++) { slab([17, 0.42, 0.34], trim, [0, 5.45, -38.6 + i * 4.1]); }
  b.box([7.6, 0.012, 0.16], accent, [0, FLOOR + 0.01, -39.2]).box([7.6, 0.012, 0.16], accent, [0, FLOOR + 0.01, -21.4]);
  for (let i = 0; i < 7; i++) {
    const r = 0.5 + (i % 3) * 0.18, z = -23.4 - (i % 4) * 1.25, x = i < 4 ? -7.7 : 7.7;
    slab([1.1, r * 1.5, 1.05], [panel, accent, trim][i % 3], [x, FLOOR + r * 0.75, z], [0, (i % 3) * 0.08, 0], 0.05); slab([1.14, 0.06, 0.12], steel, [x, FLOOR + r * 0.9, z]);
  }
  slab([0.9, 2.5, 3.4], panel, [8.15, FLOOR + 1.25, -38.4], [0, 0, 0], 0.08); b.box([0.05, 0.04, 3.2], coolStrip, [7.72, FLOOR + 2.42, -38.4]);
  const parked = createShuttle();
  parked.root.position.set(0, FLOOR + SHUTTLE_STANDS, -29.9);
  parked.root.rotation.y = Math.PI;
  parked.update({ thrust: 0, gear: 1, hover: 1, ramp: 0, vacuum: 1, lights: false }, 0);
  root.add(parked.root);
  const suits = [-39.4, -38.2].map((z) => { const suit = new Astronaut('explorer', () => suit.walk(0.01, 0, 1)); suit.root.position.set(-7.35, FLOOR, z); suit.root.rotation.y = Math.PI / 2; root.add(suit.root); return suit; });
  void suits;

  // --- Field generator ---------------------------------------------------------------------------------------------
  floor(6.1, -5.8, 13.8); ceiling(6.1, -5.8, 13.8, 5.9, coolStrip, [-4.8, 4.8]);
  bulkhead(-5.9, 6.2, FLOOR, 5.9); bulkhead(13.9, 6.2, FLOOR, 5.9, false);
  for (const s of [-1, 1]) {
    sideWall(s * 6.2, -5.8, 13.8, FLOOR, 5.9, [[-3.6, 11.6, 0.2, 3.6]]);
    for (let i = 0; i <= 5; i++) slab([0.28, 3.6, 0.22], trim, [s * 6.18, 1.9, -3.6 + i * 3.05]);
    b.box([0.02, 3.5, 15.3], glass, [s * 6.24, 1.9, 4]);
    slab([0.8, 1.0, 5], trim, [s * 5.7, FLOOR + 0.5, 9.6], [0, 0, 0], 0.06);
    for (let i = 0; i < 3; i++) screen(1.3, 0.4, [s * 5.62, FLOOR + 1.08, 8 + i * 1.6], -s * Math.PI / 2, 1.2, i, i % 4);
  }
  const coreGlow = new MeshStandardMaterial({ color: 0, emissive: 0x6fb2ff, emissiveIntensity: 3 });
  b.tube(2.15, 2.0, 0.55, trim, [0, FLOOR + 0.27, 4], [0, 0, 0], 64).tube(1.3, 1.5, 0.7, steel, [0, FLOOR + 0.8, 4], [0, 0, 0], 64);
  b.tube(2.0, 2.2, 0.6, trim, [0, 5.6, 4], [0, 0, 0], 64).tube(1.5, 1.3, 0.8, steel, [0, 5.0, 4], [0, 0, 0], 64);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; slab([0.16, 6, 0.24], steel, [Math.cos(a) * 1.28, 2.2, 4 + Math.sin(a) * 1.28], [0, -a, 0], 0.05); }
  for (let i = 0; i < 6; i++) b.ring(1.36, 0.075, i % 2 ? trim : steel, [0, 0.4 + i * 0.75, 4], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; b.beam([Math.cos(a) * 2.5, FLOOR, 4 + Math.sin(a) * 2.5], [Math.cos(a) * 2.5, FLOOR + 1.05, 4 + Math.sin(a) * 2.5], 0.02, steel, 8); }
  for (const y of [0.55, 1.05]) b.ring(2.5, 0.028, steel, [0, FLOOR + y, 4], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 10; i++) { const s = i % 2 ? 1 : -1; b.beam([s * 1.6, 5.3, 4 + (i - 5) * 0.2], [s * 6, 5.5 - (i % 3) * 0.12, 2 + i * 0.9], 0.07 + (i % 3) * 0.03, i % 3 ? steel : accent, 14); }

  const built = b.build();
  for (const mesh of built.children as Mesh[]) if (mesh.material === glass) { mesh.castShadow = mesh.receiveShadow = false; mesh.renderOrder = 5; }
  root.add(built);
  const column = new Mesh(new CylinderGeometry(0.62, 0.62, 5.6, 48, 1), coreGlow);
  column.position.set(0, 2.1, 4);
  root.add(column);

  // The nav screen is redrawn with live numbers.
  const board = document.createElement('canvas');
  board.width = 1024; board.height = 384;
  const boardTexture = new CanvasTexture(board);
  boardTexture.colorSpace = SRGBColorSpace;
  const live = new Mesh(new RoundedBoxGeometry(2.7, 1.0, 0.04, 2, 0.015), new MeshStandardMaterial({ color: 0, emissive: 0xffffff, emissiveMap: boardTexture, emissiveIntensity: 1.3, roughness: 0.15 }));
  live.position.set(0, 1.72, -81.72 - 0.42);
  live.rotation.y = Math.PI;
  root.add(live);

  // A few real lamps follow the player from room to room.
  const lamps = Array.from({ length: 4 }, () => { const l = new PointLight(0xffffff, 0, 15, 1.9); root.add(l); return l; });
  const core = new PointLight(0x7db8ff, 0, 16, 1.8);
  core.position.set(0, 1.6, 6.6);
  root.add(core);
  let written = '';

  return {
    root, shiny,
    update(time, near, charge, info) {
      const room = ROOMS.find((r) => r.id === near) ?? ROOMS[0];
      lamps.forEach((lamp, i) => {
        const at = room.lamps[i];
        const target = at ? (near === 'hangar' || near === 'core' ? 30 : near === 'bridge' ? 5 : near === 'lounge' ? 2.6 : 5.5) : 0;
        if (at && lamp.position.distanceToSquared(new Vector3(...at)) > 0.01) { lamp.position.set(...at); lamp.intensity = target * 0.6; }
        lamp.intensity += (target - lamp.intensity) * 0.08;
        lamp.color.setRGB(1, 0.93 - room.warmth * 0.14, 0.86 - room.warmth * 0.34);
      });
      const pulse = 0.82 + 0.18 * Math.sin(time * 3.1) * Math.sin(time * 1.3);
      coreGlow.emissiveIntensity = (2.2 + charge * 9) * pulse;
      core.intensity = near === 'core' ? (30 + charge * 90) * pulse : 0;
      redStrip.emissiveIntensity = time % 2 < 1 ? 2.4 : 0.4;
      const text = info.title + info.lines.join();
      if (text !== written) {
        written = text;
        const c = board.getContext('2d')!;
        c.fillStyle = '#03070b'; c.fillRect(0, 0, 1024, 384);
        c.fillStyle = '#ffb060'; c.font = '600 92px "Barlow Condensed", sans-serif'; c.fillText(info.title, 44, 112);
        c.fillStyle = '#a9d8ff'; c.font = '500 52px "Barlow Condensed", sans-serif';
        info.lines.forEach((line, i) => c.fillText(line, 46, 196 + i * 68));
        boardTexture.needsUpdate = true;
      }
    },
  };
}
