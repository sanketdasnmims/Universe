import { Quaternion, Vector3 } from 'three';
import { clamp, damp, lerp, lookRotation, smoothstep } from '../../core/math';
import { type Body, World } from '../../sim/World';
import { patch } from '../../state/store';
import { type Context, type Phase, type Script, lineAt, shake } from '../Phase';

const HORIZON = 19, CENTRE = 34, OUT = 52;
const SCRIPT: Script = [
  [1, 5.5, 'Letting go. From here on, gravity does the flying.'],
  [8, 12, 'The dark ahead is a shadow twice as wide as the hole itself.'],
  [HORIZON - 3, HORIZON - 0.3, 'Three seconds to the horizon.'],
  [HORIZON + 0.3, HORIZON + 5, 'We are inside. Nothing on the hull noticed.'],
  [HORIZON + 7, HORIZON + 12, 'All the light that will ever reach us is behind and around us.'],
  [CENTRE + 1.5, CENTRE + 7, 'Nobody knows what comes next. This part is imagined.'],
  [OUT - 5, OUT - 1.5, 'Something is letting us out.'],
];

/** Free fall through the horizon of a black hole, then somewhere nobody has seen, then back. */
export class PlungePhase implements Phase {
  private t = 0;
  private readonly from: Vector3;
  private readonly start: Quaternion;
  private readonly home: { local: Vector3; rotation: Quaternion };

  constructor(private readonly ctx: Context, private readonly hole: Body, private readonly next: () => Phase) {
    const { ship } = ctx;
    this.from = World.between(hole.place, ship.place);
    this.start = ship.rotation.clone();
    this.home = { local: ship.place.local.clone(), rotation: ship.rotation.clone() };
  }

  enter(): void {
    const { engine, models: { starship } } = this.ctx;
    engine.stage.show(starship.root);
    patch({ phase: 'plunge', cinematic: true, actions: [], arrivedId: null });
  }
  skip(): void { this.t = this.t < CENTRE ? CENTRE : OUT; }

  /** Distance from the centre in horizon radii: slow drift, long fall, then a slowed-down approach to nothing. */
  private radiusAt(t: number): number {
    const r0 = this.from.length() / this.hole.radius;
    if (t < HORIZON) return 1 + (r0 - 1) * (1 - smoothstep(-4, HORIZON, t)) ** 1.35;
    return 0.045 + 0.955 * (1 - clamp((t - HORIZON) / (CENTRE - HORIZON))) ** 1.25;
  }

  update(dt: number): void {
    const { engine, ship, audio, models: { starship } } = this.ctx;
    this.t += dt;
    const { t } = this;
    const { shot, stage } = engine;
    if (t >= OUT) { this.leave(); return; }
    const beyond = t >= CENTRE;
    const r = this.radiusAt(Math.min(t, CENTRE));
    // Climb above the disk on the way in, for the view and to keep out of the fire.
    const out = this.from.clone().normalize();
    const high = out.clone().addScaledVector(this.hole.pole, 0.95).normalize();
    const direction = out.lerp(high, smoothstep(1, 14, t)).normalize();
    direction.applyQuaternion(new Quaternion().setFromAxisAngle(this.hole.pole, 0.7 * smoothstep(0, CENTRE, t)));
    ship.place.frame = this.hole.place.frame;
    ship.place.local.copy(this.hole.place.local).addScaledVector(direction, r * this.hole.radius);
    const inward = lookRotation(direction.clone().negate(), this.hole.pole);
    // Past the horizon, look round at the shrinking window of the outside universe.
    const back = beyond ? 0 : smoothstep(HORIZON + 6, HORIZON + 12, t);
    ship.rotation.copy(this.start).slerp(inward, smoothstep(0, 4, t));
    const view = ship.rotation.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), back * 1.9));
    stage.origin.frame = ship.place.frame;
    stage.origin.local.copy(ship.place.local);
    starship.root.quaternion.copy(ship.rotation);
    // Tides: the end nearer the centre is pulled harder.
    const tide = beyond ? 0 : smoothstep(0.5, 0.06, r);
    starship.root.scale.set(1 - tide * 0.35, 1 - tide * 0.35, 1 + tide * 1.4);
    starship.update(beyond ? 0.1 : 0.15, 0.1 + tide * 0.8, t);
    shot.anchor.frame = ship.place.frame;
    shot.anchor.local.copy(ship.place.local);
    shot.offset.set(-185, 118, 420).applyQuaternion(view);
    shot.rotation.copy(view).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.02));
    shake(shot.rotation, beyond ? 0.0012 : 0.0006 + tide * 0.006 + smoothstep(4, 1, r) * 0.001, t);
    shot.fov += (50 + 24 * smoothstep(6, 1, r) - shot.fov) * damp(1.5, dt);
    shot.fall = smoothstep(0.5, 7, t);
    shot.stars = 1;
    shot.exposure = beyond ? 1 : lerp(1, 1.5, smoothstep(1.4, 0.4, r));
    shot.blackout = beyond ? Math.max(1 - smoothstep(CENTRE + 0.6, CENTRE + 2.6, t), 0) : smoothstep(CENTRE - 1.6, CENTRE - 0.1, t);
    shot.flash = smoothstep(OUT - 1.4, OUT, t) * 1.4;
    engine.showBeyond(beyond && t < OUT);
    audio.update({ rumble: beyond ? 0.1 : 0.15 + 0.6 * smoothstep(5, 0.6, r), hum: 0.35, warp: beyond ? 0.35 : tide * 0.5, music: beyond ? 1 : 0.8 - 0.5 * smoothstep(2, 0.9, r) });
    patch({
      caption: lineAt(SCRIPT, t),
      readings: beyond ? [] : [
        { label: 'Distance from centre', value: `${r.toFixed(r < 2 ? 2 : 1)} horizon radii` },
        { label: r > 1 ? 'Fall speed' : 'Way out', value: r > 1 ? `${(Math.min(Math.sqrt(1 / r) * shot.fall, 1) * 100).toFixed(0)}% of light` : 'none' },
      ],
    });
  }

  private leave(): void {
    const { ship } = this.ctx;
    ship.place.local.copy(this.home.local);
    ship.rotation.copy(this.home.rotation);
    ship.speed = 0;
    this.ctx.enter(this.next());
    patch({ arrivedId: this.hole.id });
  }

  exit(): void {
    const { engine, models: { starship } } = this.ctx;
    engine.showBeyond(false);
    starship.root.scale.setScalar(1);
    engine.stage.hide(starship.root);
    Object.assign(engine.shot, { fall: 0, blackout: 0, flash: 0 });
    patch({ caption: null, readings: [] });
  }
}
