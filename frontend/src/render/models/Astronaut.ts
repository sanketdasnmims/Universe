import { type Bone, Group, type Mesh, MeshStandardMaterial, type Object3D } from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { damp, lerp } from '../../core/math';
import { loadModel } from '../assets';

type Joint = 'hips' | 'torso' | 'upperArmL' | 'upperArmR' | 'foreArmL' | 'foreArmR' | 'handL' | 'handR' | 'thighL' | 'thighR' | 'shinL' | 'shinR' | 'footL' | 'footR';

/** A suited figure that stands, walks or sits. Faces +z, feet at y = 0. */
export class Astronaut {
  readonly root = new Group();
  private readonly joints = new Map<Joint, Bone>();
  private readonly rest = new Map<Joint, number>();
  private step = Math.random() * 6;
  private effort = 0;
  /** Set when a boot lands: which foot. Cleared by whoever draws the print. */
  footfall: 'L' | 'R' | null = null;

  constructor(kind: 'explorer' | 'crew', onReady?: () => void) {
    void loadModel(kind).then((scene) => {
      const copy: Object3D = clone(scene);
      copy.traverse((o) => {
        const { material } = o as Mesh;
        if (material instanceof MeshStandardMaterial) { 
          material.metalness = 0; material.metalnessMap = null; material.roughness = 0.85;
          // NASA's file stores a height map in the normal-map slot.
          if (kind === 'explorer' && material.normalMap) { material.bumpMap = material.normalMap; material.bumpScale = 1.5; material.normalMap = null; }
          material.needsUpdate = true;
        }
      });
      copy.traverse((o) => { if ('isBone' in o) { this.joints.set(o.name as Joint, o as Bone); this.rest.set(o.name as Joint, o.position.y); } });
      this.root.add(copy);
      onReady?.();
    });
  }

  private turn(name: Joint, x: number, z = 0, y = 0): void { this.joints.get(name)?.rotation.set(x, y, z); }

  /** `speed` in m/s; `gravity` in g stretches the stride into a lope on small worlds. */
  walk(dt: number, speed: number, gravity: number, airborne = false): void {
    this.effort += (Math.min(speed / 1.6, 1.25) - this.effort) * damp(6, dt);
    const e = this.effort, light = lerp(0.55, 1, Math.min(gravity, 1));
    const before = Math.sin(this.step);
    this.step += dt * speed * 2.5 * light;
    const s = Math.sin(this.step), c = Math.cos(this.step), t = performance.now() / 1000;
    if (e > 0.1 && Math.sign(before) !== Math.sign(s)) this.footfall = s > 0 ? 'R' : 'L';
    const breathe = Math.sin(t * 1.5) * 0.008;
    const lift = airborne ? 0.35 : 0;
    this.turn('thighL', -s * 0.5 * e - 0.06 * e - lift);
    this.turn('thighR', s * 0.5 * e - 0.06 * e - lift * 0.4);
    this.turn('shinL', Math.max(c, 0) * 0.8 * e + 0.08 * e + lift * 1.2);
    this.turn('shinR', Math.max(-c, 0) * 0.8 * e + 0.08 * e + lift);
    this.turn('footL', s * 0.2 * e); this.turn('footR', -s * 0.2 * e);
    this.turn('upperArmL', s * 0.3 * e + breathe, 0.04); this.turn('upperArmR', -s * 0.3 * e + breathe, -0.04);
    this.turn('foreArmL', -0.12 * e); this.turn('foreArmR', -0.12 * e);
    this.turn('torso', 0.09 * e + breathe, 0, s * 0.06 * e);
    const hips = this.joints.get('hips');
    if (hips) hips.position.y = (this.rest.get('hips') ?? 0.95) - Math.abs(s) * 0.035 * e;
  }

  sit(): void {
    this.turn('thighL', -1.5, 0.07); this.turn('thighR', -1.5, -0.07);
    this.turn('shinL', 1.45); this.turn('shinR', 1.45);
    this.turn('upperArmL', -0.35); this.turn('upperArmR', -0.35);
    this.turn('foreArmL', -0.5); this.turn('foreArmR', -0.5);
  }
  /** Raises the right hand towards the helmet, 0..1. */
  salute(amount: number): void { this.turn('upperArmR', -1.0 * amount, -0.5 * amount); this.turn('foreArmR', -1.5 * amount, 0.4 * amount); }
}
