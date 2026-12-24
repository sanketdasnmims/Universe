import { Vector3 } from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { loadCatalog, loadFloats, loadVisits } from '../core/api';
import type { Kind } from '../core/catalog';
import { formatDistance } from '../core/units';
import { Engine } from '../render/Engine';
import { Smoke } from '../render/effects/Exhaust';
import { createRocket } from '../render/models/rocket';
import { createStarship } from '../render/models/starship';
import { createStation } from '../render/models/station';
import type { QualityLevel } from '../render/quality';
import { Ship } from '../sim/Ship';
import { World } from '../sim/World';
import { type CameraMode, patch, read } from '../state/store';
import { Input } from './Input';
import type { Context, Phase } from './Phase';
import { FlightPhase } from './phases/FlightPhase';
import { LaunchPhase } from './phases/LaunchPhase';
import { StationPhase } from './phases/StationPhase';
import { TransferPhase } from './phases/TransferPhase';

export interface Marker { id: string; name: string; detail: string; x: number; y: number; selected: boolean }

const CAMERAS: CameraMode[] = ['chase', 'nose', 'orbit'];
/** How far out each kind is worth a label, km. */
const LABEL_RANGE: Partial<Record<Kind, number>> = { planet: 1.2e10, moon: 6e6, star: 1.5e14, black_hole: 1.5e14, neutron_star: 1.5e14, station: 3e4, wormhole: 5e8 };

/** Runs the show: owns the loop, the current phase, and every action the interface can take. */
export class Mission {
  private phase: Phase;
  private frame = 0;
  private last = performance.now();
  private readonly observer: ResizeObserver;

  static async create(canvas: HTMLCanvasElement): Promise<Mission> {
    const [catalog, stars, galaxies, visited] = await Promise.all([loadCatalog(), loadFloats('stars'), loadFloats('galaxies'), loadVisits()]);
    patch({ bodies: catalog.bodies, visited });
    const world = new World(catalog);
    const earth = world.body('earth').place;
    const start = { frame: earth.frame, local: earth.local.clone().add(new Vector3(7000, 0, 0)) };
    const engine = new Engine(canvas, world, { stars, galaxies }, start, read().quality);
    await engine.prepare(world.body('earth'));
    const mission = new Mission(canvas, world, engine, start);
    patch({ ready: true });
    return mission;
  }

  private readonly ctx: Context;

  private constructor(canvas: HTMLCanvasElement, readonly world: World, readonly engine: Engine, start: World['bodies'][number]['place']) {
    this.ctx = {
      world, engine, audio: new AudioEngine(), input: new Input(canvas), ship: new Ship(world, start),
      models: { rocket: createRocket(), station: createStation(), starship: createStarship(), smoke: new Smoke() },
      go: (name) => this.enter(name === 'approach' ? new StationPhase(this.ctx) : name === 'transfer' ? new TransferPhase(this.ctx) : name === 'flight' ? new FlightPhase(this.ctx) : new LaunchPhase(this.ctx)),
      enter: (phase) => this.enter(phase),
    };
    engine.onQualityDrop = (quality) => patch({ quality });
    this.ctx.input.onKey = (code) => this.key(code);
    this.ctx.input.onTap = (x, y) => this.pick(x, y);
    this.phase = new LaunchPhase(this.ctx);
    this.phase.enter();
    this.observer = new ResizeObserver(() => engine.resize(canvas.clientWidth, canvas.clientHeight));
    this.observer.observe(canvas);
    engine.resize(canvas.clientWidth, canvas.clientHeight);
    this.frame = requestAnimationFrame(this.tick);
  }

  private enter(phase: Phase): void {
    this.phase.exit();
    this.phase = phase;
    phase.enter();
  }

  private readonly tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    const elapsed = (now - this.last) / 1000;
    this.last = now;
    this.step(Math.min(elapsed, 0.1), elapsed);
  };

  /** Advances the mission by dt seconds and draws. */
  step(dt: number, elapsed = dt): void {
    this.phase.update(dt);
    this.engine.render(elapsed > 0.2 ? elapsed : dt);
  }

  // --- Actions ------------------------------------------------------------------------------
  launch(): void {
    this.ctx.audio.start();
    if (this.phase instanceof LaunchPhase) this.phase.launch();
  }
  /** Ends the current scene early. */
  skip(): void {
    this.ctx.audio.start();
    this.phase.skip?.();
  }
  /** Carries out one of the actions the current phase is offering. */
  act(id: string): void {
    this.ctx.audio.start();
    this.phase.act?.(id);
  }
  /** Touch controls for walking and driving. */
  steer(pad: { x: number; y: number } | null): void { this.ctx.input.pad = pad; }
  /** Straight to the helm of the Meridian. */
  takeHelm(): void {
    this.ctx.audio.start();
    if (this.phase instanceof FlightPhase) return;
    if (!(this.phase instanceof TransferPhase)) this.ctx.go('transfer');
    if (this.phase instanceof TransferPhase) this.phase.finish();
  }
  select(id: string | null): void { if (!read().jump) patch({ targetId: id }); }
  engage(): void { if (this.phase instanceof FlightPhase) this.phase.engage(); }
  setThrottle(value: number): void { if (this.phase instanceof FlightPhase) this.phase.setThrottle(value); }
  setSpeed(kmPerS: number): void { if (this.phase instanceof FlightPhase) this.phase.setSpeed(kmPerS); }
  appearAt(id: string): void { this.takeHelm(); if (this.phase instanceof FlightPhase) this.phase.appearAt(this.world.body(id)); }
  cycleCamera(): void { patch(({ camera }) => ({ camera: CAMERAS[(CAMERAS.indexOf(camera) + 1) % CAMERAS.length] })); }
  setMuted(muted: boolean): void { this.ctx.audio.setMuted(muted); patch({ muted }); }
  setQuality(quality: QualityLevel): void { this.engine.setQuality(quality); patch({ quality }); }

  private key(code: string): void {
    if (code === 'KeyM') this.setMuted(!read().muted);
    if (code === 'KeyH') patch((s) => ({ hudHidden: !s.hudHidden }));
    const action = read().actions.find((a) => a.key && code === `Key${a.key}`);
    if (action) { this.act(action.id); return; }
    if (!(this.phase instanceof FlightPhase)) return;
    if (code === 'KeyC') this.cycleCamera();
    if (code === 'KeyN') patch((s) => ({ navOpen: !s.navOpen }));
    if (code === 'KeyJ') this.engage();
    if (code === 'KeyX' || code === 'Space') this.setThrottle(0);
    if (code === 'Escape') patch({ navOpen: false, helpOpen: false, hudHidden: false });
  }

  private pick(x: number, y: number): void {
    if (!(this.phase instanceof FlightPhase)) return;
    const hit = this.markers().map((m) => ({ m, d: Math.hypot(m.x - x, m.y - y) })).sort((a, b) => a.d - b.d)[0];
    if (hit && hit.d < 36) this.select(hit.m.id);
  }

  /** Labels for what is around the ship, brightest claims first and never overlapping. */
  markers(): Marker[] {
    if (!(this.phase instanceof FlightPhase) || read().jump === 'warp') return [];
    const { targetId } = read();
    const place = this.engine.eye;
    const offset = new Vector3();
    // Nothing behind the nearest world should be labelled through it.
    const { body: blocker } = this.world.nearestSolid(place);
    const toBlocker = World.between(place, blocker.place);
    const found: (Marker & { rank: number })[] = [];
    for (const body of this.world.bodies) {
      const distance = World.between(place, body.place, offset).length();
      const selected = body.id === targetId;
      const range = LABEL_RANGE[body.kind] ?? body.radius * 60;
      if (distance < body.radius * 45 || (!selected && distance > range)) continue;
      if (body !== blocker && distance > toBlocker.length()) {
        const along = offset.dot(toBlocker) / distance;
        if (along > 0 && toBlocker.lengthSq() - along * along < blocker.radius ** 2) continue;
      }
      const at = this.engine.project(offset);
      if (!at) continue;
      found.push({ id: body.id, name: body.record.name, detail: formatDistance(distance), ...at, selected, rank: selected ? -1 : distance / range + (body.kind === 'moon' ? 1 : 0) });
    }
    found.sort((a, b) => a.rank - b.rank);
    const kept: Marker[] = [];
    for (const m of found) {
      if (kept.length < 14 && kept.every((k) => Math.abs(k.y - m.y) > 30 || Math.abs(k.x - m.x) > 130)) kept.push(m);
    }
    return kept;
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.ctx.input.dispose();
    this.engine.renderer.dispose();
  }
}
