export const C_KM_S = 299_792.458;
export const KM_PER_AU = 149_597_870.7;
export const KM_PER_LY = 9.4607304725808e12;
export const EARTH_RADIUS_KM = 6371;
const YEAR_S = 31_557_600;

const trim = (value: number, digits = 3): string =>
  value >= 1000 ? Math.round(value).toLocaleString('en-US') : String(Number(value.toPrecision(digits)));

/** Picks the largest unit that keeps the number readable. The optional third item is where a unit starts to apply. */
function scaled(value: number, units: [size: number, name: string, from?: number][]): string {
  const [size, name] = units.find(([size, , from = size]) => value >= from) ?? units[units.length - 1];
  return `${trim(value / size)} ${name}`;
}

export const formatDistance = (km: number): string =>
  scaled(Math.max(km, 0), [
    [KM_PER_LY * 1e9, 'billion ly'],
    [KM_PER_LY * 1e6, 'million ly'],
    [KM_PER_LY, 'ly', KM_PER_LY * 0.1],
    [KM_PER_AU, 'AU', KM_PER_AU * 0.1],
    [1e6, 'million km'],
    [1, 'km'],
    [1e-3, 'm'],
  ]);

export function formatSpeed(kmPerS: number): string {
  if (kmPerS < 0.001) return '0 km/s';
  if (kmPerS < C_KM_S * 0.01) return `${trim(kmPerS)} km/s`;
  if (kmPerS < C_KM_S * 1e6) return `${trim(kmPerS / C_KM_S)} c`;
  return `${scaled(kmPerS, [
    [KM_PER_LY * 1e9, 'billion ly'],
    [KM_PER_LY * 1e6, 'million ly'],
    [KM_PER_LY, 'ly'],
    [KM_PER_AU, 'AU'],
  ])}/s`;
}

export const formatDuration = (seconds: number): string =>
  scaled(seconds, [
    [YEAR_S * 1e9, 'billion years'],
    [YEAR_S * 1e6, 'million years'],
    [YEAR_S, 'years'],
    [86_400, 'days'],
    [3600, 'hours'],
    [60, 'minutes'],
    [1, 'seconds'],
    [1e-3, 'ms'],
  ]);

/** Lorentz factor; meaningful below light speed only. */
export const lorentz = (kmPerS: number): number => 1 / Math.sqrt(Math.max(1 - (kmPerS / C_KM_S) ** 2, 1e-12));
