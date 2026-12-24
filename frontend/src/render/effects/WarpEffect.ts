import { AdditiveBlending, GLSL3, Mesh, PlaneGeometry, type Scene, ShaderMaterial, Vector3 } from 'three';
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
uniform vec3 uAxis; uniform float uTime, uAmount;
in vec3 vView; out vec4 outColor;
void main() {
  vec3 d = normalize(vView);
  float mu = dot(d, uAxis);
  vec3 side = d - uAxis * mu;
  float s = length(side);
  vec3 ref = normalize(cross(uAxis, abs(uAxis.z) < 0.9 ? vec3(0, 0, 1) : vec3(1, 0, 0)));
  float phi = atan(dot(side, cross(uAxis, ref)), dot(side, ref));
  // Depth along an imaginary tunnel wall; both halves of the sky rush past.
  float z = mu / max(s, 0.02);
  vec3 color = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    float fk = float(k), lanes = 90.0 + 70.0 * fk;
    float lane = floor((phi / 6.28318 + 0.5) * lanes);
    vec4 r = cell(ivec3(int(lane), k * 13, 5));
    float across = fract((phi / 6.28318 + 0.5) * lanes) - 0.5;
    float depth = z * (0.16 + 0.1 * fk) * (0.6 + r.x) - uTime * -(1.6 + 2.6 * r.y) + r.z * 40.0;
    float f = fract(depth);
    float streak = smoothstep(0.0, 0.04, f) * exp(-f * mix(9.0, 2.5, uAmount)) * step(0.52, r.w);
    float width = 0.1 + 0.2 * r.x;
    streak *= exp(-across * across / (width * width)) * smoothstep(0.03, 0.3, s) * smoothstep(9.0, 1.5, abs(z));
    color += mix(vec3(0.5, 0.68, 1.0), vec3(1.0, 0.86, 0.72), r.x) * streak * 1.1;
  }
  vec3 p = vec3(cos(phi) * 1.6, sin(phi) * 1.6, z * 0.35 + uTime * 1.3);
  float veil = pow(fbm(p * 1.7 + noise4(p).xyz, 5), 3.0) * smoothstep(0.08, 0.65, s);
  color += vec3(0.16, 0.3, 0.75) * veil * 1.5;
  float glow = exp(-s * 13.0) * step(0.0, mu);
  color += vec3(0.75, 0.86, 1.0) * glow * 1.1;
  outColor = vec4(color * uAmount * 0.6, 0.0);
}`;

/** Star lines and a plasma veil streaming around the ship while the warp field is up. */
export class WarpEffect {
  private readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  constructor(scene: Scene) {
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader: NOISE_GLSL + FRAGMENT,
      uniforms: { uNoise: { value: noiseTexture() }, uAxis: { value: new Vector3(0, 0, -1) }, uTime: { value: 0 }, uAmount: { value: 0 } },
      transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending, premultipliedAlpha: true,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1e6;
    this.mesh.layers.set(FOREGROUND_LAYER);
    scene.add(this.mesh);
  }
  update(axis: Vector3, amount: number, time: number): void {
    const u = this.mesh.material.uniforms;
    this.mesh.visible = amount > 0.002;
    (u.uAxis.value as Vector3).copy(axis);
    u.uAmount.value = amount;
    u.uTime.value = time;
  }
}
