import { Matrix3, Quaternion, Vector3 } from 'three';
import type { Triple } from '../../core/catalog';
import { clamp, damp, lookRotation, smoothstep } from '../../core/math';
import { formatDistance } from '../../core/units';
import { CloudDeck } from '../../render/effects/CloudDeck';
import { type Shuttle, createShuttle } from '../../render/models/shuttle';
import { type Body, World } from '../../sim/World';
import { patch } from '../../state/store';
import { type Context, type Phase, shake } from '../Phase';

/** Where there is nothing to stand on: skim a star's surface, or fly among a giant's cloud tops. */
export class CloseupPhase implements Phase {
  private t = 0;
  private readonly shuttle: Shuttle = createShuttle();
  private readonly deck: CloudDeck | null;
  private readonly up = new Vector3();
  private readonly ahead = new Vector3();
  private readonly at = new Vector3(0, 2.2, 0);
  private bank = 0;
  private climb = 0;
  private readonly look = { yaw: 0.35, pitch: 0.1, distance: 34 };

  constructor(private readonly ctx: Context, private readonly body: Body, private readonly next: () => Phase) {
    const { world, ship, engine } = ctx;
    const star = world.lightFor(body);
    if (star && body.kind !== 'star') {
      // Mid-afternoon, with the Sun ahead and to one side.
      const sun = World.between(body.place, star.place).normalize();
      const side = new Vector3().crossVectors(body.pole, sun).normalize();
      this.up.copy(sun).multiplyScalar(0.36).addScaledVector(side, 0.88).addScaledVector(body.pole, 0.3).normalize();
      this.ahead.copy(sun);
    } else {
      this.up.copy(World.between(body.place, ship.place)).normalize();
      this.ahead.crossVectors(body.pole, this.up);
    }
    this.ahead.addScaledVector(this.up, -this.ahead.dot(this.up)).normalize();
    const look = body.record.appearance;
    const air = look.atmosphere as { color: Triple } | undefined;
    const jupiter: Triple[] = [[0.74, 0.55, 0.38], [0.5, 0.3, 0.18], [0.9, 0.84, 0.74]];
    if (body.kind === 'star') this.look.pitch = 0.42;
    this.deck = body.kind === 'star' ? null : new CloudDeck((look.colors as Triple[] | undefined) ?? jupiter, air?.color ?? [0.7, 0.6, 0.5], { low: 44, medium: 76, high: 120 }[engine.level]);
  }

  enter(): void {
    const { engine } = this.ctx;
    engine.stage.frameShadows(22);
    engine.stage.show(this.shuttle.root);
    if (this.deck) engine.stage.show(this.deck.mesh);
    engine.refreshReflections();
    patch({
      phase: 'closeup', cinematic: false, arrivedId: null, hint: 'A and D to turn, W and S to dive and climb, drag to look around.',
      actions: [{ id: 'leave', label: 'Return to the Meridian', key: 'E' }],
      caption: this.deck ? 'No ground here. Just weather, all the way down.' : 'Shields holding. That surface is boiling.',
    });
  }

  act(id: string): void { if (id === 'leave') this.ctx.enter(this.next()); }

  update(dt: number): void {
    const { engine, input, audio, world } = this.ctx;
    this.t += dt;
    world.advance(dt * 0.2);
    const { t, up, ahead, body } = this;
    const { x, y } = input.stride;
    this.bank += (x - this.bank) * damp(1.6, dt);
    this.climb += (-y - this.climb) * damp(1.4, dt);
    ahead.applyQuaternion(new Quaternion().setFromAxisAngle(up, -this.bank * dt * 0.35));
    const pace = body.kind === 'star' ? 0.0045 : 0.00006;
    const turn = new Quaternion().setFromAxisAngle(new Vector3().crossVectors(up, ahead).normalize(), pace * dt);
    up.applyQuaternion(turn).normalize();
    ahead.applyQuaternion(turn).addScaledVector(up, -ahead.dot(up)).normalize();
    const side = new Vector3().crossVectors(ahead, up);

    let altitude: number;
    if (this.deck) {
      this.at.y = clamp(this.at.y + this.climb * dt * 0.8, 0.5, 5);
      altitude = body.radius * 0.004 + this.at.y * 2;
      this.at.z -= dt * 0.42;
      this.at.x += this.bank * dt * 0.2;
    } else {
      this.at.y = clamp(this.at.y + this.climb * dt * 0.25, 0.6, 5);
      altitude = body.radius * (0.05 + this.at.y * 0.045);
    }
    const { stage, shot } = engine;
    stage.origin.frame = body.place.frame;
    stage.origin.local.copy(body.place.local).addScaledVector(up, body.radius + altitude);

    // The Sparrow points its nose along +z.
    const attitude = lookRotation(ahead.clone().negate(), up);
    this.shuttle.root.quaternion.copy(attitude).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), this.bank * 0.6)).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -this.climb * 0.16));
    this.shuttle.root.position.copy(up).multiplyScalar(Math.sin(t * 0.7) * 0.3);
    this.shuttle.update({ thrust: 0.45 + 0.1 * Math.sin(t * 2), gear: 0, hover: 0, ramp: 0, vacuum: this.deck ? 0.35 : 1, lights: true }, t);

    const look = input.takeLook();
    this.look.yaw -= look.x * 0.005;
    this.look.pitch = clamp(this.look.pitch + look.y * 0.004, -0.6, 1.2);
    this.look.distance = clamp(this.look.distance * 1.1 ** look.zoom, 20, 120);
    const { yaw, pitch, distance } = this.look;
    const from = ahead.clone().multiplyScalar(-Math.cos(yaw) * Math.cos(pitch)).addScaledVector(side, Math.sin(yaw) * Math.cos(pitch)).addScaledVector(up, Math.sin(pitch) + 0.08).multiplyScalar(distance);
    shot.anchor.frame = stage.origin.frame;
    shot.anchor.local.copy(stage.origin.local);
    shot.offset.copy(from);
    lookRotation(from.clone().negate().addScaledVector(ahead, 14), up, shot.rotation);
    shake(shot.rotation, 0.0009, t);
    shot.fov = 52;
    shot.exposure = this.deck ? 0.9 : 0.55;
    shot.stars = 0.35;
    shot.blackout = 1 - smoothstep(0, 1.3, t);
    if (this.deck) {
      const toLand = new Matrix3().set(side.x, side.y, side.z, up.x, up.y, up.z, -ahead.x, -ahead.y, -ahead.z);
      const star = world.lightFor(body);
      const sun = star ? World.between(stage.origin, star.place).normalize() : up;
      this.deck.update(this.at, sun.clone().applyMatrix3(toLand), toLand, t);
    }
    audio.update({ rumble: this.deck ? 0.4 : 0.3, hum: 0.35, warp: 0, music: 0.6 });
    patch({ readings: [{ label: this.deck ? 'Above the clouds' : 'Above the surface', value: formatDistance(this.deck ? this.at.y * 2 : altitude) }], ...(t > 7 ? { caption: null } : {}) });
  }

  exit(): void {
    const { engine } = this.ctx;
    engine.stage.hide(this.shuttle.root);
    if (this.deck) { engine.stage.hide(this.deck.mesh); this.deck.mesh.material.dispose(); }
    patch({ actions: [], hint: null, caption: null, readings: [] });
  }
}
