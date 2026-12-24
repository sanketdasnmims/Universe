export type QualityLevel = 'low' | 'medium' | 'high';

export interface Quality {
  /** Upper bound for rendered pixels per CSS pixel; the engine drops below it to keep frames smooth. */
  pixelRatio: number;
  samples: number;
  shadowSize: number;
  steps: { AIR_STEPS: number; HOLE_STEPS: number; NEBULA_STEPS: number; GALAXY_STEPS: number };
}

export const QUALITY: Record<QualityLevel, Quality> = {
  low: { pixelRatio: 0.75, samples: 0, shadowSize: 1024, steps: { AIR_STEPS: 8, HOLE_STEPS: 110, NEBULA_STEPS: 26, GALAXY_STEPS: 18 } },
  medium: { pixelRatio: 1, samples: 4, shadowSize: 2048, steps: { AIR_STEPS: 12, HOLE_STEPS: 170, NEBULA_STEPS: 44, GALAXY_STEPS: 28 } },
  high: { pixelRatio: 2, samples: 4, shadowSize: 4096, steps: { AIR_STEPS: 18, HOLE_STEPS: 260, NEBULA_STEPS: 72, GALAXY_STEPS: 44 } },
};
