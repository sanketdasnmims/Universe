import { Color, Group, Matrix3, Quaternion, Vector3 } from 'three';
import { clamp, damp, lerp, lookRotation, smoothstep } from '../../core/math';
import { formatDistance } from '../../core/units';
import { sunColor } from '../../render/bodies/starlight';
import { Smoke } from '../../render/effects/Exhaust';
import { Astronaut } from '../../render/models/Astronaut';
import { Rover } from '../../render/models/Rover';
import { SHUTTLE_STANDS, type Shuttle, createShuttle } from '../../render/models/shuttle';
import { Rocks } from '../../render/surface/Rocks';
import { TerrainMesh } from '../../render/surface/Terrain';
import { Tracks } from '../../render/surface/Tracks';
import { Ground, type Site, chooseSite } from '../../sim/Ground';
import { type Body, type Place, World } from '../../sim/World';
import { type Action, patch, read } from '../../state/store';
import { type Context, type Phase, basis, shake } from '../Phase';

type Stage = 'depart' | 'descent' | 'hover' | 'landed' | 'walk' | 'drive' | 'ascent' | 'return';
const DEPART = 9, DESCENT = 24, ASCENT = 13, RETURN = 10;
const UP = new Vector3(0, 1, 0);

/** Down to a world and back: fly the Sparrow, walk, drive, and come home. */
export class ExpeditionPhase implements Phase {
  private stage: Stage = 'depart';
  private t = 0;
  private clock = 0;
  private readonly ground: Ground;
  private readonly site: Site;
  private readonly turn: Quaternion;
  private readonly toLand: Matrix3;
  private readonly land = new Group();
  private readonly terrain: TerrainMesh;
  private readonly rocks: Rocks;
  private readonly boots: Tracks;
  private readonly wheels: Tracks;
  private readonly dust: Smoke;
  private readonly steam: Smoke | null;
  private readonly shuttle: Shuttle = createShuttle();
  private readonly rover: Rover;
  private readonly suit: Astronaut;
  private readonly origin: Place;
  private readonly orbit: Place;
  /** Sparrow in ground coordinates: position of its landing pads' centre, and which way it faces. */
  private readonly craft = new Vector3();
  private craftHeading = Math.PI;
  private readonly drift = new Vector3();
  private readonly walker = new Vector3();
  private walkerHeading = Math.PI;
  private rise = 0;
  private aloft = false;
  private readonly look = { yaw: 0, pitch: 0.16, distance: 5 };
  private firstPerson = false;
  private odometer = 0;
  private lastTrack = 0;
  private readonly eye = new Vector3();
  private readonly tone = new Color();
  private readonly brightness: number;

  constructor(private readonly ctx: Context, private readonly body: Body, private readonly home: () => Phase) {
    const { world, ship } = ctx;
    this.ground = new Ground(body);
    this.site = chooseSite(body, world);
    this.turn = basis(this.site.east, this.site.up, this.site.south);
    const { east: e, up: u, south: s } = this.site;
    this.toLand = new Matrix3().set(e.x, e.y, e.z, u.x, u.y, u.z, s.x, s.y, s.z);
    this.origin = { frame: body.place.frame, local: body.place.local.clone().addScaledVector(u, body.radius) };
    this.orbit = { frame: ship.place.frame, local: ship.place.local.clone() };
    this.terrain = new TerrainMesh(this.ground);
    this.rocks = new Rocks(this.ground);
    this.boots = new Tracks(this.ground, 'boot', [0.2, 0.36], 900);
    this.wheels = new Tracks(this.ground, 'wheel', [0.62, 0.7], 2400);
    const { high, low, geysers, overcast, haze, dust = 0 } = this.ground.record;
    this.dust = new Smoke(900, new Vector3(...high.map((h, i) => lerp(low[i], h, 0.8) * 1.5) as [number, number, number]), -1e5);
    this.steam = geysers ? new Smoke(500, new Vector3(0.9, 0.95, 1), -1e5) : null;
    this.rover = new Rover(this.ground);
    this.rover.put(9.5, 5, Math.PI * 0.92);
    this.suit = new Astronaut('explorer');
    this.land.add(this.terrain.root, this.rocks.root, this.boots.mesh, this.wheels.mesh, this.dust.root, this.rover.root, this.suit.root);
    if (this.steam) this.land.add(this.steam.root);
    this.land.quaternion.copy(this.turn);
    const star = world.lightFor(body);
    this.tone.copy(star ? sunColor(star) : new Color(1, 0.95, 0.9));
    if (haze) this.tone.lerp(new Color(...haze), Math.min(dust * 0.8, 0.7));
    this.brightness = overcast ? 1.9 : 3.6 * (1 - Math.min(dust * 0.45, 0.6));
  }

  enter(): void {
    const { engine, models: { starship } } = this.ctx;
    const { stage } = engine;
    stage.origin.frame = this.orbit.frame;
    stage.origin.local.copy(this.orbit.local);
    stage.frameShadows(60);
    starship.root.position.set(0, 0, 0);
    stage.show(starship.root, this.shuttle.root);
    patch({ phase: 'expedition', cinematic: true, caption: `Sparrow is clear. ${this.body.record.name} below.`, actions: [], arrivedId: null, readings: [], hint: null, navOpen: false, helpOpen: false });
  }

  private set(stage: Stage): void {
    this.stage = stage;
    this.t = 0;
    const { engine: { stage: set, shot }, input } = this.ctx;
    input.takeLook();
    if (stage === 'descent' || stage === 'landed' || stage === 'walk' || stage === 'drive') set.frameShadows(stage === 'walk' ? 26 : 46);
    this.suit.root.visible = stage === 'walk' && !this.firstPerson;
    patch({ cinematic: ['depart', 'descent', 'ascent', 'return'].includes(stage), visor: false, caption: null, hint: null, readings: [] });
    shot.near = stage === 'walk' ? 0.08 : 0.3;
    this.offer();
  }

  private offer(): void {
    const actions: Partial<Record<Stage, Action[]>> = {
      hover: [{ id: 'land', label: 'Land here', key: 'E' }],
      landed: [{ id: 'walk', label: 'Step outside', key: 'E' }, { id: 'drive', label: 'Take the rover' }, { id: 'leave', label: 'Return to the Meridian' }],
    };
    const hints: Partial<Record<Stage, string>> = {
      hover: 'W A S D to choose a spot. Space and Shift to climb and sink.',
      landed: 'Drag to look around.',
      walk: 'W A S D to walk, Shift to run, Space to jump, drag to look, V for helmet view.',
      drive: 'W A S D to drive, drag to look, V for the driver\'s view.',
    };
    patch({ actions: actions[this.stage] ?? [], hint: hints[this.stage] ?? null });
  }

  /** Whether the Sparrow has settled on its legs. */
  private down = true;
  private eyeSet = false;

  act(id: string): void {
    const { craft } = this;
    if (id === 'land' && this.stage === 'hover') { this.set('landed'); this.t = -4; this.down = false; patch({ actions: [], hint: null }); }
    if (id === 'walk') {
      const back = new Vector3(Math.sin(this.craftHeading), 0, Math.cos(this.craftHeading));
      if (this.stage === 'drive') this.walker.copy(this.rover.place).add(new Vector3(Math.cos(this.rover.heading), 0, -Math.sin(this.rover.heading)).multiplyScalar(-3));
      else this.walker.copy(craft).addScaledVector(back, -17);
      // Step off the ramp facing the world, not the shuttle.
      this.walkerHeading = this.look.yaw = this.stage === 'drive' ? this.rover.heading : this.craftHeading + Math.PI;
      this.walker.y = this.ground.standAt(this.walker.x, this.walker.z);
      this.rover.speed = 0;
      this.look.pitch = 0.1;
      this.look.distance = 4.2;
      this.set('walk');
    }
    if (id === 'drive') { this.look.yaw = 0; this.look.pitch = 0.2; this.look.distance = 11; this.set('drive'); }
    if (id === 'board') { this.set('landed'); this.look.distance = 24; }
    if (id === 'leave') { this.eyeSet = false; this.set('ascent'); }
    if (id === 'view') { this.firstPerson = !this.firstPerson; this.suit.root.visible = this.stage === 'walk' && !this.firstPerson; }
  }

  skip(): void {
    if (this.stage === 'depart' || this.stage === 'descent') { this.arriveOnSet(); this.set('hover'); this.craft.set(0, 55, 60); }
    else if (this.stage === 'ascent' || this.stage === 'return') this.finish();
  }

  private arriveOnSet(): void {
    const { engine, models: { starship } } = this.ctx;
    const { stage } = engine;
    if (this.land.parent) return;
    stage.hide(starship.root);
    stage.origin.frame = this.origin.frame;
    stage.origin.local.copy(this.origin.local);
    stage.show(this.land);
    this.land.add(this.shuttle.root);
    stage.key = { direction: this.site.sun, color: this.tone, intensity: this.brightness };
    engine.refreshReflections();
  }

  update(dt: number): void {
    const { engine, audio } = this.ctx;
    this.clock += dt;
    this.t += dt;
    const { shot } = engine;
    shot.warp = 0; shot.flash = 0; shot.fall = 0; shot.throat = null; shot.beta.set(0, 0, 0); shot.daylight = 0; shot.aperture = 0; shot.fov = 50;
    let thrust = 0, near = 0;
    if (this.stage === 'depart' || this.stage === 'return') thrust = this.inOrbit();
    else {
      if (this.stage === 'descent') thrust = this.descend();
      else if (this.stage === 'hover') thrust = this.hoverAbout(dt);
      else if (this.stage === 'landed') thrust = this.rest(dt);
      else if (this.stage === 'walk') this.walk(dt);
      else if (this.stage === 'drive') this.drive(dt);
      else if (this.stage === 'ascent') thrust = this.climb();
      near = this.onGround(dt, thrust);
    }
    const speed = Math.abs(this.rover.speed);
    audio.update({ rumble: thrust * 0.55, hum: this.stage === 'drive' ? 0.25 + speed * 0.05 : 0.12, warp: 0, music: 0.55 - near * 0.15 });
  }

  // --- In orbit, beside the Meridian ---------------------------------------------------------
  private inOrbit(): number {
    const { engine, ship, models: { starship } } = this.ctx;
    const home = this.stage === 'return';
    const length = home ? RETURN : DEPART;
    const k = clamp(this.t / length), u = home ? 1 - smoothstep(0, 1, k) : k * k;
    const down = World.between(this.orbit, this.body.place).normalize();
    const q = ship.rotation;
    const bay = new Vector3(0, -6, -30).applyQuaternion(q);
    const path = bay.clone().addScaledVector(new Vector3(0, -1, 0).applyQuaternion(q), 34 * smoothstep(0, 0.3, u) + 8 * u).addScaledVector(down, 520 * u * u);
    this.shuttle.root.position.copy(path);
    const nose = new Vector3(0, 0, -1).applyQuaternion(q).lerp(down, smoothstep(0.15, 0.7, u)).normalize().multiplyScalar(home ? -1 : 1);
    // The Sparrow is modelled nose along +z, so aim the opposite of a camera.
    this.shuttle.root.quaternion.copy(lookRotation(nose.negate(), new Vector3(0, 1, 0).applyQuaternion(q)));
    this.shuttle.update({ thrust: home ? 0.25 : 0.2 + 0.8 * smoothstep(0.35, 0.6, k), gear: 0, hover: 0, ramp: 0, vacuum: 1, lights: true }, this.clock);
    starship.update(0.1, 0, this.clock);
    const from = bay.clone().add(new Vector3(-48 + 14 * k, -26, -52 + 12 * k).applyQuaternion(q));
    const { shot, stage } = engine;
    shot.anchor.frame = stage.origin.frame;
    shot.anchor.local.copy(stage.origin.local);
    shot.offset.copy(from);
    lookRotation(path.clone().lerp(bay, 0.12).sub(from), new Vector3(0, 1, 0).applyQuaternion(q), shot.rotation);
    shot.fov = 50;
    shot.exposure = 0.95;
    shot.stars = 0.6;
    shot.blackout = Math.max(1 - smoothstep(0, 0.9, this.t), smoothstep(length - 0.9, length, this.t));
    if (this.t >= length) {
      if (home) this.finish();
      else { this.arriveOnSet(); this.set('descent'); patch({ caption: 'Coming down. Keep an eye on the horizon.' }); }
    }
    return 0.3;
  }

  private finish(): void { this.ctx.enter(this.home()); }

  // --- Flying the Sparrow --------------------------------------------------------------------
  private descend(): number {
    const k = clamp(this.t / DESCENT);
    const left = (1 - k) ** 1.9;
    this.craft.set(1500 * left * (1 - left), 55 + 8600 * left ** 1.25, 60 + 15500 * left);
    this.craft.y = Math.max(this.craft.y, this.ground.standAt(this.craft.x, this.craft.z) + 45);
    this.craftHeading = Math.PI + 0.12 * Math.sin(this.t * 0.35) * (1 - k);
    const swing = this.t * 0.05 + 0.5;
    if (this.t < 10) this.follow(new Vector3(-26 + this.t * 2.2, 7.5, 24), 48);
    else if (this.t < 17) this.follow(new Vector3(19, -3.5 + (this.t - 10) * 0.5, -30 + (this.t - 10) * 1.5), 40);
    else this.follow(new Vector3(Math.sin(swing) * 34, 12, Math.cos(swing) * 36), 50);
    shake(this.ctx.engine.shot.rotation, 0.0022 * (this.ground.record.haze ? 1.6 : 0.4) * (1 - k), this.clock);
    patch({ readings: [{ label: 'Altitude', value: formatDistance((this.craft.y - this.ground.standAt(this.craft.x, this.craft.z)) / 1000) }], caption: this.t < 5 ? 'Coming down. Keep an eye on the horizon.' : null });
    if (k >= 1) this.set('hover');
    return 0.45 + 0.35 * smoothstep(0.6, 1, k);
  }

  private hoverAbout(dt: number): number {
    const { input } = this.ctx;
    const { x, y } = input.stride;
    const climb = Number(input.held('Space')) - Number(input.held('ShiftLeft', 'ShiftRight'));
    const f = new Vector3(Math.sin(this.craftHeading), 0, Math.cos(this.craftHeading)), r = new Vector3(-f.z, 0, f.x);
    const want = f.multiplyScalar(y * 24).addScaledVector(r, x * 18).setY(climb * 11);
    this.drift.lerp(want, damp(1.3, dt));
    this.craft.addScaledVector(this.drift, dt);
    this.craftHeading -= x * dt * 0.25;
    const floor = this.ground.standAt(this.craft.x, this.craft.z);
    this.craft.y = clamp(this.craft.y, floor + 4, floor + 400);
    this.freeLook(dt, 14, 70);
    this.lookFrom(this.craft.clone().setY(this.craft.y + 3), this.craftHeading + this.look.yaw, 0.16 + this.look.pitch, Math.max(this.look.distance, 26));
    patch({ readings: [{ label: 'Height', value: `${(this.craft.y - floor).toFixed(0)} m` }, { label: 'Drift', value: `${Math.hypot(this.drift.x, this.drift.z).toFixed(1)} m/s` }] });
    if (climb < 0 && this.craft.y < floor + 5) this.act('land');
    return 0.55 + 0.1 * climb;
  }

  /** On its legs, or in the last seconds of settling onto them. */
  private rest(dt: number): number {
    const floor = this.ground.standAt(this.craft.x, this.craft.z);
    if (!this.down) {
      this.drift.multiplyScalar(1 - damp(2, dt));
      this.craft.addScaledVector(this.drift.setY(0), dt);
      this.craft.y += (floor - this.craft.y) * damp(1.5 + (4 + Math.min(this.t, 0)) * 0.7, dt);
      if (this.t > -0.05) {
        this.down = true;
        this.craft.y = floor;
        this.offer();
        // The rover rolls off wherever the Sparrow set down.
        const side = new Vector3(Math.cos(this.craftHeading), 0, -Math.sin(this.craftHeading));
        const p = this.craft.clone().addScaledVector(side, 9);
        this.rover.put(p.x, p.z, this.craftHeading + 0.25);
        patch({ caption: `Touchdown on ${this.body.record.name}.` });
      }
    } else {
      this.craft.y = floor;
      if (this.t > 5) patch({ caption: null });
    }
    this.freeLook(dt, 9, 60);
    this.lookFrom(this.craft.clone().setY(this.craft.y + 2.6), this.craftHeading + 0.55 + this.look.yaw + this.t * 0.012, 0.1 + this.look.pitch, Math.max(this.look.distance, 18));
    return this.t < 0 ? 0.5 * smoothstep(0, -1.2, this.t) + 0.12 : 0;
  }

  private climb(): number {
    const k = clamp(this.t / ASCENT), floor = this.ground.standAt(this.craft.x, this.craft.z);
    const up = 0.9 * this.t * this.t * 1.3 + 6000 * k ** 4;
    const spot = this.craft.clone();
    if (!this.eyeSet) { this.eyeSet = true; this.eye.copy(spot).add(new Vector3(Math.sin(this.craftHeading + 2.4) * 40, 5, Math.cos(this.craftHeading + 2.4) * 40)); }
    this.craft.y = floor + up;
    this.eye.y = Math.max(this.eye.y, this.ground.standAt(this.eye.x, this.eye.z) + 2.2);
    this.aimAt(this.eye, this.craft.clone().setY(this.craft.y + 2), lerp(44, 26, k));
    this.ctx.engine.shot.blackout = smoothstep(ASCENT - 1.2, ASCENT, this.t);
    if (k >= 1) {
      const { engine, models: { starship } } = this.ctx;
      engine.stage.hide(this.land);
      this.land.remove(this.shuttle.root);
      engine.stage.key = null;
      engine.stage.aimShadows(new Vector3());
      engine.stage.origin.frame = this.orbit.frame;
      engine.stage.origin.local.copy(this.orbit.local);
      engine.stage.show(starship.root, this.shuttle.root);
      engine.refreshReflections();
      this.set('return');
      patch({ caption: 'Meridian, Sparrow is on approach to the hangar.' });
    }
    return 0.9;
  }

  // --- On foot and on wheels -------------------------------------------------------------------
  private walk(dt: number): void {
    const { input } = this.ctx;
    const { x, y } = input.stride;
    const { gravity } = this.ground.record;
    this.freeLook(dt, 2, 14);
    const yaw = this.look.yaw;
    const ahead = new Vector3(Math.sin(yaw), 0, Math.cos(yaw)), right = new Vector3(-ahead.z, 0, ahead.x);
    const wish = ahead.multiplyScalar(y).addScaledVector(right, x);
    const moving = wish.length() > 0.05;
    const speed = moving ? (input.held('ShiftLeft', 'ShiftRight') ? 4.2 : 1.7) : 0;
    if (moving) {
      wish.normalize();
      const target = Math.atan2(wish.x, wish.z);
      this.walkerHeading += Math.atan2(Math.sin(target - this.walkerHeading), Math.cos(target - this.walkerHeading)) * damp(7, dt);
      this.walker.addScaledVector(wish, speed * dt);
      this.odometer += speed * dt;
    }
    this.rocks.push(this.walker, 0.35);
    this.keepOut(this.craft, 3.1, 7.4, this.craftHeading);
    this.keepOut(this.rover.place, 2.2, 3.4, this.rover.heading);
    const floor = this.ground.standAt(this.walker.x, this.walker.z);
    if (!this.aloft && input.held('Space')) { this.rise = Math.min(3, Math.sqrt(2 * gravity * 9.81 * 3.5)); this.aloft = true; }
    if (this.aloft) {
      this.rise -= gravity * 9.81 * dt;
      this.walker.y += this.rise * dt;
      if (this.walker.y <= floor) { this.aloft = false; this.puff(this.walker, 5, 0.5); }
    }
    if (!this.aloft) this.walker.y = floor;
    const { suit } = this;
    suit.walk(dt, speed, gravity, this.aloft);
    suit.root.position.copy(this.walker);
    suit.root.rotation.y = this.walkerHeading;
    if (suit.footfall && !this.aloft && moving) {
      const side = suit.footfall === 'L' ? 0.14 : -0.14;
      this.boots.stamp(this.walker.x + Math.cos(this.walkerHeading) * side, this.walker.z - Math.sin(this.walkerHeading) * side, this.walkerHeading);
      this.puff(this.walker, 1, 0.22);
    }
    suit.footfall = null;
    if (this.firstPerson) {
      const bob = Math.abs(Math.sin(this.odometer * 2.2)) * 0.035;
      this.lookOut(this.walker.clone().setY(this.walker.y + 1.72 + bob), yaw, -this.look.pitch + 0.1);
    } else this.lookFrom(this.walker.clone().setY(this.walker.y + 1.45), yaw, this.look.pitch, this.look.distance, 0.55);

    const toRover = Math.hypot(this.walker.x - this.rover.place.x, this.walker.z - this.rover.place.z), toCraft = Math.hypot(this.walker.x - this.craft.x, this.walker.z - this.craft.z);
    const actions: Action[] = [];
    if (toRover < 6.5) actions.push({ id: 'drive', label: 'Drive the rover', key: 'E' });
    else if (toCraft < 13) actions.push({ id: 'board', label: 'Board the Sparrow', key: 'E' });
    actions.push({ id: 'view', label: this.firstPerson ? 'Outside view' : 'Helmet view', key: 'V' });
    this.share(actions, toCraft, `${gravity < 0.1 ? gravity.toFixed(3) : gravity.toFixed(2)} g`);
  }

  private drive(dt: number): void {
    const { input } = this.ctx;
    const { x, y } = input.stride;
    const { rover } = this;
    this.freeLook(dt, 6, 34);
    rover.drive(dt, y, -x, this.rocks);
    this.keepOutRover();
    this.lastTrack += Math.abs(rover.speed) * dt;
    if (this.lastTrack > 0.62) {
      this.lastTrack = 0;
      for (const p of rover.rear()) {
        this.wheels.stamp(p.x, p.z, rover.heading);
        if (Math.abs(rover.speed) > 2) this.puff(p, 1, 0.5 + Math.abs(rover.speed) * 0.09);
      }
    }
    if (this.firstPerson) {
      const seat = new Vector3(0, 0.95, 2.3).applyQuaternion(rover.root.quaternion).add(rover.place);
      const f = new Vector3(Math.sin(this.look.yaw), -this.look.pitch + 0.02, Math.cos(this.look.yaw)).applyQuaternion(rover.root.quaternion);
      this.aimAt(seat, seat.clone().add(f), 66, new Vector3(0, 1, 0).applyQuaternion(rover.root.quaternion));
      this.ctx.engine.shot.near = 0.1;
    } else {
      if (!input.dragging) this.look.yaw *= 1 - damp(0.8, dt) * Math.min(Math.abs(rover.speed) / 4, 1);
      this.lookFrom(rover.place.clone().setY(rover.place.y + 0.4), rover.heading + this.look.yaw, this.look.pitch, this.look.distance);
    }
    const toCraft = Math.hypot(rover.place.x - this.craft.x, rover.place.z - this.craft.z);
    this.share([{ id: 'walk', label: 'Get out', key: 'E' }, { id: 'view', label: this.firstPerson ? 'Outside view' : "Driver's view", key: 'V' }], toCraft, `${Math.abs(rover.speed * 3.6).toFixed(0)} km/h`);
  }

  private share(actions: Action[], toCraft: number, last: string): void {
    const now = read();
    if (JSON.stringify(now.actions) !== JSON.stringify(actions)) patch({ actions });
    if (now.visor !== (this.stage === 'walk' && this.firstPerson)) patch({ visor: this.stage === 'walk' && this.firstPerson });
    patch({ readings: [{ label: 'To the Sparrow', value: toCraft < 1000 ? `${toCraft.toFixed(0)} m` : `${(toCraft / 1000).toFixed(1)} km` }, { label: this.stage === 'walk' ? 'Gravity' : 'Speed', value: last }] });
  }

  /** Keeps the walker outside a parked vehicle. */
  private keepOut(at: Vector3, halfWidth: number, halfLength: number, heading: number): void {
    const dx = this.walker.x - at.x, dz = this.walker.z - at.z, c = Math.cos(heading), s = Math.sin(heading);
    const a = dx * c - dz * s, b = dx * s + dz * c;
    if (Math.abs(a) > halfWidth || Math.abs(b) > halfLength) return;
    const [na, nb] = halfWidth - Math.abs(a) < halfLength - Math.abs(b) ? [Math.sign(a) * halfWidth, b] : [a, Math.sign(b) * halfLength];
    this.walker.x = at.x + na * c + nb * s;
    this.walker.z = at.z - na * s + nb * c;
  }
  private keepOutRover(): void {
    const d = this.rover.place.clone().sub(this.craft).setY(0);
    if (d.length() < 8.4) { d.setLength(8.4); this.rover.place.x = this.craft.x + d.x; this.rover.place.z = this.craft.z + d.z; this.rover.speed *= 0.5; }
  }

  // --- The set -----------------------------------------------------------------------------------
  /** Everything on the ground that moves by itself. Returns how loud the wind should be. */
  private onGround(dt: number, thrust: number): number {
    const { stage } = this.ctx.engine;
    const floor = this.ground.standAt(this.craft.x, this.craft.z), height = this.craft.y - floor;
    const root = this.shuttle.root;
    root.position.copy(this.craft).setY(this.craft.y + SHUTTLE_STANDS);
    const lean = this.stage === 'hover' || (this.stage === 'landed' && this.t < 0) ? this.drift : new Vector3();
    root.quaternion.setFromAxisAngle(UP, this.craftHeading);
    const nose = new Vector3(Math.sin(this.craftHeading), 0, Math.cos(this.craftHeading));
    root.quaternion.premultiply(new Quaternion().setFromAxisAngle(new Vector3(-nose.z, 0, nose.x), -lean.dot(nose) * 0.008));
    if (this.stage === 'descent') root.quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.16 * smoothstep(0.55, 0.95, this.t / DESCENT)));
    if (height < 0.1) {
      const n = this.ground.normalAt(this.craft.x, this.craft.z, 3);
      root.quaternion.premultiply(new Quaternion().setFromUnitVectors(UP, n));
    }
    const flying = this.stage === 'descent' ? smoothstep(0.55, 0.9, this.t / DESCENT) : 1;
    const parked = this.stage === 'landed' && this.t > 0;
    const open = this.stage === 'walk' || this.stage === 'drive' ? 1 : parked ? smoothstep(1, 4, this.t) : 0;
    this.shuttle.update({ thrust, gear: this.stage === 'descent' ? smoothstep(0.75, 0.92, this.t / DESCENT) : this.stage === 'ascent' ? 1 - smoothstep(2, 5, this.t) : 1, hover: this.stage === 'ascent' ? 1 - 0.75 * smoothstep(3, 8, this.t) : flying, ramp: open, vacuum: this.ground.record.haze ? 0.1 : 0.8, lights: true }, this.clock);
    if (thrust > 0.1 && height < 45) {
      const n = Math.random() < (dt * 60) % 1 ? Math.ceil(dt * 60) : Math.floor(dt * 60);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, reach = 4 + Math.random() * 6, blow = (1 - height / 45) * (10 + Math.random() * 16);
        this.dust.emit(new Vector3(this.craft.x + Math.cos(a) * reach, floor + 0.4, this.craft.z + Math.sin(a) * reach), new Vector3(Math.cos(a) * blow, 0.8 + Math.random() * 1.8, Math.sin(a) * blow), 3.5 + Math.random() * 3, 1.6 + Math.random() * 1.6, 2.4, 0, this.clock);
      }
    }
    if (this.steam && Math.random() < dt * 26) {
      const i = Math.floor(Math.random() * 3), at = [[-420, -900], [650, -1500], [-1500, -2100]][i];
      this.steam.emit(new Vector3(at[0], this.ground.heightAt(at[0], at[1]), at[1]), new Vector3((Math.random() - 0.5) * 22, 150 + Math.random() * 70, (Math.random() - 0.5) * 22), 11, 10, 26, 0, this.clock);
    }
    const light = new Vector3(this.tone.r, this.tone.g, this.tone.b).multiplyScalar(this.brightness * 0.28);
    this.dust.update(this.site.sun, new Vector3(0, -1e6, 0), 0, this.clock, light);
    this.steam?.update(this.site.sun, new Vector3(0, -1e6, 0), 0, this.clock, light.clone().multiplyScalar(1.6));

    const { shot } = this.ctx.engine;
    const camera = shot.offset.clone().applyMatrix3(this.toLand);
    const focus = this.stage === 'walk' ? this.walker : this.stage === 'drive' ? this.rover.place : this.craft;
    this.rocks.update(camera.x, camera.z);
    this.terrain.update(camera, this.site.sun.clone().applyMatrix3(this.toLand), this.tone, this.toLand, this.clock);
    this.rocks.root.visible = camera.y - this.ground.standAt(camera.x, camera.z) < 700;
    stage.aimShadows(focus.clone().applyQuaternion(this.turn));
    this.rover.lights(this.site.sun.dot(this.site.up) < 0.12 || this.stage === 'drive');
    shot.exposure = 0.95;
    shot.stars = this.ground.record.haze ? 0.12 : 0.5;
    if (this.stage !== 'ascent') shot.blackout = this.stage === 'descent' ? 1 - smoothstep(0, 1.2, this.t) : 0;
    return this.ground.record.overcast ? 0.9 : this.ground.record.haze ? 0.5 : 0;
  }

  private puff(at: Vector3, count: number, size: number): void {
    for (let i = 0; i < count; i++) this.dust.emit(at.clone().add(new Vector3((Math.random() - 0.5) * 0.4, 0.05, (Math.random() - 0.5) * 0.4)), new Vector3((Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 1.2), 1.4 + Math.random(), size * 0.5, size * 0.7, 0, this.clock);
  }

  // --- Cameras, in ground coordinates --------------------------------------------------------------
  private freeLook(dt: number, min: number, max: number): void {
    const { input } = this.ctx;
    const look = input.takeLook();
    this.look.yaw -= look.x * 0.0045;
    if (this.stage === 'walk') this.look.yaw += input.turn * dt * 1.8;
    this.look.pitch = clamp(this.look.pitch + look.y * 0.0035, -0.75, 1.25);
    this.look.distance = clamp(this.look.distance * 1.1 ** look.zoom, min, max);
  }
  private follow(offset: Vector3, fov: number): void {
    const at = this.craft.clone().setY(this.craft.y + 1);
    const from = at.clone().add(offset);
    from.y = Math.max(from.y, this.ground.standAt(from.x, from.z) + 2);
    this.aimAt(from, at.add(new Vector3(0, 0, -6)), fov);
  }
  private lookFrom(at: Vector3, yaw: number, pitch: number, distance: number, shoulder = 0): void {
    const flat = Math.cos(pitch) * distance;
    const from = at.clone().add(new Vector3(-Math.sin(yaw) * flat - Math.cos(yaw) * shoulder, Math.sin(pitch) * distance, -Math.cos(yaw) * flat + Math.sin(yaw) * shoulder));
    from.y = Math.max(from.y, this.ground.standAt(from.x, from.z) + 0.35);
    this.aimAt(from, at.clone().add(new Vector3(-Math.cos(yaw) * shoulder, 0, Math.sin(yaw) * shoulder)), 50);
  }
  private lookOut(from: Vector3, yaw: number, pitch: number): void {
    this.aimAt(from, from.clone().add(new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))), 66);
  }
  private aimAt(from: Vector3, at: Vector3, fov: number, up = UP): void {
    const { shot, stage } = this.ctx.engine;
    shot.anchor.frame = stage.origin.frame;
    shot.anchor.local.copy(stage.origin.local);
    shot.offset.copy(from).applyQuaternion(this.turn);
    lookRotation(at.clone().sub(from).applyQuaternion(this.turn), up.clone().applyQuaternion(this.turn), shot.rotation);
    shot.fov = fov;
  }

  exit(): void {
    const { engine, ship, models: { starship } } = this.ctx;
    engine.stage.hide(this.land, this.shuttle.root, starship.root);
    engine.stage.key = null;
    engine.stage.aimShadows(new Vector3());
    engine.stage.origin.frame = ship.place.frame;
    engine.stage.origin.local.copy(ship.place.local);
    engine.shot.near = 0.3;
    this.terrain.dispose();
    patch({ actions: [], hint: null, visor: false, caption: null, readings: [] });
  }
}
