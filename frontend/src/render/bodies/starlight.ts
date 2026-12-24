import { Color } from 'three';
import type { Body } from '../../sim/World';
import { KM_PER_AU } from '../../core/units';

/** Same fit as blackbody() in noise.glsl, in linear light. */
export function blackbody(kelvin: number): Color {
  const t = Math.min(Math.max(kelvin, 1000), 40_000) / 100;
  const r = t <= 66 ? 1 : 1.292936 * (t - 60) ** -0.1332047;
  const g = t <= 66 ? 0.390082 * Math.log(t) - 0.631841 : 1.129891 * (t - 60) ** -0.0755148;
  const b = t >= 66 ? 1 : t <= 19 ? 0 : 0.543207 * Math.log(t - 10) - 1.196254;
  const lin = (x: number) => Math.min(Math.max(x, 0), 1) ** 2.2;
  return new Color(lin(r), lin(g), lin(b));
}

export const temperatureOf = (body: Body): number => Number(body.record.appearance.temperature ?? 5800);

/** Brightness relative to sunlight at Earth. */
export function illuminance(star: Body, distanceKm: number): number {
  return (temperatureOf(star) / 5772) ** 4 * (star.radius / 695_700) ** 2 * (KM_PER_AU / Math.max(distanceKm, star.radius)) ** 2;
}

/** The colour a camera white-balanced a little towards the star would record. */
export const sunColor = (star: Body): Color => new Color(1, 1, 1).lerp(blackbody(temperatureOf(star)), 0.6);
