import { type Group, type Material, Mesh, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, type Texture, TextureLoader } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

// Textures inside a model load as ordinary images: strict hosts forbid the default, fetching blob addresses.
const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register((parser) => {
  parser.textureLoader = new TextureLoader(parser.options.manager);
  return { name: 'image-textures' };
});
const textures = new TextureLoader();
const models = new Map<string, Promise<Group>>();

/** NASA models from public/models, loaded once and shared. */
export function loadModel(name: 'station' | 'rover' | 'explorer' | 'crew'): Promise<Group> {
  let found = models.get(name);
  if (!found) {
    found = gltf.loadAsync(`models/${name}.glb`).then(({ scene }) => {
      scene.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        o.castShadow = o.receiveShadow = true;
        o.frustumCulled = name === 'station';
        for (const m of [o.material as Material].flat()) if (m instanceof MeshStandardMaterial) for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 8;
      });
      return scene;
    });
    found.catch(() => models.delete(name));
    models.set(name, found);
  }
  return found;
}

export type SurfaceName = 'sand' | 'gravel' | 'rock' | 'strata' | 'ice';
const surfaces = new Map<string, Texture>();
/** Photo-scanned ground: `color` averages mid grey so a world can tint it; `relief` is normal xy + roughness. */
export function surface(name: SurfaceName, part: 'color' | 'relief'): Texture {
  const key = `${name}_${part}`;
  let texture = surfaces.get(key);
  if (!texture) {
    texture = textures.load(`textures/surface/${key}.webp`);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.anisotropy = 12;
    surfaces.set(key, texture);
  }
  return texture;
}
export const srgb = (texture: Texture): Texture => { texture.colorSpace = SRGBColorSpace; return texture; };
