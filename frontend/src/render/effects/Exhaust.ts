import {
  AdditiveBlending, CustomBlending, DynamicDrawUsage, GLSL3, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor,
  OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, Vector3,
} from 'three';
import { NOISE_GLSL, noiseTexture } from '../shaders';

/** Rocket flame: a quad that spins about the rocket's axis to face the camera. Points along -y from the origin. */
export class Plume {
  readonly root = new Group();
  private readonly material: ShaderMaterial;
  constructor(radius: number, length: number) {
    this.material = new ShaderMaterial({
      glslVersion: GLSL3, transparent: true, depthWrite: false, blending: AdditiveBlending, premultipliedAlpha: true, side: 2,
      uniforms: { uNoise: { value: noiseTexture() }, uPower: { value: 0 }, uVacuum: { value: 0 }, uTime: { value: 0 }, uSize: { value: new Vector3(radius, length, 0) } },
      vertexShader: /* glsl */ `
        precision highp float; uniform vec3 uSize; uniform float uVacuum; out vec2 vP;
        void main() {
          vec3 axis = normalize(mat3(modelMatrix) * vec3(0.0, -1.0, 0.0));
          vec3 base = modelMatrix[3].xyz;
          vec3 side = normalize(cross(axis, cameraPosition - base));
          float len = uSize.y * mix(1.0, 1.3, uVacuum), wide = uSize.x * mix(4.5, 11.0, uVacuum);
          vP = vec2(position.x * 2.0 * wide / uSize.x, 0.5 - position.y);
          vec3 p = base + axis * (vP.y * len - uSize.x * 0.3) + side * position.x * 2.0 * wide;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: NOISE_GLSL + /* glsl */ `
        uniform float uPower, uVacuum, uTime; uniform vec3 uSize; in vec2 vP; out vec4 outColor;
        void main() {
          float y = clamp(vP.y, 0.0, 1.0), x = abs(vP.x);
          vec3 q = vec3(vP.x * 0.9, y * uSize.y / uSize.x * 0.55 - uTime * 16.0, uTime * 1.3);
          float n = fbm(q, 5) - 0.5;
          float w = mix(0.95 + 1.3 * y - 0.9 * y * y, 1.0 + 9.0 * sqrt(y), uVacuum);
          float edge = x / (w * (1.0 + n * (0.35 + 1.8 * y) * (1.0 - 0.7 * uVacuum)));
          float body = smoothstep(1.0, 0.25, edge) * pow(1.0 - y, mix(1.3, 2.6, uVacuum)) * smoothstep(0.0, 0.008, y);
          float core = exp(-edge * edge * 5.0) * exp(-y * mix(3.0, 13.0, uVacuum));
          float shock = pow(0.5 + 0.5 * cos(y * uSize.y / uSize.x * 2.6), 6.0) * exp(-y * 6.0) * exp(-edge * edge * 9.0) * (1.0 - uVacuum);
          vec3 hot = mix(vec3(1.0, 0.36, 0.08), vec3(0.32, 0.46, 1.0), uVacuum * 0.85);
          vec3 c = hot * body * mix(1.5, 0.12, uVacuum) + vec3(1.0, 0.74, 0.44) * core * mix(2.6, 1.6, uVacuum) + vec3(1.0, 0.85, 0.7) * shock * 1.8;
          outColor = vec4(c * uPower, 0.0);
        }`,
    });
    const mesh = new Mesh(new PlaneGeometry(1, 1, 1, 24), this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 20;
    this.root.add(mesh);
  }
  update(power: number, vacuum: number, time: number): void {
    this.root.visible = power > 0.003;
    this.material.uniforms.uPower.value = power * (0.93 + 0.07 * Math.sin(time * 47) * Math.sin(time * 31));
    this.material.uniforms.uVacuum.value = vacuum;
    this.material.uniforms.uTime.value = time;
  }
}

/** Billowing exhaust clouds. Particles live in the space of whatever `root` is attached to. */
export class Smoke {
  readonly root: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly place: InstancedBufferAttribute; // xyz, birth time
  private readonly motion: InstancedBufferAttribute; // velocity, lifetime
  private readonly shape: InstancedBufferAttribute; // start size, growth, heat, seed
  private next = 0;
  /** `tint` colours the cloud: rocket steam by default, or a world's own dust. */
  constructor(private readonly count = 900, tint = new Vector3(0.86, 0.82, 0.78), floor = -7) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new PlaneGeometry(2, 2).getAttribute('position'));
    geometry.setIndex(new PlaneGeometry(2, 2).index);
    const make = (name: string) => {
      const a = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
      a.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    };
    this.place = make('aPlace');
    this.motion = make('aMotion');
    this.shape = make('aShape');
    for (let i = 0; i < count; i++) this.place.setW(i, -1e6);
    this.root = new Mesh(geometry, new ShaderMaterial({
      glslVersion: GLSL3, transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      uniforms: { uNoise: { value: noiseTexture() }, uTime: { value: 0 }, uSun: { value: new Vector3(0, 1, 0) }, uFire: { value: new Vector3() }, uFlame: { value: 0 }, uTint: { value: tint }, uFloor: { value: floor }, uLight: { value: new Vector3(1, 1, 1) } },
      vertexShader: /* glsl */ `
        precision highp float; uniform float uFloor;
        in vec4 aPlace, aMotion, aShape; uniform float uTime; uniform vec3 uFire;
        out vec2 vP; out vec4 vLook; out float vFire, vNear;
        void main() {
          float age = uTime - aPlace.w, k = age / aMotion.w;
          vP = position.xy; vLook = vec4(k, aShape.zw, age);
          if (k < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float drag = (1.0 - exp(-age * 0.55)) / 0.55;
          vec3 p = aPlace.xyz + aMotion.xyz * drag;
          float size = aShape.x + aShape.y * sqrt(age);
          p.y = max(p.y, size * 0.35 + uFloor);
          vFire = 1.0 / (1.0 + pow(distance(p, uFire) / 55.0, 2.0));
          vec4 view = modelViewMatrix * vec4(p, 1.0);
          vNear = smoothstep(size * 0.25, size * 1.6 + 6.0, -view.z);
          view.xy += position.xy * size;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: NOISE_GLSL + /* glsl */ `
        uniform vec3 uSun, uTint, uLight; uniform float uFlame; in vec2 vP; in vec4 vLook; in float vFire, vNear; out vec4 outColor;
        void main() {
          float r = length(vP);
          if (r > 1.0) discard;
          vec3 q = vec3(vP * 1.7, vLook.z * 50.0 + vLook.w * 0.12);
          vec3 w = noise4(q).xyz - 0.5;
          float n = fbm(q * 1.5 + w * 1.2, 5);
          float a = smoothstep(1.0, 0.25, r + (n - 0.5) * 1.5) * pow(1.0 - vLook.x, 1.2) * smoothstep(0.0, 0.03, vLook.x) * smoothstep(1.0, 0.7, r) * 0.6 * vNear;
          vec3 normal = normalize(vec3(vP + w.xy * 1.2, sqrt(max(1.0 - r * r, 0.05))));
          vec3 sun = normalize(mat3(viewMatrix) * uSun);
          float light = clamp(dot(normal, sun) * 0.55 + 0.45, 0.0, 1.0);
          vec3 c = uTint * uLight * (vec3(1.15, 0.86, 0.62) * light * light * (0.55 + 0.7 * n) + vec3(0.2, 0.26, 0.36));
          c += vec3(1.0, 0.42, 0.12) * vFire * vFire * uFlame * 1.1 * n;
          c += vec3(1.0, 0.4, 0.1) * vLook.y * exp(-vLook.w * 3.0) * 1.2;
          outColor = vec4(c * a, a);
        }`,
    }));
    this.root.frustumCulled = false;
    this.root.renderOrder = 10;
  }
  emit(at: Vector3, velocity: Vector3, life: number, size: number, growth: number, heat: number, time: number): void {
    const i = this.next;
    this.next = (i + 1) % this.count;
    this.place.setXYZW(i, at.x, at.y, at.z, time);
    this.motion.setXYZW(i, velocity.x, velocity.y, velocity.z, life);
    this.shape.setXYZW(i, size, growth, heat, Math.random());
    this.place.needsUpdate = this.motion.needsUpdate = this.shape.needsUpdate = true;
  }
  /** `sun` in world axes, `fire` in local space. */
  update(sun: Vector3, fire: Vector3, flame: number, time: number, light?: Vector3): void {
    if (light) (this.root.material.uniforms.uLight.value as Vector3).copy(light);
    const u = this.root.material.uniforms;
    u.uTime.value = time;
    (u.uSun.value as Vector3).copy(sun);
    (u.uFire.value as Vector3).copy(fire);
    u.uFlame.value = flame;
  }
}
