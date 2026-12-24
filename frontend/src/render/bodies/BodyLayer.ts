import {
  AdditiveBlending, BufferAttribute, BufferGeometry, type Camera, Color, GLSL3, Matrix3, Mesh, PlaneGeometry, Points, type Scene,
  ShaderMaterial, type Texture, Vector3, type WebGLRenderer,
} from 'three';
import { clamp, smoothstep } from '../../core/math';
import { KM_PER_LY } from '../../core/units';
import { type Body, type Place, World } from '../../sim/World';
import type { Quality } from '../quality';
import { type BodyMaterial, createBodyMaterial, texturesReady } from './materials';
import { blackbody, illuminance, sunColor, temperatureOf } from './starlight';

/** Objects on this layer are left out of the sky seen through a black hole. */
export const FOREGROUND_LAYER = 1;
/** Painter's order: farther things draw first. */
export const orderFor = (distanceKm: number): number => 4000 - 100 * Math.log10(Math.max(distanceKm, 1e-3));

const GLINT_VERTEX = /* glsl */ `
precision highp float;
in vec4 color; in vec3 look; // look: size px, streak, unused
out vec4 vColor; out vec2 vLook;
void main() {
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_PointSize = look.x; vColor = color; vLook = look.yz;
}`;
const GLINT_FRAGMENT = /* glsl */ `
precision highp float;
in vec4 vColor; in vec2 vLook; out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float edge = smoothstep(1.0, 0.55, r);
  float core = exp(-r * r * vLook.y);
  float halo = 0.012 / (r * r + 0.012) * 0.35 + 0.05 * exp(-r * 4.0);
  // Horizontal streak of an anamorphic lens, plus faint diffraction spikes.
  float streak = exp(-abs(p.y) * 190.0) * exp(-abs(p.x) * 3.2) * 0.9;
  float spikes = (exp(-abs(p.x + p.y) * 90.0) + exp(-abs(p.x - p.y) * 90.0)) * exp(-r * 9.0) * 0.25;
  vec3 c = vColor.rgb * (core + (halo + spikes) * vLook.x) + mix(vColor.rgb, vec3(0.45, 0.65, 1.0), 0.6) * streak * vLook.x;
  outColor = vec4(c * edge * vColor.a, 0.0);
}`;

interface Visual {
  body: Body;
  mesh: Mesh<PlaneGeometry, ShaderMaterial> | null;
  bound: number;
  ready: boolean;
  loading: boolean;
  /** Camera to body, km. */
  offset: Vector3;
  distance: number;
  /** Radius on screen, in pixels. */
  size: number;
}

export interface ViewInfo {
  camera: Camera;
  place: Place;
  pixelAngle: number;
  time: number;
  /** Lens glare from bright stars: less through a thick sky. */
  glare: number;
  /** 1 while the camera falls freely, 0 while it holds position. */
  fall: number;
  /** Camera's distance through a wormhole while flying it. */
  throat: number | null;
  /** 0 near the Sun, 1 once the whole Milky Way should be drawn as an object. */
  outside: number;
}

/** Draws every catalogued object, from a pinprick of light to a full-screen world. */
export class BodyLayer {
  private readonly visuals: Visual[];
  private readonly quad = new PlaneGeometry(2, 2);
  private readonly glints: Points<BufferGeometry, ShaderMaterial>;

  constructor(private readonly world: World, private readonly scene: Scene, private readonly renderer: WebGLRenderer, private quality: Quality) {
    this.visuals = world.bodies
      .filter((b) => b.kind !== 'station')
      .map((body) => ({ body, mesh: null, bound: 1, ready: false, loading: false, offset: new Vector3(), distance: 1, size: 0 }));
    const n = this.visuals.length;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(n * 4), 4));
    geometry.setAttribute('look', new BufferAttribute(new Float32Array(n * 3), 3));
    this.glints = new Points(geometry, new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: GLINT_VERTEX, fragmentShader: GLINT_FRAGMENT,
      transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending, premultipliedAlpha: true,
    }));
    this.glints.frustumCulled = false;
    scene.add(this.glints);
  }

  /** Compiles shaders and loads maps ahead of time so arriving never stutters. */
  async prepare(body: Body, camera: Camera): Promise<void> {
    const visual = this.visuals.find((v) => v.body === body);
    if (visual) await this.build(visual, camera);
  }

  private async build(visual: Visual, camera: Camera): Promise<void> {
    if (visual.loading || visual.mesh) return;
    visual.loading = true;
    const made: BodyMaterial | null = createBodyMaterial(visual.body.record, this.quality);
    if (!made) return;
    const mesh = new Mesh(this.quad, made.material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    if (visual.body.kind === 'black_hole' || visual.body.kind === 'wormhole') mesh.layers.set(FOREGROUND_LAYER);
    if (made.material.uniforms.uSky) made.material.uniforms.uSky.value = this.skies.here;
    if (made.material.uniforms.uFar) made.material.uniforms.uFar.value = this.skies.far;
    if (made.material.uniforms.uTurn) (made.material.uniforms.uTurn.value as Matrix3).copy(this.turn);
    visual.mesh = mesh;
    visual.bound = made.bound;
    this.scene.add(mesh);
    await texturesReady();
    await this.renderer.compileAsync(mesh, camera, this.scene).catch(() => undefined);
    visual.ready = true;
    visual.loading = false;
  }

  /** Keeps wormholes out of a photograph taken for a wormhole. */
  hideGates(hidden: boolean): void {
    for (const v of this.visuals) if (v.mesh && v.body.kind === 'wormhole') v.mesh.layers.set(hidden ? 31 : FOREGROUND_LAYER);
  }

  /** An object that something else is standing in for, such as the ground being walked on. */
  hidden: Body | null = null;

  setQuality(quality: Quality): void {
    this.quality = quality;
    for (const v of this.visuals) {
      if (!v.mesh) continue;
      Object.assign(v.mesh.material.defines, quality.steps);
      v.mesh.material.needsUpdate = true;
    }
  }

  private skies: { here: Texture | null; far: Texture | null } = { here: null, far: null };
  private readonly turn = new Matrix3();
  setSkies(here: Texture, far: Texture): void { this.skies = { here, far }; }
  setTurn(turn: Matrix3): void {
    this.turn.copy(turn);
    for (const v of this.visuals) if (v.mesh?.material.uniforms.uTurn) (v.mesh.material.uniforms.uTurn.value as Matrix3).copy(turn);
  }

  /** The black hole or wormhole big enough on screen to need a lensed sky, if any. */
  lens(): Visual | null {
    return this.visuals.find((v) => (v.body.kind === 'black_hole' || v.body.kind === 'wormhole') && v.ready && v.size > 1.5) ?? null;
  }

  update(view: ViewInfo): void {
    const position = this.glints.geometry.getAttribute('position') as BufferAttribute;
    const color = this.glints.geometry.getAttribute('color') as BufferAttribute;
    const look = this.glints.geometry.getAttribute('look') as BufferAttribute;
    let glintOrder = 0;

    this.visuals.forEach((v, i) => {
      const { body } = v;
      World.between(view.place, body.place, v.offset);
      v.distance = v.offset.length();
      v.size = body.radius / Math.max(v.distance, 1e-9) / view.pixelAngle;

      let fade = 1;
      if (body.id === 'milky-way') fade = view.outside;
      // Leave the inside of a solid body black rather than drawing nonsense during a warp.
      const buried = v.distance < body.radius * 0.998 && ['star', 'neutron_star', 'planet', 'moon'].includes(body.kind);
      const visible = v.body !== this.hidden && v.size * Math.min(v.bound, 4) > 1.2 && fade > 0.002 && !buried;
      if (visible && !v.mesh) void this.build(v, view.camera);
      if (v.mesh) {
        v.mesh.visible = visible && v.ready;
        if (v.mesh.visible) this.updateMesh(v, view, fade);
      }

      // Too small to resolve: a point of light with a lens glare.
      const direction = v.offset.clone().divideScalar(v.distance);
      position.setXYZ(i, direction.x, direction.y, direction.z);
      const glint = buried ? null : this.glint(v);
      if (glint) glint.strength *= glint.flare > 0 ? view.glare : 1;
      if (glint) {
        color.setXYZW(i, glint.color.r, glint.color.g, glint.color.b, glint.strength);
        look.setXYZ(i, glint.size, glint.flare, glint.size * glint.size / 5);
        if (body.kind === 'star') glintOrder = Math.max(glintOrder, orderFor(v.distance) - 1);
      } else look.setXYZ(i, 0, 0, 1);
    });
    position.needsUpdate = color.needsUpdate = look.needsUpdate = true;
    this.glints.renderOrder = glintOrder;
  }

  private glint(v: Visual): { color: Color; strength: number; size: number; flare: number } | null {
    const { body } = v;
    if (body.kind === 'galaxy' || body.kind === 'nebula') return null;
    if (body.kind === 'star' || body.kind === 'neutron_star') {
      const light = illuminance(body, v.distance);
      if (light < 1e-13) return null;
      const magnitude = -26.7 - 2.5 * Math.log10(light);
      const strength = clamp((8 - magnitude) / 30);
      // Up close the shader draws the disc itself, so the glare bows out.
      const resolved = smoothstep(60, 6, v.size);
      if (resolved <= 0) return null;
      const flare = smoothstep(0.35, 1, strength);
      return { color: blackbody(temperatureOf(body)).lerp(new Color(1, 1, 1), 0.35), strength: (0.5 + strength * 3.5) * resolved, size: 5 + 14 * strength + 560 * flare ** 2, flare };
    }
    if (v.size > 1.2) return null;
    if (body.kind === 'wormhole') return { color: new Color(0.7, 0.85, 1), strength: clamp(v.size * 400), size: 4, flare: 0 };
    if (body.kind === 'black_hole') {
      const light = Number(body.record.appearance.disk ?? 0) * clamp(v.size * 3000);
      return light > 0.05 ? { color: new Color(1, 0.8, 0.55), strength: Math.min(light, 1.2), size: 6, flare: 0 } : null;
    }
    const reflect = clamp(Math.log10(v.size * 3e4) / 4);
    return reflect > 0 ? { color: new Color(1, 0.95, 0.88), strength: reflect, size: 3.5 + reflect * 3, flare: 0 } : null;
  }

  private updateMesh(v: Visual, view: ViewInfo, fade: number): void {
    const { body } = v;
    const mesh = v.mesh!;
    const u = mesh.material.uniforms;
    // A cloud or galaxy the camera is inside belongs behind everything in it.
    const hollow = body.kind === 'galaxy' || body.kind === 'nebula';
    mesh.renderOrder = orderFor(hollow ? Math.max(v.distance, body.radius) : v.distance);
    (u.uCenter.value as Vector3).copy(v.offset).divideScalar(body.radius);
    u.uInside.value = v.distance / body.radius < v.bound * 1.6;
    const axes = body.axes();
    (u.uToBody.value as Matrix3).copy(axes).transpose();
    if (u.uFall) u.uFall.value = view.fall;
    if (u.uDepth) {
      const flying = view.throat !== null && v.distance < body.radius * 40;
      u.uDepth.value = flying ? view.throat : 1e3;
      if (flying) u.uInside.value = true;
    }
    if (u.uToWorld) (u.uToWorld.value as Matrix3).copy(axes);
    u.uTime.value = view.time;
    u.uPixel.value = view.pixelAngle;
    u.uFade.value = fade;
    if (body.kind === 'planet' || body.kind === 'moon') {
      const star = this.world.lightFor(body);
      if (star) {
        (u.uSun.value as Vector3).copy(World.between(body.place, star.place).normalize()).applyMatrix3(u.uToBody.value as Matrix3);
        (u.uSunColor.value as Color).copy(sunColor(star)).multiplyScalar(1.75);
      }
    }
  }
}

export const MILKY_WAY_FADE: [number, number] = [6_000 * KM_PER_LY, 15_000 * KM_PER_LY];
