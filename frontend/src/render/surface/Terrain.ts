import {
  BufferAttribute, BufferGeometry, Color, Group, Matrix3, Mesh, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, ShaderChunk, Vector2, Vector3, type WebGLProgramParametersWithUniforms,
} from 'three';
import { Ground, HEIGHT_GLSL, LAKE_LEVEL, type Terrain as Kind, groundUniforms } from '../../sim/Ground';
import { type SurfaceName, surface } from '../assets';
import { NOISE_GLSL, noiseTexture } from '../shaders';

const CELLS = 64, FINEST = 0.18, LEVELS = 14;
const MATERIALS: Record<Kind, [flat: SurfaceName, steep: SurfaceName]> = {
  craters: ['gravel', 'rock'], dunes: ['sand', 'strata'], strata: ['gravel', 'strata'], ice: ['ice', 'ice'], lava: ['rock', 'rock'], alpine: ['gravel', 'rock'],
};

const VERTEX = /* glsl */ `
uniform vec2 uCentre, uHoleAt; uniform float uGrid, uLakeLevel; uniform vec3 uSunLocal;
varying vec3 vLand; varying vec3 vLandNormal; varying float vShade;
vec2 landPoint(vec2 grid) {
  vec2 p = uCentre + grid * uGrid;
  // Near the rim, slide odd vertices onto the next coarser grid so levels meet without cracks.
  float rim = max(abs(grid.x), abs(grid.y)) / ${CELLS / 2}.0;
  vec2 odd = mod(floor(p / uGrid + 0.5), 2.0);
  return p - odd * uGrid * smoothstep(0.7, 0.95, rim);
}
float gridAt(vec2 grid) { return uGrid * (1.0 + smoothstep(0.7, 0.95, max(abs(grid.x), abs(grid.y)) / ${CELLS / 2}.0)); }`;

/** The land itself: nested square grids centred on the viewer, each twice as coarse as the last. */
export class TerrainMesh {
  readonly root = new Group();
  readonly shared: Record<string, { value: unknown }>;
  private readonly levels: { mesh: Mesh<BufferGeometry, MeshStandardMaterial>; uniforms: Record<string, { value: unknown }>; grid: number }[] = [];

  constructor(ground: Ground) {
    const { record } = ground;
    const [flat, steep] = MATERIALS[record.terrain];
    this.shared = {
      ...groundUniforms(ground),
      uNoise: { value: noiseTexture() },
      uFlat: { value: surface(flat, 'color') }, uFlatRelief: { value: surface(flat, 'relief') },
      uSteep: { value: surface(steep, 'color') }, uSteepRelief: { value: surface(steep, 'relief') },
      uLow: { value: new Vector3(...record.low) }, uHigh: { value: new Vector3(...record.high) },
      uSnow: { value: record.snow ?? 0 }, uHeat: { value: record.heat ?? 0 }, uIce: { value: record.terrain === 'ice' ? 1 : 0 },
      uHaze: { value: new Vector3(...(record.haze ?? [0, 0, 0])) }, uDust: { value: (record.dust ?? 0) * 0.00033 },
      uLake: { value: new Vector3(...(record.lakes ?? [0, 0, 0])) }, uLakeLevel: { value: record.lakes ? LAKE_LEVEL : -1e6 },
      uSunLocal: { value: new Vector3(0, 1, 0) }, uSunTone: { value: new Color(1, 1, 1) }, uClock: { value: 0 },
      uEyeLocal: { value: new Vector3() }, uToLand: { value: new Matrix3() },
    };
    const full = grid(false), ring = grid(true);
    for (let i = 0; i < LEVELS; i++) {
      const size = FINEST * 2 ** i;
      const uniforms = { ...this.shared, uCentre: { value: new Vector2() }, uHoleAt: { value: new Vector2(1e9, 1e9) }, uGrid: { value: size } };
      const mesh = new Mesh(i ? ring : full, this.material(uniforms));
      mesh.receiveShadow = true;
      mesh.castShadow = i < 7;
      mesh.customDepthMaterial = this.depth(uniforms);
      mesh.frustumCulled = false;
      this.levels.push({ mesh, uniforms, grid: size });
      this.root.add(mesh);
    }
  }

  private inject(shader: WebGLProgramParametersWithUniforms, uniforms: Record<string, { value: unknown }>): void {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${NOISE_GLSL}\n${HEIGHT_GLSL}\n${VERTEX}`)
      .replace('#include <begin_vertex>', `vec2 landAt = landPoint(position.xz);
        float landGrid = gridAt(position.xz);
        vec3 transformed = vec3(landAt.x, max(landHeight(landAt, landGrid), uLakeLevel), landAt.y);
        vLand = transformed;`);
  }

  private depth(uniforms: Record<string, { value: unknown }>): MeshDepthMaterial {
    const material = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    material.onBeforeCompile = (shader) => this.inject(shader, uniforms);
    material.customProgramCacheKey = () => 'terrain-depth';
    return material;
  }

  private material(uniforms: Record<string, { value: unknown }>): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
    material.customProgramCacheKey = () => 'terrain';
    material.onBeforeCompile = (shader) => {
      this.inject(shader, uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `
        vec2 landAt0 = landPoint(position.xz);
        float landGrid0 = gridAt(position.xz), eps = max(landGrid0 * 0.75, 0.12);
        float hc = landHeight(landAt0, landGrid0);
        vec3 objectNormal = normalize(vec3(hc - landHeight(landAt0 + vec2(eps, 0.0), landGrid0), eps, hc - landHeight(landAt0 + vec2(0.0, eps), landGrid0)));
        if (hc < uLakeLevel) { hc = uLakeLevel; objectNormal = vec3(0.0, 1.0, 0.0); }
        vLandNormal = objectNormal;
        // Hills shade the land behind them when the Sun is low.
        float shade = 1.0, reach = max(landGrid0 * 3.0, 14.0);
        for (int i = 0; i < 9; i++) {
          vec3 q = vec3(landAt0.x, hc + 0.3, landAt0.y) + uSunLocal * reach;
          shade = min(shade, 0.5 + (q.y - landHeight(q.xz, max(landGrid0, reach * 0.12))) / (reach * 0.05));
          reach *= 1.75;
        }
        vShade = clamp(shade, 0.0, 1.0);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${NOISE_GLSL}\n${FRAGMENT_HEAD}`)
        .replace('#include <map_fragment>', LAND_COLOR)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = landRough;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(inverse(uToLand) * landNormal, 0.0)).xyz);')
        .replace('#include <lights_fragment_begin>', ShaderChunk.lights_fragment_begin.replace(/RE_Direct\(/g, 'directLight.color *= vShade; RE_Direct('))
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += landGlow;')
        .replace('#include <opaque_fragment>', LAND_HAZE + '\n#include <opaque_fragment>');
    };
    return material;
  }

  /** `eye` is the camera in ground metres; `toLand` turns world axes into ground axes. */
  update(eye: Vector3, sun: Vector3, tone: Color, toLand: Matrix3, time: number): void {
    (this.shared.uEyeLocal.value as Vector3).copy(eye);
    (this.shared.uSunLocal.value as Vector3).copy(sun);
    (this.shared.uSunTone.value as Color).copy(tone);
    (this.shared.uToLand.value as Matrix3).copy(toLand);
    this.shared.uClock.value = time;
    // Skip levels too fine to see from this height.
    const first = Math.max(0, Math.min(LEVELS - 4, Math.floor(Math.log2(Math.max(eye.y, 1) / 22))));
    let finer: Vector2 | null = null;
    this.levels.forEach(({ mesh, uniforms, grid: size }, i) => {
      mesh.visible = i >= first;
      if (!mesh.visible) return;
      const centre = uniforms.uCentre.value as Vector2;
      centre.set(Math.round(eye.x / (size * 2)) * size * 2, Math.round(eye.z / (size * 2)) * size * 2);
      (uniforms.uHoleAt.value as Vector2).copy(finer ?? new Vector2(1e9, 1e9));
      mesh.geometry = finer ? this.ring : this.full;
      finer = centre;
    });
  }
  private get full() { return this.levels[0].mesh.geometry; }
  private get ring() { return this.ringGeometry ??= grid(true); }
  private ringGeometry: BufferGeometry | null = null;

  dispose(): void {
    for (const { mesh } of this.levels) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.customDepthMaterial?.dispose(); }
  }
}

/** Integer grid from -CELLS/2 to CELLS/2; a ring leaves out what the next finer level covers. */
function grid(ring: boolean): BufferGeometry {
  const n = CELLS + 1, position = new Float32Array(n * n * 3), index: number[] = [];
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    position.set([x - CELLS / 2, 0, z - CELLS / 2], (z * n + x) * 3);
    if (x === CELLS || z === CELLS) continue;
    const inner = CELLS / 4 - 2, cx = x - CELLS / 2, cz = z - CELLS / 2;
    if (ring && cx >= -inner && cx < inner && cz >= -inner && cz < inner) continue;
    const a = z * n + x;
    index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(n * n * 3).fill(1), 3));
  geometry.setIndex(index);
  return geometry;
}

const FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D uFlat, uFlatRelief, uSteep, uSteepRelief;
uniform vec3 uLow, uHigh, uHaze, uLake, uSunLocal, uSunTone, uEyeLocal; uniform mat3 uToLand;
uniform float uSnow, uHeat, uIce, uDust, uLakeLevel, uClock, uGrid; uniform vec2 uHoleAt;
varying vec3 vLand; varying vec3 vLandNormal; varying float vShade;
// Two scales of one photo, blended by noise, so the repeat never shows.
vec3 photo(sampler2D t, vec2 uv, float mixer) { return mix(texture2D(t, uv).rgb, texture2D(t, uv * 0.137 + 0.37).rgb, mixer); }`;

const LAND_COLOR = /* glsl */ `
  vec2 fromFiner = abs(vLand.xz - uHoleAt);
  if (max(fromFiner.x, fromFiner.y) < uGrid * ${CELLS / 4 - 0.08}) discard;
  float eyeDist = distance(vLand, uEyeLocal);
  vec3 landNormal = normalize(vLandNormal);
  // Small patterns average out before they shrink below a pixel.
  float mid = 1.0 - smoothstep(500.0, 2200.0, eyeDist), small = 1.0 - smoothstep(90.0, 420.0, eyeDist);
  float broad = mix(0.5, noise(vec3(vLand.xz / 41.0, 3.0)), mid) * 0.6 + mix(0.5, noise(vec3(vLand.xz / 9.0, 7.0)), small) * 0.4;
  float farther = smoothstep(9.0, 60.0, eyeDist) * 0.75 + 0.2 * broad;
  vec3 flatColor = photo(uFlat, vLand.xz / 2.1, farther), flatRelief = photo(uFlatRelief, vLand.xz / 2.1, farther);
  vec2 wallUv = abs(landNormal.x) > abs(landNormal.z) ? vLand.zy : vLand.xy;
  vec3 steepColor = photo(uSteep, wallUv / 4.3, farther), steepRelief = photo(uSteepRelief, wallUv / 4.3, farther);
  float steepness = smoothstep(0.87, 0.7, landNormal.y + (broad - 0.5) * 0.16);
  vec3 stone = mix(flatColor, steepColor, steepness) * 2.0;
  vec3 relief = mix(flatRelief, steepRelief, steepness);
  float strength = mix(1.0, 0.55, smoothstep(30.0, 400.0, eyeDist));
  vec2 tilt = (relief.xy * 2.0 - 1.0) * strength;
  vec3 tangent = steepness > 0.5 ? (abs(landNormal.x) > abs(landNormal.z) ? vec3(0, 0, 1) : vec3(1, 0, 0)) : vec3(1, 0, 0);
  vec3 across = steepness > 0.5 ? vec3(0, 1, 0) : vec3(0, 0, -1);
  landNormal = normalize(landNormal + tangent * tilt.x * 0.9 + across * tilt.y * 0.9);
  float patches = noise(vec3(vLand.xz / 700.0, 11.0)) * 0.25 + mix(0.5, noise(vec3(vLand.xz / 160.0, 11.0)), mid) * 0.35 + mix(0.5, noise(vec3(vLand.xz / 23.0, 13.0)), small) * 0.25 + mix(0.5, noise(vec3(vLand.xz / 4.7, 17.0)), small) * 0.15;
  vec3 tint = mix(uLow, uHigh, smoothstep(0.3, 0.7, patches + (1.0 - steepness) * 0.12));
  vec3 landColor = tint * stone;
  float landRough = clamp(relief.z * 0.35 + 0.62, 0.0, 1.0);
  vec3 landGlow = vec3(0.0);
  if (uSnow > 0.0) {
    float snow = smoothstep(0.62, 0.8, vLandNormal.y + (broad - 0.5) * 0.3) * smoothstep(1.0 - uSnow - 0.12, 1.0 - uSnow + 0.1, patches * 0.6 + smoothstep(0.0, 500.0, vLand.y) * 0.6 + 0.2);
    landColor = mix(landColor, vec3(0.82, 0.86, 0.92) * mix(0.9, 1.05, flatColor.g), snow);
    landNormal = normalize(mix(landNormal, vLandNormal, snow * 0.65));
    landRough = mix(landRough, 0.6, snow);
  }
  if (uIce > 0.0) {
    vec3 w = noise4(vec3(vLand.xz / 60.0, 5.0)).xyz - 0.5;
    float crack = pow(1.0 - abs(noise(vec3(vLand.xz / 85.0 + w.xy * 0.7, 9.0)) * 2.0 - 1.0), 22.0);
    landColor = mix(landColor, uLow * vec3(0.45, 0.4, 0.38), crack * 0.8);
    float bare = smoothstep(0.5, 0.62, noise(vec3(vLand.xz / 14.0, 21.0)));
    landRough = mix(landRough, 0.16 + 0.5 * relief.z, bare * 0.85);
    landColor = mix(landColor, landColor * vec3(0.62, 0.82, 0.95), bare * 0.6);
  }
  if (uHeat > 0.0) {
    vec3 w = noise4(vec3(vLand.xz / 26.0, 2.0)).xyz - 0.5;
    float seam = 1.0 - abs(noise(vec3(vLand.xz / 17.0 + w.xy * 1.3, 4.0)) * 2.0 - 1.0);
    float fine = 1.0 - abs(noise(vec3(vLand.xz / 3.1 + w.yz * 1.6, 6.0)) * 2.0 - 1.0);
    float low = smoothstep(1.5, -2.5, vLand.y - 40.0 * (noise(vec3(vLand.xz / 300.0, 8.0)) - 0.5));
    float heat = (pow(seam, 26.0) + 0.5 * pow(fine, 20.0) * pow(seam, 5.0)) * smoothstep(6.0, 26.0, length(vLand.xz)) * mix(0.35, 1.2, low) * uHeat;
    heat *= 0.8 + 0.3 * noise(vec3(vLand.xz * 0.6, uClock * 0.25));
    landColor *= 1.0 - 0.6 * smoothstep(0.0, 0.25, heat);
    landGlow = mix(vec3(1.0, 0.09, 0.01), vec3(1.0, 0.55, 0.16), clamp(heat, 0.0, 1.0)) * heat * heat * 2.6 + vec3(1.0, 0.12, 0.02) * heat * 0.3;
  }
  if (vLand.y < uLakeLevel + 1.2) {
    // Lake surfaces are drawn on the submerged ground, which is out of sight anyway.
    float wet = smoothstep(uLakeLevel + 1.2, uLakeLevel, vLand.y);
    landColor = mix(landColor * mix(1.0, 0.55, wet), uLake, step(vLand.y, uLakeLevel + 0.01));
    landRough = mix(landRough, vLand.y < uLakeLevel + 0.01 ? 0.05 : 0.4, wet);
    if (vLand.y < uLakeLevel + 0.01) {
      vec2 r = noise4(vec3(vLand.xz * 0.7 + uClock * 0.2, uClock * 0.3)).xy + noise4(vec3(vLand.xz * 2.3 - uClock * 0.3, uClock * 0.5)).xy - 1.0;
      landNormal = normalize(vec3(r.x * 0.05, 1.0, r.y * 0.05));
    }
  }
  diffuseColor.rgb = landColor;`;

const LAND_HAZE = /* glsl */ `
  {
    vec3 look = (vLand - uEyeLocal) / max(eyeDist, 0.01);
    float air = 1.0 - exp(-eyeDist * uDust * (1.0 + 0.5 * smoothstep(60.0, -20.0, vLand.y)));
    float toward = pow(max(dot(look, uSunLocal), 0.0), 8.0);
    outgoingLight = mix(outgoingLight, uHaze * uSunTone * (0.62 + 0.9 * toward), air);
  }`;
