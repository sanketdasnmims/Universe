import { Data3DTexture, LinearFilter, RGBAFormat, RepeatWrapping, UnsignedByteType } from 'three';
import { NOISE_BYTES } from '../../core/noise';
import noise from './noise.glsl?raw';
import body from './body.glsl?raw';
import bodyVertex from './body.vert.glsl?raw';
import planet from './planet.frag.glsl?raw';
import star from './star.frag.glsl?raw';
import blackHole from './blackhole.frag.glsl?raw';
import nebula from './nebula.frag.glsl?raw';
import galaxy from './galaxy.frag.glsl?raw';
import wormhole from './wormhole.frag.glsl?raw';
import milkyWay from './milkyway.frag.glsl?raw';

const PRECISION = 'precision highp float;\nprecision highp int;\n';
export const NOISE_GLSL = PRECISION + noise;
const onBody = (fragment: string) => `${PRECISION}${body}\n${noise}\n${fragment}`;

export const SHADERS = {
  bodyVertex,
  planet: onBody(planet),
  star: onBody(star),
  blackHole: onBody(blackHole),
  nebula: onBody(nebula),
  galaxy: onBody(galaxy),
  wormhole: onBody(wormhole),
  milkyWay: `${PRECISION}${noise}\n${milkyWay.replace('precision highp float;', '')}`,
};

let texture: Data3DTexture | null = null;
/** 64^3 random values shared by every procedural shader. */
export function noiseTexture(): Data3DTexture {
  if (texture) return texture;
  texture = new Data3DTexture(NOISE_BYTES as Uint8Array<ArrayBuffer>, 64, 64, 64);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}
