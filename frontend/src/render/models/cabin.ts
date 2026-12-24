import { CanvasTexture, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Path, PointLight, SRGBColorSpace, Shape } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { seeded } from '../../core/math';
import { Astronaut } from './Astronaut';
import { ModelBuilder, plating } from './ModelBuilder';

/** Ascender's flight deck, seen lying back in the commander's seat. +z is towards the nose, +y is overhead for the crew. */
export function createCabin(): { root: Group; update(time: number, alarm: number): void } {
  const skin = plating(65, 0.3), worn = plating(66, 0.8);
  const panel = new MeshStandardMaterial({ map: skin.map, roughnessMap: skin.roughnessMap, color: 0xcfccc4, roughness: 0.7 });
  const dark = new MeshStandardMaterial({ map: worn.map, bumpMap: worn.bumpMap, bumpScale: 0.4, color: 0x24262b, roughness: 0.6, metalness: 0.4 });
  const shell = new MeshStandardMaterial({ color: 0x3a3c42, roughness: 0.8, side: DoubleSide });
  const steel = new MeshStandardMaterial({ color: 0x9da0a6, metalness: 0.9, roughness: 0.35 });
  const glow = new MeshStandardMaterial({ color: 0, emissive: 0xffd2a0, emissiveIntensity: 2.4 });
  const alert = new MeshStandardMaterial({ color: 0, emissive: 0xff4a20, emissiveIntensity: 1 });
  const b = new ModelBuilder(1.4);
  type P = [number, number, number];
  const slab = (size: P, m: MeshStandardMaterial, at: P, r: P = [0, 0, 0], round = 0.03) => b.add(new RoundedBoxGeometry(...size, 3, Math.min(round, Math.min(...size) * 0.45)), m, at, r);
  // Shell: ribs and padded quilting with two big windows ahead.
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.22;
    for (let j = 0; j < 4; j++) slab([0.92, 0.09, 0.62], panel, [Math.cos(a) * 2.05, Math.sin(a) * 2.05, -1.2 + j * 0.66], [0, 0, a + Math.PI / 2], 0.04);
    b.beam([Math.cos(a + 0.224) * 2.0, Math.sin(a + 0.224) * 2.0, -1.6], [Math.cos(a + 0.224) * 2.0, Math.sin(a + 0.224) * 2.0, 1.4], 0.03, dark, 10);
  }
  for (const s of [-1, 1]) {
    b.ring(0.47, 0.075, dark, [s * 0.95, 0.98, 1.38], [0.28, s * 0.3, 0]).ring(0.52, 0.035, steel, [s * 0.95, 0.98, 1.34], [0.28, s * 0.3, 0]);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.tube(0.018, 0.018, 0.04, steel, [s * 0.95 + Math.cos(a) * 0.52, 0.98 + Math.sin(a) * 0.5, 1.33], [Math.PI / 2, 0, 0], 8); }
    slab([0.42, 0.5, 0.12], panel, [s * 1.72, 0.55, 1.2], [0, -s * 0.6, 0]); slab([0.4, 1.2, 0.12], panel, [s * 1.74, 1.05, 1.0], [0.2, -s * 0.7, 0]);
  }
  slab([0.72, 1.5, 0.12], panel, [0, 1.0, 1.42], [0.24, 0, 0], 0.05); slab([3.6, 0.3, 0.12], panel, [0, 1.72, 1.15], [0.6, 0, 0], 0.05); slab([3.7, 0.22, 0.2], dark, [0, 0.38, 1.4], [0, 0, 0], 0.05);
  // Closed shell behind the padding, and a bulkhead with two round openings.
  const wall = new Shape().absarc(0, 0, 2.3, 0, Math.PI * 2, false);
  for (const s of [-1, 1]) wall.holes.push(new Path().absellipse(s * 0.95, 0.98, 0.46, 0.45, 0, Math.PI * 2, true));
  b.add(new ExtrudeGeometry(wall, { depth: 0.08, bevelEnabled: false, curveSegments: 40 }), panel, [0, 0, 1.5]);
  b.add(new CylinderGeometry(2.16, 2.16, 4, 40, 1, true), shell, [0, 0, -0.4], [Math.PI / 2, 0, 0]).add(new CylinderGeometry(2.2, 2.2, 0.1, 40), dark, [0, 0, -2.1], [Math.PI / 2, 0, 0]);
  // Main instrument board under the windows.
  slab([3.1, 0.95, 0.14], dark, [0, -0.12, 1.25], [-0.16, 0, 0], 0.05);
  for (const s of [-1, 1]) slab([0.16, 0.5, 0.9], dark, [s * 0.36, -0.85, 0.55], [0, 0, 0], 0.05);
  const random = seeded(9);
  for (let i = 0; i < 110; i++) b.tube(0.011, 0.011, 0.045, i % 9 ? steel : alert, [-1.46 + (i % 37) * 0.081, 0.29 - Math.floor(i / 37) * 0.055, 1.165 - Math.floor(i / 37) * 0.01], [1.4, 0, (random() - 0.5) * 0.4], 8);
  b.box([3.0, 0.02, 0.03], glow, [0, 0.36, 1.12]);
  // Seats.
  for (const x of [-0.72, 0.72]) {
    slab([0.6, 0.12, 0.62], dark, [x, -0.98, 0.1], [0, 0, 0], 0.05); slab([0.62, 1.15, 0.14], dark, [x, -0.42, -0.36], [-0.06, 0, 0], 0.05);
    for (const s of [-1, 1]) slab([0.09, 0.07, 0.5], steel, [x + s * 0.36, -0.72, 0.1]);
  }
  const root = new Group();
  root.add(b.build());

  const canvas = document.createElement('canvas');
  canvas.width = 1536; canvas.height = 384;
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const display = new Mesh(new RoundedBoxGeometry(2.86, 0.6, 0.03, 2, 0.012), new MeshStandardMaterial({ color: 0, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 1.1, roughness: 0.12 }));
  display.position.set(0, -0.2, 1.165);
  display.rotation.set(-0.16, Math.PI, 0, 'YXZ');
  root.add(display);

  const mate = new Astronaut('crew', () => mate.sit());
  mate.root.position.set(-0.72, -1.84, -0.12);
  root.add(mate.root);
  const lamp = new PointLight(0xffc990, 1.6, 5, 2), board = new PointLight(0x9fd0ff, 0.9, 3, 2);
  lamp.position.set(0, 1.5, -0.2);
  board.position.set(0, 0, 0.7);
  root.add(lamp, board);
  let drawn = -1;
  return {
    root,
    update(time, alarm) {
      alert.emissiveIntensity = time % 0.8 < 0.4 ? 1 + alarm * 5 : 0.3;
      if (Math.floor(time * 12) === drawn) return;
      drawn = Math.floor(time * 12);
      const c = canvas.getContext('2d')!;
      c.fillStyle = '#04070a'; c.fillRect(0, 0, 1536, 384);
      for (let p = 0; p < 3; p++) {
        const x = p * 512 + 18, ink = p === 1 ? '#ffb469' : '#9fd6ff';
        c.strokeStyle = 'rgba(160,210,255,0.25)'; c.strokeRect(x, 16, 476, 352);
        c.strokeStyle = c.fillStyle = ink; c.lineWidth = 2.4;
        if (p === 1) {
          c.beginPath(); c.arc(x + 238, 190, 128, 0, 7); c.stroke();
          c.beginPath(); c.moveTo(x + 110, 190 + Math.sin(time) * 5); c.lineTo(x + 366, 190 - Math.sin(time) * 5); c.stroke();
          for (let i = -4; i <= 4; i++) c.fillRect(x + 214 - (i % 2 ? 0 : 16), 190 + i * 24, i % 2 ? 48 : 80, 2);
        } else {
          for (let k = 0; k < 3; k++) { c.beginPath(); for (let i = 0; i <= 440; i += 6) c.lineTo(x + 18 + i, 78 + k * 84 + Math.sin(i * 0.03 * (k + 1) + time * (3 + k)) * (12 + alarm * 16) + Math.sin(i * 0.41 + time * 9) * alarm * 8); c.stroke(); }
          c.font = '500 30px "Barlow Condensed", sans-serif';
          c.fillText(p ? 'CABIN  14.7   O2  NOMINAL' : 'LOX  98.2    CH4  99.1', x + 20, 346);
        }
      }
      map.needsUpdate = true;
    },
  };
}
