import { Group, Object3D, PointLight, SpotLight, Vector3 } from 'three';
import { clamp, damp } from '../../core/math';
import type { Ground } from '../../sim/Ground';
import { loadModel } from '../assets';
import type { Rocks } from '../surface/Rocks';

const AXLE = -1.86, WHEEL = 0.385;
export const ROVER_FLOOR = -AXLE + WHEEL;

/** NASA's Space Exploration Vehicle on six wheel pairs, each finding its own footing. Faces +z. */
export class Rover {
  readonly root = new Group();
  readonly place = new Vector3();
  heading = 0;
  speed = 0;
  private steer = 0;
  private readonly body = new Group();
  private readonly wheels: Object3D[] = [];
  private readonly lamps: SpotLight[] = [];
  private readonly cabin = new PointLight(0xffd9ad, 2.5, 6, 2);
  private spin = 0;

  constructor(private readonly ground: Ground) {
    this.root.add(this.body);
    void loadModel('rover').then((scene) => {
      const copy = scene.clone(true);
      for (let i = 0; i < 6; i++) { const w = copy.getObjectByName(`wheel${i}`); if (w) this.wheels.push(w); }
      this.body.add(copy);
    });
    for (const x of [-0.7, 0.7]) {
      const lamp = new SpotLight(0xfff1dc, 260, 90, 0.5, 0.6, 1.7);
      lamp.position.set(x, 1.1, 1.9);
      lamp.target.position.set(x * 1.6, -2.6, 14);
      this.body.add(lamp, lamp.target);
      this.lamps.push(lamp);
    }
    this.cabin.position.set(0, 0.35, 1.0);
    this.body.add(this.cabin);
  }

  put(x: number, z: number, heading: number): void {
    this.place.set(x, 0, z);
    this.heading = heading;
    this.settle(1);
  }

  /** `throttle` and `steer` are -1..1. */
  drive(dt: number, throttle: number, steer: number, rocks: Rocks): void {
    const top = throttle < 0 ? 4 : 12;
    this.speed += (throttle * top - this.speed) * damp(throttle ? 0.75 : 1.5, dt);
    this.steer += (steer * 0.5 - this.steer) * damp(4, dt);
    this.heading += (this.speed * Math.tan(this.steer) * dt) / 3.4;
    this.place.x += Math.sin(this.heading) * this.speed * dt;
    this.place.z += Math.cos(this.heading) * this.speed * dt;
    const before = this.place.clone();
    rocks.push(this.place, 1.9);
    if (before.distanceTo(this.place) > 0.02) this.speed *= 0.8;
    this.spin += (this.speed * dt) / WHEEL;
    this.settle(damp(9, dt));
  }

  /** Lays the chassis on the ground under its corners, then drops each wheel to touch. */
  private settle(k: number): void {
    const { ground, place } = this;
    const f = new Vector3(Math.sin(this.heading), 0, Math.cos(this.heading)), r = new Vector3(f.z, 0, -f.x);
    const h = (x: number, z: number) => ground.standAt(place.x + r.x * x + f.x * z, place.z + r.z * x + f.z * z);
    const [fl, fr, bl, br] = [h(-1.7, 0.8), h(1.7, 0.8), h(-1.7, -2.5), h(1.7, -2.5)];
    const forward = f.clone().multiplyScalar(3.3).setY((fl + fr - bl - br) / 2), right = r.clone().multiplyScalar(3.4).setY((fr + br - fl - bl) / 2);
    const up = new Vector3().crossVectors(forward, right).normalize();
    const target = new Object3D();
    target.up.copy(up);
    target.lookAt(forward);
    this.root.quaternion.slerp(target.quaternion, k);
    const middle = (fl + fr + bl + br) / 4 + (forward.y / 3.3) * 0.85;
    place.y += (middle + ROVER_FLOOR - place.y) * k;
    this.root.position.copy(place);
    this.wheels.forEach((w, i) => {
      const x = i < 3 ? -1.7 : 1.7, z = [0.83, -0.87, -2.57][i % 3];
      const p = new Vector3(x, AXLE - WHEEL, z).applyQuaternion(this.root.quaternion).add(place);
      const gap = clamp(ground.standAt(p.x, p.z) - p.y, -0.28, 0.24);
      w.position.y += (AXLE + gap - w.position.y) * Math.min(k * 2, 1);
      w.rotation.set(this.spin, i % 3 === 0 ? this.steer : i % 3 === 2 ? -this.steer * 0.6 : 0, 0, 'YXZ');
    });
  }

  lights(on: boolean): void { for (const l of this.lamps) l.intensity = on ? 260 : 0; }
  /** Ground positions of the two rear wheel pairs, for tracks and dust. */
  rear(): [Vector3, Vector3] {
    return [-1.7, 1.7].map((x) => new Vector3(x, AXLE - WHEEL, -2.57).applyQuaternion(this.root.quaternion).add(this.place)) as [Vector3, Vector3];
  }
}
