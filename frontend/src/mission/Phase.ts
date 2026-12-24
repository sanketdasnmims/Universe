import { Matrix4, Quaternion, Vector3 } from 'three';
import type { AudioEngine } from '../audio/AudioEngine';
import { lookRotation } from '../core/math';
import type { Engine } from '../render/Engine';
import type { Smoke } from '../render/effects/Exhaust';
import type { Rocket } from '../render/models/rocket';
import type { Starship } from '../render/models/starship';
import type { Group } from 'three';
import type { Ship } from '../sim/Ship';
import type { World } from '../sim/World';
import type { Input } from './Input';

/** The shared cast and crew. Phases borrow from here and give everything back on exit. */
export interface Context {
  world: World;
  engine: Engine;
  audio: AudioEngine;
  input: Input;
  ship: Ship;
  models: { rocket: Rocket; station: Group; starship: Starship; smoke: Smoke };
  go(phase: 'boarding' | 'launch' | 'approach' | 'transfer' | 'flight'): void;
  /** Hands over to a phase built by the caller, for scenes that need to know where they are. */
  enter(phase: Phase): void;
}

/** One chapter of the mission. Add a chapter by writing a Phase and naming it in Mission. */
export interface Phase {
  enter(): void;
  update(dt: number): void;
  exit(): void;
  /** Called when the player picks one of the store's actions. */
  act?(id: string): void;
  /** Jump to the end of a scene that plays by itself. */
  skip?(): void;
}

/** Points the camera from metres around the stage origin. */
export function aim(engine: Engine, from: Vector3, at: Vector3, up: Vector3, fov: number): void {
  const { shot, stage } = engine;
  shot.anchor.frame = stage.origin.frame;
  shot.anchor.local.copy(stage.origin.local);
  shot.offset.copy(from);
  lookRotation(at.clone().sub(from), up, shot.rotation);
  shot.fov = fov;
}

/** Handheld-style camera shake. */
export function shake(rotation: Quaternion, amount: number, time: number): void {
  if (amount <= 0) return;
  const n = (k: number) => Math.sin(time * 31 * k) * 0.5 + Math.sin(time * 47.3 * k + k * 9) * 0.35 + Math.sin(time * 83.7 * k) * 0.2;
  rotation.multiply(new Quaternion().set(n(1) * amount, n(1.13) * amount, n(0.87) * amount * 0.6, 1).normalize());
}

export const basis = (x: Vector3, y: Vector3, z: Vector3): Quaternion => new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));

/** Subtitles keyed by start time; the last one that has started is on screen until its end. */
export type Script = [start: number, end: number, line: string][];
export const lineAt = (script: Script, t: number): string | null => script.find(([a, b]) => t >= a && t < b)?.[2] ?? null;
