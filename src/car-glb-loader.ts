import * as THREE from 'three';
import type { CarSpec } from './car-presets';
import {
  attachExhaustFlamePool,
  disposeModelResources,
  VEHICLE_RIDE_HEIGHT,
} from './car-models';

type GlbFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export function hasGlbMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 &&
    bytes[0] === 0x67 &&
    bytes[1] === 0x6c &&
    bytes[2] === 0x54 &&
    bytes[3] === 0x46;
}

export async function loadOptionalCarModel(
  spec: CarSpec,
  fetcher: GlbFetcher = fetch,
): Promise<THREE.Group | null> {
  try {
    const response = await fetcher(`/models/${spec.id}.glb`);
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!hasGlbMagic(bytes)) return null;

    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    const arrayBuffer = new ArrayBuffer(bytes.length);
    new Uint8Array(arrayBuffer).set(bytes);
    const gltf = await new Promise<THREE.Group | null>((resolve) => {
      loader.parse(
        arrayBuffer,
        '',
        (asset) => resolve(asset.scene),
        () => resolve(null),
      );
    });
    if (!gltf) return null;
    const root = normalizeModel(gltf, spec);
    try {
      attachExhaustFlamePool(root, spec);
    } catch (error) {
      disposeModelResources(root);
      throw error;
    }
    return root;
  } catch {
    return null;
  }
}

function normalizeModel(model: THREE.Group, spec: CarSpec): THREE.Group {
  model.rotation.y = Math.PI;
  model.updateMatrixWorld(true);
  const sourceBox = new THREE.Box3().setFromObject(model);
  const sourceSize = sourceBox.getSize(new THREE.Vector3());
  if (sourceSize.x <= 0 || sourceSize.y <= 0 || sourceSize.z <= 0) {
    disposeModelResources(model);
    throw new Error('The optional GLB has empty model bounds');
  }

  model.scale.set(
    spec.widthM / sourceSize.x,
    Math.sqrt((spec.widthM / sourceSize.x) * (spec.lengthM / sourceSize.z)),
    spec.lengthM / sourceSize.z,
  );
  model.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(model);
  const center = scaledBox.getCenter(new THREE.Vector3());
  model.position.set(-center.x, -scaledBox.min.y, -center.z);

  const root = new THREE.Group();
  root.name = spec.id;
  const bodyMotion = new THREE.Group();
  bodyMotion.name = 'bodyMotion';
  bodyMotion.position.y = -VEHICLE_RIDE_HEIGHT;
  bodyMotion.add(model);
  root.add(bodyMotion);
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 12),
    new THREE.MeshBasicMaterial({
      color: 0x07100d,
      transparent: true,
      opacity: 0.23,
      depthWrite: false,
    }),
  );
  shadow.name = 'blob_shadow';
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, -VEHICLE_RIDE_HEIGHT + 0.008, 0);
  shadow.scale.set(spec.widthM * 0.62, spec.lengthM * 0.42, 1);
  shadow.castShadow = false;
  shadow.receiveShadow = false;
  root.add(shadow);
  return root;
}
