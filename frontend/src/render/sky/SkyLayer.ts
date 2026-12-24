import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CubeCamera, GLSL3, HalfFloatType, LinearFilter, LinearMipmapLinearFilter,
  Matrix3, Mesh, NoBlending, Points, Scene, ShaderMaterial, Vector3, WebGLCubeRenderTarget, type WebGLRenderer,
} from 'three';
import { seeded } from '../../core/math';
import { KM_PER_LY } from '../../core/units';
import type { Place } from '../../sim/World';
import { orderFor } from '../bodies/BodyLayer';
import { SHADERS, noiseTexture } from '../shaders';

const DOME_VERTEX = /* glsl */ `
precision highp float;
out vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); }`;

/** Special relativity for the eye: stars crowd forward and shift blue as the ship nears light speed. */
const RELATIVITY = /* glsl */ `
uniform vec3 uBeta;
vec3 aberrate(vec3 d, out float doppler) {
  float b = length(uBeta);
  doppler = 1.0;
  if (b < 1e-4) return d;
  vec3 axis = uBeta / b;
  float mu = dot(d, axis), gamma = 1.0 / sqrt(1.0 - b * b);
  doppler = gamma * (1.0 + b * mu);
  return normalize(axis * (mu + b) + (d - axis * mu) / gamma);
}`;

const STAR_VERTEX = /* glsl */ `
precision highp float;
in vec2 light;             // absolute magnitude, B-V colour
uniform vec3 uShip;        // ly; for the drifting field, already wrapped into the box
uniform float uBox, uScale, uGain;
out vec3 vColor;
${RELATIVITY}
vec3 starColor(float bv) {
  bv = clamp(bv, -0.35, 2.0);
  vec3 blue = vec3(0.55, 0.7, 1.0), white = vec3(1.0, 0.97, 0.93), red = vec3(1.0, 0.52, 0.26);
  return bv < 0.4 ? mix(blue, white, (bv + 0.35) / 0.75) : mix(white, red, (bv - 0.4) / 1.6);
}
void main() {
  vec3 rel = position - uShip;
  float fade = 1.0;
  if (uBox > 0.0) {
    rel -= uBox * floor(rel / uBox + 0.5);
    fade = smoothstep(0.5, 0.36, length(rel) / uBox);
  }
  float d = length(rel);
  fade *= smoothstep(0.02, 0.06, d);  // the catalogue draws the star you are visiting
  float doppler;
  vec3 dir = aberrate(rel / max(d, 1e-6), doppler);
  float mag = light.x + 5.0 * log(max(d, 0.01) / 32.6156) / 2.302585 - 5.0 * log(doppler) / 2.302585;
  float flux = pow(10.0, -0.4 * mag);
  float size = clamp(1.5 + 1.9 * pow(flux, 0.2), 1.5, 7.5);
  vColor = starColor(light.y - (doppler - 1.0) * 0.5) * fade * uGain * min(pow(flux, 0.52) * 9.0 / (0.25 * size * size), 7.0);
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * dir, 1.0);
  gl_PointSize = size * uScale;
  if (dot(vColor, vec3(1.0)) < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const STAR_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vColor; out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  outColor = vec4(vColor * exp(-dot(p, p) * 3.6), 0.0);
}`;

const FAR_VERTEX = /* glsl */ `
precision highp float;
in vec2 light;             // size factor, tint
uniform vec3 uShip;        // position inside the repeating box, 0..1
uniform float uBoxLy, uPixel, uScale, uGain;
out vec3 vColor; out vec4 vShape;
${RELATIVITY}
void main() {
  vec3 rel = position - uShip;
  rel -= floor(rel + 0.5);
  float d = length(rel);
  float doppler;
  vec3 dir = aberrate(rel / max(d, 1e-6), doppler);
  float px = 55000.0 * light.x / (d * uBoxLy) / uPixel;
  float size = clamp(px * 2.6, 2.4, 90.0);
  float dim = min(px * 2.6 / 2.4, 1.0);
  float fade = smoothstep(0.5, 0.3, d) * smoothstep(0.0004, 0.0012, d);
  vColor = mix(vec3(1.0, 0.74, 0.48), vec3(0.55, 0.72, 1.0), light.y) * uGain * fade * (0.1 + 0.5 * dim);
  float a = fract(light.y * 57.3) * 6.2832;
  vShape = vec4(cos(a), sin(a), mix(1.0, 5.5, pow(fract(light.y * 131.7), 1.5)), light.y);
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * dir, 1.0);
  gl_PointSize = size * uScale;
}`;
const FAR_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vColor; in vec4 vShape; out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  p = mat2(vShape.x, -vShape.y, vShape.y, vShape.x) * p; p.y *= vShape.z;
  float r = length(p);
  float arms = 0.62 + 0.38 * cos(2.0 * atan(p.y, p.x) - log(r + 0.02) * 4.5);
  float light = exp(-r * 13.0) * 2.2 + exp(-r * 4.2) * mix(1.0, arms, step(0.45, vShape.w)) * 0.75;
  outColor = vec4(vColor * light * smoothstep(1.0, 0.7, r), 0.0);
}`;

const FIELD_BOX_LY = 140;
const COSMIC_BOX_LY = 6e8;
const wrap = (x: number, size: number): number => x - Math.floor(x / size) * size;

export interface SkyView {
  place: Place;
  /** Velocity over light speed, for relativistic effects. Zero inside a warp field. */
  beta: Vector3;
  pixelAngle: number;
  /** Device pixels per CSS pixel, so stars keep their size. */
  scale: number;
  outside: number;
}

/** Everything behind the catalogued bodies: Milky Way glow, real stars, field stars, distant galaxies. */
export class SkyLayer {
  private readonly dome: Mesh<BoxGeometry, ShaderMaterial>;
  private readonly stars: Points<BufferGeometry, ShaderMaterial>;
  private readonly field: Points<BufferGeometry, ShaderMaterial>;
  private readonly far: Points<BufferGeometry, ShaderMaterial>;
  private readonly galacticCentre: Vector3;

  constructor(target: Scene, renderer: WebGLRenderer, starData: Float32Array, galaxyData: Float32Array, centre: Vector3, pole: Vector3) {
    this.galacticCentre = centre;
    this.dome = this.makeDome(renderer, centre.clone().normalize(), pole);
    this.stars = this.points(starData, STAR_VERTEX, STAR_FRAGMENT);
    this.field = this.points(this.fieldStars(), STAR_VERTEX, STAR_FRAGMENT);
    this.far = this.points(galaxyData, FAR_VERTEX, FAR_FRAGMENT);
    this.field.material.uniforms.uBox.value = FIELD_BOX_LY;
    this.far.material.uniforms.uBoxLy = { value: COSMIC_BOX_LY };
    this.far.material.uniforms.uPixel = { value: 0.001 };
    this.dome.renderOrder = -10_000;
    this.far.renderOrder = -5_000;
    this.stars.renderOrder = this.field.renderOrder = orderFor(9e4 * KM_PER_LY);
    target.add(this.dome, this.far, this.stars, this.field);
  }

  private makeDome(renderer: WebGLRenderer, toCentre: Vector3, pole: Vector3): Mesh<BoxGeometry, ShaderMaterial> {
    const y = new Vector3().crossVectors(pole, toCentre).normalize();
    const x = new Vector3().crossVectors(y, pole);
    const galactic = new Matrix3().set(x.x, x.y, x.z, y.x, y.y, y.z, pole.x, pole.y, pole.z);
    const box = new BoxGeometry(2, 2, 2);
    const baker = new Mesh(box, new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: DOME_VERTEX, fragmentShader: SHADERS.milkyWay, side: BackSide, depthTest: false,
      uniforms: { uNoise: { value: noiseTexture() }, uToGalactic: { value: galactic } },
    }));
    const target = new WebGLCubeRenderTarget(1024, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
    const scene = new Scene().add(baker);
    new CubeCamera(0.1, 10, target).update(renderer, scene);
    baker.material.dispose();
    const dome = new Mesh(box, new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: DOME_VERTEX, side: BackSide, depthTest: false, depthWrite: false, blending: NoBlending,
      uniforms: { uMap: { value: target.texture }, uGain: { value: 0.1 }, uBeta: { value: new Vector3() } },
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform samplerCube uMap; uniform float uGain; uniform vec3 uBeta;
        in vec3 vDir; out vec4 outColor;
        void main() {
          vec3 d = normalize(vDir);
          float b = length(uBeta), boost = 1.0;
          if (b > 1e-4) { // look up where this light came from before aberration
            vec3 axis = uBeta / b; float mu = dot(d, axis), gamma = 1.0 / sqrt(1.0 - b * b);
            d = normalize(axis * (mu - b) + (d - axis * mu) / gamma);
            boost = min(pow(gamma * (1.0 + b * dot(d, axis)), 2.0), 6.0);
          }
          outColor = vec4(texture(uMap, d).rgb * uGain * boost, 1.0);
        }`,
    }));
    dome.frustumCulled = false;
    return dome;
  }

  private points(data: Float32Array, vertexShader: string, fragmentShader: string): Points<BufferGeometry, ShaderMaterial> {
    const n = data.length / 5;
    const position = new Float32Array(n * 3), light = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      position.set(data.subarray(i * 5, i * 5 + 3), i * 3);
      light.set(data.subarray(i * 5 + 3, i * 5 + 5), i * 2);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('light', new BufferAttribute(light, 2));
    const points = new Points(geometry, new ShaderMaterial({
      glslVersion: GLSL3, vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending, premultipliedAlpha: true,
      uniforms: { uShip: { value: new Vector3() }, uBox: { value: 0 }, uScale: { value: 1 }, uGain: { value: 1 }, uBeta: { value: new Vector3() } },
    }));
    points.frustumCulled = false;
    return points;
  }

  /** Invented stars that fill any galaxy you visit, repeating in a box around the ship. */
  private fieldStars(): Float32Array {
    const random = seeded(7), n = 26_000, data = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) {
      const giant = random() < 0.06;
      data[i * 5] = random() * FIELD_BOX_LY;
      data[i * 5 + 1] = random() * FIELD_BOX_LY;
      data[i * 5 + 2] = random() * FIELD_BOX_LY;
      data[i * 5 + 3] = giant ? -1.5 + random() * 3 : 3 + random() * 7;
      data[i * 5 + 4] = giant ? (random() < 0.5 ? -0.2 : 1.4) : 0.3 + random() * 1.2;
    }
    return data;
  }

  /** `density` is 0 between galaxies and 1 in a rich star field. */
  update(view: SkyView, density: number, exposure: number): void {
    const { place } = view;
    const km = place.local.clone().add(place.frame.origin);
    const ly = km.clone().divideScalar(KM_PER_LY);
    const fromCentre = km.sub(this.galacticCentre).length() / KM_PER_LY;
    this.dome.material.uniforms.uGain.value = 0.24 * (1 - view.outside) * exposure;
    this.dome.visible = view.outside < 1;
    this.stars.material.uniforms.uShip.value.copy(ly);
    this.stars.visible = fromCentre < 2e5;
    // The wrap is done in double precision, so the field stays smooth a billion light-years out.
    const local = place.local.clone().divideScalar(KM_PER_LY);
    this.field.material.uniforms.uShip.value.set(wrap(local.x, FIELD_BOX_LY), wrap(local.y, FIELD_BOX_LY), wrap(local.z, FIELD_BOX_LY));
    this.field.visible = density > 0.01;
    this.far.material.uniforms.uShip.value.set(wrap(ly.x / COSMIC_BOX_LY + 0.31, 1), wrap(ly.y / COSMIC_BOX_LY + 0.47, 1), wrap(ly.z / COSMIC_BOX_LY + 0.12, 1));
    this.far.material.uniforms.uPixel.value = view.pixelAngle;
    this.stars.material.uniforms.uGain.value = exposure;
    this.field.material.uniforms.uGain.value = exposure * density;
    this.far.material.uniforms.uGain.value = exposure * (0.12 + 0.88 * view.outside);
    for (const p of [this.stars, this.field, this.far]) {
      p.material.uniforms.uScale.value = view.scale;
      p.material.uniforms.uBeta.value.copy(view.beta);
    }
    this.dome.material.uniforms.uBeta.value.copy(view.beta);
  }
}
