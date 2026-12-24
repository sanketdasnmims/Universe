import {
  Color, CustomBlending, DoubleSide, GLSL3, type IUniform, Matrix3, OneFactor, OneMinusSrcAlphaFactor, RepeatWrapping,
  SRGBColorSpace, ShaderMaterial, type Texture, TextureLoader, Vector3, Vector4,
} from 'three';
import type { Appearance, BodyRecord, Triple } from '../../core/catalog';
import type { Quality } from '../quality';
import { SHADERS, noiseTexture } from '../shaders';

type Uniforms = Record<string, IUniform>;
interface Recipe {
  fragment: string;
  /** Radius the visual can reach, in body radii. */
  bound: number;
  uniforms: Uniforms;
  defines: Record<string, number | string>;
}
export interface BodyMaterial { material: ShaderMaterial; bound: number }

const number = (a: Appearance, key: string, fallback: number): number => (typeof a[key] === 'number' ? (a[key] as number) : fallback);
const triple = (a: Appearance, key: string, index?: number): Triple => {
  const value = index === undefined ? a[key] : (a[key] as Triple[] | undefined)?.[index];
  return (value as Triple | undefined) ?? [1, 1, 1];
};
const vec = (t: Triple) => ({ value: new Vector3(...t) });
const colors = (a: Appearance): Uniforms => ({ uColorA: vec(triple(a, 'colors', 0)), uColorB: vec(triple(a, 'colors', 1)), uColorC: vec(triple(a, 'colors', 2)) });

const loader = new TextureLoader();
const pending: Promise<unknown>[] = [];
function map(a: Appearance, key: string, srgb: boolean): { value: Texture | null } {
  const file = a[key];
  if (typeof file !== 'string') return { value: null };
  let done = () => {};
  pending.push(new Promise<void>((resolve) => { done = resolve; }));
  const texture = loader.load(`textures/${file}`, () => done(), undefined, () => done());
  if (srgb) texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.anisotropy = 8;
  return { value: texture };
}

function planet({ appearance: a }: BodyRecord): Recipe {
  const air = a.atmosphere as { color: Triple; density: number; height: number } | undefined;
  const rings = a.rings as { inner: number; outer: number; opacity: number; color: Triple; style: string } | undefined;
  const style = String(a.style);
  const defines: Recipe['defines'] = { [`STYLE_${style.toUpperCase()}`]: 1 };
  if (air) defines.HAS_AIR = 1;
  if (rings) defines.HAS_RINGS = 1;
  if (style === 'earth' || 'clouds_amount' in a) defines.HAS_CLOUDS = 1;
  return {
    fragment: SHADERS.planet,
    bound: Math.max(rings ? rings.outer * 1.01 : 0, 1 + (air?.height ?? 0) + 0.002),
    defines,
    uniforms: {
      ...colors(a),
      uTint: vec(triple(a, 'tint')),
      uRelief: { value: number(a, 'relief', 1) },
      uCraters: { value: number(a, 'craters', 0) },
      uTurbulence: { value: number(a, 'turbulence', 0.5) },
      uBands: { value: number(a, 'bands', 7) },
      uCloudAmount: { value: number(a, 'clouds_amount', 0.5) },
      uLava: { value: number(a, 'lava', 1) },
      uAir: { value: air ? new Vector4(...air.color, air.density) : new Vector4() },
      uAirHeight: { value: air?.height ?? 0.01 },
      uMurk: { value: murk(a) },
      uRing: { value: rings ? new Vector4(rings.inner, rings.outer, rings.opacity, ['saturn', 'thin', 'vast'].indexOf(rings.style)) : new Vector4() },
      uRingColor: vec(rings?.color ?? [1, 1, 1]),
      uMap: map(a, 'map', true),
      uNight: map(a, 'night', false),
      uCloudMap: map(a, 'clouds', false),
      uHeightMap: map(a, 'height', false),
    },
  };
}

function murk(a: BodyRecord['appearance']): Vector4 {
  const ground = a.ground as { haze?: [number, number, number]; dust?: number } | undefined;
  return ground?.haze ? new Vector4(...ground.haze, ground.dust ?? 0) : new Vector4();
}

const star = ({ kind, appearance: a }: BodyRecord): Recipe => ({
  fragment: SHADERS.star,
  bound: kind === 'neutron_star' ? 38 : 3.8,
  defines: kind === 'neutron_star' ? { IS_NEUTRON: 1 } : {},
  uniforms: {
    uTemperature: { value: number(a, 'temperature', 5800) },
    uActivity: { value: number(a, 'activity', 0) },
    uConvection: { value: number(a, 'convection', 0) },
    uBeams: { value: number(a, 'beams', 0) },
    uSpin: { value: number(a, 'spin_hz', 0) },
  },
});

const blackHole = ({ appearance: a }: BodyRecord): Recipe => ({
  fragment: SHADERS.blackHole,
  bound: 42,
  defines: {},
  uniforms: {
    uDisk: { value: new Vector4(number(a, 'disk', 1), number(a, 'disk_outer', 12), number(a, 'temperature', 5000), number(a, 'jets', 0)) },
    uSky: { value: null },
    uToWorld: { value: new Matrix3() },
    uFall: { value: 0 },
  },
});

const wormhole = (): Recipe => ({
  fragment: SHADERS.wormhole,
  bound: 9,
  defines: {},
  uniforms: { uSky: { value: null }, uFar: { value: null }, uToWorld: { value: new Matrix3() }, uTurn: { value: new Matrix3() }, uDepth: { value: 1e3 } },
});

const nebula = ({ appearance: a }: BodyRecord): Recipe => {
  const style = String(a.style);
  return {
    fragment: SHADERS.nebula,
    bound: 1,
    defines: { [`NEB_${style.toUpperCase()}`]: 1, ...(style === 'shell' ? { CORE_STAR: 1 } : {}), ...(style === 'cloud' || style === 'pillars' ? { CLUSTER: 1 } : {}) },
    uniforms: { ...colors(a), uDust: { value: number(a, 'dust', 0.5) } },
  };
};

const GALAXY_DEFINE: Record<string, string> = { elliptical: 'ELLIPTICAL', lenticular: 'LENTICULAR', irregular: 'IRREGULAR', ring: 'RINGED' };
const galaxy = ({ appearance: a }: BodyRecord): Recipe => {
  const define = GALAXY_DEFINE[String(a.morphology)];
  return {
    fragment: SHADERS.galaxy,
    bound: 1.08,
    defines: define ? { [define]: 1 } : {},
    uniforms: {
      uCore: vec(triple(a, 'core')),
      uDiskColor: vec(triple(a, 'disk')),
      uShape: { value: new Vector4(number(a, 'arms', 2), number(a, 'pitch', 0.2), number(a, 'bulge', 0.5), number(a, 'bar', 0)) },
      uDust: { value: number(a, 'dust', 0.5) },
    },
  };
};

const RECIPES: Partial<Record<BodyRecord['kind'], (record: BodyRecord) => Recipe>> = {
  planet, moon: planet, star, neutron_star: star, black_hole: blackHole, nebula, galaxy, wormhole,
};

/** Adding a new kind of object means one recipe here and one fragment shader. */
export function createBodyMaterial(record: BodyRecord, quality: Quality): BodyMaterial | null {
  const recipe = RECIPES[record.kind]?.(record);
  if (!recipe) return null;
  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: SHADERS.bodyVertex,
    fragmentShader: recipe.fragment,
    defines: { ...quality.steps, ...recipe.defines },
    uniforms: {
      uCenter: { value: new Vector3() },
      uBound: { value: recipe.bound },
      uInside: { value: false },
      uToBody: { value: new Matrix3() },
      uTime: { value: 0 },
      uPixel: { value: 0.001 },
      uFade: { value: 1 },
      uSeed: { value: number(record.appearance, 'seed', 1) },
      uNoise: { value: noiseTexture() },
      uSun: { value: new Vector3(1, 0, 0) },
      uSunColor: { value: new Color(1, 1, 1) },
      ...recipe.uniforms,
    },
    side: DoubleSide,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    // Shaders output premultiplied colour, so glows add and solid parts cover.
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  return { material, bound: recipe.bound };
}

/** Resolves when every planet map requested so far has arrived. */
export const texturesReady = async (): Promise<void> => { await Promise.all(pending.splice(0)); };
