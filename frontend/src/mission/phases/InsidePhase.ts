import { type MeshStandardMaterial, Quaternion, type Texture, Vector3 } from 'three';
import { clamp, damp, lerp, lookRotation, smoothstep } from '../../core/math';
import { formatDistance } from '../../core/units';
import { DECK, type Interior, ROOMS, type RoomId, canStand, createInterior, roomAt } from '../../render/models/interior';
import { Ground } from '../../sim/Ground';
import { type Body, World } from '../../sim/World';
import { type Action, patch, read } from '../../state/store';
import { type Context, type Phase } from '../Phase';
import { ExpeditionPhase } from './ExpeditionPhase';
import { FlightPhase } from './FlightPhase';

const EYE = 1.66;
let interior: Interior | null = null; // built once, on the first visit
const probes = new Map<RoomId, Texture>();

/** Walking around the Meridian while it drifts past whatever is outside, or touring it from outside. */
export class InsidePhase implements Phase {
  private t = 0;
  private readonly at = new Vector3();
  private yaw = Math.PI;
  private pitch = 0;
  private readonly velocity = new Vector3();
  private stride = 0;
  private room: RoomId;
  private outside = false;
  private readonly tour = { from: new Vector3(), at: new Vector3(), yaw: 0, pitch: 0, zoom: 1 };
  private readonly offset: Vector3 | null;
  private waitForProbe = 2;

  constructor(private readonly ctx: Context, private readonly body: Body | null, room: RoomId = 'bridge') {
    this.room = room;
    this.offset = body ? World.between(body.place, ctx.ship.place) : null;
    interior ??= createInterior();
    this.stand(room);
  }

  private stand(id: RoomId): void {
    const room = ROOMS.find((r) => r.id === id)!;
    if (!room.spawn) return;
    this.at.set(room.spawn.x, DECK, room.spawn.z);
    this.yaw = room.spawn.yaw;
    this.pitch = 0;
    this.velocity.set(0, 0, 0);
  }

  enter(): void {
    const { engine, input } = this.ctx;
    input.takeLook();
    engine.shot.near = 0.06;
    engine.stage.indoors = true;
    engine.stage.show(interior!.root);
    engine.refreshReflections();
    patch({ phase: 'inside', cinematic: false, arrivedId: null, navOpen: false, helpOpen: false, readings: [], sections: ROOMS.map(({ id, label }) => ({ id, label })) });
    this.enterRoom(this.room);
  }

  private enterRoom(id: RoomId): void {
    this.room = id;
    const room = ROOMS.find((r) => r.id === id)!;
    patch({ section: id, story: { title: room.label, text: room.text } });
    this.waitForProbe = probes.has(id) ? 0 : 12;
    const probe = probes.get(id);
    if (probe) this.reflect(probe);
  }
  private reflect(texture: Texture): void {
    for (const m of interior!.shiny as MeshStandardMaterial[]) { m.envMap = texture; m.envMapIntensity = 1; }
  }

  act(id: string): void {
    const { ctx } = this;
    if (id === 'helm') ctx.enter(new FlightPhase(ctx, this.body));
    else if (id === 'sparrow' && this.body) { const { body } = this; ctx.enter(new ExpeditionPhase(ctx, body, () => new InsidePhase(ctx, body, 'hangar'))); }
    else if (id === 'outside') this.show(true);
    else if (id === 'back') { if (this.room === 'engines') { this.room = 'core'; } this.show(false); this.stand(this.room); this.enterRoom(this.room); }
    else if (ROOMS.some((r) => r.id === id)) {
      const room = ROOMS.find((r) => r.id === id)!;
      if (!room.spawn && !this.outside) this.show(true);
      if (!this.outside) this.stand(room.id);
      else this.tour.yaw = this.tour.pitch = 0;
      this.enterRoom(room.id);
    }
  }

  private show(outside: boolean): void {
    const { engine, models: { starship } } = this.ctx;
    this.outside = outside;
    if (outside) {
      engine.stage.hide(interior!.root); engine.stage.show(starship.root); engine.stage.frameShadows(110); engine.stage.aimShadows(new Vector3());
      this.tour.yaw = this.tour.pitch = 0; this.tour.zoom = 1;
      const room = ROOMS.find((r) => r.id === this.room)!;
      this.tour.from.set(...room.outside.from).multiplyScalar(1.6); this.tour.at.set(...room.outside.at);
    } else { engine.stage.hide(starship.root); engine.stage.show(interior!.root); }
    engine.stage.indoors = !outside;
    engine.shot.near = outside ? 0.5 : 0.06;
  }

  update(dt: number): void {
    const { engine, ship, world, audio, models: { starship } } = this.ctx;
    this.t += dt;
    world.advance(dt);
    // Keep drifting around whatever is outside.
    if (this.body && this.offset) {
      this.offset.applyQuaternion(new Quaternion().setFromAxisAngle(this.body.pole, dt * 0.006));
      ship.place.frame = this.body.place.frame;
      ship.place.local.copy(this.body.place.local).add(this.offset);
      // Hold the view off the starboard bow, where both the bridge and the observation deck can see it.
      const facing = lookRotation(this.offset.clone().negate(), this.body.pole).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.8));
      ship.rotation.slerp(facing, this.t < 0.2 ? 1 : damp(0.3, dt)).normalize();
    }
    const { stage, shot } = engine;
    stage.origin.frame = ship.place.frame;
    stage.origin.local.copy(ship.place.local);
    shot.anchor.frame = ship.place.frame;
    shot.anchor.local.copy(ship.place.local);
    const nearest = this.body ?? world.nearestSolid(ship.place).body;
    interior!.root.quaternion.copy(ship.rotation);
    starship.root.quaternion.copy(ship.rotation);
    starship.root.position.set(0, 0, 0);
    starship.update(0.08, 0.05, this.t);
    interior!.update(this.t, this.room, 0, {
      title: nearest.record.name,
      lines: [`Range ${formatDistance(World.distance(ship.place, nearest.place) - nearest.radius)}`, 'Orbit stable', 'All decks nominal'],
    });

    if (this.outside) this.fly(dt); else this.walk(dt);
    const bright = nearest.kind === 'star' ? 0.62 : 0.95;
    shot.exposure = this.outside ? bright : lerp(1.05, bright, 0.35);
    shot.stars = this.outside ? 0.6 : 0.7;
    shot.warp = 0; shot.flash = 0; shot.beta.set(0, 0, 0); shot.aperture = 0;
    shot.blackout = 1 - smoothstep(0.1, 1, this.t);
    audio.update({ rumble: 0, hum: this.outside ? 0.1 : this.room === 'core' ? 0.7 : 0.32, warp: 0, music: 0.55 });
    this.offer();
  }

  private walk(dt: number): void {
    const { engine, input, ship } = this.ctx;
    const { shot, stage } = engine;
    const look = input.takeLook();
    this.yaw -= look.x * 0.0036 - input.turn * dt * 1.7;
    this.pitch = clamp(this.pitch - look.y * 0.0032, -1.35, 1.35);
    const { x, y } = input.stride;
    const speed = input.held('ShiftLeft', 'ShiftRight') ? 4.6 : 2.1;
    const wish = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(y).add(new Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw)).multiplyScalar(x));
    if (wish.length() > 1) wish.normalize();
    this.velocity.lerp(wish.multiplyScalar(speed), damp(9, dt));
    const nx = this.at.x + this.velocity.x * dt, nz = this.at.z + this.velocity.z * dt;
    if (canStand(nx, this.at.z)) this.at.x = nx;
    if (canStand(this.at.x, nz)) this.at.z = nz;
    const pace = Math.hypot(this.velocity.x, this.velocity.z);
    this.stride += pace * dt;
    const room = roomAt(this.at.z);
    if (room !== this.room) this.enterRoom(room);

    const eye = this.at.clone().setY(DECK + EYE + Math.sin(this.stride * 4.4) * 0.018 * Math.min(pace, 2));
    shot.offset.copy(eye).applyQuaternion(ship.rotation);
    const forward = new Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch)).applyQuaternion(ship.rotation);
    lookRotation(forward, new Vector3(0, 1, 0).applyQuaternion(ship.rotation), shot.rotation);
    shot.fov = 64;
    stage.frameShadows(15);
    stage.aimShadows(shot.offset);
    // Photograph the lit room once, so its surfaces can mirror and light each other.
    if (this.waitForProbe > 0 && --this.waitForProbe === 0) {
      const spot = ROOMS.find((r) => r.id === this.room)!;
      const c = spot.lamps.reduce((sum, l) => sum.add(new Vector3(l[0], 0, l[2])), new Vector3()).divideScalar(Math.max(spot.lamps.length, 1)).setY(0.55);
      if (this.room === 'core') c.set(0, 0.8, 9.5);
      if (this.room === 'hangar') c.set(6.2, 1.2, -30);
      const texture = engine.probe(c.applyQuaternion(ship.rotation));
      probes.set(this.room, texture);
      this.reflect(texture);
    }
  }

  private fly(dt: number): void {
    const { engine, input, ship } = this.ctx;
    const { shot } = engine;
    const look = input.takeLook(), { tour } = this;
    tour.yaw -= look.x * 0.005;
    tour.pitch = clamp(tour.pitch + look.y * 0.004, -1.2, 1.2);
    tour.zoom = clamp(tour.zoom * 1.1 ** look.zoom, 0.45, 3);
    const room = ROOMS.find((r) => r.id === this.room)!;
    tour.from.lerp(new Vector3(...room.outside.from), damp(1.1, dt));
    tour.at.lerp(new Vector3(...room.outside.at), damp(1.6, dt));
    const arm = tour.from.clone().sub(tour.at).multiplyScalar(tour.zoom).applyAxisAngle(new Vector3(0, 1, 0), tour.yaw + Math.sin(this.t * 0.1) * 0.12);
    arm.y += Math.sin(tour.pitch) * arm.length();
    shot.offset.copy(tour.at).add(arm).applyQuaternion(ship.rotation);
    lookRotation(arm.negate().applyQuaternion(ship.rotation), new Vector3(0, 1, 0).applyQuaternion(ship.rotation), shot.rotation);
    shot.fov = 42;
  }

  private offer(): void {
    const actions: Action[] = [];
    if (this.outside) actions.push({ id: 'back', label: 'Go inside', key: 'E' });
    else {
      if (this.room === 'hangar' && this.body && Ground.has(this.body)) actions.push({ id: 'sparrow', label: `Fly the Sparrow down to ${this.body.record.name}`, key: 'E' });
      actions.push({ id: 'helm', label: 'Take the helm', key: this.room === 'hangar' && actions.length ? 'F' : 'E' }, { id: 'outside', label: 'See it from outside', key: 'O' });
    }
    if (JSON.stringify(actions) !== JSON.stringify(read().actions)) patch({ actions, hint: this.outside ? 'Drag to look around, scroll to move closer.' : 'W A S D to walk, Shift to hurry, drag to look around.' });
  }

  exit(): void {
    const { engine, models: { starship } } = this.ctx;
    engine.stage.hide(interior!.root, starship.root);
    engine.stage.indoors = false;
    engine.stage.frameShadows(110);
    engine.stage.aimShadows(new Vector3());
    engine.shot.near = 0.3;
    patch({ actions: [], hint: null, sections: [], section: null, story: null });
  }
}
