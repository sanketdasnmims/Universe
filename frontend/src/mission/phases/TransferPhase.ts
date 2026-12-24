import { Quaternion, Vector3 } from 'three';
import { lerp, smoothstep } from '../../core/math';
import { patch } from '../../state/store';
import { type Context, type Phase, type Script, aim, basis, lineAt } from '../Phase';
import { parkStation } from './StationPhase';

const END = 27;
const SCRIPT: Script = [
  [1.5, 6.5, 'Meridian. Two hundred metres of ship, and the first with a warp drive.'],
  [10, 14, 'Field coils charging. All decks report ready.'],
  [18, 22, 'Station, Meridian is clear and moving out.'],
  [22.5, 26.5, 'Helm is yours, Captain.'],
];

/** Boarding the warp ship and easing away from the station. */
export class TransferPhase implements Phase {
  private t = 0;
  private turn = new Quaternion();
  constructor(private readonly ctx: Context) {}

  enter(): void {
    const { engine, world, models: { station, starship } } = this.ctx;
    const { forward, across, outward } = parkStation(this.ctx);
    this.turn = basis(forward, across, outward);
    const iss = world.body('iss');
    engine.stage.origin.frame = iss.place.frame;
    engine.stage.origin.local.copy(iss.place.local);
    engine.stage.frameShadows(130);
    station.quaternion.copy(this.turn);
    station.position.set(0, 0, 0);
    // The model's nose is -z and its top +y.
    starship.root.quaternion.copy(basis(across.clone().negate(), outward, forward.clone().negate()));
    engine.stage.show(station, starship.root);
    patch({ phase: 'transfer', cinematic: true });
  }

  update(dt: number): void {
    const { engine, audio, world, ship, models: { starship } } = this.ctx;
    this.t += dt;
    const t = this.t;
    world.advance(dt);
    const local = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(this.turn);
    const power = smoothstep(9, 16, t);
    const travel = Math.max(t - 15, 0) ** 2 * 3.2;
    const at = local(420 + travel, 60, 40);
    starship.root.position.copy(at);
    starship.update(power * 0.9, 0, t);
    const near = (x: number, y: number, z: number) => at.clone().add(local(x, y, z));
    const up = local(0, 0, 1);

    if (t < 8) {
      const k = t / 8;
      aim(engine, local(lerp(-28, -14, k), lerp(-74, -62, k), 33), local(330, 48, 30), up, 40);
    } else if (t < 15.5) {
      const k = (t - 8) / 7.5;
      aim(engine, near(lerp(150, 20, k), lerp(-86, -104, k), lerp(20, 44, k)), near(lerp(40, -10, k), 0, 0), up, 48);
    } else {
      // Settle into the chase position the player will fly from.
      const k = smoothstep(17, END, t);
      aim(engine, near(lerp(-190, -420, k), lerp(-120, 185, k), lerp(-8, 118, k)), near(lerp(0, 300, k), lerp(0, 185, k), lerp(0, 104, k)), up, lerp(46, 50, k));
    }
    const { shot } = engine;
    shot.exposure = 0.85;
    shot.stars = 0.55;
    shot.blackout = 1 - smoothstep(0, 1.3, t);
    audio.update({ rumble: power * 0.12, hum: 0.2 + 0.5 * power, warp: 0, music: 0.8 });
    patch({ caption: lineAt(SCRIPT, t) });

    ship.place.frame = engine.stage.origin.frame;
    ship.place.local.copy(engine.stage.origin.local).addScaledVector(at, 0.001);
    ship.rotation.copy(starship.root.quaternion);
    if (t > END) this.ctx.go('flight');
  }

  exit(): void { patch({ caption: null }); }

  skip(): void { this.finish(); }

  /** Used when the player skips ahead: leaves the ship where the scene would have ended. */
  finish(): void { this.t = Math.max(this.t, END - 0.01); this.update(0.02); }
}
