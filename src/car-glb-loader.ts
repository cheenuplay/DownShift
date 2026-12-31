import * as THREE from 'three';
import type { CarSpec } from './car-presets';
import {
  attachExhaustFlamePool,
  disposeModelResources,
  type TrafficBodyType,
  VEHICLE_RIDE_HEIGHT,
} from './car-models';

type GlbFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

// Map every preset ID to a real downloaded GLB model in /public/models/
// yawOffset aligns the source GLB's nose with local +Z (game forward direction).
const PRESET_MODEL_FILES: Record<string, { url: string; yawOffset: number }> = {
  'corvette-c8-z06': { url: '/models/ferrari.glb', yawOffset: Math.PI },
  'porsche-911-gt3': { url: '/models/endurance.glb', yawOffset: 0 },
  'bmw-m4-competition': { url: '/models/hypercar.glb', yawOffset: 0 },
  'toyota-gr-supra-30': { url: '/models/rally.glb', yawOffset: 0 },
  'mustang-ecoboost-hpp': { url: '/models/wedge.glb', yawOffset: 0 },
  'mazda-mx5-nd': { url: '/models/hatchback-sports.glb', yawOffset: 0 },
  'tesla-model-s-plaid': { url: '/models/streamliner.glb', yawOffset: 0 },
  custom: { url: '/models/sedan-sports.glb', yawOffset: 0 },
};

const TRAFFIC_MODEL_FILES: Record<TrafficBodyType, readonly string[]> = {
  hatchback: ['/models/hatchback-sports.glb', '/models/taxi.glb'],
  sedan: ['/models/sedan.glb', '/models/sedan-sports.glb', '/models/taxi.glb'],
  suv: ['/models/suv.glb', '/models/suv-luxury.glb', '/models/van.glb'],
  truck: ['/models/delivery.glb', '/models/van.glb'],
};

const TRAFFIC_GLB_CACHE = new Map<string, THREE.Group>();
const MODEL_BYTES_CACHE = new Map<string, ArrayBuffer>();
let trafficPreloadStarted = false;

export function hasGlbMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 &&
    bytes[0] === 0x67 &&
    bytes[1] === 0x6c &&
    bytes[2] === 0x54 &&
    bytes[3] === 0x46;
}

export function modelUrlForPreset(id: string): string {
  return PRESET_MODEL_FILES[id]?.url ?? `/models/${id}.glb`;
}

async function parseGlbBytes(arrayBuffer: ArrayBuffer): Promise<THREE.Group | null> {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const { DRACOLoader } = await import('three/examples/jsm/loaders/DRACOLoader.js');
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath('/draco/');
  loader.setDRACOLoader(draco);
  try {
    return await new Promise<THREE.Group | null>((resolve) => {
      loader.parse(
        arrayBuffer,
        '/models/', // Resolve relative external textures like Textures/colormap.png!
        (asset) => resolve(asset.scene),
        () => resolve(null),
      );
    });
  } finally {
    draco.dispose();
  }
}

async function fetchGlbBuffer(url: string, fetcher: GlbFetcher = fetch): Promise<ArrayBuffer | null> {
  const cached = MODEL_BYTES_CACHE.get(url);
  if (cached) return cached.slice(0);
  try {
    const response = await fetcher(url);
    if (!response.ok) return null;
    const raw = await response.arrayBuffer();
    const bytes = new Uint8Array(raw);
    if (!hasGlbMagic(bytes)) return null;
    MODEL_BYTES_CACHE.set(url, raw.slice(0));
    return raw;
  } catch {
    return null;
  }
}

export async function loadOptionalCarModel(
  spec: CarSpec,
  fetcher: GlbFetcher = fetch,
): Promise<THREE.Group | null> {
  try {
    // Prefer exact preset override `/models/<id>.glb`, then our mapped downloaded GLB
    let buffer = await fetchGlbBuffer(`/models/${spec.id}.glb`, fetcher);
    let yawOffset = Math.PI;
    if (!buffer) {
      const mapped = PRESET_MODEL_FILES[spec.id];
      if (mapped && mapped.url !== `/models/${spec.id}.glb`) {
        buffer = await fetchGlbBuffer(mapped.url, fetcher);
        yawOffset = mapped.yawOffset;
      }
    }
    if (!buffer) return null;

    const gltf = await parseGlbBytes(buffer);
    if (!gltf) return null;
    const root = normalizeModel(gltf, spec, yawOffset);
    if (spec.id !== 'tesla-model-s-plaid') {
      try {
        attachExhaustFlamePool(root, spec);
      } catch (error) {
        disposeModelResources(root);
        throw error;
      }
    }
    return root;
  } catch {
    return null;
  }
}

export async function preloadTrafficModels(): Promise<void> {
  if (trafficPreloadStarted || typeof window === 'undefined') return;
  trafficPreloadStarted = true;
  const urls = new Set<string>();
  Object.values(TRAFFIC_MODEL_FILES).forEach((list) => list.forEach((u) => urls.add(u)));
  await Promise.all([...urls].map(async (url) => {
    const buf = await fetchGlbBuffer(url);
    if (!buf) return;
    const gltf = await parseGlbBytes(buf);
    if (!gltf) return;
    TRAFFIC_GLB_CACHE.set(url, gltf);
  }));
}

export function cloneTrafficGlb(
  type: TrafficBodyType,
  _color: number,
  length: number,
  width: number,
  variantIndex = 0,
): THREE.Group | null {
  const candidates = TRAFFIC_MODEL_FILES[type];
  const url = candidates[Math.abs(variantIndex) % candidates.length];
  if (!url) return null;
  const template = TRAFFIC_GLB_CACHE.get(url);
  if (!template) return null;

  const model = template.clone(true);
  // Kenney Car Kit GLBs already face +Z (no 180° flip needed!)
  model.rotation.y = 0;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  if (size.x <= 0 || size.y <= 0 || size.z <= 0) return null;
  const sx = width / size.x;
  const sz = length / size.z;
  const sy = Math.sqrt(sx * sz);
  model.scale.set(sx, sy, sz);
  model.updateMatrixWorld(true);
  const scaled = new THREE.Box3().setFromObject(model);
  const center = scaled.getCenter(new THREE.Vector3());
  model.position.set(-center.x, -scaled.min.y, -center.z);

  const root = new THREE.Group();
  root.name = `traffic-glb-${type}`;
  const motion = new THREE.Group();
  motion.name = 'bodyMotion';
  motion.position.y = -VEHICLE_RIDE_HEIGHT;
  motion.add(model);
  root.add(motion);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 12),
    new THREE.MeshBasicMaterial({
      color: 0x050908,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    }),
  );
  shadow.name = 'blob_shadow';
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, -VEHICLE_RIDE_HEIGHT + 0.01, 0);
  shadow.scale.set(width * 0.56, length * 0.46, 1);
  root.add(shadow);
  return root;
}

function normalizeModel(model: THREE.Group, spec: CarSpec, yawOffset = Math.PI): THREE.Group {
  // Orient GLB so nose faces local +Z (game forward direction)
  model.rotation.y = yawOffset;
  model.updateMatrixWorld(true);
  const sourceBox = new THREE.Box3().setFromObject(model);
  const sourceSize = sourceBox.getSize(new THREE.Vector3());
  if (sourceSize.x <= 0 || sourceSize.y <= 0 || sourceSize.z <= 0) {
    disposeModelResources(model);
    throw new Error('The optional GLB has empty model bounds');
  }

  // Uniform-friendly scaling keeping proportions natural while matching spec footprint
  const scaleXZ = Math.sqrt((spec.widthM / sourceSize.x) * (spec.lengthM / sourceSize.z));
  model.scale.set(spec.widthM / sourceSize.x, scaleXZ, spec.lengthM / sourceSize.z);
  model.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(model);
  const center = scaledBox.getCenter(new THREE.Vector3());
  model.position.set(-center.x, -scaledBox.min.y, -center.z);

  // Upgrade physical paint sheen & ensure named body mesh catches paint swatch updates
  model.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = false;
    obj.receiveShadow = false;
    const mat = obj.material;
    if (mat instanceof THREE.MeshStandardMaterial) {
      const n = obj.name.toLowerCase();
      if (n === 'body' || n.includes('paint') || n === 'main') {
        obj.material = mat.clone();
        const cloned = obj.material as THREE.MeshStandardMaterial;
        cloned.color.setHex(spec.color);
        cloned.roughness = Math.min(cloned.roughness, 0.28);
        cloned.metalness = Math.max(cloned.metalness, 0.55);
      }
    }
  });

  const root = new THREE.Group();
  root.name = spec.id;
  const bodyMotion = new THREE.Group();
  bodyMotion.name = 'bodyMotion';
  bodyMotion.position.y = -VEHICLE_RIDE_HEIGHT;
  bodyMotion.add(model);
  root.add(bodyMotion);

  // No floating procedural headlight/taillight boxes slapped on top of real GLB models!

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 16),
    new THREE.MeshBasicMaterial({
      color: 0x07100d,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    }),
  );
  shadow.name = 'blob_shadow';
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, -VEHICLE_RIDE_HEIGHT + 0.008, 0);
  shadow.scale.set(spec.widthM * 0.58, spec.lengthM * 0.45, 1);
  shadow.castShadow = false;
  shadow.receiveShadow = false;
  root.add(shadow);
  return root;
}
