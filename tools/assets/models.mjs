// Turns NASA's public models (github.com/nasa/NASA-3D-Resources) into web-sized ones:
// repairs materials, splits moving parts, adds a skeleton to the suit, compresses.
//   node models.mjs <folder with the .glb files> <output folder> [name ...]
import { writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, meshopt, prune, reorder, simplify, textureCompress, unpartition, weld } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
});
const [source, output, ...only] = process.argv.slice(2);

const pack = (size, merge = true) => [
  ...(merge ? [dedup()] : []), prune({ keepLeaves: true }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size], quality: 86 }),
  unpartition(), reorder({ encoder: MeshoptEncoder }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
];

/** The exporter marked every cloth material as glass. */
function repair(doc, edit = () => {}) {
  // Input is Draco-compressed; output uses meshopt, which decodes faster.
  doc.getRoot().listExtensionsUsed().find((e) => e.extensionName === 'KHR_draco_mesh_compression')?.dispose();
  for (const m of doc.getRoot().listMaterials()) {
    m.setExtension('KHR_materials_transmission', null).setExtension('KHR_materials_ior', null).setExtension('KHR_materials_specular', null).setExtension('KHR_materials_volume', null);
    edit(m, m.getName());
  }
}

/** Bakes node transforms into vertices and returns plain arrays for one merged mesh. */
function readPrimitive(prim) {
  const get = (n) => prim.getAttribute(n);
  const p = get('POSITION'), n = get('NORMAL'), t = get('TEXCOORD_0');
  const out = { position: new Float32Array(p.getCount() * 3), normal: new Float32Array(p.getCount() * 3), uv: new Float32Array(p.getCount() * 2), index: Uint32Array.from(prim.getIndices().getArray()) };
  for (let i = 0; i < p.getCount(); i++) {
    out.position.set(p.getElement(i, []), i * 3);
    out.normal.set(n.getElement(i, []), i * 3);
    if (t) out.uv.set(t.getElement(i, []), i * 2);
  }
  return out;
}
function writePrimitive(doc, data, material) {
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const make = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const prim = doc.createPrimitive().setMaterial(material)
    .setAttribute('POSITION', make('VEC3', data.position)).setAttribute('NORMAL', make('VEC3', data.normal))
    .setAttribute('TEXCOORD_0', make('VEC2', data.uv)).setIndices(make('SCALAR', data.index));
  if (data.joints) prim.setAttribute('JOINTS_0', make('VEC4', data.joints)).setAttribute('WEIGHTS_0', make('VEC4', data.weights));
  return prim;
}

/** Splits a mesh into parts that share no vertices, comparing positions rather than indices. */
function islands({ position, index }) {
  const count = position.length / 3, parent = Uint32Array.from({ length: count }, (_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const seen = new Map();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(position[i * 3] * 5e3)},${Math.round(position[i * 3 + 1] * 5e3)},${Math.round(position[i * 3 + 2] * 5e3)}`;
    if (seen.has(key)) parent[find(i)] = find(seen.get(key)); else seen.set(key, i);
  }
  for (let i = 0; i < index.length; i += 3) { parent[find(index[i])] = find(index[i + 1]); parent[find(index[i + 2])] = find(index[i + 1]); }
  return Uint32Array.from({ length: count }, (_, i) => find(i));
}
function subset(data, keep) {
  const map = new Map(), index = [];
  for (let i = 0; i < data.index.length; i += 3) {
    if (!keep(data.index[i])) continue;
    for (let k = 0; k < 3; k++) {
      const v = data.index[i + k];
      if (!map.has(v)) map.set(v, map.size);
      index.push(map.get(v));
    }
  }
  const out = { position: new Float32Array(map.size * 3), normal: new Float32Array(map.size * 3), uv: new Float32Array(map.size * 2), index: Uint32Array.from(index) };
  for (const [from, to] of map) {
    out.position.set(data.position.subarray(from * 3, from * 3 + 3), to * 3);
    out.normal.set(data.normal.subarray(from * 3, from * 3 + 3), to * 3);
    out.uv.set(data.uv.subarray(from * 2, from * 2 + 2), to * 2);
  }
  return out;
}
/** Drops fittings smaller than `smallest`, then merges detail finer than `error` (model units). */
function thin(data, smallest, error) {
  // Snap first: the simplifier only joins vertices whose positions match exactly.
  for (let i = 0; i < data.position.length; i++) data.position[i] = Math.round(data.position[i] * 1e4) / 1e4;
  const group = islands(data), boxes = new Map();
  for (let i = 0; i < group.length; i++) {
    const b = boxes.get(group[i]) ?? [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], data.position[i * 3 + k]); b[k + 3] = Math.max(b[k + 3], data.position[i * 3 + k]); }
    boxes.set(group[i], b);
  }
  const keep = subset(data, (v) => { const b = boxes.get(group[v]); return Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) > smallest; });
  if (!keep.index.length) return null;
  const [index] = MeshoptSimplifier.simplify(keep.index, keep.position, 3, 0, error, ['ErrorAbsolute', 'Permissive', 'Prune']);
  return index.length ? subset({ ...keep, index }, () => true) : null;
}

const JOBS = {
  async station() {
    const doc = await io.read(`${source}/International Space Station (ISS).glb`);
    repair(doc);
    await doc.transform(dedup(), flatten(), join());
    const triangles = () => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, q) => n + q.getIndices().getCount() / 3, 0);
    const before = triangles();
    for (const node of doc.getRoot().listNodes().filter((n) => n.getMesh())) {
      const mesh = node.getMesh(), matrix = node.getWorldMatrix();
      for (const prim of mesh.listPrimitives()) {
        const lean = thin(toWorld(readPrimitive(prim), matrix), 0.02, 0.0009);
        mesh.removePrimitive(prim);
        if (lean) mesh.addPrimitive(writePrimitive(doc, lean, prim.getMaterial()));
      }
      doc.getRoot().listScenes()[0].addChild(node);
      node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    }
    console.log('station triangles', before, '->', triangles());
    await doc.transform(prune(), ...pack(512));
    return doc;
  },
  /** Body plus six wheel pairs named wheel0..5, each pivoting on its own axle. Faces +z, metres. */
  async rover() {
    const doc = await io.read(`${source}/Space Exploration Vehicle.glb`);
    repair(doc, (m) => m.setRoughnessFactor(0.55).setMetallicFactor(0));
    await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.5, error: 0.0006 }));
    const node = doc.getRoot().listNodes().find((n) => n.getMesh()), prim = node.getMesh().listPrimitives()[0];
    const data = toWorld(readPrimitive(prim), node.getWorldMatrix()), group = islands(data), boxes = new Map();
    for (let i = 0; i < group.length; i++) {
      const box = boxes.get(group[i]) ?? { lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] };
      for (let k = 0; k < 3; k++) { box.lo[k] = Math.min(box.lo[k], data.position[i * 3 + k]); box.hi[k] = Math.max(box.hi[k], data.position[i * 3 + k]); }
      boxes.set(group[i], box);
    }
    const axles = [-1.7, 1.7].flatMap((x) => [0.83, -0.87, -2.57].map((z) => [x, -1.86, z]));
    const owner = new Map([...boxes].map(([id, { lo, hi }]) => {
      const c = lo.map((x, k) => (x + hi[k]) / 2);
      const i = axles.findIndex((a) => Math.abs(c[0] - a[0]) < 0.36 && Math.hypot(c[1] - a[1], c[2] - a[2]) < 0.41 && lo[1] > a[1] - 0.42 && hi[1] < a[1] + 0.42 && Math.max(hi[1] - lo[1], hi[2] - lo[2]) < 0.82);
      return [id, i];
    }));
    const material = prim.getMaterial(), scene = doc.getRoot().listScenes()[0];
    node.dispose();
    const place = (name, part, at) => {
      for (let i = 0; i < part.position.length; i++) part.position[i] -= at[i % 3];
      scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(writePrimitive(doc, part, material))).setTranslation(at));
    };
    place('body', subset(data, (v) => owner.get(group[v]) < 0), [0, 0, 0]);
    axles.forEach((axle, i) => place(`wheel${i}`, subset(data, (v) => owner.get(group[v]) === i), axle));
    await doc.transform(...pack(4096, false));
    return doc;
  },

  /** Z-2 planetary suit. Faces +z, feet at y = 0. */
  async explorer() {
    const doc = await io.read(`${source}/Z2 Spacesuit.glb`);
    repair(doc, (m) => m.setRoughnessFactor(0.75));
    return rig(doc, {
      torso: [[0, 1.1, -0.06], [0, 1.62, -0.08], 0.3], hips: [[0, 0.92, 0], [0, 1.04, 0], 0.2],
      upperArm: [[0.27, 1.5, 0.03], [0.34, 1.35, 0.21], 0.11], foreArm: [[0.34, 1.35, 0.21], [0.29, 1.21, 0.46], 0.1], hand: [[0.29, 1.21, 0.46], [0.27, 1.08, 0.58], 0.08],
      thigh: [[0.14, 0.9, 0], [0.18, 0.48, 0.04], 0.13], shin: [[0.18, 0.48, 0.04], [0.2, 0.2, 0.02], 0.1], foot: [[0.2, 0.16, 0.0], [0.21, 0.05, 0.14], 0.09],
    }, 2048);
  },

  /** Orange launch-and-entry suit. */
  async crew() {
    const doc = await io.read(`${source}/Advanced Crew Escape Suit.glb`);
    repair(doc, (m, name) => {
      m.setRoughnessFactor(/helme/.test(name) ? 0.22 : 0.82).setMetallicFactor(0);
      const [r, g] = m.getBaseColorFactor();
      if (r > 0.6 && g > 0.15 && g < 0.35) m.setBaseColorFactor([0.8, 0.17, 0.025, 1]);
      else if (r > 0.85 && !/helme/.test(name)) m.setBaseColorFactor([0.62, 0.62, 0.6, 1]);
      if (/helme.*007/.test(name)) m.setBaseColorFactor([0.86, 0.86, 0.84, 1]);
      if (/helme.*008/.test(name)) m.setBaseColorFactor([0.01, 0.01, 0.012, 1]).setRoughnessFactor(0.06).setMetallicFactor(0.6);
    });
    return rig(doc, {
      torso: [[0, 1.05, 0], [0, 1.8, 0], 0.24], hips: [[0, 0.88, 0], [0, 1.0, 0], 0.19],
      upperArm: [[0.24, 1.46, 0], [0.35, 1.27, 0], 0.11], foreArm: [[0.35, 1.27, 0], [0.32, 1.12, 0], 0.09], hand: [[0.32, 1.12, 0], [0.31, 1.02, 0], 0.07],
      thigh: [[0.12, 0.88, 0], [0.15, 0.55, 0], 0.13], shin: [[0.15, 0.55, 0], [0.17, 0.2, 0], 0.11], foot: [[0.17, 0.18, 0], [0.18, 0.04, 0.12], 0.09],
    }, 1024, { x: 1.12, z: -4.67, turn: true });
  },
};

function toWorld(data, m) {
  const point = (v, i, w) => {
    const [x, y, z] = v.subarray(i, i + 3);
    for (let k = 0; k < 3; k++) v[i + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k] * w;
    if (!w) { const n = Math.hypot(v[i], v[i + 1], v[i + 2]) || 1; for (let k = 0; k < 3; k++) v[i + k] /= n; }
  };
  for (let i = 0; i < data.position.length; i += 3) { point(data.position, i, 1); point(data.normal, i, 0); }
  // A mirrored part has its triangles wound backwards; put them right or they light from the wrong side.
  const flip = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;
  if (flip) for (let i = 0; i < data.index.length; i += 3) [data.index[i + 1], data.index[i + 2]] = [data.index[i + 2], data.index[i + 1]];
  return data;
}

/** Builds a simple skeleton and binds each vertex to the bones it is nearest to. */
async function rig(doc, bones, textureSize, move) {
  const buffer = doc.getRoot().listBuffers()[0], scene = doc.getRoot().listScenes()[0];
  const parts = [];
  for (const node of doc.getRoot().listNodes().filter((n) => n.getMesh())) {
    for (const prim of node.getMesh().listPrimitives()) parts.push({ data: toWorld(readPrimitive(prim), node.getWorldMatrix()), material: prim.getMaterial() });
    node.dispose();
  }
  if (move) for (const { data } of parts) for (let i = 0; i < data.position.length; i += 3) {
    const s = move.turn ? -1 : 1;
    data.position[i] = (data.position[i] + move.x) * s; data.position[i + 2] = (data.position[i + 2] + move.z) * s;
    data.normal[i] *= s; data.normal[i + 2] *= s;
  }
  const list = [];
  const add = (name, [a, b, radius], parent) => list.push({ name, a: [...a], b: [...b], radius, parent });
  add('hips', bones.hips); add('torso', bones.torso, 'hips');
  for (const [side, s] of [['L', 1], ['R', -1]]) {
    const flip = ([a, b, r]) => [[a[0] * s, a[1], a[2]], [b[0] * s, b[1], b[2]], r];
    add(`upperArm${side}`, flip(bones.upperArm), 'torso'); add(`foreArm${side}`, flip(bones.foreArm), `upperArm${side}`); add(`hand${side}`, flip(bones.hand), `foreArm${side}`);
    add(`thigh${side}`, flip(bones.thigh), 'hips'); add(`shin${side}`, flip(bones.shin), `thigh${side}`); add(`foot${side}`, flip(bones.foot), `shin${side}`);
  }
  // Depth of each joint comes from the cloth around it.
  if (move) for (const bone of list.slice(2)) for (const end of [bone.a, bone.b]) {
    let sum = 0, n = 0;
    for (const { data } of parts) for (let i = 0; i < data.position.length; i += 3) if (Math.hypot(data.position[i] - end[0], data.position[i + 1] - end[1]) < 0.05) { sum += data.position[i + 2]; n++; }
    if (n && !bone.name.startsWith('foot')) end[2] = sum / n;
  }
  const joints = new Map();
  for (const bone of list) {
    const parent = list.find((b) => b.name === bone.parent);
    const node = doc.createNode(bone.name).setTranslation(bone.a.map((x, k) => x - (parent?.a[k] ?? 0)));
    joints.set(bone.name, node);
    (parent ? joints.get(parent.name) : scene).addChild(node);
  }
  const inverse = new Float32Array(list.length * 16);
  list.forEach((bone, i) => { inverse.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -bone.a[0], -bone.a[1], -bone.a[2], 1], i * 16); });
  const skin = doc.createSkin('skin').setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(inverse).setBuffer(buffer)).setSkeleton(joints.get('hips'));
  for (const bone of list) skin.addJoint(joints.get(bone.name));

  const mesh = doc.createMesh('suit');
  for (const { data, material } of parts) {
    const count = data.position.length / 3;
    data.joints = new Uint8Array(count * 4); data.weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const p = data.position.subarray(i * 3, i * 3 + 3);
      const near = list.map((bone, index) => {
        const ab = bone.b.map((x, k) => x - bone.a[k]), ap = bone.a.map((x, k) => p[k] - x);
        const t = Math.min(1, Math.max(0, (ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
        const d = Math.hypot(...ap.map((x, k) => x - ab[k] * t)) / bone.radius;
        // Hands hang beside the hips but belong to the arms.
        const reaching = p[1] > 0.86 && p[1] < 1.2 && (Math.abs(p[0]) > 0.25 || (move && Math.abs(p[0]) > 0.14 && p[2] > 0.13));
        const wrongSide = (reaching && !/Arm|hand/.test(bone.name)) || /[LR]$/.test(bone.name) && Math.sign(p[0]) !== Math.sign(bone.a[0]);
        return { index, w: wrongSide ? 0 : Math.exp(-6 * d * d) + 1e-12 };
      }).sort((x, y) => y.w - x.w).slice(0, 4);
      const total = near.reduce((sum, n) => sum + n.w, 0);
      near.forEach((n, k) => { data.joints[i * 4 + k] = n.index; data.weights[i * 4 + k] = n.w / total; });
    }
    mesh.addPrimitive(writePrimitive(doc, data, material));
  }
  scene.addChild(doc.createNode('suit').setMesh(mesh).setSkin(skin));
  await doc.transform(...pack(textureSize, false));
  return doc;
}

for (const [name, job] of Object.entries(JOBS)) {
  if (only.length && !only.includes(name)) continue;
  const bytes = await io.writeBinary(await job());
  writeFileSync(`${output}/${name}.glb`, bytes);
  console.log(name, `${(bytes.length / 1e6).toFixed(1)} MB`);
}
