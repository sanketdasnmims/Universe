import { Group, Quaternion, Vector3 } from 'three';
import { clamp, damp, lerp, lookRotation, smoothstep } from '../../core/math';
import { Astronaut } from '../../render/models/Astronaut';
import { ARM_HEIGHT, ARM_HINGE } from '../../render/models/accessArm';
import type { Rocket } from '../../render/models/rocket';
import { patch } from '../../state/store';
import { type Context, basis, shake } from '../Phase';
import { createCabin } from '../../render/models/cabin';

const PORTRAIT = 13, SEATED = 11;
const HATCH_X = -5.15;

/** The last walk on Earth: helmet on, along the access arm, through the hatch, strapped in. */
export class Boarding {
  private stage: 'portrait' | 'walk' | 'seated' | 'done' = 'portrait';
  private t = 0;
  private clock = 0;
  readonly cast = new Group();
  readonly cabin = createCabin();
  private readonly you = new Astronaut('crew');
  private readonly mates = [new Astronaut('crew'), new Astronaut('crew')];
  private readonly at = new Vector3(-17.2, ARM_HEIGHT, 0.4);
  private yaw = Math.PI / 2;
  private pitch = 0;
  private stride = 0;

  constructor(private readonly ctx: Context, private readonly rocket: Rocket) {
    this.cast.add(this.you.root, ...this.mates.map((m) => m.root));
    this.cabin.root.visible = false;
    this.cabin.root.position.set(0, 95, 0);
    // Lying on their backs: cabin "ahead" is up the rocket.
    this.cabin.root.quaternion.copy(basis(new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0)));
    rocket.root.add(this.cabin.root);
  }

  begin(): void {
    const { engine, input } = this.ctx;
    engine.stage.frameShadows(9);
    engine.shot.near = 0.08;
    input.takeLook();
    this.t = 0;
    patch({ phase: 'boarding', cinematic: true, caption: null });
  }

  get finished(): boolean { return this.stage === 'done'; }

  skip(): void { this.stage = 'done'; }
  act(id: string): void { if (id === 'board' && this.stage === 'walk') this.sit(); }

  private sit(): void {
    this.stage = 'seated';
    this.t = 0;
    patch({ cinematic: true, actions: [], hint: null, visor: false });
  }

  /** Runs the scene. `site` turns pad coordinates into world axes; `pad` is the pad's origin on the stage. */
  update(dt: number, pad: Vector3, site: Quaternion): void {
    this.t += dt;
    this.clock += dt;
    const { engine, audio, input } = this.ctx;
    const { shot, stage } = engine;
    const toWorld = (p: Vector3) => pad.clone().add(p.clone().applyQuaternion(site));
    const aim = (from: Vector3, look: Vector3, fov: number) => {
      shot.anchor.frame = stage.origin.frame;
      shot.anchor.local.copy(stage.origin.local);
      shot.offset.copy(toWorld(from));
      lookRotation(look.clone().sub(from).applyQuaternion(site), new Vector3(0, 1, 0).applyQuaternion(site), shot.rotation);
      shot.fov = fov;
    };
    shot.blackout = 0;
    shot.aperture = 0;
    audio.update({ rumble: 0.07, hum: 0.1, warp: 0, music: 0.5 });
    const head = new Vector3(0, 1.72, 0);

    if (this.stage === 'portrait') {
      const { t } = this;
      const spot = new Vector3(-15.3, ARM_HEIGHT, 1.5);
      this.you.root.position.copy(spot);
      this.you.root.rotation.y = 1.15;
      this.you.walk(dt, 0, 1);
      this.you.salute(smoothstep(0.4, 2, t) * (1 - smoothstep(4.6, 6.4, t)));
      this.mates.forEach((m, i) => { m.root.position.set(-11.5 + i * 1.5 + Math.max(t - 6, 0) * 0.55, ARM_HEIGHT, i ? -0.4 : 0.35); m.root.rotation.y = Math.PI / 2; m.walk(dt, t > 6 ? 0.55 : 0, 1); });
      if (t < 7.6) {
        const a = 1.15 + 0.62 - t * 0.035;
        const from = spot.clone().add(new Vector3(Math.sin(a) * 1.75, 1.62 + t * 0.012, Math.cos(a) * 1.75));
        const look = spot.clone().add(head).add(new Vector3(0, -0.1, 0));
        aim(from, look, 30);
        shot.focus = from.distanceTo(look) - 0.16;
        shot.aperture = 0.03;
      } else {
        const k = (t - 7.6) / (PORTRAIT - 7.6);
        aim(new Vector3(-2.2 - k * 1.4, ARM_HEIGHT + 3.6 + k * 0.6, 12.5 - k), new Vector3(-10.2 + k * 0.8, ARM_HEIGHT + 0.4, 0), 44);
      }
      shot.blackout = Math.max(1 - smoothstep(0, 1.6, t), smoothstep(PORTRAIT - 0.7, PORTRAIT, t));
      patch({ caption: t > 1.4 && t < 6 ? 'Helmet locked. Suit pressure is good.' : t > 8.2 && t < 12.2 ? 'Eighty-seven metres up. The sea is that way.' : null });
      if (t > PORTRAIT) {
        this.stage = 'walk';
        this.t = 0;
        input.takeLook();
        patch({ cinematic: false, visor: true, hint: 'Walk to the hatch. W A S D to move, drag to look around.', caption: null });
      }
    } else if (this.stage === 'walk') {
      this.you.root.visible = false;
      const look = input.takeLook();
      this.yaw -= look.x * 0.0034 - input.turn * dt * 1.6;
      this.pitch = clamp(this.pitch - look.y * 0.003, -1.3, 1.3);
      const { x, y } = input.stride;
      const step = new Vector3(Math.sin(this.yaw) * y - Math.cos(this.yaw) * x, 0, Math.cos(this.yaw) * y + Math.sin(this.yaw) * x);
      const speed = step.length() > 0.05 ? 1.45 : 0;
      if (speed) this.at.addScaledVector(step.normalize(), speed * dt);
      this.at.x = clamp(this.at.x, -18.6, HATCH_X);
      const half = this.at.x > ARM_HINGE - 0.3 ? 0.78 : 3.5;
      this.at.z = clamp(this.at.z, -half, half);
      this.stride += speed * dt;
      this.mates.forEach((m, i) => {
        const goal = i ? -6.0 : -7.1, x0 = m.root.position.x, moving = x0 < goal;
        m.root.position.x = Math.min(x0 + (moving ? dt * 0.9 : 0), goal);
        m.root.position.z += ((i ? -0.72 : 0.72) - m.root.position.z) * damp(0.7, dt);
        m.root.rotation.y += ((moving ? Math.PI / 2 : i ? -0.9 : -2.2) - m.root.rotation.y) * damp(1.5, dt);
        m.walk(dt, moving ? 0.9 : 0, 1);
      });
      const eye = this.at.clone().add(new Vector3(0, 1.7 + Math.sin(this.stride * 4.6) * 0.022, 0));
      aim(eye, eye.clone().add(new Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch))), 62);
      shot.blackout = 1 - smoothstep(0, 0.8, this.t);
      const close = this.at.x > HATCH_X - 1.1;
      patch({ actions: close ? [{ id: 'board', label: 'Climb aboard', key: 'E' }] : [] });
    } else if (this.stage === 'seated') {
      const { t } = this;
      this.strapped(dt, t, 0.15);
      shot.blackout = Math.max(1 - smoothstep(0, 1.2, t), smoothstep(SEATED - 0.8, SEATED, t));
      patch({ caption: t > 1.2 && t < 5 ? 'Hatch is closed. Straps tight.' : t > 6 && t < 10 ? 'Ascender, you are go for launch.' : null });
      if (t > SEATED) this.stage = 'done';
    }
    stage.aimShadows(this.stage === 'seated' ? new Vector3() : toWorld(this.stage === 'walk' ? this.at : new Vector3(-13, ARM_HEIGHT, 0)));
    shot.exposure = 0.95;
  }

  /** The view from the commander's seat. Also used during the climb. */
  strapped(dt: number, t: number, violence: number): void {
    const { engine, input } = this.ctx;
    const { shot, stage } = engine;
    this.cabin.root.visible = true;
    this.rocket.ship.visible = false;
    this.cabin.update(this.clock += dt * 0.0001 + (this.stage === 'done' ? dt : 0), violence);
    const look = input.takeLook();
    this.yaw = clamp((this.stage === 'done' || t > 0.2 ? this.yaw : 0) - look.x * 0.003, -1.2, 1.2);
    this.pitch = clamp((t > 0.2 ? this.pitch : 0) - look.y * 0.003, -0.7, 0.9);
    const turn = this.rocket.root.quaternion.clone().multiply(this.cabin.root.quaternion);
    const eye = new Vector3(0.72, 0.16, -0.5);
    shot.anchor.frame = stage.origin.frame;
    shot.anchor.local.copy(stage.origin.local);
    shot.offset.copy(this.cabin.root.position).applyQuaternion(this.rocket.root.quaternion).add(this.rocket.root.position).add(eye.clone().applyQuaternion(turn));
    const yaw = this.yaw - 0.16 + 0.06 * Math.sin(t * 0.3), pitch = this.pitch + lerp(-0.16, 0.06, smoothstep(0, 5, t));
    lookRotation(new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).applyQuaternion(turn), new Vector3(0, 1, 0).applyQuaternion(turn), shot.rotation);
    shake(shot.rotation, violence * 0.004, t);
    shot.fov = 62;
    shot.near = 0.05;
    stage.frameShadows(4);
    stage.aimShadows(shot.offset);
  }
  /** Back to outside cameras. */
  unstrap(): void {
    this.cabin.root.visible = false;
    this.rocket.ship.visible = true;
    this.cast.visible = false;
    this.ctx.engine.shot.near = 0.3;
    this.ctx.engine.stage.frameShadows(150);
    this.ctx.engine.stage.aimShadows(new Vector3());
  }
}
