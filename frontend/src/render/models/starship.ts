import { AdditiveBlending, BoxGeometry, Color, DoubleSide, Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, ShaderMaterial, Vector2 } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { clamp, seeded } from '../../core/math';
import { ModelBuilder, plating, windows } from './ModelBuilder';

export interface Starship {
  root: Group;
  /** Drive glow 0..1, warp field 0..1. */
  update(thrust: number, warp: number, time: number): void;
}
export const STARSHIP_LENGTH = 210;

/** "Meridian": an original deep-space ship. Nose along -z, 210 m long, inside two field rings. */
export function createStarship(): Starship {
  const skin = plating(31, 1.15);
  const hull = new MeshStandardMaterial({ ...skin, color: 0xb9bcc2, metalness: 0.45, roughness: 0.6, bumpScale: 2.2 });
  const pale = new MeshStandardMaterial({ ...plating(32, 0.9), color: 0xe3e1db, metalness: 0.15, roughness: 0.62, bumpScale: 1.6 });
  const dark = new MeshStandardMaterial({ ...skin, color: 0x33363d, metalness: 0.6, roughness: 0.55, bumpScale: 2 });
  const metal = new MeshStandardMaterial({ color: 0x81858d, metalness: 0.95, roughness: 0.3 });
  const lit = new MeshStandardMaterial({ color: 0x090a0c, metalness: 0.5, roughness: 0.25, emissive: 0xffd6a0, emissiveMap: windows(12, 0.55), emissiveIntensity: 2.6 });
  const accent = new MeshStandardMaterial({ color: 0xb5452c, metalness: 0.25, roughness: 0.55 });
  const coil = new MeshStandardMaterial({ color: 0x05070a, emissive: new Color(0.35, 0.62, 1), emissiveIntensity: 1 });
  const engine = new MeshStandardMaterial({ color: 0x030303, emissive: new Color(0.55, 0.78, 1), emissiveIntensity: 1 });
  const beacon = new MeshStandardMaterial({ color: 0x000000, emissive: 0xff2a1a, emissiveIntensity: 6 });

  const b = new ModelBuilder(26);
  const turn: [number, number, number] = [-Math.PI / 2, 0, 0]; // y-built shapes to point along -z

  // Command section: a flattened wedge of decks.
  const profile = [[0.01, 0], [1.6, 1.2], [4.2, 6], [6.6, 14], [8.2, 24], [8.6, 34], [7.4, 41], [5.2, 45]].map(([r, z]) => new Vector2(r, z));
  b.add(new LatheGeometry(profile, 56), pale, [0, 0, -100], [Math.PI / 2, 0, 0], [1.25, 1, 0.62]);
  b.add(new LatheGeometry([[7.0, 0], [7.9, 6], [8.3, 12]].map(([r, z]) => new Vector2(r * 1.012, z)), 56), lit, [0, 0, -85], [Math.PI / 2, 0, 0], [1.25, 1, 0.62]);
  b.box([9, 2.6, 16], hull, [0, 5.9, -68]).box([6, 1.8, 9], pale, [0, 7.7, -67]).box([6.1, 0.6, 7], lit, [0, 7.9, -67]);
  b.box([10, 2, 20], dark, [0, -5.6, -68]);
  b.box([22.5, 0.5, 10], accent, [0, 0, -66]);
  // Bridge canopy and the observation deck's tall windows.
  const glass = new MeshStandardMaterial({ color: 0x06090d, metalness: 0.75, roughness: 0.06, emissive: 0xffd6a0, emissiveIntensity: 0.05 });
  for (let i = -2; i <= 2; i++) b.box([1.75, 0.12, 5.2], glass, [i * 1.95, 2.35 - Math.abs(i) * 0.24, -92.6], [0.36, 0, -i * 0.1]);
  for (const x of [-1, 1]) for (let i = 0; i < 4; i++) b.box([0.14, 3.1, 2.4], glass, [x * (10.2 + i * 0.12), 0.6, -79.4 + i * 2.9], [0, x * 0.03, x * 0.12]);

  // Spine with cargo and tank modules.
  b.truss([0, 0, -58], [0, 0, 62], 6.4, 22, 0.42, metal);
  b.tube(2.1, 2.1, 118, dark, [0, 0, 2], turn, 24);
  // Hangar and field-generator modules, the two rooms big enough to see from outside.
  b.add(new RoundedBoxGeometry(18.6, 9.4, 21.6, 6, 1.6), pale, [0, 1.9, -30.5]);
  b.box([18.9, 1.1, 20], accent, [0, -1.9, -30.5]).box([12, 0.6, 16], dark, [0, -2.95, -30.5]);
  for (const x of [-1, 1]) for (let i = 0; i < 5; i++) b.box([0.3, 2.7, 2.5], lit, [x * 9.35, 3, -37.6 + i * 3.4]);
  b.tube(7.6, 7.6, 19, hull, [0, 1.6, 4], turn, 48);
  for (let i = 0; i < 6; i++) b.ring(7.75, 0.42, dark, [0, 1.6, -4 + i * 3.2]);
  for (const x of [-1, 1]) for (let i = 0; i < 4; i++) b.box([0.4, 2.2, 1.7], lit, [x * 7.55, 2.2, -2.2 + i * 3.6]);
  for (const z of [-13.5, 22, 31]) {
    const i = Math.round(z);
    for (const [x, y] of [[-6.6, 0], [6.6, 0], [0, 6.4], [0, -6.4]]) b.tube(2.9, 2.9, 7.6, i % 2 ? pale : hull, [x, y, z], turn, 28);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    b.ball(4.6, pale, [Math.cos(a) * 7.4, Math.sin(a) * 7.4, 40.5], [1, 1, 1.5]);
  }
  // Radiator fins.
  for (const x of [-1, 1]) for (let i = 0; i < 3; i++) b.box([20, 0.3, 7], dark, [x * 15, 0, 48 + i * 8.2], [0, 0, x * 0.32]);

  // Reactor and engine block.
  b.tube(5, 11, 14, hull, [0, 0, 68], [Math.PI / 2, 0, 0], 48);
  b.tube(11, 9.4, 18, dark, [0, 0, 84], [Math.PI / 2, 0, 0], 48);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    b.box([1.1, 1.6, 16], hull, [Math.cos(a) * 11, Math.sin(a) * 11, 83], [0, 0, a]);
  }
  const bells: [number, number][] = [[0, 5.6], [-4.9, -2.8], [4.9, -2.8]];
  for (const [x, y] of bells) {
    b.tube(4.4, 2.8, 9, metal, [x, y, 97], [-Math.PI / 2, 0, 0], 36);
    b.tube(3.9, 3.9, 0.2, engine, [x, y, 100.2], [Math.PI / 2, 0, 0], 36);
  }

  // Warp rings: a deep band with a glowing inner channel, held by four pylons.
  for (const [z, radius] of [[-24, 40], [26, 46]] as const) {
    const band = [[radius - 2.6, -6], [radius + 0.9, -5], [radius + 2.4, -2], [radius + 2.4, 2], [radius + 0.9, 5], [radius - 2.6, 6], [radius - 1.6, 2.4], [radius - 1.6, -2.4], [radius - 2.6, -6]];
    b.add(new LatheGeometry(band.map(([r, y]) => new Vector2(r, y)), 160), hull, [0, 0, z], turn);
    b.add(new LatheGeometry([[radius - 1.75, -2.2], [radius - 1.75, 2.2]].map(([r, y]) => new Vector2(r, y)), 160), coil, [0, 0, z], turn);
    coil.side = DoubleSide;
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      b.box([2, 5.6, i % 7 === 0 ? 13 : 8.5], i % 7 === 0 ? accent : dark, [Math.cos(a) * (radius + 1.9), Math.sin(a) * (radius + 1.9), z], [0, 0, a]);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
      b.box([radius - 5, 1.5, 5], pale, [c * (radius / 2 + 1), s * (radius / 2 + 1), z + 1], [0, 0, a]);
      b.box([radius - 8, 1.9, 1.2], dark, [c * (radius / 2 + 1), s * (radius / 2 + 1), z + 1], [0, 0, a]);
      b.ball(0.7, beacon, [c * (radius + 4.8), s * (radius + 4.8), z]);
    }
  }
  const root = new Group();
  root.add(b.build(), greebles(hull));

  const flames = bells.map(([x, y]) => {
    const flame = driveFlame();
    flame.position.set(x, y, 100);
    root.add(flame);
    return flame;
  });

  return {
    root,
    update(thrust, warp, time) {
      const pulse = 0.85 + 0.15 * Math.sin(time * 5);
      coil.emissiveIntensity = 0.7 + 1.3 * pulse * clamp(thrust) + warp * 9;
      engine.emissiveIntensity = 0.6 + thrust * 7 + warp * 5;
      beacon.emissiveIntensity = time % 1.6 < 0.12 ? 12 : 0.4;
      for (const f of flames) {
        const u = (f.children[0] as Mesh<PlaneGeometry, ShaderMaterial>).material.uniforms;
        u.uPower.value = clamp(thrust * 0.9 + warp);
        u.uTime.value = time;
        f.visible = thrust + warp > 0.01;
      }
    },
  };
}

/** Hundreds of small boxes that give the hull its sense of scale. */
function greebles(material: MeshStandardMaterial): InstancedMesh {
  const random = seeded(77), count = 620;
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, count);
  const item = new Object3D(), matrix = new Matrix4();
  for (let i = 0; i < count; i++) {
    const a = random() * Math.PI * 2;
    if (i < 260) { // spine
      item.position.set(Math.cos(a) * 3.2, Math.sin(a) * 3.2, -56 + random() * 118);
      item.scale.set(0.4 + random() * 1.6, 0.4 + random() * 1.6, 0.6 + random() * 4);
    } else if (i < 400) { // engine block
      item.position.set(Math.cos(a) * 10.4, Math.sin(a) * 10.4, 76 + random() * 16);
      item.scale.set(0.5 + random() * 1.4, 0.5 + random() * 1.4, 0.6 + random() * 2.6);
    } else { // rings
      const front = random() < 0.5, r = (front ? 40 : 46) + 2.6;
      item.position.set(Math.cos(a) * r, Math.sin(a) * r, (front ? -24 : 26) + (random() - 0.5) * 7);
      item.scale.set(0.4 + random() * 1.1, 0.5 + random() * 3, 0.4 + random() * 1.8);
    }
    item.rotation.set(0, 0, a);
    item.updateMatrix();
    mesh.setMatrixAt(i, matrix.copy(item.matrix));
  }
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function driveFlame(): Group {
  const group = new Group();
  const material = new ShaderMaterial({
    uniforms: { uPower: { value: 0 }, uTime: { value: 0 } },
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uPower, uTime; varying vec2 vUv;
      void main() {
        float y = clamp(1.0 - vUv.y, 0.0, 1.0), x = abs(vUv.x - 0.5) * 2.0;
        float w = mix(0.5, 0.1, y);
        float core = exp(-pow(x / w, 2.0) * 2.5) * pow(1.0 - y, 2.4);
        core *= 0.9 + 0.1 * sin(y * 60.0 - uTime * 50.0);
        gl_FragColor = vec4((vec3(0.3, 0.58, 1.0) + vec3(0.7, 0.4, 0.1) * exp(-x * 9.0) * (1.0 - y)) * core * uPower * 1.5, 1.0);
      }`,
  });
  for (let i = 0; i < 3; i++) {
    const plane = new Mesh(new PlaneGeometry(9, 62), material);
    plane.rotation.set(-Math.PI / 2, 0, 0);
    plane.position.z = 31;
    const holder = new Group();
    holder.add(plane);
    holder.rotation.z = (i / 3) * Math.PI;
    group.add(i === 0 ? plane : holder);
  }
  return group;
}
