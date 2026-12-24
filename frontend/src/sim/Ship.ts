import { Quaternion, Vector3 } from 'three';
import { clamp, damp } from '../core/math';
import { C_KM_S, KM_PER_LY } from '../core/units';
import { type Place, World } from './World';

export const MAX_SPEED = 2e7 * KM_PER_LY; // km/s
export const SPEED_PRESETS: { label: string; speed: number }[] = [
  { label: 'Orbital', speed: 30 },
  { label: '10% c', speed: 0.1 * C_KM_S },
  { label: '90% c', speed: 0.9 * C_KM_S },
  { label: 'Light', speed: C_KM_S },
  { label: '1,000 c', speed: 1000 * C_KM_S },
  { label: '1 ly/s', speed: KM_PER_LY },
  { label: '10k ly/s', speed: 1e4 * KM_PER_LY },
  { label: '1M ly/s', speed: 1e6 * KM_PER_LY },
];
const MIN_LOG = -1, MAX_LOG = Math.log10(MAX_SPEED);
/** Throttle position 0..1 is logarithmic: it has to span 26 powers of ten. */
export const throttleToSpeed = (t: number): number => (t <= 0 ? 0 : 10 ** (MIN_LOG + (MAX_LOG - MIN_LOG) * t));
export const speedToThrottle = (s: number): number => (s <= 0 ? 0 : clamp((Math.log10(s) - MIN_LOG) / (MAX_LOG - MIN_LOG)));

export interface Steering { pitch: number; yaw: number; roll: number }

export class Ship {
  readonly place: Place;
  readonly rotation = new Quaternion();
  throttle = 0;
  /** Current speed, km/s. */
  speed = 0;
  /** True while the ship is holding back to avoid hitting something. */
  braking = false;
  private readonly turn = new Vector3();

  constructor(private readonly world: World, place: Place) {
    this.place = place;
  }

  forward(out = new Vector3()): Vector3 {
    return out.set(0, 0, -1).applyQuaternion(this.rotation);
  }

  steer(input: Steering, dt: number): void {
    this.turn.lerp(new Vector3(input.pitch, input.yaw, input.roll), damp(4, dt));
    const step = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), this.turn.x * dt);
    step.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), this.turn.y * dt));
    step.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), this.turn.z * dt));
    this.rotation.multiply(step).normalize();
  }
  get bank(): number { return this.turn.y; }

  fly(dt: number): void {
    const wanted = throttleToSpeed(this.throttle);
    const { body, altitude } = this.world.nearestSolid(this.place);
    const forward = this.forward();
    const toBody = World.between(this.place, body.place);
    // Only slow down for what lies ahead; leaving is always allowed at full power.
    const closing = forward.dot(toBody) / toBody.length();
    const floor = body.radius * (body.kind === 'black_hole' ? 0.6 : 0.012);
    const room = Math.max(altitude - floor, 0);
    const limit = closing > 0.05 ? Math.max(room * 0.8, 0) : Infinity;
    // Blend in log space so acceleration feels even from km/s to galaxies per second.
    const target = Math.min(wanted, limit);
    const from = Math.log10(Math.max(this.speed, 0.01)), to = Math.log10(Math.max(target, 0.01));
    const eased = 10 ** (from + (to - from) * damp(target < this.speed ? 5 : 1.6, dt));
    this.speed = target <= 0.01 && eased < 0.02 ? 0 : Math.min(eased, limit);
    this.braking = limit < wanted;
    // At high speed one frame can span a planet: stop short of whatever is in the way.
    let step = this.speed * dt;
    for (const other of this.world.bodies) {
      if (['galaxy', 'nebula', 'station', 'wormhole'].includes(other.kind)) continue;
      const to = World.between(this.place, other.place);
      const along = to.dot(forward);
      if (along <= 0 || along > step + other.radius * 2) continue;
      const miss2 = to.lengthSq() - along * along, clear = other.radius * 1.05;
      if (miss2 < clear * clear) step = Math.min(step, Math.max(along - Math.sqrt(clear * clear - miss2), 0));
    }
    this.place.local.addScaledVector(forward, step);
    this.world.rebase(this.place);
  }
}
