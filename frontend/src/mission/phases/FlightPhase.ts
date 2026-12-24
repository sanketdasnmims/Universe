import { Color, Quaternion, Vector3 } from 'three';
import { recordVisit } from '../../core/api';
import { clamp, damp, lerp, lookRotation, smoothstep } from '../../core/math';
import { C_KM_S, KM_PER_LY, formatDistance, formatDuration, formatSpeed, lorentz } from '../../core/units';
import { Ground } from '../../sim/Ground';
import { MAX_SPEED, speedToThrottle } from '../../sim/Ship';
import { type Pose, Voyage } from '../../sim/Voyage';
import { type Body, World } from '../../sim/World';
import { type Action, patch, read } from '../../state/store';
import { type Context, type Phase, shake } from '../Phase';
import { CloseupPhase } from './CloseupPhase';
import { ExpeditionPhase } from './ExpeditionPhase';
import { InsidePhase } from './InsidePhase';
import { PlungePhase } from './PlungePhase';
import { WormholePhase, openGate } from './WormholePhase';

const EXPOSURE: Partial<Record<string, number>> = { galaxy: 1.12, nebula: 1.25, black_hole: 1.0, star: 0.62, neutron_star: 1, planet: 0.95, moon: 0.95 };
const LINES: Partial<Record<Pose['leg'], string>> = { slingshot: 'Falling around it to borrow its speed.', orbit: 'Field down. Curling into orbit.' };

interface ActiveJump { voyage: Voyage; clock: number; ready: boolean; pose: Pose; photographed: boolean; closest: string }

/** Open flight: the player steers, or the ship flies a planned voyage to a chosen target. */
export class FlightPhase implements Phase {
  private clock = 0;
  private jump: ActiveJump | null = null;
  /** After arriving, the ship drifts around its target until the player takes over. */
  private drift: { body: Body; offset: Vector3 } | null = null;
  private readonly orbit = { yaw: 0.6, pitch: 0.18, distance: 380 };
  private readonly cameraTurn = new Quaternion();
  /** How far the camera has left the chase position to keep a world in frame, 0..1. */
  private scenic = 0;
  private lastReport = 0;
  private flash = 0;
  /** Relativistic blur of the sky while entering and leaving warp, 0..0.97. */
  private rush = 0;

  private static first = true;

  /** `resume` puts the ship back in orbit around a body after a scene elsewhere. */
  constructor(private readonly ctx: Context, private readonly resume: Body | null = null) {}

  enter(): void {
    const { engine, ship, input, models: { starship } } = this.ctx;
    engine.stage.show(starship.root);
    engine.stage.frameShadows(110);
    starship.root.position.set(0, 0, 0);
    starship.root.scale.setScalar(1);
    this.cameraTurn.copy(ship.rotation);
    if (this.resume) this.drift = { body: this.resume, offset: World.between(this.resume.place, ship.place) };
    input.takeLook();
    engine.refreshReflections();
    Object.assign(engine.shot, { near: 0.3, aperture: 0, fall: 0, throat: null, flash: 0, blackout: 0, daylight: 0 });
    patch({ phase: 'flight', cinematic: false, camera: 'chase', helpOpen: FlightPhase.first, actions: [], hint: null });
    FlightPhase.first = false;
  }

  setThrottle(value: number): void {
    if (this.jump) return;
    this.ctx.ship.throttle = clamp(value);
    if (value > 0) this.drift = null;
  }
  setSpeed(kmPerS: number): void { this.setThrottle(speedToThrottle(Math.min(kmPerS, MAX_SPEED))); }

  engage(): void {
    const { targetId } = read();
    if (this.jump || !targetId) return;
    const { world, ship, engine } = this.ctx;
    const target = world.body(targetId);
    const voyage = new Voyage({ frame: ship.place.frame, local: ship.place.local.clone() }, target, world);
    this.jump = { voyage, clock: 0, ready: false, pose: voyage.at(0), photographed: false, closest: world.nearestSolid(ship.place).body.record.name };
    this.drift = null;
    ship.throttle = 0;
    ship.speed = 0;
    void engine.prepare(target).then(() => { if (this.jump) this.jump.ready = true; });
    patch({ jump: 'turn', arrivedId: null, navOpen: false, helpOpen: false, camera: read().camera === 'nose' ? 'nose' : 'chase' });
  }

  /** Cuts a voyage short, straight to the arrival. */
  skip(): void { if (this.jump?.ready) this.jump.clock = Math.max(this.jump.clock, this.jump.voyage.duration - 2.5); }

  /** Places the ship straight at a target; used by tests and deep links. */
  appearAt(body: Body): void {
    const { world, ship } = this.ctx;
    const { place } = new Voyage(ship.place, body, world).at(1e9);
    ship.place.frame = place.frame;
    ship.place.local.copy(place.local);
    ship.rotation.copy(lookRotation(World.between(ship.place, body.place), body.pole));
    this.arrive(body);
    this.cameraTurn.copy(ship.rotation);
  }

  act(id: string): void {
    const { ctx } = this;
    const body = this.subject();
    if (this.jump) return;
    const back = (at: Body | null) => () => new FlightPhase(ctx, at);
    if (id === 'inside') ctx.enter(new InsidePhase(ctx, this.drift?.body ?? null));
    if (!body) return;
    if (id === 'land') ctx.enter(new ExpeditionPhase(ctx, body, () => new InsidePhase(ctx, body, 'hangar')));
    if (id === 'closer') ctx.enter(new CloseupPhase(ctx, body, back(body)));
    if (id === 'plunge') ctx.enter(new PlungePhase(ctx, body, back(body)));
    if (id === 'wormhole') ctx.enter(new WormholePhase(ctx, body, back(null)));
  }

  private offer(): Action[] {
    const actions: Action[] = [];
    const body = this.subject();
    if (body && !this.jump) {
      if (Ground.has(body)) actions.push({ id: 'land', label: 'Land here', key: 'L' });
      else if (body.kind === 'planet' || body.kind === 'moon') actions.push({ id: 'closer', label: 'Fly into the clouds', key: 'L' });
      else if (body.kind === 'star') actions.push({ id: 'closer', label: 'Take the shuttle closer', key: 'L' });
      else if (body.kind === 'black_hole') actions.push({ id: 'plunge', label: 'Go inside the black hole', key: 'L' });
      else if (body.kind === 'wormhole') actions.push({ id: 'wormhole', label: 'Fly through', key: 'L' });
    }
    if (!this.jump) actions.push({ id: 'inside', label: 'Walk around the ship', key: 'I' });
    return actions;
  }

  update(dt: number): void {
    const { world, ship, input, engine, audio, models: { starship, station } } = this.ctx;
    this.clock += dt;
    world.advance(dt);
    this.flash = Math.max(this.flash - dt * 1.3, 0);

    let warp = 0, depth = 0, thrust = 0;
    if (this.jump) [warp, depth, thrust] = this.updateJump(this.jump, dt);
    else {
      this.rush *= 1 - damp(2, dt);
      const { steering } = input;
      const steered = Math.abs(steering.pitch) + Math.abs(steering.yaw) + Math.abs(steering.roll) > 0.02;
      if (input.throttle) this.setThrottle(ship.throttle + input.throttle * dt * 0.22);
      if (read().camera !== 'orbit') ship.steer(steering, dt);
      if (steered && read().camera !== 'orbit') this.drift = null;
      if (this.drift) this.updateDrift(this.drift, dt);
      else ship.fly(dt);
      thrust = ship.speed > 0.001 ? 0.35 + 0.65 * ship.throttle : 0.08;
      // Past light speed the ship rides inside its own field, thin enough to see through.
      const over = Math.log10(Math.max(ship.speed / C_KM_S, 1));
      if (over > 0.001 && this.lastOver <= 0.001) engine.captureSky();
      this.lastOver = over;
      warp = smoothstep(0, 4, over) * 0.55;
      depth = smoothstep(0, 5, over) * 0.8;
    }

    const { stage, shot } = engine;
    stage.origin.frame = ship.place.frame;
    stage.origin.local.copy(ship.place.local);
    starship.root.quaternion.copy(ship.rotation).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), ship.bank * 0.5));
    starship.update(thrust, Math.max(warp * depth, this.rush * 0.5), this.clock);
    const toStation = World.between(ship.place, world.body('iss').place);
    station.visible = toStation.length() < 60;
    if (station.visible) station.position.copy(toStation).multiplyScalar(1000);

    this.updateCamera(dt, warp * depth);
    const { body, altitude } = world.nearestSolid(ship.place);
    const subject = this.subject() ?? body;
    shot.exposure = EXPOSURE[subject.kind] ?? 1;
    // Bright worlds nearby hide faint stars, as they do to an eye or a camera.
    const glare = body.kind === 'black_hole' || body.kind === 'neutron_star' ? 0 : smoothstep(12, 1.2, (altitude + body.radius) / body.radius);
    shot.stars = lerp(1, 0.42, glare);
    shot.warp = warp;
    shot.warpDepth = depth;
    ship.forward(shot.warpAxis);
    if (this.jump) shot.warpAxis.copy(this.jump.pose.heading);
    stage.key = warp > 0.5 ? { direction: shot.warpAxis.clone(), color: new Color(0.62, 0.8, 1), intensity: 2.6 * depth } : null;
    const beta = this.jump || this.rush > 0.02 ? this.rush : ship.speed <= C_KM_S * 1.001 ? Math.min(ship.speed / C_KM_S, 0.985) : 0;
    shot.beta.copy(shot.warpAxis).multiplyScalar(beta < 0.02 || warp > 0.9 ? 0 : beta);
    shot.flash = this.flash ** 2 * 0.9;
    shot.blackout = 0;
    audio.update({ rumble: this.jump ? 0.15 + thrust * 0.35 : thrust * 0.1, hum: 0.25 + thrust * 0.3, warp: Math.min(warp * depth + this.rush * 0.35, 1), music: 0.75 - warp * 0.25 });
    this.report(subject, altitude, body);
  }
  private lastOver = 0;

  /** Returns warp cover, warp depth and engine thrust. */
  private updateJump(jump: ActiveJump, dt: number): [number, number, number] {
    const { ship, engine } = this.ctx;
    const { voyage } = jump;
    const { turn, slingshot, warp: cruise } = voyage.durations;
    const lead = turn + slingshot, before = jump.clock;
    jump.clock += dt;
    // Stay in warp until the destination is ready to be seen.
    if (!jump.ready && jump.clock > lead + cruise * 0.8) jump.clock = Math.max(lead + cruise * 0.8, before);
    const t = jump.clock, pose = voyage.at(t);
    jump.pose = pose;
    const old = { frame: ship.place.frame, local: ship.place.local.clone() };
    ship.place.frame = pose.place.frame;
    ship.place.local.copy(pose.place.local);
    if (dt > 0) ship.speed = World.between(old, ship.place).length() / dt;

    let facing = lookRotation(pose.heading, pose.up);
    if (pose.leg === 'orbit') facing = facing.slerp(lookRotation(World.between(ship.place, voyage.target.place), voyage.target.pole), smoothstep(0.35, 0.95, pose.u));
    ship.rotation.slerp(facing, pose.leg === 'turn' ? damp(1.6, dt) : pose.leg === 'warp' ? damp(6, dt) : damp(3.2, dt));

    if (!jump.photographed && t > Math.max(lead - 6, 0.5)) { jump.photographed = true; engine.captureSky(); }
    if (before < lead && t >= lead) this.flash = 1;
    if (before < lead + cruise && t >= lead + cruise) this.flash = 1;
    const tw = t - lead, left = cruise - tw;
    if (pose.leg === 'turn' || pose.leg === 'slingshot') this.rush = 0.965 * smoothstep(lead - 3.2, lead, t) ** 1.5;
    else if (pose.leg === 'orbit') this.rush = 0.93 * (1 - smoothstep(0, 0.2, pose.u)) ** 2;
    const inside = pose.leg === 'warp';
    patch({
      jump: pose.leg === 'arrived' ? 'orbit' : pose.leg, jumpProgress: clamp(t / voyage.duration),
      caption: pose.leg === 'slingshot' && pose.u < 0.45 ? `Swinging around ${jump.closest} to pick up speed.` : pose.leg === 'orbit' && pose.u < 0.5 ? LINES.orbit! : null,
    });
    if (pose.leg === 'arrived') { this.arrive(voyage.target); return [0, 0, 0.2]; }
    if (!inside) return [0, 0, pose.leg === 'turn' ? 0.3 : pose.leg === 'slingshot' ? 0.4 + 0.6 * pose.u : 0.5 * (1 - pose.u)];
    return [smoothstep(0, 0.45, tw) * smoothstep(0, 0.35, left), smoothstep(0, 1.6, tw) * smoothstep(0, 1.1, left), 1];
  }

  private arrive(body: Body): void {
    const { ship } = this.ctx;
    ship.speed = 0;
    ship.throttle = 0;
    this.jump = null;
    this.drift = { body, offset: World.between(body.place, ship.place) };
    this.visit(body);
    patch({ jump: null, jumpProgress: 0, throttle: 0, caption: null });
  }

  private updateDrift(drift: { body: Body; offset: Vector3 }, dt: number): void {
    const { ship } = this.ctx;
    const turn = new Quaternion().setFromAxisAngle(drift.body.pole, dt * 0.011);
    drift.offset.applyQuaternion(turn);
    ship.place.frame = drift.body.place.frame;
    ship.place.local.copy(drift.body.place.local).add(drift.offset);
    ship.rotation.premultiply(turn).slerp(lookRotation(drift.offset.clone().negate(), drift.body.pole), damp(0.8, dt)).normalize();
    this.cameraTurn.premultiply(turn).normalize();
    ship.speed = 0;
  }

  private updateCamera(dt: number, warp: number): void {
    const { engine: { shot }, ship, input, models: { starship } } = this.ctx;
    const { camera } = read();
    const look = input.takeLook();
    starship.root.visible = camera !== 'nose';
    const offset = new Vector3(); // metres
    if (camera === 'orbit') {
      this.orbit.yaw -= look.x * 0.006;
      this.orbit.pitch = clamp(this.orbit.pitch + look.y * 0.005, -1.4, 1.4);
      this.orbit.distance = clamp(this.orbit.distance * 1.12 ** look.zoom, 60, 1500);
      this.cameraTurn.slerp(ship.rotation, damp(5, dt));
      const { yaw, pitch, distance } = this.orbit;
      offset.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(distance).applyQuaternion(this.cameraTurn);
      lookRotation(offset.clone().negate(), new Vector3(0, 1, 0).applyQuaternion(this.cameraTurn), shot.rotation);
      shot.fov = 50 + warp * 14;
    } else {
      if (look.zoom && !this.jump) this.setThrottle(ship.throttle - look.zoom * 0.02);
      const leg = this.jump?.pose.leg;
      this.cameraTurn.slerp(ship.rotation, damp(camera === 'nose' ? 30 : leg === 'slingshot' || leg === 'orbit' ? 1.5 : 3.2, dt));
      const pull = camera === 'nose' ? 0 : 1;
      offset.set(-185 * pull, 118 * pull, 420 * pull - 104 * (1 - pull)).applyQuaternion(this.cameraTurn);
      // Aim a little above the ship so the destination owns the frame.
      shot.rotation.copy(this.cameraTurn).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.02 * pull));
      const wide = this.jump ? 50 + warp * 24 + this.rush * 14 : 50 + warp * 18;
      shot.fov += (wide - shot.fov) * damp(3, dt);
    }
    const pose = this.jump?.pose;
    const beside = pose?.leg === 'slingshot' || pose?.leg === 'turn' ? this.jump!.voyage.leaving : pose?.leg === 'orbit' ? this.jump!.voyage.target : null;
    const wanted = !beside || camera !== 'chase' ? 0 : pose!.leg === 'orbit' ? 1 - smoothstep(0.45, 0.9, pose!.u) : pose!.leg === 'turn' ? 0 : 1 - smoothstep(0.86, 1, pose!.u);
    this.scenic += (wanted - this.scenic) * damp(pose?.leg === 'warp' ? 20 : 1.4, dt);
    if (beside && this.scenic > 0.004) this.frameWorld(beside, offset, smoothstep(0, 1, this.scenic));
    shake(shot.rotation, warp * 0.0014 + this.rush ** 6 * 0.003, this.clock);
    shot.anchor.frame = ship.place.frame;
    shot.anchor.local.copy(ship.place.local);
    shot.offset.copy(offset);
  }

  /** Swings the camera above and behind the ship, tipped so the world being rounded fills the frame below. */
  private frameWorld(body: Body, offset: Vector3, k: number): void {
    const { engine: { shot }, ship } = this.ctx;
    const down = World.between(ship.place, body.place), distance = down.length();
    down.normalize();
    const ahead = ship.forward();
    const side = new Vector3().crossVectors(ahead, down).normalize();
    // Look down past the ship just steeply enough for the world's edge to sit below it.
    const slope = clamp(Math.asin(Math.min(body.radius / distance, 1)) + 0.05, 0.75, 1.4);
    const from = down.clone().multiplyScalar(-430 * Math.cos(slope)).addScaledVector(ahead, -430 * Math.sin(slope)).addScaledVector(side, 90);
    offset.lerp(from, k);
    const toShip = offset.clone().negate().normalize();
    const limb = Math.acos(clamp(toShip.dot(down), -1, 1)) - Math.asin(Math.min(body.radius / distance, 1));
    const tip = clamp(limb + 0.04, 0.06, 0.17);
    const axis = new Vector3().crossVectors(toShip, down).normalize();
    const look = toShip.applyAxisAngle(axis, tip);
    shot.rotation.slerp(lookRotation(look, down.negate()), k);
  }

  /** What the ship is at, if it is close enough to call it a visit. */
  private subject(): Body | null {
    if (this.drift) return this.drift.body;
    if (this.jump) return this.jump.voyage.target;
    const { targetId } = read();
    const candidates = [targetId, read().arrivedId].filter((id): id is string => Boolean(id)).map((id) => this.ctx.world.body(id));
    return candidates.find((b) => World.distance(this.ctx.ship.place, b.place) < b.radius * 40) ?? null;
  }

  private visit(body: Body): void {
    if (body.kind === 'wormhole') openGate(this.ctx, body);
    const { visited } = read();
    recordVisit(body.id, World.distance(this.ctx.world.body('sun').place, body.place) / KM_PER_LY);
    patch({ arrivedId: body.id, visited: visited.includes(body.id) ? visited : [...visited, body.id] });
  }

  private report(subject: Body, altitude: number, nearest: Body): void {
    if (this.clock - this.lastReport < 0.1) return;
    this.lastReport = this.clock;
    const { ship, world } = this.ctx;
    const { targetId, arrivedId, actions } = read();
    if (subject.id !== arrivedId && !this.jump && World.distance(ship.place, subject.place) < subject.radius * 12) this.visit(subject);
    const next = this.offer();
    if (JSON.stringify(next) !== JSON.stringify(actions)) patch({ actions: next });
    const readings = [{ label: 'Speed', value: formatSpeed(ship.speed) }];
    if (targetId) {
      const distance = World.distance(ship.place, world.body(targetId).place);
      readings.push({ label: `To ${world.body(targetId).record.name}`, value: formatDistance(distance) });
      if (!this.jump) readings.push(ship.speed > 0.01 ? { label: 'Arrival at this speed', value: formatDuration(distance / ship.speed) } : { label: 'Light takes', value: formatDuration(distance / C_KM_S) });
    } else readings.push({ label: `Above ${nearest.record.name}`, value: formatDistance(altitude) });
    if (!this.jump && ship.speed > C_KM_S * 0.3 && ship.speed < C_KM_S * 0.9999) {
      readings.push({ label: 'One hour aboard is', value: `${formatDuration(3600 * lorentz(ship.speed))} on Earth` });
    }
    patch({ readings, throttle: ship.throttle, braking: ship.braking && !this.drift && ship.throttle > 0 });
  }

  exit(): void {
    const { engine } = this.ctx;
    engine.stage.key = null;
    engine.stage.hide(this.ctx.models.starship.root);
    Object.assign(engine.shot, { warp: 0, warpDepth: 0, flash: 0 });
    engine.shot.beta.set(0, 0, 0);
    patch({ actions: [], jump: null, caption: null, arrivedId: null });
  }
}
