import { DepthTexture, FloatType, GLSL3, HalfFloatType, LinearFilter, NearestFilter, type PerspectiveCamera, RedFormat, ShaderMaterial, UnsignedByteType, Vector2, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

const VERTEX = 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const DEPTH = /* glsl */ `
precision highp float;
uniform highp sampler2D uDepth; uniform vec2 uRange, uTan; uniform float uTime;
in vec2 vUv;
float metres(vec2 uv) { float z = texture(uDepth, uv).r; return uRange.x * uRange.y / (uRange.y - z * (uRange.y - uRange.x)); }
vec3 place(vec2 uv, float d) { return vec3((uv * 2.0 - 1.0) * uTan * d, -d); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`;

/** Soft contact shadow where surfaces meet, measured from the depth buffer at half size. */
const OCCLUSION = DEPTH + /* glsl */ `
out vec4 outColor;
void main() {
  float d = metres(vUv);
  if (d > 600.0) { outColor = vec4(1.0); return; }
  vec3 p = place(vUv, d);
  vec3 n = normalize(cross(dFdx(p), dFdy(p)));
  vec2 texel = 1.0 / vec2(textureSize(uDepth, 0));
  // Pick the flatter neighbour on each axis, so edges keep clean normals.
  vec3 r = place(vUv + vec2(texel.x, 0.0), metres(vUv + vec2(texel.x, 0.0))) - p, l = p - place(vUv - vec2(texel.x, 0.0), metres(vUv - vec2(texel.x, 0.0)));
  vec3 u = place(vUv + vec2(0.0, texel.y), metres(vUv + vec2(0.0, texel.y))) - p, b = p - place(vUv - vec2(0.0, texel.y), metres(vUv - vec2(0.0, texel.y)));
  n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
  float reach = clamp(d * 0.09, 0.12, 5.0);
  float spin = hash(gl_FragCoord.xy) * 6.2832, shade = 0.0;
  for (int i = 0; i < 14; i++) {
    float f = (float(i) + 0.5) / 14.0, a = spin + float(i) * 2.39996;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * sqrt(f) * f * reach / (uTan * d) * 0.5;
    vec3 v = place(uv, metres(uv)) - p;
    float len = length(v);
    shade += max(dot(n, v) / (len + 1e-4) - 0.06, 0.0) * smoothstep(reach * 1.6, 0.0, len);
  }
  outColor = vec4(pow(clamp(1.0 - shade / 14.0 * 2.6, 0.0, 1.0), 1.4));
}`;

const LENS = DEPTH + /* glsl */ `
uniform sampler2D uColor, uShade; uniform vec2 uSize; uniform float uFocus, uAperture, uShadeOn;
out vec4 outColor;
float shadeAt(vec2 uv, float d) {
  if (uShadeOn < 0.5 || d > 600.0) return 1.0;
  float sum = 0.0, total = 0.0;
  for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) {
    vec2 q = uv + (vec2(x, y) - 0.5) * 2.0 / uSize;
    float w = exp(-abs(metres(q) - d) / (0.02 * d + 0.02));
    sum += texture(uShade, q).r * w; total += w;
  }
  return total > 1e-3 ? sum / total : 1.0;
}
// Radius of the blur disc in pixels, as a real lens would give.
float blurOf(float d) { return min(uAperture * uSize.y * abs(d - uFocus) / max(d, 0.05) / max(uFocus, 0.2), uSize.y * 0.022); }
void main() {
  float d = metres(vUv);
  vec4 c = texture(uColor, vUv);
  float lum = dot(c.rgb, vec3(0.33));
  c.rgb *= mix(shadeAt(vUv, d), 1.0, smoothstep(0.9, 2.5, lum));
  if (uAperture > 0.0) {
    float own = blurOf(d), spin = hash(gl_FragCoord.xy) * 6.2832;
    vec3 sum = c.rgb; float total = 1.0;
    float widest = uSize.y * 0.022;
    for (int i = 1; i < 44; i++) {
      float f = sqrt(float(i) / 44.0), a = spin + float(i) * 2.39996;
      vec2 q = vUv + vec2(cos(a), sin(a)) * f * widest / uSize;
      float dq = metres(q), size = blurOf(dq);
      if (dq > d) size = min(size, own * 1.2); // sharp things do not smear over what is behind them
      float w = smoothstep(f * widest - 1.0, f * widest + 1.0, size) / max(size * size, 1.0);
      vec3 s = min(texture(uColor, q).rgb, vec3(24.0));
      sum += s * w * widest; total += w * widest;
    }
    c.rgb = mix(c.rgb, sum / total, smoothstep(0.4, 1.6, max(own, 0.5)));
  }
  outColor = c;
}`;

/** Draws the scene into its own buffer with depth, then applies contact shadows and focus blur. */
export class LensPass extends Pass {
  readonly target: WebGLRenderTarget;
  private readonly shade = new WebGLRenderTarget(1, 1, { type: UnsignedByteType, format: RedFormat, depthBuffer: false });
  private readonly quad = new FullScreenQuad();
  private readonly shared = {
    uDepth: { value: null as unknown }, uRange: { value: new Vector2() }, uTan: { value: new Vector2() }, uTime: { value: 0 },
  };
  private readonly occlusion = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader: OCCLUSION, uniforms: { ...this.shared }, depthTest: false, depthWrite: false });
  private readonly lens = new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader: LENS, depthTest: false, depthWrite: false,
    uniforms: { ...this.shared, uColor: { value: null }, uShade: { value: null }, uSize: { value: new Vector2(1, 1) }, uFocus: { value: 5 }, uAperture: { value: 0 }, uShadeOn: { value: 1 } },
  });
  /** Focus distance in metres and lens opening; an opening of 0 keeps everything sharp. */
  focus = 5;
  aperture = 0;
  contactShadows = true;

  constructor(private readonly draw: (target: WebGLRenderTarget) => void, private readonly camera: PerspectiveCamera, samples: number) {
    super();
    const depth = new DepthTexture(1, 1, FloatType);
    depth.minFilter = depth.magFilter = NearestFilter;
    this.target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples, depthTexture: depth, minFilter: LinearFilter, magFilter: LinearFilter });
    this.shared.uDepth.value = depth;
  }

  override setSize(width: number, height: number): void {
    this.target.setSize(width, height);
    this.shade.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
    this.lens.uniforms.uSize.value.set(width, height);
  }

  override render(renderer: WebGLRenderer, write: WebGLRenderTarget): void {
    this.draw(this.target);
    const { camera, shared } = this;
    shared.uRange.value.set(camera.near, camera.far);
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    shared.uTan.value.set(tan * camera.aspect, tan);
    if (this.contactShadows) {
      this.quad.material = this.occlusion;
      renderer.setRenderTarget(this.shade);
      this.quad.render(renderer);
    }
    const u = this.lens.uniforms;
    u.uColor.value = this.target.texture;
    u.uShade.value = this.shade.texture;
    u.uShadeOn.value = this.contactShadows ? 1 : 0;
    u.uFocus.value = this.focus;
    u.uAperture.value = this.aperture;
    this.quad.material = this.lens;
    renderer.setRenderTarget(write);
    this.quad.render(renderer);
  }
}
