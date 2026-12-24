import { HalfFloatType, CubeCamera, LinearFilter, PCFShadowMap, PerspectiveCamera, Quaternion, Scene, Vector2, Vector3, WebGLCubeRenderTarget, WebGLRenderTarget, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { clamp, damp, smoothstep } from '../core/math';
import { KM_PER_LY } from '../core/units';
import { type Body, type Place, World } from '../sim/World';
import { Stage } from './Stage';
import { BodyLayer, FOREGROUND_LAYER, MILKY_WAY_FADE } from './bodies/BodyLayer';
import { FilmPass } from './effects/FilmPass';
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
  exposure: number;
  /** Brightness of the starry sky: low in daylight. */
  stars: number;
  /** 0..1: daylight inside an atmosphere, used to light the set. */
  daylight: number;
  warp: number;
  warpAxis: Vector3;
  beta: Vector3;
  flash: number;
  blackout: number;
}

class ScenePass extends Pass {
  constructor(private readonly draw: (target: WebGLRenderTarget) => void) {
    super();
    this.needsSwap = false;
  }
  override render(_renderer: WebGLRenderer, _write: WebGLRenderTarget, read: WebGLRenderTarget): void {
    this.draw(read);
  }
}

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
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly film = new FilmPass();
  private readonly lensTarget = new WebGLCubeRenderTarget(768, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter });
  private readonly lensCamera = new CubeCamera(0.01, 100, this.lensTarget);
  private lensFrom: { body: Body; offset: Vector3 } | null = null;
  private quality: QualityLevel = 'high';
  private ratio = 1;
  private readonly size = new Vector2(1, 1);
  private time = 0;
  private slow = 0;

  constructor(canvas: HTMLCanvasElement, private readonly world: World, data: { stars: Float32Array; galaxies: Float32Array }, start: Place, quality: QualityLevel) {
    this.quality = quality;
    const settings = QUALITY[quality];
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setPixelRatio(1);

    this.shot = {
      anchor: { frame: start.frame, local: start.local.clone() }, offset: new Vector3(), rotation: new Quaternion(), fov: 50, exposure: 1, stars: 1, daylight: 0,
      warp: 0, warpAxis: new Vector3(0, 0, -1), beta: new Vector3(), flash: 0, blackout: 0,
    };
    this.eye = { frame: start.frame, local: start.local.clone() };
    const milkyWay = world.body('milky-way');
    this.bodies = new BodyLayer(world, this.universe, this.renderer, settings);
    this.sky = new SkyLayer(this.universe, this.renderer, data.stars, data.galaxies, milkyWay.place.frame.origin, milkyWay.pole);
    this.warp = new WarpEffect(this.universe);
    this.stage = new Stage(world, this.renderer, { frame: start.frame, local: start.local.clone() }, settings.shadowSize);
    this.camera.layers.enable(FOREGROUND_LAYER);

    this.composer = new EffectComposer(this.renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: settings.samples }));
    this.composer.addPass(new ScenePass((target) => this.drawScenes(target)));
    this.bloom = new UnrealBloomPass(new Vector2(1, 1), 0.42, 0.72, 1.0);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.film);
    this.setQuality(quality);
  }

  setQuality(level: QualityLevel): void {
    this.quality = level;
    this.bodies.setQuality(QUALITY[level]);
    this.ratio = Math.min(QUALITY[level].pixelRatio, devicePixelRatio);
    this.resize(this.size.x, this.size.y);
  }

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
    const { shot, camera, stage } = this;
    camera.fov = stage.camera.fov = shot.fov;
    camera.quaternion.copy(shot.rotation);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    stage.camera.quaternion.copy(shot.rotation);
    World.between(stage.origin, shot.anchor, stage.camera.position).multiplyScalar(1000).add(shot.offset);
    const eye = this.eye;
    eye.frame = shot.anchor.frame;
    eye.local.copy(shot.anchor.local).addScaledVector(shot.offset, 0.001);
    stage.camera.updateProjectionMatrix();
    stage.light(stage.origin, shot.daylight);

    const fromCentre = World.distance(eye, this.world.body('milky-way').place);
    const fromSun = eye.local.clone().add(eye.frame.origin).length();
    const pixelAngle = (2 * Math.tan((shot.fov * Math.PI) / 360)) / (this.size.y * this.ratio);
    const outside = smoothstep(...MILKY_WAY_FADE, fromSun);
    this.bodies.update({ camera, place: eye, pixelAngle, time: this.time, outside });
    this.sky.update(
      { place: eye, beta: shot.beta, pixelAngle, scale: Math.max(this.ratio, 0.8) * Math.max(this.size.y / 900, 0.7), outside },
      this.starDensity(fromCentre) * smoothstep(100 * KM_PER_LY, 1200 * KM_PER_LY, fromSun),
      shot.stars,
    );
    this.warp.update(shot.warpAxis, shot.warp, this.time);

    const u = this.film.uniforms;
    u.uExposure.value += (shot.exposure - u.uExposure.value) * damp(2.5, dt);
    u.uTime.value = this.time % 100;
    u.uWarp.value = shot.warp;
    u.uFlash.value = shot.flash;
    u.uFadeOut.value = shot.blackout;
    this.captureLens();
    this.composer.render(dt);
  }

  private starDensity(fromMilkyWayCentre: number): number {
    let density = 0;
    for (const galaxy of this.world.bodies) {
      if (galaxy.kind !== 'galaxy') continue;
      const d = galaxy.id === 'milky-way' ? fromMilkyWayCentre : World.distance(this.eye, galaxy.place);
      density = Math.max(density, smoothstep(1.05, 0.7, d / galaxy.radius));
    }
    return density;
  }

  /** Photographs the sky in all directions so a black hole can bend it. */
  private captureLens(): void {
    const lens = this.bodies.lens();
    if (!lens) { this.lensFrom = null; return; }
    const moved = !this.lensFrom || this.lensFrom.body !== lens.body || this.lensFrom.offset.distanceTo(lens.offset) > lens.body.radius * 4;
    if (!moved) return;
    this.lensFrom = { body: lens.body, offset: lens.offset.clone() };
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.autoClear = true;
    this.lensCamera.update(this.renderer, this.universe);
    this.renderer.autoClear = false;
    this.bodies.setSky(this.lensTarget.texture);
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
  private lastResize = 0;
  onQualityDrop: (level: QualityLevel) => void = () => {};
}
