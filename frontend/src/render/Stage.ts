import {
  AmbientLight, BackSide, Color, DirectionalLight, GLSL3, HemisphereLight, Mesh, type Object3D, PMREMGenerator, PerspectiveCamera, Scene,
  ShaderMaterial, SphereGeometry, Vector3, type WebGLRenderer,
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

  constructor(private readonly world: World, renderer: WebGLRenderer, origin: Place, shadowSize: number) {
    this.origin = origin;
    this.scene.environment = this.makeEnvironment(renderer);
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
    this.sun.position.copy(this.sunDirection).multiplyScalar(this.sun.userData.reach as number);

    const away = toBody.normalize().negate();
    const cover = Math.min((body.radius / (body.radius + Math.max(altitude, 0))) ** 2, 1);
    const lit = body.kind === 'star' ? 1 : Math.max(away.dot(this.sunDirection) * 0.5 + 0.5, 0);
    this.shine.position.copy(away);
    this.shine.color.set(0x05070c).lerp(new Color(0.42, 0.62, 1), daylight);
    this.shine.groundColor.set(body.kind === 'star' ? 0xffd9b0 : 0x7fa6d8);
    this.shine.intensity = cover * lit * 1.1 + daylight * 1.4;
    this.fill.intensity = 0.05 + daylight * 0.25;
    this.scene.environmentIntensity = 0.12 + 0.5 * strength + daylight * 0.35;
  }

  /** Soft studio-like reflections so bare metal reads as metal in black space. */
  private makeEnvironment(renderer: WebGLRenderer) {
    const generator = new PMREMGenerator(renderer);
    const scene = new Scene();
    scene.add(new Mesh(new SphereGeometry(10, 48, 24), new ShaderMaterial({
      glslVersion: GLSL3, side: BackSide,
      vertexShader: 'out vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp float; in vec3 d; out vec4 o;
        void main() {
          vec3 n = normalize(d);
          float key = pow(max(dot(n, normalize(vec3(0.7, 0.3, 0.6))), 0.0), 40.0) * 9.0;
          float strip = smoothstep(0.06, 0.0, abs(n.z - 0.35)) * smoothstep(-0.2, 0.8, -n.x) * 1.3;
          float glow = smoothstep(0.1, -0.7, n.z) * 0.5;
          o = vec4(vec3(1.0, 0.93, 0.84) * key + vec3(0.6, 0.78, 1.0) * strip + vec3(0.2, 0.36, 0.62) * glow + 0.02, 1.0);
        }`,
    })));
    return generator.fromScene(scene, 0.02).texture;
  }
}
