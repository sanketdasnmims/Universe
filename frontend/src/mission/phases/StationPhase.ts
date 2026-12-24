import { Group, Quaternion, Vector3 } from 'three';
import { lerp, perpendicular, smoothstep } from '../../core/math';
import { EARTH_RADIUS_KM } from '../../core/units';
import { PORT_HEIGHT, STATION_PORT } from '../../render/models/station';
import { World } from '../../sim/World';
import { patch } from '../../state/store';
import { type Context, type Phase, type Script, aim, basis, lineAt } from '../Phase';

const DOCKED_AT = 31;
const NOSE = 48.8; // from the upper stage's base to its docking ring
const SCRIPT: Script = [
  [1.5, 6, 'International Space Station, four hundred kilometres up.'],
  [10, 14, 'On the docking corridor. Two hundred metres.'],
  [20, 24, 'Ten metres. Slow and steady.'],
  [DOCKED_AT, DOCKED_AT + 4, 'Contact and capture. We are docked.'],
];

/** Puts the station on a sunlit stretch of orbit; returns its world axes: forward, across, outward. */
export function parkStation(ctx: Context): { forward: Vector3; across: Vector3; outward: Vector3; sunny: number } {
  const { world } = ctx;
  const earth = world.body('earth');
  const sun = World.between(earth.place, world.body('sun').place).normalize();
  const side = new Vector3().crossVectors(earth.pole, sun).normalize();
  const outward = sun.clone().multiplyScalar(0.5).addScaledVector(side, -0.78).addScaledVector(earth.pole, 0.36).normalize();
  const forward = side.clone().addScaledVector(outward, -side.dot(outward)).normalize();
  // Pass over north-east Africa and the Red Sea.
  const u = perpendicular(earth.pole), v = new Vector3().crossVectors(earth.pole, u);
  earth.spin = Math.atan2(outward.dot(v), outward.dot(u)) - 0.62;
  const across = new Vector3().crossVectors(outward, forward);
  world.body('iss').place.local.copy(earth.place.local).addScaledVector(outward, EARTH_RADIUS_KM + 420);
  // Which side of the station the Sun is on, for cameras that want to see it lit.
  return { forward, across, outward, sunny: across.dot(sun) > 0 ? 1 : -1 };
}

/** Rendezvous, docking, and a pause to take in the view. */
export class StationPhase implements Phase {
  private t = 0;
  private sunny = 1;
  private turn = new Quaternion();
  private readonly capsule = new Group();
  constructor(private readonly ctx: Context) {}

  enter(): void {
    const { engine, world, models: { rocket, station } } = this.ctx;
    const axes = parkStation(this.ctx);
    this.sunny = axes.sunny;
    this.turn = basis(axes.forward, axes.across, axes.outward);
    const iss = world.body('iss');
    engine.stage.origin.frame = iss.place.frame;
    engine.stage.origin.local.copy(iss.place.local);
    engine.stage.frameShadows(75);
    station.quaternion.copy(this.turn);
    station.position.set(0, 0, 0);
    // The ship is built nose-up; here its nose leads, facing the station.
    rocket.ship.position.set(0, -NOSE, 0);
    this.capsule.add(rocket.ship);
    this.capsule.quaternion.copy(this.turn).multiply(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(-1, 0, 0)));
    engine.stage.show(station, this.capsule);
    void engine.prepare(world.body('moon'));
    patch({ phase: 'approach', cinematic: true });
  }

  update(dt: number): void {
    const { engine, audio, world } = this.ctx;
    this.t += dt;
    const t = this.t;
    world.advance(dt);
    const gap = 240 * (1 - smoothstep(-6, DOCKED_AT, t)) ** 1.5;
    const local = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(this.turn);
    this.capsule.position.copy(local(STATION_PORT + gap, 0, PORT_HEIGHT));
    const lit = (x: number, y: number, z: number) => local(x, -y * this.sunny, z);
    const up = local(0, 0, 1);
    const docked = t > DOCKED_AT + 2;

    if (t < 9.5) {
      const k = t / 9.5;
      aim(engine, lit(lerp(118, 92, k), lerp(-108, -92, k), lerp(46, 34, k)), local(16, 0, -6), up, 46);
    } else if (t < 18.5) {
      aim(engine, lit(STATION_PORT + gap + 84, 17, 14), local(0, 0, -4), up, 38);
    } else if (t < DOCKED_AT + 2) {
      const k = (t - 18.5) / (DOCKED_AT - 16.5);
      aim(engine, lit(STATION_PORT + 13 - 5 * k, -29 + 8 * k, 4), local(STATION_PORT + 5 - 3 * k, 0, PORT_HEIGHT), up, 42);
    } else {
      const s = t - DOCKED_AT - 2;
      const a = -0.72 + s * 0.022;
      aim(engine, lit(12 + Math.cos(a) * 128, Math.sin(a) * 128, 46 + 6 * Math.sin(s * 0.05)), local(12, 0, -4), up, 44);
    }
    const { shot } = engine;
    shot.exposure = 0.85;
    shot.stars = 0.55;
    shot.blackout = 1 - smoothstep(0, 1.4, t);
    audio.update({ rumble: 0, hum: 0.25, warp: 0, music: 0.75 });
    patch({
      phase: docked ? 'docked' : 'approach',
      cinematic: !docked,
      caption: lineAt(SCRIPT, t),
      readings: docked
        ? [{ label: 'Altitude', value: '420 km' }, { label: 'Orbital speed', value: '27,600 km/h' }]
        : [{ label: 'Range', value: `${gap.toFixed(gap < 20 ? 1 : 0)} m` }, { label: 'Closing', value: `${Math.max(gap / 40, 0.05).toFixed(2)} m/s` }],
    });
  }

  act(id: string): void { if (id === 'board') this.ctx.go('transfer'); }
  skip(): void { this.ctx.go('transfer'); }

  exit(): void {
    this.ctx.engine.stage.hide(this.capsule);
    patch({ readings: [], caption: null });
  }
}
