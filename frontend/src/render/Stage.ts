import {
  AdditiveBlending, AmbientLight, BackSide, Color, DirectionalLight, GLSL3, HemisphereLight, Mesh, type Object3D, PerspectiveCamera, Scene,
  ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { type Place, World } from '../sim/World';
import { sunColor } from './bodies/starlight';

/** The metre-scale set: rocket, station and starship. Axes match the universe; the origin is a Place. */
export class Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(50, 1, 0.3, 400_000);
  readonly origin: Place;
  private readonly sun = new DirectionalLight(0xffffff, 4);
  private readonly shine = new HemisphereLight(0x88aaff, 0x000000, 0.4);
  private readonly fill = new AmbientLight(0xffffff, 0.03);
  /** Direction to the light, for effects that shade themselves. */
  readonly sunDirection = new Vector3(1, 0, 0);

  constructor(private readonly world: World, origin: Place, shadowSize: number) {
    this.origin = origin;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(shadowSize);
    this.sun.shadow.normalBias = 0.12;
    this.sun.shadow.bias = -0.0004;
    this.scene.add(this.sun, this.sun.target, this.shine, this.fill);
    this.frameShadows(120);
  }

  /** Fits the shadow map to a subject of this radius, in metres. */
  frameShadows(radius: number): void {
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -radius;
    c.right = c.top = radius;
    c.near = 1;
    c.far = radius * 4;
    c.updateProjectionMatrix();
    this.sun.position.setLength(radius * 2);
    this.sun.userData.reach = radius * 2;
  }

  /** Point the shadow map at something other than the origin. */
  aimShadows(at: Vector3): void { this.shadowAt.copy(at); }
  private readonly shadowAt = new Vector3();
  /** Overrides the computed key light, for sets with their own sky. */
  key: { direction: Vector3; color: Color; intensity: number } | null = null;

  /** Inside a hull: no glow from outside except through the windows. */
  indoors = false;

  show(...objects: Object3D[]): void { this.scene.add(...objects); }
  hide(...objects: Object3D[]): void { this.scene.remove(...objects); }

  /** Lights the set from the real star, the glow of the nearest world, and the environment. */
  light(place: Place, daylight = 0): void {
    const { body, altitude } = this.world.nearestSolid(place);
    const star = body.kind === 'star' ? body : this.world.lightFor(body);
    const toBody = World.between(place, body.place);
    const near = star && star.place.frame === place.frame;
    let strength = 0.9;
    if (near) {
      this.sunDirection.copy(World.between(place, star.place)).normalize();
      this.sun.color.copy(sunColor(star));
      // Pass into a planet's shadow gradually.
      if (body !== star) {
        const along = this.sunDirection.dot(toBody);
        const miss = Math.sqrt(Math.max(toBody.lengthSq() - along * along, 0)) / body.radius;
        strength = along > 0 && miss < 1.03 ? Math.max((miss - 0.985) / 0.045, 0) * 0.9 : 0.9;
      }
    } else if (body.kind === 'black_hole' && altitude < body.radius * 400) {
      this.sunDirection.copy(toBody).normalize();
      this.sun.color.set(1, 0.72, 0.45);
    } else {
      this.sunDirection.lerp(new Vector3(0.6, 0.45, 0.66), 0.02).normalize();
      this.sun.color.set(0.75, 0.85, 1);
      strength = 0.45;
    }
    this.sun.intensity = strength * 3.7;
    if (this.key) {
      this.sunDirection.copy(this.key.direction);
      this.sun.color.copy(this.key.color);
      this.sun.intensity = this.key.intensity;
    }
    this.sun.target.position.copy(this.shadowAt);
    this.sun.position.copy(this.sunDirection).multiplyScalar(this.sun.userData.reach as number).add(this.shadowAt);

    const away = toBody.normalize().negate();
    const cover = Math.min((body.radius / (body.radius + Math.max(altitude, 0))) ** 2, 1);
    const lit = body.kind === 'star' ? 1 : Math.max(away.dot(this.sunDirection) * 0.5 + 0.5, 0);
    this.shine.position.copy(away);
    this.shine.color.set(0x05070c).lerp(new Color(0.42, 0.62, 1), daylight);
    this.shine.groundColor.set(body.kind === 'star' ? 0xffd9b0 : 0x7fa6d8);
    const open = this.indoors ? 0.05 : 1;
    this.shine.intensity = (cover * lit * 0.55 + daylight * 0.5) * open;
    this.fill.intensity = (0.03 + daylight * 0.05) * open;
    this.scene.environmentIntensity = 0.9;
  }
}

/** Soft lamps drawn only into reflections. */
export function studio(): Mesh {
  return new Mesh(new SphereGeometry(10, 48, 24), new ShaderMaterial({
    glslVersion: GLSL3, side: BackSide, transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
    vertexShader: 'out vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      precision highp float; in vec3 d; out vec4 o;
      void main() {
        vec3 n = normalize(d);
        float key = pow(max(dot(n, normalize(vec3(0.7, 0.3, 0.6))), 0.0), 30.0) * 0.5;
        float strip = smoothstep(0.07, 0.0, abs(n.z - 0.35)) * smoothstep(-0.2, 0.8, -n.x) * 0.22;
        o = vec4(vec3(1.0, 0.93, 0.84) * key + vec3(0.6, 0.78, 1.0) * strip + 0.006, 1.0);
      }`,
  }));
}
