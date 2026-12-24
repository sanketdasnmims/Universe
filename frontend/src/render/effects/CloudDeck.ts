import { CustomBlending, GLSL3, Matrix3, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, Vector2, Vector3 } from 'three';
import type { Triple } from '../../core/catalog';
import { NOISE_GLSL, noiseTexture } from '../shaders';

/** The cloud tops of a gas giant, marched through as real volume around the camera. One unit is about two kilometres. */
export class CloudDeck {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  constructor(colors: Triple[], haze: Triple, steps: number) {
    const [a, b, c] = colors.map((t) => new Vector3(...t));
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      glslVersion: GLSL3, transparent: true, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      defines: { STEPS: steps },
      uniforms: {
        uNoise: { value: noiseTexture() }, uA: { value: a }, uB: { value: b }, uC: { value: c }, uHaze: { value: new Vector3(...haze) }, uSun: { value: new Vector3(0, 1, 0) },
        uToLand: { value: new Matrix3() }, uAt: { value: new Vector3() }, uTan: { value: new Vector2(1, 1) }, uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        precision highp float; uniform mat3 uToLand; out vec3 vRay;
        void main() {
          vec3 v = vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0);
          vRay = uToLand * (transpose(mat3(viewMatrix)) * v);
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: NOISE_GLSL + /* glsl */ `
        uniform vec3 uA, uB, uC, uHaze, uSun, uAt; uniform float uTime; in vec3 vRay; out vec4 outColor;
        float topAt(vec2 p) {
          vec2 w = noise4(vec3(p * 0.05, 3.0)).xy - 0.5;
          float big = noise(vec3(p * 0.045 + w * 1.4, 7.0)), mid = noise(vec3(p * 0.16 + w * 2.0, 11.0));
          return -2.6 + 4.6 * pow(big, 1.7) + 1.5 * mid * big;
        }
        float cloud(vec3 p, float t) {
          float top = topAt(p.xz);
          float d = top - p.y;
          if (d < -1.0) return 0.0;
          vec3 q = p * vec3(0.8, 1.0, 0.8) + vec3(uTime * 0.02, 0.0, 0.0);
          vec3 w = noise4(q * 0.7).xyz - 0.5;
          float n = noise(q * 1.3 + w) * 0.55 + noise(q * 3.1 + w * 2.0) * 0.28 + (t < 14.0 ? noise(q * 7.3 + w * 3.0) * 0.17 : 0.085);
          return clamp((d + (n - 0.55) * 2.6) * 1.1, 0.0, 1.0);
        }
        void main() {
          vec3 d = normalize(vRay);
          float mu = max(dot(d, uSun), 0.0);
          vec3 sun = vec3(1.0, 0.93, 0.84) * 2.1;
          vec3 haze = uHaze * (0.32 + 0.5 * max(uSun.y, 0.0) + 1.3 * pow(mu, 6.0)) + sun * pow(mu, 90.0) * 0.25;
          vec3 color = vec3(0.0);
          float through = 1.0, t = 0.12 * hash12(gl_FragCoord.xy + fract(uTime) * 61.0) + 0.05, reach = 0.0;
          for (int i = 0; i < STEPS; i++) {
            vec3 p = uAt + d * t;
            if (p.y > 3.4 && d.y > 0.0) break;
            float dt = max(0.1, t * 0.055);
            float c = cloud(p, t);
            if (c > 0.01) {
              // Light fades with the depth of cloud between here and the Sun.
              float shade = cloud(p + uSun * 0.55, t) * 0.6 + cloud(p + uSun * 1.6, 99.0) * 0.4;
              float lit = exp(-shade * 2.6) * (0.75 + 0.5 * pow(mu, 3.0)) + 0.12;
              float band = noise(vec3(p.x * 0.012, p.z * 0.05, 21.0)) * 0.6 + noise(vec3(p.xz * 0.11, 23.0)) * 0.4;
              vec3 tone = mix(uB, uA, smoothstep(0.3, 0.55, band));
              tone = mix(tone, uC, smoothstep(0.52, 0.72, band + p.y * 0.05));
              vec3 ink = tone * (sun * lit + uHaze * 0.35 * smoothstep(-4.0, 2.0, p.y));
              ink = mix(ink, haze, 1.0 - exp(-t * 0.022));
              float a = 1.0 - exp(-c * dt * 2.4);
              color += through * a * ink;
              through *= 1.0 - a;
              if (through < 0.015) break;
            }
            t += dt;
            if (t > 95.0) break;
          }
          // Thin air above, thick towards the horizon; stars and moons still show overhead.
          float air = exp(-max(d.y, 0.0) * 6.5) * 0.95 + 0.05;
          color += through * haze * air;
          outColor = vec4(color, 1.0 - through * (1.0 - air));
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
  }
  update(at: Vector3, sun: Vector3, toLand: Matrix3, time: number): void {
    const u = this.mesh.material.uniforms;
    (u.uAt.value as Vector3).copy(at);
    (u.uSun.value as Vector3).copy(sun);
    (u.uToLand.value as Matrix3).copy(toLand);
    u.uTime.value = time;
  }
}
