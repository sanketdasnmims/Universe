import { BufferAttribute, BufferGeometry, Color, DoubleSide, GLSL3, Group, InstancedMesh, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seeded } from '../../core/math';
import { EARTH_RADIUS_KM } from '../../core/units';
import { NOISE_GLSL, noiseTexture } from '../shaders';
import { surface } from '../assets';
import { createAccessArm } from './accessArm';
import { ModelBuilder, plating } from './ModelBuilder';

export interface LaunchSite {
  root: Group;
  /** `up`-aligned sun direction and how visible the ground still is, 0..1. */
  update(sunLocal: Vector3, visible: number, flame: number, time: number): void;
  arm: Group;
}

/** Local axes: +y up, +x east (sea), +z south. The rocket stands at the origin. */
export function createLaunchSite(): LaunchSite {
  const plates = plating(9, 1);
  const smooth = plating(10, 0.25);
  const cast = surface('gravel', 'color').clone();
  cast.repeat.set(7, 7);
  const concrete = new MeshStandardMaterial({ map: cast, bumpMap: plates.bumpMap, bumpScale: 0.35, color: 0xd8d2c6, roughness: 0.94 });
  const steel = new MeshStandardMaterial({ color: 0x5b6068, metalness: 0.75, roughness: 0.5 });
  const red = new MeshStandardMaterial({ color: 0x8e2f22, metalness: 0.3, roughness: 0.6 });
  const tank = new MeshStandardMaterial({ ...smooth, color: 0xe4e4e0, metalness: 0.15, roughness: 0.45, bumpScale: 0.3 });
  const lamp = new MeshStandardMaterial({ color: 0x000000, emissive: 0xffe2b0, emissiveIntensity: 9 });

  const b = new ModelBuilder(12);
  b.box([170, 5, 130], concrete, [10, -4.5, 0]);
  b.box([420, 1, 300], concrete, [30, -7, 0]);
  // Launch table on legs above a flame trench.
  for (const [x, z] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) b.tube(1.3, 1.1, 8, concrete, [x, -2, z], [0, 0, 0], 16);
  b.ring(8, 1.3, steel, [0, 1.6, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.box([1, 2.4, 1.6], steel, [Math.cos(a) * 5.4, 2.4, Math.sin(a) * 5.4], [0, -a, 0]);
  }
  // Tower.
  b.truss([-17, -2, 0], [-17, 128, 0], 9, 20, 0.34, steel);
  for (let i = 0; i < 13; i++) b.box([9.6, 0.3, 9.6], steel, [-17, 8 + i * 9.6, 0]);
  b.box([10, 5, 10], red, [-17, 130, 0]);
  b.truss([-17, 132, 0], [-17, 158, 0], 1.6, 9, 0.12, red);
  b.box([3.6, 126, 3.6], tank, [-22.5, 62, 0]);
  for (const y of [38, 66]) b.truss([-13, y, 0], [-5, y, 0], 2.2, 4, 0.14, steel);
  // Lightning masts, floodlights, tank farm, water tower.
  for (const [x, z] of [[-60, -62], [62, -62], [0, 78]]) {
    b.truss([x, -4, z], [x, 118, z], 3.4, 16, 0.16, steel);
    b.beam([x, 118, z], [x, 146, z], 0.35, tank);
    b.box([3, 1.4, 3], lamp, [x, 62, z]);
  }
  for (let i = 0; i < 5; i++) {
    b.ball(8.5, tank, [-105, 5, -70 + i * 26]);
    for (let k = 0; k < 6; k++) b.beam([-105 + Math.cos(k) * 7, -6, -70 + i * 26 + Math.sin(k) * 7], [-105 + Math.cos(k) * 7, 3, -70 + i * 26 + Math.sin(k) * 7], 0.3, steel);
  }
  for (let i = 0; i < 6; i++) b.tube(4, 4, 26, tank, [-128 - (i % 2) * 11, 7, -50 + i * 18], [0, 0, 0], 32);
  b.ball(8, tank, [110, 46, 70]).tube(2.2, 1.4, 44, tank, [110, 18, 70]);
  // Trucks, fences, light poles and a service road.
  for (const [x, z, a] of [[-58, 34, 0.3], [-66, 40, 0.25], [52, -48, 1.8], [-150, 66, 0.05]]) {
    b.box([7, 2.4, 2.4], tank, [x, -3.4, z], [0, a, 0]).box([2.2, 2, 2.3], red, [x + Math.cos(a) * 4.7, -3.7, z - Math.sin(a) * 4.7], [0, a, 0]);
    for (const k of [-2.4, 0, 2.4, 4.8]) for (const s of [-1, 1]) b.tube(0.5, 0.5, 0.35, steel, [x + Math.cos(a) * k + Math.sin(a) * s * 1.15, -5.6, z - Math.sin(a) * k + Math.cos(a) * s * 1.15], [Math.PI / 2, 0, a], 16);
  }
  for (let i = 0; i < 26; i++) { b.beam([-170, -6.5, -140 + i * 11], [-170, -4, -140 + i * 11], 0.05, steel, 6); b.beam([-170 + i * 14, -6.5, 150], [-170 + i * 14, -4, 150], 0.05, steel, 6); }
  for (const y of [-4.6, -5.6]) { b.beam([-170, y, -140], [-170, y, 150], 0.02, steel, 4); b.beam([-170, y, 150], [194, y, 150], 0.02, steel, 4); }
  for (let i = 0; i < 9; i++) { b.beam([-200 - i * 42, -7, 74 + 120 * Math.sin((-200 - i * 42) / 900)], [-200 - i * 42, 3, 74 + 120 * Math.sin((-200 - i * 42) / 900)], 0.09, steel, 8); b.box([1.1, 0.12, 0.3], lamp, [-200 - i * 42, 3, 73.4 + 120 * Math.sin((-200 - i * 42) / 900)]); }
  b.box([60, 34, 40], tank, [-330, 10, 160]).box([26, 9, 16], concrete, [-250, -2, 120]);
  const structure = b.build();

  const arm = createAccessArm();

  const ground = createGround();
  const birds = createBirds();
  const root = new Group();
  root.add(structure, arm, ground, shrubs(), birds.root);
  return {
    root, arm,
    update(sun, visible, flame, time) {
      const u = ground.material.uniforms;
      (u.uSun.value as Vector3).copy(sun);
      u.uVisible.value = visible;
      u.uFlame.value = flame;
      u.uTime.value = time;
      ground.visible = visible > 0.002;
      birds.update(time);
      birds.root.visible = visible > 0.95;
      structure.visible = arm.visible = visible > 0.4;
    },
  };
}

/** Curved coastal terrain out to the horizon; hands over to the planet shader as the rocket climbs. */
function createGround(): Mesh<BufferGeometry, ShaderMaterial> {
  const rings = 90, sides = 120, reach = 90_000;
  const position = new Float32Array((rings + 1) * (sides + 1) * 3);
  const index: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const r = reach * (i / rings) ** 3;
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2, k = (i * (sides + 1) + j) * 3;
      position[k] = Math.cos(a) * r;
      position[k + 1] = -7.2 - (r * r) / (2 * EARTH_RADIUS_KM * 1000);
      position[k + 2] = Math.sin(a) * r;
      if (i < rings && j < sides) {
        const p = i * (sides + 1) + j, q = p + sides + 1;
        index.push(p, p + 1, q, q, p + 1, q + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setIndex(index);
  const mesh = new Mesh(geometry, new ShaderMaterial({
    glslVersion: GLSL3, transparent: true, side: 2,
    uniforms: { uNoise: { value: noiseTexture() }, uSun: { value: new Vector3(0, 1, 0) }, uVisible: { value: 1 }, uFlame: { value: 0 }, uTime: { value: 0 }, uReach: { value: reach }, uGrit: { value: surface('gravel', 'color') } },
    vertexShader: /* glsl */ `
      precision highp float; out vec3 vGround; out vec3 vEye;
      void main() {
        vGround = position;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vEye = transpose(mat3(modelMatrix)) * (world.xyz - cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: NOISE_GLSL + /* glsl */ `
      uniform sampler2D uGrit; uniform vec3 uSun; uniform float uVisible, uFlame, uTime, uReach;
      in vec3 vGround; in vec3 vEye; out vec4 outColor;
      void main() {
        float dist = length(vEye);
        vec3 view = vEye / dist;
        float px = dist * 0.0012 / max(-view.y, 0.03);
        vec2 p = vGround.xz;
        vec3 q = vec3(p, 0.0) / 1000.0;
        vec3 w = noise4(q * 0.7).xyz - 0.5;
        float coast = 900.0 + w.x * 900.0 + w.y * 500.0 - p.x - abs(p.y) * 0.05;
        float lagoon = fbmLod(q + 5.0 + w * 0.6, 0.45, px / 1000.0, 7) - 0.56 + 0.12 * smoothstep(1500.0, 200.0, length(p));
        float water = max(smoothstep(25.0, -25.0, coast), smoothstep(-0.004, 0.012, lagoon + 0.0) * step(400.0, length(p)));
        float beach = smoothstep(170.0, 60.0, coast) * (1.0 - water);
        float n = fbmLod(q + w * 0.1, 3.0, px / 1000.0, 9);
        float scrub = fbmLod(q, 28.0, px / 1000.0, 7);
        vec3 land = mix(vec3(0.19, 0.17, 0.10), vec3(0.055, 0.085, 0.032), smoothstep(0.38, 0.62, n));
        land *= 0.45 + 1.1 * scrub;
        vec3 grit = mix(texture(uGrit, p / 2.3).rgb, texture(uGrit, p / 17.0).rgb, 0.4 + 0.5 * smoothstep(20.0, 160.0, dist));
        land *= mix(vec3(1.0), grit * 2.0, smoothstep(900.0, 200.0, dist));
        land = mix(land, vec3(0.44, 0.38, 0.29), beach * 0.9);
        float road = smoothstep(9.0, 6.0, abs(p.y - 60.0 - 120.0 * sin(p.x / 900.0))) * step(p.x, 0.0);
        land = mix(land, vec3(0.16, 0.155, 0.15), road * (1.0 - water));
        float day = max(uSun.y, 0.0);
        vec3 sun = vec3(1.0, 0.72, 0.46) * 3.0 * smoothstep(-0.02, 0.2, uSun.y);
        vec3 skyLight = vec3(0.34, 0.46, 0.66) * (0.35 + day);
        vec3 slope = noise4(q * 34.0).xyz - 0.5;
        float light = max(dot(normalize(vec3(slope.x * 0.5, 1.0, slope.y * 0.5)), uSun), 0.0);
        vec3 color = land * (sun * light + skyLight);
        vec3 wave = normalize(vec3((noise4(vec3(p / 14.0, uTime * 0.35)).xy - 0.5) * 0.2 + (noise4(vec3(p / 90.0, uTime * 0.1)).xy - 0.5) * 0.12, 1.0)).xzy;
        float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(-view, wave), 0.0), 5.0);
        vec3 refl = reflect(view, wave);
        vec3 sea = vec3(0.012, 0.045, 0.06) + vec3(0.42, 0.5, 0.6) * fresnel * (0.4 + day);
        sea += sun * pow(max(dot(refl, uSun), 0.0), 90.0) * 2.4;
        color = mix(color, sea, water);
        color += vec3(1.0, 0.5, 0.2) * uFlame * (land + 0.05) * 900.0 / (dot(p, p) * 0.02 + 900.0) * 3.0;
        // Air between here and there.
        float haze = 1.0 - exp(-dist / 26000.0);
        float toward = pow(max(dot(view, uSun), 0.0), 6.0);
        color = mix(color, vec3(0.36, 0.45, 0.58) * (0.55 + 1.2 * day) + vec3(0.9, 0.48, 0.2) * toward, haze);
        float alpha = smoothstep(uReach, uReach * 0.45, length(p)) * uVisible;
        outColor = vec4(color, alpha);
      }`,
  }));
  mesh.renderOrder = -10;
  return mesh;
}

/** Low coastal scrub, thinning out towards the pad. */
function shrubs(): InstancedMesh {
  const random = seeded(17);
  const leaves = Array.from({ length: 26 }, () => {
    const a = random() * 6.283, tilt = 0.3 + random() * 0.9, r = 0.25 + random() * 0.35;
    return new PlaneGeometry(0.34, 0.8).rotateX(tilt - Math.PI / 2 + 0.9).translate(0, 0.3 + random() * 0.45, r).rotateY(a);
  });
  const mesh = new InstancedMesh(mergeGeometries(leaves), new MeshStandardMaterial({ color: 0x4d5a2c, roughness: 0.9, side: DoubleSide }), 5200);
  const item = new Object3D(), tone = new Color();
  for (let i = 0; i < mesh.count; i++) {
    const a = random() * 6.283, r = 190 + 760 * random() ** 1.6;
    item.position.set(Math.cos(a) * r, -7.35 - (r * r) / (2 * EARTH_RADIUS_KM * 1000), Math.sin(a) * r);
    item.scale.setScalar(0.7 + random() * 2.2);
    item.rotation.y = random() * 6.283;
    item.updateMatrix();
    mesh.setMatrixAt(i, item.matrix);
    mesh.setColorAt(i, tone.setHSL(0.18 + random() * 0.1, 0.35, 0.35 + random() * 0.35));
  }
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** A loose flock crossing in front of the sunrise. */
function createBirds(): { root: InstancedMesh; update(time: number): void } {
  const wing = new BufferGeometry();
  wing.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0.12, 0, 0, -0.18, 0.75, 0.2, -0.1, 0, 0, 0.12, -0.75, 0.2, -0.1, 0, 0, -0.18]), 3));
  wing.computeVertexNormals();
  const root = new InstancedMesh(wing, new MeshStandardMaterial({ color: 0x1b1c20, roughness: 1, side: DoubleSide }), 38);
  root.frustumCulled = false;
  const random = seeded(5), birds = Array.from({ length: root.count }, () => [random(), random(), random(), random()]);
  const item = new Object3D();
  return {
    root,
    update(time) {
      birds.forEach(([a, b, c, d], i) => {
        const along = ((time * (7 + b) + a * 90) % 700) - 350;
        item.position.set(120 + c * 90 + Math.sin(time * 0.2 + a * 6) * 12, 46 + b * 34 + Math.sin(time * 0.5 + d * 6) * 3, along);
        item.rotation.set(0, 0.25 * Math.sin(time * 0.3 + d * 6), 0);
        item.scale.set(1.1, 1 + Math.sin(time * (7 + d * 3) + a * 20) * 2.2, 1.1);
        item.updateMatrix();
        root.setMatrixAt(i, item.matrix);
      });
      root.instanceMatrix.needsUpdate = true;
    },
  };
}
