import { BufferAttribute, BufferGeometry, CanvasTexture, DynamicDrawUsage, Mesh, MeshBasicMaterial, MultiplyBlending, Vector3 } from 'three';
import type { Ground } from '../../sim/Ground';

function print(kind: 'boot' | 'wheel'): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 128;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, 64, 128);
  c.filter = 'blur(1.6px)';
  if (kind === 'boot') {
    c.fillStyle = '#8a8a8a';
    c.beginPath(); c.ellipse(32, 42, 19, 34, 0, 0, 7); c.fill();
    c.beginPath(); c.ellipse(32, 98, 15, 21, 0, 0, 7); c.fill();
    c.fillStyle = '#595959';
    for (let i = 0; i < 9; i++) c.fillRect(16, 14 + i * 7, 32, 3);
    for (let i = 0; i < 4; i++) c.fillRect(20, 86 + i * 7, 24, 3);
  } else {
    c.fillStyle = '#9a9a9a';
    c.fillRect(6, 0, 52, 128);
    c.fillStyle = '#666';
    for (let i = 0; i < 8; i++) c.fillRect(8, i * 16 + 3, 48, 6);
  }
  return new CanvasTexture(canvas);
}

/** Prints pressed into the ground. The oldest are reused once the list is full. */
export class Tracks {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  private next = 0;
  constructor(private readonly ground: Ground, kind: 'boot' | 'wheel', private readonly size: [number, number], private readonly count: number) {
    const geometry = new BufferGeometry();
    const uv = new Float32Array(count * 8), index: number[] = [];
    for (let i = 0; i < count; i++) { uv.set([0, 1, 1, 1, 0, 0, 1, 0], i * 8); index.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3); }
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 12), 3).setUsage(DynamicDrawUsage));
    geometry.setAttribute('uv', new BufferAttribute(uv, 2));
    geometry.setIndex(index);
    this.mesh = new Mesh(geometry, new MeshBasicMaterial({ map: print(kind), blending: MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }
  stamp(x: number, z: number, heading: number): void {
    const [w, l] = this.size, c = Math.cos(heading), s = Math.sin(heading);
    const p = this.mesh.geometry.getAttribute('position') as BufferAttribute;
    [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([a, b], k) => {
      const dx = (a * w) / 2, dz = (b * l) / 2;
      const px = x + dx * c + dz * s, pz = z - dx * s + dz * c;
      p.setXYZ(this.next * 4 + k, px, this.ground.heightAt(px, pz) + 0.02, pz);
    });
    p.needsUpdate = true;
    this.next = (this.next + 1) % this.count;
  }
}
export const flat = (v: Vector3): number => Math.atan2(v.x, v.z);
