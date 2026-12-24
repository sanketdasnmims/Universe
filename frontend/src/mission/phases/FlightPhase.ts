import { Quaternion, Vector3 } from 'three';
import { recordVisit } from '../../core/api';
import { clamp, damp, lerp, lookRotation, smoothstep } from '../../core/math';
import { C_KM_S, KM_PER_LY, formatDistance, formatDuration, formatSpeed, lorentz } from '../../core/units';
import { MAX_SPEED, speedToThrottle } from '../../sim/Ship';
import { type Jump, placeOnJump, planJump } from '../../sim/WarpDrive';
import { type Body, World } from '../../sim/World';
import { patch, read } from '../../state/store';
import { type Context, type Phase, shake } from '../Phase';

const ALIGN = 2.4, CHARGE = 2.0, EXIT = 1.4;
const EXPOSURE: Partial<Record<string, number>> = { galaxy: 1.12, nebula: 1.25, black_hole: 1.0, star: 0.62, neutron_star: 1, planet: 0.95, moon: 0.95 };

interface ActiveJump { plan: Jump; clock: number; from: Quaternion; ready: boolean }

/** Open flight: the player steers, or the warp drive carries the ship to a chosen target. */
export class FlightPhase implements Phase {
  private clock = 0;
  private jump: ActiveJump | null = null;
  /** After arriving, the ship drifts around its target until the player takes over. */
  private drift: { body: Body; offset: Vector3 } | null = null;
  private readonly orbit = { yaw: 0.6, pitch: 0.18, distance: 380 };
  private readonly cameraTurn = new Quaternion();
  private lastReport = 0;
  private arrivalFlash = 0;

  constructor(private readonly ctx: Context) {}

  enter(): void {
    const { engine, ship, input, models: { starship } } = this.ctx;
    engine.stage.show(starship.root);
    engine.stage.frameShadows(110);
    starship.root.position.set(0, 0, 0);
    this.cameraTurn.copy(ship.rotation);
    input.takeLook();
    patch({ phase: 'flight', cinematic: false, camera: 'chase', helpOpen: true });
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
    const plan = planJump(ship.place, target, world);
    this.jump = { plan, clock: 0, from: ship.rotation.clone(), ready: false };
    this.drift = null;
    ship.throttle = 0;
    ship.speed = 0;
    void engine.prepare(target).then(() => { if (this.jump) this.jump.ready = true; });
    patch({ jump: 'align', arrivedId: null, navOpen: false, helpOpen: false });
  }

  /** Places the ship straight at a target; used by tests and deep links. */
  appearAt(body: Body): void {
    const { world, ship } = this.ctx;
    placeOnJump(planJump(ship.place, body, world), 1, ship.place);
    this.arrive(body);
    this.cameraTurn.copy(ship.rotation);
  }

  update(dt: number): void {
    const { world, ship, input, engine, audio, models: { starship, station } } = this.ctx;
    this.clock += dt;
    world.advance(dt);
    this.arrivalFlash = Math.max(this.arrivalFlash - dt / EXIT, 0);

    let warp = this.arrivalFlash ** 2 * 0.8, thrust = 0;
    if (this.jump) warp = this.updateJump(this.jump, dt);
    else {
      const { steering } = input;
      const steered = Math.abs(steering.pitch) + Math.abs(steering.yaw) + Math.abs(steering.roll) > 0.02;
      if (input.throttle) this.setThrottle(ship.throttle + input.throttle * dt * 0.22);
      if (read().camera !== 'orbit') ship.steer(steering, dt);
      if (steered && read().camera !== 'orbit') this.drift = null;
      if (this.drift) this.updateDrift(this.drift, dt);
      else ship.fly(dt);
      thrust = ship.speed > 0.001 ? 0.35 + 0.65 * ship.throttle : 0.08;
      // Past light speed the ship rides inside its own field.
      warp = Math.max(warp, smoothstep(0, 5, Math.log10(Math.max(ship.speed / C_KM_S, 1))) * 0.4 + (ship.speed > C_KM_S * 1.001 ? 0.1 : 0));
    }

    const { stage, shot } = engine;
    stage.origin.frame = ship.place.frame;
    stage.origin.local.copy(ship.place.local);
    starship.root.quaternion.copy(ship.rotation).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), ship.bank * 0.5));
    starship.update(this.jump ? 0.6 : thrust, warp, this.clock);
    const toStation = World.between(ship.place, world.body('iss').place);
    station.visible = toStation.length() < 60;
    if (station.visible) station.position.copy(toStation).multiplyScalar(1000);

    this.updateCamera(dt, warp);
    const { body, altitude } = world.nearestSolid(ship.place);
    const subject = this.subject() ?? body;
    shot.exposure = EXPOSURE[subject.kind] ?? 1;
    // Bright worlds nearby hide faint stars, as they do to an eye or a camera.
    const glare = body.kind === 'black_hole' || body.kind === 'neutron_star' ? 0 : smoothstep(12, 1.2, (altitude + body.radius) / body.radius);
    shot.stars = lerp(1, 0.42, glare);
    shot.warp = warp;
    ship.forward(shot.warpAxis);
    const beta = this.jump ? 0 : ship.speed <= C_KM_S * 1.001 ? Math.min(ship.speed / C_KM_S, 0.985) : 0;
    shot.beta.copy(shot.warpAxis).multiplyScalar(beta < 0.02 ? 0 : beta);
    shot.flash = this.arrivalFlash ** 3 * 0.5;
    shot.blackout = 0;
    audio.update({ rumble: this.jump ? 0.2 + warp * 0.3 : thrust * 0.1, hum: 0.25 + thrust * 0.3, warp: Math.min(warp * 0.9, 1), music: 0.7 - warp * 0.3 });
    this.report(subject, altitude, body);
  }

  /** Returns the warp field strength. */
  private updateJump(jump: ActiveJump, dt: number): number {
    const { ship } = this.ctx;
    const { plan } = jump;
    jump.clock += dt;
    const t = jump.clock;
    const heading = lookRotation(plan.path, new Vector3(0, 1, 0).applyQuaternion(jump.from));
    if (t < ALIGN) {
      ship.rotation.copy(jump.from).slerp(heading, smoothstep(0, ALIGN, t));
      patch({ jump: 'align', jumpProgress: 0 });
      return 0;
    }
    if (t < ALIGN + CHARGE || !jump.ready) {
      // Hold here until the destination is ready to be seen.
      if (t >= ALIGN + CHARGE) jump.clock = ALIGN + CHARGE - 0.001;
      ship.rotation.copy(heading);
      patch({ jump: 'charge' });
      return 0.28 * smoothstep(ALIGN, ALIGN + CHARGE, t) ** 2;
    }
    const u = (t - ALIGN - CHARGE) / plan.duration;
    const before = ship.place.local.clone();
    const frame = ship.place.frame;
    placeOnJump(plan, u, ship.place);
    if (dt > 0) ship.speed = World.between({ frame, local: before }, ship.place).length() / dt;
    if (u >= 1) {
      this.arrive(plan.target);
      this.arrivalFlash = 1;
      return 1;
    }
    const facing = lookRotation(World.between(ship.place, plan.target.place), plan.target.pole);
    ship.rotation.copy(heading).slerp(facing, smoothstep(0.8, 1, u));
    patch({ jump: 'warp', jumpProgress: u });
    return 0.28 + 0.72 * smoothstep(0, 0.1, u) - 0.15 * smoothstep(0.85, 1, u);
  }

  private arrive(body: Body): void {
    const { ship } = this.ctx;
    const offset = World.between(body.place, ship.place);
    ship.rotation.copy(lookRotation(offset.clone().negate(), body.pole));
    ship.speed = 0;
    ship.throttle = 0;
    this.jump = null;
    this.drift = { body, offset };
    this.visit(body);
    patch({ jump: null, jumpProgress: 0, throttle: 0 });
  }

  private updateDrift(drift: { body: Body; offset: Vector3 }, dt: number): void {
    const { ship } = this.ctx;
    const turn = new Quaternion().setFromAxisAngle(drift.body.pole, dt * 0.011);
    drift.offset.applyQuaternion(turn);
    ship.place.frame = drift.body.place.frame;
    ship.place.local.copy(drift.body.place.local).add(drift.offset);
    ship.rotation.premultiply(turn).normalize();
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
      this.orbit.distance = clamp(this.orbit.distance * 1.12 ** look.zoom, 130, 1500);
      this.cameraTurn.slerp(ship.rotation, damp(5, dt));
      const { yaw, pitch, distance } = this.orbit;
      offset.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(distance).applyQuaternion(this.cameraTurn);
      lookRotation(offset.clone().negate(), new Vector3(0, 1, 0).applyQuaternion(this.cameraTurn), shot.rotation);
      shot.fov = 50 + warp * 14;
    } else {
      if (look.zoom && !this.jump) this.setThrottle(ship.throttle - look.zoom * 0.02);
      this.cameraTurn.slerp(ship.rotation, damp(camera === 'nose' ? 30 : 3.2, dt));
      const pull = camera === 'nose' ? 0 : 1;
      offset.set(-185 * pull, 118 * pull, 420 * pull - 104 * (1 - pull)).applyQuaternion(this.cameraTurn);
      // Aim a little above the ship so the destination owns the frame.
      shot.rotation.copy(this.cameraTurn).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.02 * pull));
      shot.fov += ((this.jump ? 50 + warp * 26 : 50 + warp * 18) - shot.fov) * damp(3, dt);
    }
    shake(shot.rotation, warp * 0.0014, this.clock);
    shot.anchor.frame = ship.place.frame;
    shot.anchor.local.copy(ship.place.local);
    shot.offset.copy(offset);
  }

  /** What the ship is at, if it is close enough to call it a visit. */
  private subject(): Body | null {
    if (this.drift) return this.drift.body;
    if (this.jump) return this.jump.plan.target;
    const { targetId } = read();
    const candidates = [targetId, read().arrivedId].filter((id): id is string => Boolean(id)).map((id) => this.ctx.world.body(id));
    return candidates.find((b) => World.distance(this.ctx.ship.place, b.place) < b.radius * 40) ?? null;
  }

  private visit(body: Body): void {
    const { visited } = read();
    recordVisit(body.id, World.distance(this.ctx.world.body('sun').place, body.place) / KM_PER_LY);
    patch({ arrivedId: body.id, visited: visited.includes(body.id) ? visited : [...visited, body.id] });
  }

  private report(subject: Body, altitude: number, nearest: Body): void {
    if (this.clock - this.lastReport < 0.1) return;
    this.lastReport = this.clock;
    const { ship, world } = this.ctx;
    const { targetId, arrivedId } = read();
    if (subject.id !== arrivedId && !this.jump && World.distance(ship.place, subject.place) < subject.radius * 12) this.visit(subject);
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

  exit(): void { this.ctx.engine.stage.hide(this.ctx.models.starship.root); }
}
