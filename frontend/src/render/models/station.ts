import { Group, Mesh, MeshStandardMaterial } from 'three';
import { loadModel } from '../assets';

/** Tip of the forward docking port, metres: x forward, z away from Earth. */
export const STATION_PORT = 17.7;
export const PORT_HEIGHT = -5.4;
const METRES_PER_UNIT = 10.8;

/** The International Space Station from NASA's own model. +x forward, +y along the truss, +z away from Earth. */
export function createStation(): Group {
  const root = new Group();
  void loadModel('station').then((scene) => {
    // The model has its nose along -x and Earth along -y.
    scene.matrixAutoUpdate = false;
    scene.matrix.set(-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1).scale(scene.scale.clone().setScalar(METRES_PER_UNIT));
    scene.traverse((o) => {
      if (o instanceof Mesh && o.material instanceof MeshStandardMaterial) {
        // Exported as bare mirror metal; real blankets and panels scatter light.
        o.material.metalness = Math.min(o.material.metalness, 0.25);
        o.material.metalnessMap = null;
        o.material.roughness = Math.max(o.material.roughness, 0.5);
      }
    });
    root.add(scene);
  });
  return root;
}
