import { create } from 'zustand';
import type { BodyRecord } from '../core/catalog';
import type { QualityLevel } from '../render/quality';

export type PhaseName = 'pad' | 'ascent' | 'approach' | 'docked' | 'transfer' | 'flight' | 'boarding' | 'cabin' | 'inside' | 'expedition' | 'closeup' | 'wormhole' | 'plunge';
export type JumpStage = 'turn' | 'slingshot' | 'warp' | 'orbit';
export type CameraMode = 'chase' | 'nose' | 'orbit';

/** Something the player can do right now; the first is the main one. `key` is its shortcut. */
export interface Action { id: string; label: string; key?: string }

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
  actions: Action[];
  /** One line on how to move, shown while exploring. */
  hint: string | null;
  /** Places to go inside the ship, and the current one. */
  sections: Action[];
  section: string | null;
  story: { title: string; text: string } | null;
  /** Looking out through a helmet. */
  visor: boolean;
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
  ready: false, error: null, bodies: [], phase: 'pad', cinematic: false, caption: null, countdown: null, readings: [], actions: [], hint: null, sections: [], section: null, story: null, visor: false, throttle: 0, braking: false,
  targetId: null, jump: null, jumpProgress: 0, arrivedId: null, visited: [], camera: 'chase', navOpen: false, helpOpen: false,
  hudHidden: false, muted: false, quality: 'high',
}));

export const patch = useStore.setState;
export const read = useStore.getState;
