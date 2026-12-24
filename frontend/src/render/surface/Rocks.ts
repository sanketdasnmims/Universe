import { Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cellByte, plane } from '../../core/noise';
import { seeded } from '../../core/math';
import type { Ground } from '../../sim/Ground';
import { surface } from '../assets';

interface Scatter { cell: number; reach: number; min: number; max: number; chance: number; detail: number }
const SCATTER: Scatter[] = [
  { cell: 1.5, reach: 20, min: 0.03, max: 0.17, chance: 0.62, detail: 3 },
  { cell: 6, reach: 84, min: 0.14, max: 0.95, chance: 0.5, detail: 6 },
  { cell: 38, reach: 560, min: 0.7, max: 4.2, chance: 0.42, detail: 9 },
  { cell: 260, reach: 3200, min: 4, max: 22, chance: 0.3, detail: 9 },
];
const SHAPES = 4;

/** Boulders and pebbles, strewn by position so they are always where you left them. */
export class Rocks {
  readonly root = new Group();
  private readonly sets: { scatter: Scatter; meshes: InstancedMesh[]; at: string }[];
  /** Big rocks near the viewer, for bumping into: x, z, radius. */
  readonly obstacles: [number, number, number][] = [];

  constructor(private readonly ground: Ground) {
    const material = stone(ground);
    this.sets = SCATTER.map((scatter) => {
      const cells = Math.ceil(scatter.reach / scatter.cell) * 2 + 1;
      const meshes = Array.from({ length: SHAPES }, (_, i) => {
        const mesh = new InstancedMesh(boulder(i * 7 + 1, scatter.detail), material, Math.ceil((cells * cells * scatter.chance) / SHAPES * 1.5) + 20);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.count = 0;
        this.root.add(mesh);
        return mesh;
      });
      return { scatter, meshes, at: '' };
    });
  }

  update(x: number, z: number): void {
    const matrix = new Matrix4(), turn = new Quaternion(), place = new Vector3(), size = new Vector3(), axis = new Vector3();
    let changed = false;
    this.sets.forEach(({ scatter, meshes, at }, layer) => {
      const cx = Math.round(x / scatter.cell), cz = Math.round(z / scatter.cell);
      const stride = Math.max(1, Math.round(scatter.reach / scatter.cell / 8));
      const key = `${Math.round(cx / stride)},${Math.round(cz / stride)}`;
      if (key === at) return;
      this.sets[layer].at = key;
      changed = true;
      for (const m of meshes) m.count = 0;
      const n = Math.ceil(scatter.reach / scatter.cell), seed = this.ground.seed + 40 + layer * 3;
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
        const gx = cx + i, gz = cz + j;
        const r = [0, 1, 2, 3].map((k) => cellByte(gx, gz, seed, k)), q = [0, 1, 2, 3].map((k) => cellByte(gx, gz, seed + 1, k));
        const px = (gx + r[1] - 0.5) * scatter.cell, pz = (gz + r[2] - 0.5) * scatter.cell;
        // Rocks gather in fields rather than spreading evenly.
        const field = plane(px / 70, pz / 70, seed + 2);
        if (r[0] > scatter.chance * (0.25 + 1.4 * field) || Math.hypot(px - x, pz - z) > scatter.reach || Math.hypot(px, pz) < 24 + scatter.max * 4 - (layer < 2 ? 12 : 0)) continue;
        const s = scatter.min + (scatter.max - scatter.min) * r[3] ** 3.5;
        const y = layer < 2 ? this.ground.heightAt(px, pz) : this.drawnHeight(px, pz, Math.max(Math.abs(px - x), Math.abs(pz - z)));
        if (this.ground.record.lakes && y < -9) continue;
        const mesh = meshes[Math.floor(q[0] * 3.999)];
        if (mesh.count >= mesh.instanceMatrix.count) continue;
        axis.set(q[1] - 0.5, 2, q[2] - 0.5).normalize();
        turn.setFromAxisAngle(axis, q[3] * 6.283);
        size.set(s * (0.75 + q[1] * 0.6), s * (0.5 + q[2] * 0.55), s * (0.75 + q[3] * 0.6));
        place.set(px, y + s * (0.1 - 0.35 * q[0]), pz);
        mesh.setMatrixAt(mesh.count++, matrix.compose(place, turn, size));
      }
      for (const m of meshes) m.instanceMatrix.needsUpdate = true;
    });
    if (!changed) return;
    this.obstacles.length = 0;
    for (const { meshes } of this.sets.slice(1)) for (const m of meshes) for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, matrix);
      matrix.decompose(place, turn, size);
      if (size.x > 0.5) this.obstacles.push([place.x, place.z, Math.max(size.x, size.z) * 0.9]);
    }
  }

  /** Height of the coarse triangles drawn at a distance, so far boulders sit on the land instead of above it. */
  private drawnHeight(x: number, z: number, away: number): number {
    const exact = this.ground.heightAt(x, z);
    const cell = 0.18 * 2 ** Math.max(0, Math.ceil(Math.log2(away / (0.18 * 24))));
    if (cell < 1.5) return exact;
    const x0 = Math.floor(x / cell) * cell, z0 = Math.floor(z / cell) * cell, u = (x - x0) / cell, v = (z - z0) / cell;
    const h = (i: number, j: number) => this.ground.heightAt(x0 + i * cell, z0 + j * cell);
    return Math.min(exact, (h(0, 0) * (1 - u) + h(1, 0) * u) * (1 - v) + (h(0, 1) * (1 - u) + h(1, 1) * u) * v);
  }

  /** Pushes a point out of any boulder it has walked into. */
  push(p: Vector3, radius: number): void {
    for (const [x, z, r] of this.obstacles) {
      const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz), gap = r + radius;
      if (d < gap && d > 1e-3) { p.x = x + (dx / d) * gap; p.z = z + (dz / d) * gap; }
    }
  }
}

function boulder(seed: number, detail: number): IcosahedronGeometry {
  const random = seeded(seed * 977);
  const geometry = mergeVertices(new IcosahedronGeometry(1, detail).deleteAttribute('uv').deleteAttribute('normal')) as IcosahedronGeometry;
  // Broken faces: slice the ball with a handful of random planes, then roughen.
  const cuts = Array.from({ length: 11 }, () => ({ n: new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(), d: 0.52 + random() * 0.36 }));
  const p = geometry.getAttribute('position'), v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 1;
    for (const { n, d } of cuts) { const c = v.dot(n); if (c > 0) r = Math.min(r, d / c); }
    const bump = (f: number, layer: number) => plane(v.x * f + v.z * f * 0.7 + 9, v.y * f - v.z * f * 0.6 + 5, layer) - 0.5;
    r *= 1 + bump(2.3, seed) * 0.24 + bump(6.1, seed + 1) * 0.09 + bump(15, seed + 2) * 0.035;
    p.setXYZ(i, v.x * r, v.y * r, v.z * r);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Rock photographed on three sides, tinted to match the ground it lies on. */
function stone(ground: Ground): MeshStandardMaterial {
  const { low, high, terrain } = ground.record;
  const name = terrain === 'ice' ? 'ice' : terrain === 'strata' ? 'strata' : 'rock';
  const material = new MeshStandardMaterial({ roughness: terrain === 'ice' ? 0.35 : 0.92 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uStone: { value: surface(name, 'color') }, uStoneRelief: { value: surface(name, 'relief') },
      uStoneTint: { value: new Vector3((low[0] * 0.55 + high[0] * 0.45), (low[1] * 0.55 + high[1] * 0.45), (low[2] * 0.55 + high[2] * 0.45)) }, uDustTint: { value: new Vector3(...high) },
    });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStone, vStoneNormal, vStoneUp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 stoneSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vStone = position * stoneSize + instanceMatrix[3].xyz * 0.37; vStoneNormal = normalize(normal / stoneSize);
        vStoneUp = normalize(mat3(instanceMatrix) * (normal / (stoneSize * stoneSize)));`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uStone, uStoneRelief; uniform vec3 uStoneTint, uDustTint; varying vec3 vStone, vStoneNormal, vStoneUp; vec3 stoneTilt;')
      .replace('#include <map_fragment>', `
        vec3 facing = pow(abs(vStoneNormal), vec3(5.0)); facing /= facing.x + facing.y + facing.z;
        vec3 q = vStone * 0.62;
        vec3 sc = texture2D(uStone, q.zy).rgb * facing.x + texture2D(uStone, q.xz).rgb * facing.y + texture2D(uStone, q.xy).rgb * facing.z;
        vec3 sr = texture2D(uStoneRelief, q.zy).rgb * facing.x + texture2D(uStoneRelief, q.xz).rgb * facing.y + texture2D(uStoneRelief, q.xy).rgb * facing.z;
        stoneTilt = vec3(sr.xy * 2.0 - 1.0, 0.0);
        float settled = smoothstep(0.55, 0.95, vStoneUp.y + (sc.g - 0.5) * 0.5);
        diffuseColor.rgb = mix(uStoneTint * sc * 2.0, uDustTint * (0.7 + 0.5 * sc.g), settled * 0.55);`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4(stoneTilt.x, stoneTilt.y * 0.5, stoneTilt.y, 0.0)).xyz * 0.75);');
  };
  return material;
}
