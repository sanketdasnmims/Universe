import { type Group, Quaternion, Vector3 } from 'three';
import { clamp, lerp, smoothstep } from '../../core/math';
import { EARTH_RADIUS_KM } from '../../core/units';
import { Plume } from '../../render/effects/Exhaust';
import { type LaunchSite, createLaunchSite } from '../../render/models/launchSite';
import { BOOSTER_LENGTH } from '../../render/models/rocket';
import { World } from '../../sim/World';
import { patch } from '../../state/store';
import { Boarding } from './Boarding';
import { type Context, type Phase, type Script, aim, basis, lineAt, shake } from '../Phase';

const SITE = { lat: 28.6, lon: -80.6 };
const PAD_ALTITUDE_KM = 0.03;
const COUNT = 10;
const STAGING = 44;
const END = 72;

const SCRIPT: Script = [
  [-9.5, -6.5, 'Ascender is on internal power.'],
  [-3.4, -0.6, 'Ignition sequence start.'],
  [0.4, 4, 'Liftoff.'],
  [15, 19, 'Vehicle is supersonic.'],
  [30, 34, 'Sky going dark. Throttle up.'],
  [STAGING - 1, STAGING + 4, 'Stage separation. Upper stage ignition.'],
  [62, 68, 'Orbit. Welcome to space.'],
];

/** Seconds since liftoff to kilometres up. Compressed: a real ascent takes about nine minutes. */
export const altitudeAt = (t: number): number => (t <= 0 ? 0 : 0.0032 * t * t + 402 * smoothstep(9, 72, t) ** 3);
const pitchAt = (t: number): number => 1.5 * smoothstep(9, 62, t);
const downrangeAt = (t: number): number => 1500 * smoothstep(14, 85, t) ** 3;

/** Pad to orbit. */
export class LaunchPhase implements Phase {
  private readonly site: LaunchSite = createLaunchSite();
  private readonly boosterPlume = new Plume(4.2, 150);
  private readonly shipPlume = new Plume(3.4, 110);
  private readonly boarding: Boarding;
  private aboard = false;
  private clock = 0;
  /** Seconds relative to liftoff; null until the captain says go. */
  private t: number | null = null;
  private lastTrail = 0;
  private readonly up = new Vector3();
  private readonly east = new Vector3();
  private readonly south = new Vector3();
  private readonly siteTurn = new Quaternion();

  constructor(private readonly ctx: Context) {
    this.boarding = new Boarding(ctx, ctx.models.rocket);
    this.site.root.add(this.boarding.cast);
  }

  enter(): void {
    const { engine, world, models: { rocket, smoke } } = this.ctx;
    this.orientEarth();
    engine.stage.origin.frame = world.body('earth').place.frame;
    engine.stage.frameShadows(150);
    rocket.booster.position.set(0, 0, 0);
    rocket.booster.rotation.set(0, 0, 0);
    rocket.booster.add(this.boosterPlume.root);
    rocket.ship.position.set(0, BOOSTER_LENGTH, 0);
    rocket.ship.add(this.shipPlume.root);
    this.site.root.add(smoke.root);
    engine.stage.show(this.site.root, rocket.root);
    patch({ phase: 'pad', cinematic: false, caption: null, countdown: null });
  }

  /** Turns the planet so the Cape sees a low morning Sun. */
  private orientEarth(): void {
    const { world } = this.ctx;
    const earth = world.body('earth');
    const sun = World.between(earth.place, world.body('sun').place).normalize();
    let best = Infinity, morning = 0;
    for (let i = 0; i < 720; i++) {
      const spin = (i / 720) * Math.PI * 2;
      this.locate(spin);
      const error = Math.abs(this.up.dot(sun) - 0.2) + (this.east.dot(sun) < 0 ? 9 : 0);
      if (error < best) { best = error; morning = spin; }
    }
    this.locate(morning);
  }

  private locate(spin: number): void {
    const earth = this.ctx.world.body('earth');
    earth.spin = spin;
    const lat = (SITE.lat * Math.PI) / 180, lon = (SITE.lon * Math.PI) / 180;
    this.up.set(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)).applyMatrix3(earth.axes());
    this.east.crossVectors(earth.pole, this.up).normalize();
    this.south.crossVectors(this.east, this.up);
    this.siteTurn.copy(basis(this.east, this.up, this.south));
  }

  /** Starts with the walk to the rocket. */
  launch(): void {
    if (this.aboard || this.t !== null) return;
    this.aboard = true;
    this.boarding.begin();
  }
  private count(): void {
    this.aboard = false;
    this.boarding.unstrap();
    this.ctx.engine.shot.aperture = 0;
    this.t = -COUNT;
    this.clock = Math.max(this.clock, 3);
    patch({ phase: 'ascent', cinematic: true, actions: [], hint: null, visor: false, caption: null });
  }
  act(id: string): void { this.boarding.act(id); }
  skip(): void {
    if (this.aboard) this.boarding.skip();
    else if (this.t === null) this.count();
    else this.ctx.go('approach');
  }

  update(dt: number): void {
    const { engine, audio, world, models: { rocket, smoke } } = this.ctx;
    const { stage, shot } = engine;
    this.clock += dt;
    if (this.t !== null) this.t += dt;
    const t = this.t ?? -COUNT;
    const flying = Math.max(t, 0);
    const altitude = altitudeAt(flying), pitch = pitchAt(flying), arc = downrangeAt(flying) / EARTH_RADIUS_KM;

    // Where the vehicle is and which way it points.
    const radial = this.up.clone().multiplyScalar(Math.cos(arc)).addScaledVector(this.east, Math.sin(arc));
    const ahead = this.east.clone().multiplyScalar(Math.cos(arc)).addScaledVector(this.up, -Math.sin(arc));
    const axis = radial.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(ahead, Math.sin(pitch));
    const earth = world.body('earth');
    stage.origin.local.copy(earth.place.local).addScaledVector(radial, EARTH_RADIUS_KM + PAD_ALTITUDE_KM + altitude);
    rocket.root.quaternion.copy(basis(this.south.clone().cross(axis).negate(), axis, this.south));
    this.site.root.position.copy(earth.place.local).addScaledVector(this.up, EARTH_RADIUS_KM + PAD_ALTITUDE_KM).sub(stage.origin.local).multiplyScalar(1000);
    this.site.root.quaternion.copy(this.siteTurn);
    rocket.root.position.copy(axis).multiplyScalar(3.4);

    // Fire.
    const first = t < STAGING ? smoothstep(-3, -1.2, t) : 0;
    const second = smoothstep(STAGING + 1.4, STAGING + 2.4, t) * (1 - smoothstep(END - 9, END - 8, t));
    const vacuum = smoothstep(12, 85, altitude);
    this.boosterPlume.update(first, vacuum, this.clock);
    this.shipPlume.update(second, 1, this.clock);
    this.separate(t);
    this.smokeScreen(t, dt, axis, first);

    const turnBack = this.siteTurn.clone().invert();
    const sunLocal = stage.sunDirection.clone().applyQuaternion(turnBack);
    const fire = this.site.root.position.clone().negate().applyQuaternion(turnBack);
    this.site.update(sunLocal, 1 - smoothstep(16, 46, altitude), first * Math.exp(-altitude * 6), this.clock);
    smoke.update(stage.sunDirection, fire, first, this.clock);
    this.site.arm.rotation.y = -1.7 * smoothstep(-7, -3, t);

    shot.daylight = 1 - smoothstep(4, 70, altitude);
    shot.stars = smoothstep(25, 110, altitude) * 0.8 + 0.0;
    shot.exposure = lerp(0.92, 0.85, smoothstep(10, 100, altitude));
    this.breathe(t, dt);
    if (this.aboard) {
      this.boarding.update(dt, this.site.root.position, this.siteTurn);
      if (this.boarding.finished) this.count();
      return;
    }
    this.film(t, axis, radial, first, dt);
    shot.flash = 0.35 * Math.max(0, 1 - Math.abs(t - STAGING) / 0.35);
    shot.blackout = Math.max(smoothstep(END - 1.2, END, t), this.t === null ? 1 - smoothstep(0, 2, this.clock) : 0);

    audio.update({ rumble: t < STAGING ? first * (1 - 0.75 * vacuum) : second * 0.25, hum: 0.05, warp: 0, music: 0.35 + 0.4 * smoothstep(45, 62, t) });
    if (this.t === null) return;
    const speed = altitude > 0 ? 7.66 * smoothstep(-6, 70, t) ** 2.2 : 0;
    patch({
      countdown: t < 0 ? Math.ceil(-t) : null,
      caption: lineAt(SCRIPT, t),
      readings: t < 0 ? [] : [
        { label: 'Altitude', value: altitude < 10 ? `${altitude.toFixed(1)} km` : `${Math.round(altitude)} km` },
        { label: 'Speed', value: `${Math.round(speed * 3600).toLocaleString('en-US')} km/h` },
      ],
    });
    if (t > END) this.ctx.go('approach');
  }

  private separate(t: number): void {
    const { booster } = this.ctx.models.rocket;
    const s = Math.max(t - STAGING, 0);
    booster.position.set(s * s * 0.12, -(s * 3 + s * s * 2.2), 0);
    booster.rotation.set(0, 0, -s * 0.045);
    booster.visible = s < 26;
  }

  private smokeScreen(t: number, dt: number, axis: Vector3, power: number): void {
    const { smoke } = this.ctx.models;
    if (power <= 0) return;
    const altitude = altitudeAt(Math.max(t, 0)) * 1000;
    if (altitude < 260) {
      // Exhaust hits the deck and the trench throws it east and west.
      const n = Math.random() < (dt * 55) % 1 ? Math.floor(dt * 55) + 1 : Math.floor(dt * 55);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, reach = 8 + Math.random() * 14;
        const out = (34 + Math.random() * 52) * (Math.abs(Math.cos(a)) * 0.6 + 0.55) * (1 - altitude / 420);
        smoke.emit(
          new Vector3(Math.cos(a) * reach, 1 + Math.random() * 4, Math.sin(a) * reach),
          new Vector3(Math.cos(a) * out, 3 + Math.random() * 11, Math.sin(a) * out * (Math.sin(a) > 0 ? 0.16 : 0.5)),
          11 + Math.random() * 11, 6 + Math.random() * 6, 9 + Math.random() * 6, 0.35, this.clock,
        );
      }
    }
    if (altitude > 40 && altitude < 24_000) {
      // A column of cloud left standing in the sky, spaced by distance rather than time.
      const spacing = 9 + altitude * 0.009;
      const tail = this.site.root.position.clone().negate().addScaledVector(axis, -55).applyQuaternion(this.siteTurn.clone().invert());
      while (this.lastTrail < altitude) {
        this.lastTrail += spacing;
        const back = (altitude - this.lastTrail);
        smoke.emit(tail.clone().add(new Vector3((Math.random() - 0.5) * 5, -back, (Math.random() - 0.5) * 5)),
          new Vector3((Math.random() - 0.5) * 5, -9, (Math.random() - 0.5) * 5), 26, 5 + altitude * 0.004, 3.5 + altitude * 0.0016, 1.2, this.clock);
      }
    }
  }

  private riding = false;

  /** Cold propellant makes the parked rocket steam. */
  private breathe(t: number, dt: number): void {
    if (t > -1.5 || Math.random() > dt * 34) return;
    const a = Math.random() * 6.283, y = 8 + Math.random() * 74;
    this.ctx.models.smoke.emit(new Vector3(Math.cos(a) * 4.5, y, Math.sin(a) * 4.5), new Vector3(1.6 + Math.cos(a) * 1.1, -1.7 - Math.random(), 0.9 + Math.sin(a) * 1.1), 5.5, 0.9, 1.5, 0, this.clock);
  }

  /** The shot list. Offsets are metres in site axes: east, up, south. */
  private film(t: number, axis: Vector3, radial: Vector3, power: number, dt: number): void {
    const { engine } = this.ctx;
    const pad = this.site.root.position;
    const at = (x: number, y: number, z: number) => pad.clone().add(new Vector3(x, y, z).applyQuaternion(this.siteTurn));
    const along = (d: number) => axis.clone().multiplyScalar(d);
    const side = this.south, up = this.up;
    let rattle = 0;
    if (this.riding && t >= 31) { this.riding = false; this.boarding.unstrap(); }

    if (t < -5.5) {
      const a = 2.42 + this.clock * 0.012;
      aim(engine, at(Math.cos(a) * 265, 16 + this.clock * 0.25, Math.sin(a) * 265), at(0, 66, 0), up, 40);
    } else if (t < 1.6) {
      aim(engine, at(-30, 9, 96), at(1, 21 + smoothstep(-1, 1.6, t) * 8, 0), up, 46);
      rattle = power * 0.006;
    } else if (t < 7) {
      const target = pad.clone().negate().add(along(34)).applyQuaternion(this.siteTurn.clone().invert());
      aim(engine, at(46, 6, 190), at(target.x, target.y * 0.92, target.z), up, 52);
      rattle = 0.004;
    } else if (t < 14) {
      aim(engine, at(-15.5, 137, 15).lerp(at(-44, 142, 40), 0.35), along(20), up, 55);
      rattle = 0.003;
    } else if (t < 22) {
      aim(engine, at(5200, 260, 7400), along(10 - (t - 14) * 4), up, 3.4);
      rattle = 0.00022;
    } else if (t >= 25.5 && t < 31) {
      this.riding = true;
      this.boarding.strapped(dt, t - 25.5, 1);
      return;
    } else if (t < 31) {
      const k = (t - 22) / 9;
      aim(engine, along(-60 + k * 30).addScaledVector(side, 120 - k * 20).addScaledVector(this.east, 70 - 40 * k), along(48), radial, 48);
      rattle = 0.0025;
    } else if (t < STAGING - 2) {
      const out = new Vector3().crossVectors(axis, side);
      aim(engine, along(92).addScaledVector(out, 7.5).addScaledVector(side, 5), along(-60).addScaledVector(out, 26), out, 68);
      rattle = 0.0016;
    } else if (t < STAGING + 10) {
      const k = (t - STAGING + 2) / 12;
      aim(engine, along(72 + 30 * k).addScaledVector(side, 105 + 30 * k).addScaledVector(radial, 26), along(62 - 10 * smoothstep(0.1, 0.7, k)), radial, 50);
      rattle = 0.001;
    } else {
      const k = (t - STAGING - 10) / (END - STAGING - 10);
      const a = 2.5 - k * 0.7;
      const ahead = new Vector3().crossVectors(radial, side).negate();
      const from = along(85).addScaledVector(ahead, Math.cos(a) * 120).addScaledVector(side, Math.sin(a) * 120).addScaledVector(radial, 30 - 16 * k);
      aim(engine, from, along(84).addScaledVector(radial, 6), radial, 44);
    }
    shake(engine.shot.rotation, rattle * clamp(power + 0.2), this.clock);
  }

  exit(): void {
    const { engine, models: { rocket } } = this.ctx;
    this.boosterPlume.root.removeFromParent();
    this.shipPlume.root.removeFromParent();
    this.boarding.unstrap();
    this.boarding.cabin.root.removeFromParent();
    engine.stage.hide(this.site.root as Group, rocket.root);
    Object.assign(engine.shot, { daylight: 0, flash: 0, stars: 1 });
    patch({ countdown: null, readings: [] });
  }
}
