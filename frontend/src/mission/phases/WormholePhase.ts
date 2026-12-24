import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, damp, lookRotation, smoothstep } from '../../core/math';
import { type Body, type Place, World } from '../../sim/World';
import { patch } from '../../state/store';
import { type Context, type Phase, type Script, lineAt, shake } from '../Phase';

/** Radii from the throat: where the flight starts, and where it leaves, clear of the bent light. */
const LENGTH = 17, REACH = 7, CLEAR = 11;
const SCRIPT: Script = [
  [1, 5, 'It is a hole in space, so it looks like a sphere.'],
  [6.5, 10, 'That is not a reflection. Those are other stars.'],
  [14, 17, 'Through.'],
];

interface GateView { exit: Body; axis: Vector3; facing: Quaternion; turn: Quaternion; ready: Promise<void> }

/** Points a wormhole's far side at whatever its exit overlooks, and photographs it for the near side to show. */
export function openGate(ctx: Context, gate: Body): GateView {
  const { world, ship, engine } = ctx;
  const exit = world.body(String(gate.record.appearance.exit)), scenery = world.body(String(exit.record.appearance.faces));
  const axis = World.between(gate.place, ship.place).normalize();
  const facing = lookRotation(axis.clone().negate(), new Vector3(0, 1, 0).applyQuaternion(ship.rotation));
  const beyond = lookRotation(World.between(exit.place, scenery.place), scenery.pole);
  const turn = beyond.multiply(facing.clone().invert());
  const ahead = axis.clone().negate().applyQuaternion(turn);
  const outside = { frame: exit.place.frame, local: exit.place.local.clone().addScaledVector(ahead, exit.radius * CLEAR) };
  const matrix = new Matrix3().setFromMatrix4(new Matrix4().makeRotationFromQuaternion(turn));
  const ready = engine.prepare(scenery).then(() => engine.captureFar(outside, matrix));
  return { exit, axis, facing, turn, ready };
}

/** Through one mouth of a wormhole and out of the other, with light traced the whole way. */
export class WormholePhase implements Phase {
  private t = 0;
  private ready = false;
  private readonly exitGate: Body;
  private readonly axis = new Vector3();
  private readonly turn = new Quaternion();
  private readonly facing: Quaternion;
  private readonly start: Quaternion;

  constructor(private readonly ctx: Context, private readonly gate: Body, private readonly next: () => Phase) {
    const { ship } = ctx;
    this.start = ship.rotation.clone();
    const view = openGate(ctx, gate);
    this.exitGate = view.exit;
    this.axis.copy(view.axis);
    this.facing = view.facing;
    this.turn.copy(view.turn);
    void view.ready.then(() => { this.ready = true; });
  }

  private outside(): Place {
    const { place, radius } = this.exitGate;
    const ahead = this.axis.clone().negate().applyQuaternion(this.turn);
    return { frame: place.frame, local: place.local.clone().addScaledVector(ahead, radius * CLEAR) };
  }

  enter(): void {
    const { engine, models: { starship } } = this.ctx;
    engine.stage.show(starship.root);
    engine.captureSky();
    patch({ phase: 'wormhole', cinematic: true, actions: [], arrivedId: null, readings: [] });
  }

  skip(): void { if (this.ready) this.t = LENGTH; }

  update(dt: number): void {
    const { engine, ship, audio, world, models: { starship } } = this.ctx;
    world.advance(dt);
    this.t += dt;
    if (!this.ready) this.t = Math.min(this.t, 1);
    const { t } = this;
    // Distance through the throat: positive on this side, negative on the other.
    const k = clamp(t / LENGTH);
    const l = REACH * (1 - 2 * (k < 0.5 ? 0.5 * (2 * k) ** 1.5 : 1 - 0.5 * (2 - 2 * k) ** 1.5));
    ship.place.frame = this.gate.place.frame;
    ship.place.local.copy(this.gate.place.local).addScaledVector(this.axis, this.gate.radius * Math.sqrt(1 + l * l));
    ship.rotation.copy(this.start).slerp(this.facing, smoothstep(0, 3, t));
    const { stage, shot } = engine;
    stage.origin.frame = ship.place.frame;
    stage.origin.local.copy(ship.place.local);
    starship.root.quaternion.copy(ship.rotation);
    const strain = Math.exp(-l * l * 0.5);
    starship.update(0.5, strain * 0.4, t);
    shot.anchor.frame = ship.place.frame;
    shot.anchor.local.copy(ship.place.local);
    shot.offset.set(-185, 118, 420).applyQuaternion(ship.rotation);
    shot.rotation.copy(ship.rotation).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.02));
    shake(shot.rotation, strain * 0.004, t);
    shot.fov += (50 + strain * 22 - shot.fov) * damp(4, dt);
    shot.throat = l;
    shot.exposure = 1.05;
    shot.stars = 1;
    audio.update({ rumble: 0.15 + strain * 0.6, hum: 0.4, warp: 0.15 + strain * 0.6, music: 0.75 });
    patch({ caption: lineAt(SCRIPT, t) });
    if (t >= LENGTH) this.emerge();
  }

  private emerge(): void {
    const { ship, engine } = this.ctx;
    const place = this.outside();
    ship.place.frame = place.frame;
    ship.place.local.copy(place.local);
    ship.rotation.premultiply(this.turn);
    ship.speed = 0;
    engine.shot.throat = null;
    patch({ targetId: String(this.exitGate.record.appearance.faces) });
    this.ctx.enter(this.next());
  }

  exit(): void {
    const { engine, models: { starship } } = this.ctx;
    engine.shot.throat = null;
    engine.stage.hide(starship.root);
    patch({ caption: null });
  }
}
