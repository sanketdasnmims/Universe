import { Vector2 } from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/** The last step from light to picture: lens, exposure, filmic tone curve, grade, grain. */
export class FilmPass extends ShaderPass {
  constructor() {
    super({
      name: 'Film',
      uniforms: {
        tDiffuse: { value: null }, uExposure: { value: 1 }, uTime: { value: 0 }, uSize: { value: new Vector2(1, 1) },
        uWarp: { value: 0 }, uFlash: { value: 0 }, uFadeOut: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform float uExposure, uTime, uWarp, uFlash, uFadeOut; uniform vec2 uSize;
        varying vec2 vUv;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        // ACES fit by Stephen Hill.
        vec3 aces(vec3 c) {
          c = mat3(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
          c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.432951) + 0.238081);
          return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
        }
        void main() {
          vec2 p = vUv - 0.5;
          float r2 = dot(p, p);
          vec2 shift = p * (r2 * 0.005 + uWarp * r2 * 0.035);
          vec3 c = vec3(texture2D(tDiffuse, vUv - shift).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + shift).b);
          c = max(c, 0.0) * uExposure;
          c *= 1.0 - smoothstep(0.12, 0.62, r2) * 0.62;
          c += vec3(0.8, 0.9, 1.0) * uFlash;
          c = aces(pow(c, vec3(1.1)) * 1.3);
          // Cool shadows, warm highlights, slightly restrained colour.
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, 1.06);
          c += (vec3(-0.002, 0.0005, 0.004) * (1.0 - l) + vec3(0.012, 0.003, -0.012) * l) * smoothstep(0.0, 0.1, l);
          c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
          float g = hash(floor(vUv * uSize) + fract(uTime * 7.13) * 419.0) + hash(floor(vUv * uSize) + fract(uTime * 3.7) * 173.0) - 1.0;
          c += g * mix(0.016, 0.03, 4.0 * l * (1.0 - l));
          gl_FragColor = vec4(c * (1.0 - uFadeOut), 1.0);
        }`,
    });
  }
}
