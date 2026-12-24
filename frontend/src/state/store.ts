import { create } from 'zustand';
import type { BodyRecord } from '../core/catalog';
import type { QualityLevel } from '../render/quality';

export type PhaseName = 'pad' | 'ascent' | 'approach' | 'docked' | 'transfer' | 'flight';
export type JumpStage = 'align' | 'charge' | 'warp';
export type CameraMode = 'chase' | 'nose' | 'orbit';

export interface Reading { label: string; value: string }

export interface AppState {
  ready: boolean;
  error: string | null;
  bodies: BodyRecord[];
  phase: PhaseName;
  /** Letterbox on, flight controls hidden. */
  cinematic: boolean;
  caption: string | null;
  countdown: number | null;
  readings: Reading[];
  throttle: number;
  braking: boolean;
  targetId: string | null;
  jump: JumpStage | null;
  jumpProgress: number;
  /** Object whose story card is showing. */
  arrivedId: string | null;
  visited: string[];
  camera: CameraMode;
  navOpen: boolean;
  helpOpen: boolean;
  hudHidden: boolean;
  muted: boolean;
  quality: QualityLevel;
}

/** One-way flow: the mission writes here, React reads. The UI acts by calling Mission methods. */
export const useStore = create<AppState>(() => ({
  ready: false, error: null, bodies: [], phase: 'pad', cinematic: false, caption: null, countdown: null, readings: [], throttle: 0, braking: false,
  targetId: null, jump: null, jumpProgress: 0, arrivedId: null, visited: [], camera: 'chase', navOpen: false, helpOpen: false,
  hudHidden: false, muted: false, quality: 'high',
}));

export const patch = useStore.setState;
export const read = useStore.getState;
