import { Data3DTexture, LinearFilter, RGBAFormat, RepeatWrapping, UnsignedByteType } from 'three';
import { seeded } from '../../core/math';
import noise from './noise.glsl?raw';
import body from './body.glsl?raw';
import bodyVertex from './body.vert.glsl?raw';
import planet from './planet.frag.glsl?raw';
import star from './star.frag.glsl?raw';
import blackHole from './blackhole.frag.glsl?raw';
import nebula from './nebula.frag.glsl?raw';
import galaxy from './galaxy.frag.glsl?raw';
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
  milkyWay: `${PRECISION}${noise}\n${milkyWay.replace('precision highp float;', '')}`,
};

let texture: Data3DTexture | null = null;
/** 64^3 random values shared by every procedural shader. */
export function noiseTexture(): Data3DTexture {
  if (texture) return texture;
  const random = seeded(42);
  const data = new Uint8Array(64 ** 3 * 4);
  for (let i = 0; i < data.length; i++) data[i] = random() * 256;
  texture = new Data3DTexture(data, 64, 64, 64);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}
