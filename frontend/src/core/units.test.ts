import { describe, expect, it } from 'vitest';
import { C_KM_S, KM_PER_LY, formatDistance, formatDuration, formatSpeed, lorentz } from './units';

describe('units', () => {
  it('chooses readable units', () => {
    expect(formatDistance(0.25)).toBe('250 m');
    expect(formatDistance(384_400)).toBe('384,400 km');
    expect(formatDistance(4.246 * KM_PER_LY)).toBe('4.25 ly');
    expect(formatSpeed(11.2)).toBe('11.2 km/s');
    expect(formatSpeed(C_KM_S)).toBe('1 c');
    expect(formatDuration(499)).toBe('8.32 minutes');
  });
  it('knows relativity', () => {
    expect(lorentz(0)).toBe(1);
    expect(lorentz(0.866025 * C_KM_S)).toBeCloseTo(2, 3);
  });
});
