import {
  CubeCamera, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix3, PCFShadowMap, PMREMGenerator, PerspectiveCamera, Quaternion, Scene, Vector2, Vector3,
  type Texture, WebGLCubeRenderTarget, WebGLRenderTarget, WebGLRenderer,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { clamp, damp, smoothstep } from '../core/math';
import { KM_PER_LY } from '../core/units';
import { type Body, type Place, World } from '../sim/World';
import { Stage, studio } from './Stage';
import { BodyLayer, FOREGROUND_LAYER, MILKY_WAY_FADE } from './bodies/BodyLayer';
import { Beyond } from './effects/Beyond';
import { FilmPass } from './effects/FilmPass';
import { LensPass } from './effects/LensPass';
import { WarpEffect } from './effects/WarpEffect';
import { QUALITY, type QualityLevel } from './quality';
import { SkyLayer } from './sky/SkyLayer';

/** What the mission asks the camera department for each frame. */
export interface Shot {
  /** Reference point, usually the ship. */
  anchor: Place;
  /** Camera position in metres from the anchor: kept apart because km-from-a-galaxy cannot hold metres. */
  offset: Vector3;
  rotation: Quaternion;
  fov: number;
  /** Nearest thing the set camera can see, metres. */
  near: number;
  /** Focus distance in metres and lens opening; 0 keeps everything sharp. */
  focus: number;
  aperture: number;
  exposure: number;
  /** Brightness of the starry sky: low in daylight. */
  stars: number;
  /** 0..1: daylight inside an atmosphere, used to light the set. */
  daylight: number;
  /** Warp bubble: how much of the view it covers, and how hard it is running. */
  warp: number;
  warpDepth: number;
  warpAxis: Vector3;
  beta: Vector3;
  /** 1 while falling freely into a black hole, 0 while holding position. */
  fall: number;
  /** Distance through a wormhole's throat while flying it; null otherwise. */
  throat: number | null;
  flash: number;
  blackout: number;
}

const STUDIO_LAYER = 2;

export class Engine {
  readonly renderer: WebGLRenderer;
  readonly stage: Stage;
  readonly shot: Shot;
  /** Where the camera is, for anything celestial. */
  readonly eye: Place;
  /** Camera at the origin of the celestial scene, for projecting labels. */
  readonly camera = new PerspectiveCamera(50, 1, 0.01, 100);
  private readonly universe = new Scene();
  private readonly bodies: BodyLayer;
  private readonly sky: SkyLayer;
  private readonly warp: WarpEffect;
  private readonly beyond: Beyond;
  private beyondShown = false;
  private readonly composer: EffectComposer;
  private readonly lens: LensPass;
  private readonly bloom: UnrealBloomPass;
  private readonly film = new FilmPass();
  /** The sky around the camera, and the sky at the far end of a wormhole. */
  private readonly here = new WebGLCubeRenderTarget(1024, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  private readonly far = new WebGLCubeRenderTarget(1024, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  private readonly hereCamera = new CubeCamera(0.01, 100, this.here);
  private readonly farCamera = new CubeCamera(0.01, 100, this.far);
  private readonly glow = new WebGLCubeRenderTarget(128, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  private readonly glowCamera = new CubeCamera(0.01, 100, this.glow);
  private readonly pmrem: PMREMGenerator;
  private reflections: WebGLRenderTarget | null = null;
  private glowAge = 99;
  private lensFrom: { body: Body; offset: Vector3 } | null = null;
  private wantSky = false;
  private wantFar: { place: Place; turn: Matrix3; done: () => void } | null = null;
  private quality: QualityLevel = 'high';
  private ratio = 1;
  private readonly size = new Vector2(1, 1);
  private time = 0;
  private slow = 0;
  private lastResize = 0;
  onQualityDrop: (level: QualityLevel) => void = () => {};

  constructor(canvas: HTMLCanvasElement, private readonly world: World, data: { stars: Float32Array; galaxies: Float32Array }, start: Place, quality: QualityLevel) {
    this.quality = quality;
    const settings = QUALITY[quality];
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setPixelRatio(1);
    this.pmrem = new PMREMGenerator(this.renderer);

    this.shot = {
      anchor: { frame: start.frame, local: start.local.clone() }, offset: new Vector3(), rotation: new Quaternion(), fov: 50, near: 0.3, focus: 5, aperture: 0, exposure: 1, stars: 1, daylight: 0,
      warp: 0, warpDepth: 0, warpAxis: new Vector3(0, 0, -1), beta: new Vector3(), fall: 0, throat: null, flash: 0, blackout: 0,
    };
    this.eye = { frame: start.frame, local: start.local.clone() };
    const milkyWay = world.body('milky-way');
    this.bodies = new BodyLayer(world, this.universe, this.renderer, settings);
    this.sky = new SkyLayer(this.universe, this.renderer, data.stars, data.galaxies, milkyWay.place.frame.origin, milkyWay.pole);
    this.warp = new WarpEffect(this.universe);
    this.beyond = new Beyond(this.universe);
    this.warp.setSky(this.here.texture);
    this.bodies.setSkies(this.here.texture, this.far.texture);
    this.stage = new Stage(world, { frame: start.frame, local: start.local.clone() }, settings.shadowSize);
    this.camera.layers.enable(FOREGROUND_LAYER);
    this.farCamera.layers.enable(FOREGROUND_LAYER);
    for (const c of this.farCamera.children) c.layers.mask = this.farCamera.layers.mask;
    // Reflections see the universe plus a faint studio, so metal never goes dead black.
    const lamps = studio();
    lamps.layers.set(STUDIO_LAYER);
    this.universe.add(lamps);
    this.glowCamera.layers.enable(FOREGROUND_LAYER);
    this.glowCamera.layers.enable(STUDIO_LAYER);
    for (const c of this.glowCamera.children) c.layers.mask = this.glowCamera.layers.mask;

    this.composer = new EffectComposer(this.renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false }));
    this.lens = new LensPass((target) => this.drawScenes(target), this.stage.camera, settings.samples);
    this.composer.addPass(this.lens);
    this.bloom = new UnrealBloomPass(new Vector2(1, 1), 0.34, 0.7, 1.15);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.film);
    this.setQuality(quality);
  }

  setQuality(level: QualityLevel): void {
    this.quality = level;
    this.bodies.setQuality(QUALITY[level]);
    this.lens.contactShadows = level !== 'low';
    this.ratio = Math.min(QUALITY[level].pixelRatio, devicePixelRatio);
    this.resize(this.size.x, this.size.y);
  }
  get level(): QualityLevel { return this.quality; }

  resize(width: number, height: number): void {
    this.size.set(Math.max(width, 1), Math.max(height, 1));
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.size.x, this.size.y, false);
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(this.size.x, this.size.y);
    this.film.uniforms.uSize.value.copy(this.size).multiplyScalar(this.ratio);
    this.camera.aspect = this.stage.camera.aspect = this.size.x / this.size.y;
  }

  prepare(body: Body): Promise<void> {
    return this.bodies.prepare(body, this.camera);
  }

  /** Photographs the surroundings on the next frame, for the warp bubble to smear. */
  captureSky(): void { this.wantSky = true; }

  /** Photographs the sky at another place, for a wormhole to show. `turn` maps directions here to directions there. */
  captureFar(place: Place, turn: Matrix3): Promise<void> {
    return new Promise((done) => { this.wantFar = { place, turn, done }; });
  }

  /** Shows the imagined far side of a black hole in place of the sky. */
  showBeyond(shown: boolean): void { this.beyondShown = shown; }

  /** Photographs the set itself from a point, in stage metres, for its surfaces to reflect. */
  probe(at: Vector3): Texture {
    const target = new WebGLCubeRenderTarget(256, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
    const camera = new CubeCamera(0.05, 400, target);
    camera.position.copy(at);
    const { scene } = this.stage;
    this.renderer.setClearColor(0x05070a, 1);
    this.renderer.autoClear = true;
    camera.update(this.renderer, scene);
    this.renderer.autoClear = false;
    const { texture } = this.pmrem.fromCubemap(target.texture);
    target.dispose();
    return texture;
  }

  /** Reflections and ambient light update on the next frame instead of in their own time. */
  refreshReflections(): void { this.glowAge = 99; }

  /** Where a direction from the camera lands on screen, in CSS pixels; null when behind. */
  project(direction: Vector3): { x: number; y: number } | null {
    const p = direction.clone().applyQuaternion(this.shot.rotation.clone().invert());
    if (p.z > -1e-3 * p.length()) return null;
    p.normalize().applyMatrix4(this.camera.projectionMatrix);
    return { x: (p.x * 0.5 + 0.5) * this.size.x, y: (0.5 - p.y * 0.5) * this.size.y };
  }

  render(dt: number): void {
    this.time += dt;
    this.adapt(dt);
    const { shot, camera, stage, eye } = this;
    camera.fov = stage.camera.fov = shot.fov;
    camera.quaternion.copy(shot.rotation);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    stage.camera.quaternion.copy(shot.rotation);
    stage.camera.near = shot.near;
    World.between(stage.origin, shot.anchor, stage.camera.position).multiplyScalar(1000).add(shot.offset);
    eye.frame = shot.anchor.frame;
    eye.local.copy(shot.anchor.local).addScaledVector(shot.offset, 0.001);
    stage.camera.updateProjectionMatrix();
    stage.light(stage.origin, shot.daylight);

    if (this.wantFar) this.shootFar(this.wantFar);
    this.place(eye);
    this.warp.update(shot.warpAxis, shot.warp, shot.warpDepth, this.time);
    this.beyond.update(this.beyondShown, this.time, camera.aspect);
    this.captureHere();
    this.captureGlow(dt);

    const u = this.film.uniforms;
    u.uExposure.value += (shot.exposure - u.uExposure.value) * damp(2.5, dt);
    u.uTime.value = this.time % 100;
    u.uWarp.value = shot.warp * shot.warpDepth;
    u.uFlash.value = shot.flash;
    u.uFadeOut.value = shot.blackout;
    this.lens.focus = shot.focus;
    this.lens.aperture = shot.aperture;
    this.composer.render(dt);
  }

  /** Arranges the whole sky as seen from a place. */
  private place(eye: Place): void {
    const { shot, camera } = this;
    const fromCentre = World.distance(eye, this.world.body('milky-way').place);
    const fromSun = eye.local.clone().add(eye.frame.origin).length();
    const pixelAngle = (2 * Math.tan((shot.fov * Math.PI) / 360)) / (this.size.y * this.ratio);
    const outside = smoothstep(...MILKY_WAY_FADE, fromSun);
    this.bodies.update({ camera, place: eye, pixelAngle, time: this.time, outside, glare: 1 - 0.75 * shot.daylight, fall: shot.fall, throat: shot.throat });
    this.sky.update(
      { place: eye, beta: shot.beta, pixelAngle, scale: Math.max(this.ratio, 0.8) * Math.max(this.size.y / 900, 0.7), outside },
      this.starDensity(eye, fromCentre) * smoothstep(100 * KM_PER_LY, 1200 * KM_PER_LY, fromSun),
      shot.stars,
    );
  }

  private starDensity(eye: Place, fromMilkyWayCentre: number): number {
    let density = 0;
    for (const galaxy of this.world.bodies) {
      if (galaxy.kind !== 'galaxy') continue;
      const d = galaxy.id === 'milky-way' ? fromMilkyWayCentre : World.distance(eye, galaxy.place);
      density = Math.max(density, smoothstep(1.05, 0.7, d / galaxy.radius));
    }
    return density;
  }

  private shoot(camera: CubeCamera): void {
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.autoClear = true;
    camera.update(this.renderer, this.universe);
    this.renderer.autoClear = false;
  }

  private shootFar(request: NonNullable<Engine['wantFar']>): void {
    this.wantFar = null;
    const { shot } = this;
    const { stars, throat } = shot;
    const beta = shot.beta.clone();
    shot.stars = 1; shot.throat = null; shot.beta.set(0, 0, 0);
    this.place(request.place);
    this.bodies.hideGates(true);
    this.shoot(this.farCamera);
    this.bodies.hideGates(false);
    shot.stars = stars; shot.throat = throat; shot.beta.copy(beta);
    this.bodies.setTurn(request.turn);
    request.done();
  }

  /** A fresh photograph of the sky whenever something is about to bend it. */
  private captureHere(): void {
    const lens = this.bodies.lens();
    if (!lens && !this.wantSky) { this.lensFrom = null; return; }
    const moved = lens && (!this.lensFrom || this.lensFrom.body !== lens.body || this.lensFrom.offset.distanceTo(lens.offset) > lens.body.radius * 4);
    if (!moved && !this.wantSky) return;
    if (lens) this.lensFrom = { body: lens.body, offset: lens.offset.clone() };
    this.wantSky = false;
    this.shoot(this.hereCamera);
  }

  private captureGlow(dt: number): void {
    this.glowAge += dt;
    if (this.glowAge < (this.shot.warp > 0.02 ? 0.5 : 5)) return;
    this.glowAge = 0;
    this.shoot(this.glowCamera);
    const next = this.pmrem.fromCubemap(this.glow.texture);
    this.stage.scene.environment = next.texture;
    this.reflections?.dispose();
    this.reflections = next;
  }

  private drawScenes(target: WebGLRenderTarget): void {
    const { renderer } = this;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(this.universe, this.camera);
    renderer.clearDepth();
    renderer.render(this.stage.scene, this.stage.camera);
  }

  /** Trades resolution for smoothness when frames run long, and takes it back when they don't. */
  private adapt(dt: number): void {
    if (dt > 0.2) return; // a hidden tab or a loading hitch says nothing about speed
    this.slow = this.slow * 0.97 + dt * 0.03;
    // Already at the lowest resolution and still struggling: use lighter shaders.
    if (this.slow > 1 / 22 && this.ratio <= 0.55 && this.time - this.lastResize > 5 && this.quality !== 'low') {
      this.lastResize = this.time;
      const next = this.quality === 'high' ? 'medium' : 'low';
      this.setQuality(next);
      this.onQualityDrop(next);
      return;
    }
    const cap = Math.min(QUALITY[this.quality].pixelRatio, devicePixelRatio);
    const wanted = this.slow > 1 / 36 ? this.ratio * 0.85 : this.slow < 1 / 57 ? this.ratio * 1.08 : this.ratio;
    const next = clamp(wanted, Math.min(0.5, cap), cap);
    if (Math.abs(next - this.ratio) < 0.04 || this.time - this.lastResize < 2) return;
    this.lastResize = this.time;
    this.ratio = next;
    this.resize(this.size.x, this.size.y);
  }
}
