import { GLSL3, Mesh, NoBlending, PlaneGeometry, type Scene, ShaderMaterial } from 'three';
import { NOISE_GLSL, noiseTexture } from '../shaders';

/** An invented place for the far side of a horizon: endless threads of light, folding as you fall. */
export class Beyond {
  private readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  constructor(scene: Scene) {
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      glslVersion: GLSL3, transparent: true, depthTest: false, depthWrite: false, blending: NoBlending,
      uniforms: { uNoise: { value: noiseTexture() }, uTime: { value: 0 }, uAspect: { value: 1.7 } },
      vertexShader: 'out vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: NOISE_GLSL + /* glsl */ `
        uniform float uTime, uAspect; in vec2 vP; out vec4 outColor;
        mat2 spin(float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)); }
        void main() {
          vec3 d = normalize(vec3(vP.x * uAspect, vP.y, 1.25));
          d.xy = spin(uTime * 0.07) * d.xy;
          vec3 color = vec3(0.0);
          float t = 0.008 * hash12(gl_FragCoord.xy + fract(uTime) * 61.0);
          for (int i = 0; i < 130; i++) {
            vec3 p = d * t;
            p.z += uTime * 1.35;
            // The whole lattice bends into a slow helix.
            p.xy = spin(p.z * 0.11 + 0.5 * sin(p.z * 0.07)) * p.xy;
            p.xy += 0.5;
            vec3 q = abs(fract(p) - 0.5), id = floor(p);
            float a = length(q.xy), b = length(q.yz), c = length(q.zx);
            float h = noise(id * 0.37 + 3.0);
            float run = pow(0.5 + 0.5 * sin(p.z * 5.0 + uTime * 7.0 + h * 40.0), 6.0);
            float core = min(a, min(b, c));
            // Threads thicken with distance so they never fall between pixels.
            float w = 0.0005 + 0.000015 * t * t, dt = clamp(core * 0.42, 0.016, 0.2);
            vec3 k = vec3(w) / (vec3(a * a, b * b, c * c) + w);
            k *= k;
            float light = (k.x * (0.25 + 1.9 * run) + 0.4 * k.y + 0.4 * k.z) * dt;
            vec3 tone = mix(vec3(1.0, 0.66, 0.36), vec3(0.45, 0.68, 1.0), smoothstep(0.35, 0.65, noise(id * 0.21)));
            color += tone * light * exp(-t * 0.42) * 4.0;
            t += clamp(core * 0.42, 0.016, 0.2);
          }
          // Deepen the dark between threads.
          color = color * color / (color + 0.5) * 2.4;
          float far = exp(-dot(vP, vP) * 5.0);
          color += vec3(1.0, 0.86, 0.68) * far * 0.1;
          outColor = vec4(color, 1.0);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2e6;
    this.mesh.layers.set(1);
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  update(shown: boolean, time: number, aspect: number): void {
    this.mesh.visible = shown;
    this.mesh.material.uniforms.uTime.value = time;
    this.mesh.material.uniforms.uAspect.value = aspect;
  }
}
