import { CustomBlending, GLSL3, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, type Scene, ShaderMaterial, type Texture, Vector3 } from 'three';
import { FOREGROUND_LAYER } from '../bodies/BodyLayer';
import { NOISE_GLSL, noiseTexture } from '../shaders';

const VERTEX = /* glsl */ `
precision highp float;
out vec3 vView;
void main() {
  vView = transpose(mat3(viewMatrix)) * vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform samplerCube uSky; uniform vec3 uAxis; uniform float uTime, uAmount, uDepth;
in vec3 vView; out vec4 outColor;

// One wall of the bubble: threads of light combed along the direction of travel.
vec3 wall(float phi, float z, float layer) {
  float speed = 5.0 + layer * 2.6;
  vec3 ring = vec3(cos(phi), sin(phi), 0.0) * (2.6 + layer * 1.3);
  vec3 warp = noise4(vec3(ring.xy * 0.6, z * 0.05 - uTime * 0.35 + layer * 9.0)).xyz - 0.5;
  vec3 q = vec3(ring.xy * (2.4 + layer * 0.6) + warp.xy * 1.5, z * 0.085 - uTime * speed * 0.1 + layer * 17.0);
  float thread = 1.0 - abs(noise(q) * 2.0 - 1.0);
  float fine = 1.0 - abs(noise(q * vec3(4.3, 4.3, 1.7) + 5.0) * 2.0 - 1.0);
  float gate = smoothstep(0.42, 0.75, noise(vec3(ring.xy * 0.7, z * 0.03 - uTime * speed * 0.05 + layer * 5.0)));
  float light = pow(thread, 30.0) * 1.5 * (0.25 + gate) + pow(fine, 40.0) * 0.9 * gate;
  float veil = pow(noise(q * vec3(0.5, 0.5, 0.8) + warp), 3.0) * 0.16;
  vec3 cold = vec3(0.22, 0.46, 1.0), hot = vec3(0.95, 0.97, 1.0), ember = vec3(1.0, 0.56, 0.28);
  vec3 tone = mix(cold, hot, smoothstep(0.2, 1.1, light));
  tone = mix(tone, ember, smoothstep(0.62, 0.8, noise(vec3(ring.xy, 3.0 + layer))) * 0.6);
  return tone * light * (0.3 + gate) + cold * veil * gate;
}

void main() {
  vec3 d = normalize(vView);
  float mu = dot(d, uAxis);
  vec3 side = d - uAxis * mu;
  float s = max(length(side), 1e-4);
  side /= s;
  vec3 ref = normalize(cross(uAxis, abs(uAxis.z) < 0.9 ? vec3(0, 0, 1) : vec3(1, 0, 0)));
  float phi = atan(dot(side, cross(uAxis, ref)), dot(side, ref));
  float angle = atan(s, mu);
  float jitter = hash12(gl_FragCoord.xy + fract(uTime) * 61.0);

  // The real sky, smeared outwards along the direction of travel and crowded ahead.
  vec3 sky = vec3(0.0);
  float smear = 0.05 + 0.75 * uDepth;
  for (int i = 0; i < 16; i++) {
    float f = (float(i) + jitter) / 16.0;
    float seen = angle * mix(1.0, 1.9, uDepth) * (1.0 - smear * f);
    vec3 c = textureLod(uSky, uAxis * cos(seen) + side * sin(seen), 1.0 + 2.0 * uDepth).rgb;
    sky += c * c / (c + 0.35) * (1.0 - f);
  }
  sky *= vec3(0.75, 0.9, 1.25) * mix(0.8, 0.45, uDepth);

  vec3 light = vec3(0.0);
  for (int k = 0; k < 5; k++) {
    float layer = float(k), radius = 1.0 + layer * 0.75;
    float z = radius * mu / s;
    light += wall(phi + layer * 1.7 + z * 0.004, z, layer) * exp(-abs(z) * 0.055) * smoothstep(0.0, 0.14, s) / (1.0 + layer * 0.55);
  }
  // Everything converges on a small, very bright point far ahead.
  float ahead = exp(-angle * 26.0) * 2.4 + exp(-angle * 7.0) * 0.32;
  float pulse = 0.85 + 0.3 * noise(vec3(uTime * 2.3, 1.0, 2.0));
  vec3 color = sky + (light * 0.62 + vec3(0.62, 0.8, 1.0) * ahead * 0.75) * uDepth * pulse;
  outColor = vec4(color * uAmount, uAmount);
}`;

/** The inside of the warp bubble. `amount` fades it over the real view; `depth` is how hard the field is running. */
export class WarpEffect {
  private readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  constructor(scene: Scene) {
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader: NOISE_GLSL + FRAGMENT,
      uniforms: {
        uNoise: { value: noiseTexture() }, uSky: { value: null }, uAxis: { value: new Vector3(0, 0, -1) },
        uTime: { value: 0 }, uAmount: { value: 0 }, uDepth: { value: 0 },
      },
      transparent: true, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1e6;
    this.mesh.layers.set(FOREGROUND_LAYER);
    scene.add(this.mesh);
  }
  setSky(sky: Texture): void { this.mesh.material.uniforms.uSky.value = sky; }
  update(axis: Vector3, amount: number, depth: number, time: number): void {
    const u = this.mesh.material.uniforms;
    this.mesh.visible = amount > 0.002;
    (u.uAxis.value as Vector3).copy(axis);
    u.uAmount.value = amount;
    u.uDepth.value = depth;
    u.uTime.value = time;
  }
}
