import {
  BoxGeometry, type BufferGeometry, CanvasTexture, CylinderGeometry, Euler, Float32BufferAttribute, Group, type Material, Matrix4, Mesh,
  Quaternion, RepeatWrapping, SRGBColorSpace, SphereGeometry, TorusGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seeded } from '../../core/math';

type V3 = [number, number, number];
const quaternion = new Quaternion();

/** Collects simple shapes and merges them per material, so a detailed model costs a few draw calls. */
export class ModelBuilder {
  private readonly parts = new Map<Material, BufferGeometry[]>();
  /** Metres covered by one repeat of the surface textures. */
  constructor(private readonly tile = 8) {}

  add(geometry: BufferGeometry, material: Material, position: V3 = [0, 0, 0], rotation: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    g.applyMatrix4(new Matrix4().compose(new Vector3(...position), quaternion.setFromEuler(new Euler(...rotation)), new Vector3(...scale)));
    this.boxMap(g);
    const list = this.parts.get(material) ?? [];
    list.push(g);
    this.parts.set(material, list);
    return this;
  }
  box(size: V3, material: Material, position?: V3, rotation?: V3): this {
    return this.add(new BoxGeometry(...size), material, position, rotation);
  }
  /** Runs along y, from bottom radius to top radius. */
  tube(bottom: number, top: number, length: number, material: Material, position?: V3, rotation?: V3, sides = 40): this {
    return this.add(new CylinderGeometry(top, bottom, length, sides, 1), material, position, rotation);
  }
  ball(radius: number, material: Material, position?: V3, scale?: V3): this {
    return this.add(new SphereGeometry(radius, 40, 24), material, position, [0, 0, 0], scale);
  }
  ring(radius: number, thickness: number, material: Material, position?: V3, rotation?: V3, scale?: V3): this {
    return this.add(new TorusGeometry(radius, thickness, 18, 128), material, position, rotation, scale);
  }
  /** A strut between two points. */
  beam(a: V3, b: V3, thickness: number, material: Material, sides = 6): this {
    const from = new Vector3(...a), to = new Vector3(...b);
    const along = to.clone().sub(from);
    const length = along.length();
    const g = new CylinderGeometry(thickness, thickness, length, sides, 1);
    g.applyQuaternion(quaternion.setFromUnitVectors(new Vector3(0, 1, 0), along.normalize()));
    const mid = from.add(to).multiplyScalar(0.5);
    return this.add(g, material, [mid.x, mid.y, mid.z]);
  }
  /** Square lattice truss along an axis, like a crane or the station's backbone. */
  truss(from: V3, to: V3, width: number, bays: number, thickness: number, material: Material): this {
    const a = new Vector3(...from), along = new Vector3(...to).sub(a);
    const dir = along.clone().normalize();
    const u = new Vector3().crossVectors(dir, Math.abs(dir.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)).normalize().multiplyScalar(width / 2);
    const v = new Vector3().crossVectors(dir, u);
    const corner = (i: number, k: number): V3 => {
      const p = a.clone().addScaledVector(along, i / bays);
      p.addScaledVector(u, k === 0 || k === 3 ? 1 : -1).addScaledVector(v, k < 2 ? 1 : -1);
      return [p.x, p.y, p.z];
    };
    for (let k = 0; k < 4; k++) this.beam(corner(0, k), corner(bays, k), thickness, material);
    for (let i = 0; i <= bays; i++) {
      for (let k = 0; k < 4; k++) {
        this.beam(corner(i, k), corner(i, (k + 1) % 4), thickness * 0.6, material, 4);
        if (i < bays) this.beam(corner(i, k), corner(i + 1, (k + (i % 2 ? 1 : 3)) % 4), thickness * 0.5, material, 4);
      }
    }
    return this;
  }
  build(): Group {
    const group = new Group();
    for (const [material, parts] of this.parts) {
      const mesh = new Mesh(mergeGeometries(parts), material);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  private boxMap(g: BufferGeometry): void {
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i));
      const [a, b] = x >= y && x >= z ? [p.getZ(i), p.getY(i)] : y >= z ? [p.getX(i), p.getZ(i)] : [p.getX(i), p.getY(i)];
      uv[i * 2] = a / this.tile;
      uv[i * 2 + 1] = b / this.tile;
    }
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  }
}

function canvasTexture(size: number, draw: (c: CanvasRenderingContext2D, random: () => number) => void, seed: number, srgb: boolean): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!, seeded(seed));
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  if (srgb) texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Hull plating: returns matching colour, bump and roughness maps. */
export function plating(seed: number, contrast = 1) {
  const paint = (kind: 'color' | 'bump' | 'rough') => (c: CanvasRenderingContext2D, random: () => number) => {
    const size = c.canvas.width;
    c.fillStyle = kind === 'color' ? '#f0f0f0' : '#a0a0a0';
    c.fillRect(0, 0, size, size);
    const split = (x: number, y: number, w: number, h: number, depth: number): void => {
      const tone = random(), detail = random(), at = 0.35 + random() * 0.3, stop = random();
      if (depth > 0 && (depth > 3 || stop > 0.4)) {
        if (w > h) { split(x, y, w * at, h, depth - 1); split(x + w * at, y, w * (1 - at), h, depth - 1); }
        else { split(x, y, w, h * at, depth - 1); split(x, y + h * at, w, h * (1 - at), depth - 1); }
        return;
      }
      const level = kind === 'color' ? 240 - tone * 46 * contrast : kind === 'bump' ? 150 + tone * 40 * contrast : 120 + tone * 90;
      c.fillStyle = `rgb(${level},${level},${level})`;
      c.fillRect(x, y, w, h);
      c.strokeStyle = kind === 'color' ? `rgba(30,32,38,${0.35 * contrast})` : kind === 'bump' ? `rgb(${160 - 100 * Math.min(contrast, 1)},${160 - 100 * Math.min(contrast, 1)},${160 - 100 * Math.min(contrast, 1)})` : '#d8d8d8';
      c.lineWidth = 1.6;
      c.strokeRect(x, y, w, h);
      if (detail > 0.72 && w > 26 && h > 26) {
        c.fillStyle = kind === 'color' ? `rgba(70,74,84,${0.5 * contrast ** 2})` : kind === 'bump' ? '#e0e0e0' : '#606060';
        c.fillRect(x + w * 0.3, y + h * 0.3, w * 0.4, h * 0.25);
      }
    };
    split(0, 0, size, size, 6);
    // Fine wear: scratches that catch the light, and streaks of grime.
    for (let i = 0; i < 420; i++) {
      const x = random() * size, y = random() * size, a = random() * 6.28, l = 6 + random() * 46;
      c.strokeStyle = kind === 'rough' ? `rgba(30,30,30,${random() * 0.5 * contrast})` : `rgba(255,255,255,${random() * 0.1 * contrast})`;
      c.lineWidth = 0.6;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
    }
    if (kind === 'color') {
      for (let i = 0; i < 240; i++) {
        const x = random() * size, y = random() * size;
        c.fillStyle = `rgba(20,18,16,${random() * 0.05 * (0.4 + contrast)})`;
        c.fillRect(x, y, 2 + random() * 5, 20 + random() * 90);
      }
    }
  };
  return {
    map: canvasTexture(2048, paint('color'), seed, true),
    bumpMap: canvasTexture(1024, paint('bump'), seed, false),
    roughnessMap: canvasTexture(1024, paint('rough'), seed, false),
  };
}

export const solarCells = (): CanvasTexture => canvasTexture(512, (c, random) => {
  c.fillStyle = '#0b1230';
  c.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = random() * 12;
    c.fillStyle = `rgb(${20 + v},${24 + v},${58 + v * 2})`;
    c.fillRect(x * 32 + 2, y * 32 + 2, 28, 28);
    c.fillStyle = 'rgba(200,170,110,0.35)';
    c.fillRect(x * 32 + 15, y * 32, 1.5, 32);
  }
  c.fillStyle = 'rgba(220,190,120,0.8)';
  c.fillRect(0, 0, 512, 5);
}, 5, true);

/** Rows of lit windows on black, for emissive maps. */
export const windows = (seed: number, lit = 0.6): CanvasTexture => canvasTexture(512, (c, random) => {
  c.fillStyle = '#000';
  c.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 32; x++) {
    if (random() > lit) continue;
    c.fillStyle = random() < 0.8 ? '#ffdca8' : '#cfe4ff';
    c.globalAlpha = 0.4 + random() * 0.6;
    c.fillRect(x * 16 + 4, y * 64 + 24, 9, 14);
  }
}, seed, true);
