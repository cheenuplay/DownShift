import * as THREE from 'three';
import { driveWheelRadiusM, type CarSpec } from './car-presets';
import { createCarGlassInteriorMaterial, getPbrLibrary } from './pbr-textures';

export const VEHICLE_RIDE_HEIGHT = 0.35;

export type TrafficBodyType = 'hatchback' | 'sedan' | 'suv' | 'truck';
type ModelType = TrafficBodyType | 'corvette' | 'bmw' | 'supra' | 'mustang' | 'gt3' | 'miata' | 'tesla';

interface ModelDimensions {
  length: number;
  width: number;
  wheelbase: number;
  frontTrack: number;
  rearTrack: number;
  wheelRadius: number;
}

interface ModelOptions {
  id: string;
  type: ModelType;
  color: number;
  dimensions: ModelDimensions;
  flameColor: number;
  caliperColor: number;
}

// Parametric longitudinal body station for lofted automotive bodywork (zero boxy slabs!)
interface BodyStation {
  zFrac: number;        // -0.5 (rear bumper) .. +0.5 (front bumper)
  floorY: number;       // rocker / bottom edge height
  midY: number;         // bumper / lower fender crease height
  beltY: number;        // shoulder / hood / decklid height
  roofY: number;        // centerline crown / roof height
  halfWBottom: number;  // fraction of width at bottom edge
  halfWShoulder: number;// fraction of width at shoulder / wide fender flare
  halfWRoof: number;    // fraction of width at top (creates real automotive tumblehome!)
}

const TRAFFIC_TEMPLATES = new Map<string, THREE.Group>();
const FLAME_GEOMETRY = new THREE.ConeGeometry(0.075, 0.38, 6);
FLAME_GEOMETRY.userData.shared = true;

function isSharedPbrTexture(texture: THREE.Texture): boolean {
  const pbr = getPbrLibrary();
  if (!pbr) return false;
  return (
    texture === pbr.asphalt.map ||
    texture === pbr.asphalt.normalMap ||
    texture === pbr.asphalt.roughnessMap ||
    texture === pbr.terrainNormal ||
    texture === pbr.terrainRoughness ||
    texture === pbr.carbon.map ||
    texture === pbr.carbon.normalMap ||
    texture === pbr.carbon.roughnessMap ||
    texture === pbr.paintFlakeNormal ||
    texture === pbr.tireNormal
  );
}

function bodyMaterial(color: number, isPlayer: boolean): THREE.MeshStandardMaterial {
  const pbr = getPbrLibrary();
  if (isPlayer) {
    return new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.2,
      metalness: 0.62,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 1.0,
      envMapIntensity: 1.45,
      ...(pbr ? { normalMap: pbr.paintFlakeNormal, normalScale: new THREE.Vector2(0.16, 0.16) } : {}),
      name: 'body-paint',
    });
  }
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.3,
    metalness: 0.48,
    clearcoat: 0.72,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.15,
    name: 'body-paint',
  });
}

/**
 * Returns realistic sculpted cross-section stations from rear (-0.5) to front (+0.5)
 * with curved tumblehome, sculpted rear haunches, fender flares, and tapered nose/tail.
 */
function bodyStations(type: ModelType): readonly BodyStation[] {
  switch (type) {
    case 'corvette':
      return [
        { zFrac: -0.50, floorY: 0.29, midY: 0.48, beltY: 0.74, roofY: 0.78, halfWBottom: 0.40, halfWShoulder: 0.45, halfWRoof: 0.38 },
        { zFrac: -0.44, floorY: 0.26, midY: 0.52, beltY: 0.80, roofY: 0.86, halfWBottom: 0.46, halfWShoulder: 0.51, halfWRoof: 0.44 },
        { zFrac: -0.30, floorY: 0.24, midY: 0.54, beltY: 0.85, roofY: 0.92, halfWBottom: 0.48, halfWShoulder: 0.52, halfWRoof: 0.46 },
        { zFrac: -0.14, floorY: 0.24, midY: 0.54, beltY: 0.88, roofY: 1.18, halfWBottom: 0.46, halfWShoulder: 0.50, halfWRoof: 0.35 },
        { zFrac: 0.02, floorY: 0.24, midY: 0.54, beltY: 0.86, roofY: 1.24, halfWBottom: 0.45, halfWShoulder: 0.49, halfWRoof: 0.34 },
        { zFrac: 0.15, floorY: 0.24, midY: 0.53, beltY: 0.82, roofY: 1.16, halfWBottom: 0.45, halfWShoulder: 0.49, halfWRoof: 0.35 },
        { zFrac: 0.29, floorY: 0.24, midY: 0.50, beltY: 0.76, roofY: 0.80, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.42 },
        { zFrac: 0.42, floorY: 0.24, midY: 0.46, beltY: 0.66, roofY: 0.70, halfWBottom: 0.44, halfWShoulder: 0.47, halfWRoof: 0.39 },
        { zFrac: 0.50, floorY: 0.26, midY: 0.39, beltY: 0.52, roofY: 0.55, halfWBottom: 0.36, halfWShoulder: 0.39, halfWRoof: 0.30 },
      ];
    case 'gt3':
      return [
        { zFrac: -0.50, floorY: 0.28, midY: 0.48, beltY: 0.76, roofY: 0.82, halfWBottom: 0.41, halfWShoulder: 0.46, halfWRoof: 0.39 },
        { zFrac: -0.42, floorY: 0.26, midY: 0.52, beltY: 0.83, roofY: 0.90, halfWBottom: 0.47, halfWShoulder: 0.52, halfWRoof: 0.44 },
        { zFrac: -0.28, floorY: 0.25, midY: 0.55, beltY: 0.88, roofY: 1.06, halfWBottom: 0.48, halfWShoulder: 0.52, halfWRoof: 0.39 },
        { zFrac: -0.10, floorY: 0.25, midY: 0.55, beltY: 0.90, roofY: 1.28, halfWBottom: 0.46, halfWShoulder: 0.49, halfWRoof: 0.35 },
        { zFrac: 0.08, floorY: 0.25, midY: 0.55, beltY: 0.88, roofY: 1.27, halfWBottom: 0.46, halfWShoulder: 0.49, halfWRoof: 0.35 },
        { zFrac: 0.24, floorY: 0.25, midY: 0.53, beltY: 0.82, roofY: 0.90, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.41 },
        { zFrac: 0.38, floorY: 0.25, midY: 0.49, beltY: 0.74, roofY: 0.72, halfWBottom: 0.46, halfWShoulder: 0.49, halfWRoof: 0.40 },
        { zFrac: 0.50, floorY: 0.27, midY: 0.40, beltY: 0.54, roofY: 0.56, halfWBottom: 0.37, halfWShoulder: 0.40, halfWRoof: 0.32 },
      ];
    case 'bmw':
      return [
        { zFrac: -0.50, floorY: 0.29, midY: 0.50, beltY: 0.78, roofY: 0.82, halfWBottom: 0.42, halfWShoulder: 0.46, halfWRoof: 0.40 },
        { zFrac: -0.40, floorY: 0.26, midY: 0.54, beltY: 0.86, roofY: 0.92, halfWBottom: 0.47, halfWShoulder: 0.51, halfWRoof: 0.45 },
        { zFrac: -0.26, floorY: 0.26, midY: 0.56, beltY: 0.90, roofY: 1.06, halfWBottom: 0.48, halfWShoulder: 0.51, halfWRoof: 0.39 },
        { zFrac: -0.09, floorY: 0.26, midY: 0.56, beltY: 0.92, roofY: 1.36, halfWBottom: 0.46, halfWShoulder: 0.49, halfWRoof: 0.36 },
        { zFrac: 0.08, floorY: 0.26, midY: 0.56, beltY: 0.91, roofY: 1.35, halfWBottom: 0.46, halfWShoulder: 0.49, halfWRoof: 0.36 },
        { zFrac: 0.21, floorY: 0.26, midY: 0.55, beltY: 0.88, roofY: 0.94, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.44 },
        { zFrac: 0.38, floorY: 0.26, midY: 0.52, beltY: 0.81, roofY: 0.86, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.43 },
        { zFrac: 0.50, floorY: 0.28, midY: 0.44, beltY: 0.64, roofY: 0.68, halfWBottom: 0.39, halfWShoulder: 0.42, halfWRoof: 0.35 },
      ];
    case 'supra':
      return [
        { zFrac: -0.50, floorY: 0.28, midY: 0.48, beltY: 0.77, roofY: 0.83, halfWBottom: 0.41, halfWShoulder: 0.46, halfWRoof: 0.38 },
        { zFrac: -0.39, floorY: 0.25, midY: 0.52, beltY: 0.85, roofY: 0.92, halfWBottom: 0.48, halfWShoulder: 0.53, halfWRoof: 0.44 },
        { zFrac: -0.24, floorY: 0.25, midY: 0.54, beltY: 0.88, roofY: 1.06, halfWBottom: 0.48, halfWShoulder: 0.52, halfWRoof: 0.38 },
        { zFrac: -0.07, floorY: 0.25, midY: 0.54, beltY: 0.89, roofY: 1.28, halfWBottom: 0.45, halfWShoulder: 0.48, halfWRoof: 0.34 },
        { zFrac: 0.08, floorY: 0.25, midY: 0.54, beltY: 0.87, roofY: 1.26, halfWBottom: 0.45, halfWShoulder: 0.48, halfWRoof: 0.35 },
        { zFrac: 0.25, floorY: 0.25, midY: 0.52, beltY: 0.83, roofY: 0.88, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.42 },
        { zFrac: 0.41, floorY: 0.25, midY: 0.48, beltY: 0.75, roofY: 0.79, halfWBottom: 0.44, halfWShoulder: 0.47, halfWRoof: 0.38 },
        { zFrac: 0.50, floorY: 0.27, midY: 0.41, beltY: 0.56, roofY: 0.59, halfWBottom: 0.35, halfWShoulder: 0.38, halfWRoof: 0.30 },
      ];
    case 'mustang':
      return [
        { zFrac: -0.50, floorY: 0.29, midY: 0.50, beltY: 0.80, roofY: 0.84, halfWBottom: 0.42, halfWShoulder: 0.46, halfWRoof: 0.41 },
        { zFrac: -0.39, floorY: 0.26, midY: 0.54, beltY: 0.87, roofY: 0.92, halfWBottom: 0.47, halfWShoulder: 0.52, halfWRoof: 0.45 },
        { zFrac: -0.23, floorY: 0.26, midY: 0.56, beltY: 0.91, roofY: 1.12, halfWBottom: 0.48, halfWShoulder: 0.52, halfWRoof: 0.39 },
        { zFrac: -0.05, floorY: 0.26, midY: 0.56, beltY: 0.92, roofY: 1.35, halfWBottom: 0.46, halfWShoulder: 0.49, halfWRoof: 0.36 },
        { zFrac: 0.11, floorY: 0.26, midY: 0.56, beltY: 0.90, roofY: 1.32, halfWBottom: 0.46, halfWShoulder: 0.49, halfWRoof: 0.36 },
        { zFrac: 0.24, floorY: 0.26, midY: 0.55, beltY: 0.88, roofY: 0.93, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.44 },
        { zFrac: 0.41, floorY: 0.26, midY: 0.52, beltY: 0.81, roofY: 0.86, halfWBottom: 0.46, halfWShoulder: 0.49, halfWRoof: 0.42 },
        { zFrac: 0.50, floorY: 0.28, midY: 0.45, beltY: 0.64, roofY: 0.67, halfWBottom: 0.39, halfWShoulder: 0.42, halfWRoof: 0.35 },
      ];
    case 'miata':
      return [
        { zFrac: -0.50, floorY: 0.27, midY: 0.46, beltY: 0.72, roofY: 0.76, halfWBottom: 0.40, halfWShoulder: 0.45, halfWRoof: 0.38 },
        { zFrac: -0.37, floorY: 0.25, midY: 0.50, beltY: 0.79, roofY: 0.84, halfWBottom: 0.46, halfWShoulder: 0.51, halfWRoof: 0.44 },
        { zFrac: -0.22, floorY: 0.25, midY: 0.51, beltY: 0.82, roofY: 0.96, halfWBottom: 0.47, halfWShoulder: 0.51, halfWRoof: 0.38 },
        { zFrac: -0.05, floorY: 0.25, midY: 0.51, beltY: 0.82, roofY: 1.18, halfWBottom: 0.45, halfWShoulder: 0.49, halfWRoof: 0.34 },
        { zFrac: 0.08, floorY: 0.25, midY: 0.51, beltY: 0.80, roofY: 1.16, halfWBottom: 0.45, halfWShoulder: 0.48, halfWRoof: 0.34 },
        { zFrac: 0.24, floorY: 0.25, midY: 0.49, beltY: 0.76, roofY: 0.82, halfWBottom: 0.46, halfWShoulder: 0.50, halfWRoof: 0.41 },
        { zFrac: 0.41, floorY: 0.25, midY: 0.45, beltY: 0.68, roofY: 0.73, halfWBottom: 0.43, halfWShoulder: 0.46, halfWRoof: 0.38 },
        { zFrac: 0.50, floorY: 0.27, midY: 0.39, beltY: 0.52, roofY: 0.55, halfWBottom: 0.35, halfWShoulder: 0.38, halfWRoof: 0.30 },
      ];
    case 'tesla':
      return [
        { zFrac: -0.50, floorY: 0.29, midY: 0.50, beltY: 0.80, roofY: 0.84, halfWBottom: 0.42, halfWShoulder: 0.46, halfWRoof: 0.40 },
        { zFrac: -0.40, floorY: 0.26, midY: 0.54, beltY: 0.88, roofY: 0.94, halfWBottom: 0.47, halfWShoulder: 0.51, halfWRoof: 0.44 },
        { zFrac: -0.25, floorY: 0.26, midY: 0.56, beltY: 0.92, roofY: 1.15, halfWBottom: 0.48, halfWShoulder: 0.51, halfWRoof: 0.39 },
        { zFrac: -0.06, floorY: 0.26, midY: 0.56, beltY: 0.92, roofY: 1.38, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.37 },
        { zFrac: 0.10, floorY: 0.26, midY: 0.56, beltY: 0.90, roofY: 1.35, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.37 },
        { zFrac: 0.24, floorY: 0.26, midY: 0.54, beltY: 0.84, roofY: 0.90, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.43 },
        { zFrac: 0.41, floorY: 0.26, midY: 0.49, beltY: 0.74, roofY: 0.79, halfWBottom: 0.45, halfWShoulder: 0.48, halfWRoof: 0.41 },
        { zFrac: 0.50, floorY: 0.28, midY: 0.41, beltY: 0.58, roofY: 0.62, halfWBottom: 0.37, halfWShoulder: 0.40, halfWRoof: 0.33 },
      ];
    case 'suv':
      return [
        { zFrac: -0.50, floorY: 0.36, midY: 0.64, beltY: 1.06, roofY: 1.62, halfWBottom: 0.44, halfWShoulder: 0.47, halfWRoof: 0.38 },
        { zFrac: -0.42, floorY: 0.33, midY: 0.68, beltY: 1.12, roofY: 1.72, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.40 },
        { zFrac: -0.18, floorY: 0.33, midY: 0.70, beltY: 1.14, roofY: 1.74, halfWBottom: 0.48, halfWShoulder: 0.50, halfWRoof: 0.40 },
        { zFrac: 0.14, floorY: 0.33, midY: 0.70, beltY: 1.13, roofY: 1.70, halfWBottom: 0.48, halfWShoulder: 0.50, halfWRoof: 0.39 },
        { zFrac: 0.28, floorY: 0.33, midY: 0.68, beltY: 1.06, roofY: 1.12, halfWBottom: 0.48, halfWShoulder: 0.50, halfWRoof: 0.44 },
        { zFrac: 0.44, floorY: 0.33, midY: 0.65, beltY: 0.96, roofY: 1.02, halfWBottom: 0.46, halfWShoulder: 0.48, halfWRoof: 0.42 },
        { zFrac: 0.50, floorY: 0.36, midY: 0.56, beltY: 0.84, roofY: 0.88, halfWBottom: 0.40, halfWShoulder: 0.43, halfWRoof: 0.37 },
      ];
    case 'hatchback':
      return [
        { zFrac: -0.50, floorY: 0.30, midY: 0.54, beltY: 0.90, roofY: 1.32, halfWBottom: 0.42, halfWShoulder: 0.45, halfWRoof: 0.36 },
        { zFrac: -0.40, floorY: 0.28, midY: 0.58, beltY: 0.96, roofY: 1.46, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.38 },
        { zFrac: -0.10, floorY: 0.28, midY: 0.58, beltY: 0.96, roofY: 1.48, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.38 },
        { zFrac: 0.14, floorY: 0.28, midY: 0.57, beltY: 0.93, roofY: 1.42, halfWBottom: 0.47, halfWShoulder: 0.49, halfWRoof: 0.37 },
        { zFrac: 0.29, floorY: 0.28, midY: 0.55, beltY: 0.86, roofY: 0.92, halfWBottom: 0.47, halfWShoulder: 0.49, halfWRoof: 0.42 },
        { zFrac: 0.44, floorY: 0.29, midY: 0.50, beltY: 0.74, roofY: 0.79, halfWBottom: 0.44, halfWShoulder: 0.46, halfWRoof: 0.40 },
        { zFrac: 0.50, floorY: 0.31, midY: 0.44, beltY: 0.62, roofY: 0.65, halfWBottom: 0.38, halfWShoulder: 0.40, halfWRoof: 0.34 },
      ];
    case 'truck':
      return [
        { zFrac: -0.50, floorY: 0.46, midY: 1.10, beltY: 2.35, roofY: 2.75, halfWBottom: 0.48, halfWShoulder: 0.50, halfWRoof: 0.49 },
        { zFrac: 0.14, floorY: 0.46, midY: 1.10, beltY: 2.35, roofY: 2.75, halfWBottom: 0.48, halfWShoulder: 0.50, halfWRoof: 0.49 },
        { zFrac: 0.16, floorY: 0.44, midY: 1.00, beltY: 1.95, roofY: 2.38, halfWBottom: 0.46, halfWShoulder: 0.48, halfWRoof: 0.44 },
        { zFrac: 0.31, floorY: 0.44, midY: 1.00, beltY: 1.90, roofY: 2.32, halfWBottom: 0.46, halfWShoulder: 0.48, halfWRoof: 0.43 },
        { zFrac: 0.36, floorY: 0.44, midY: 0.96, beltY: 1.56, roofY: 1.62, halfWBottom: 0.46, halfWShoulder: 0.48, halfWRoof: 0.42 },
        { zFrac: 0.47, floorY: 0.44, midY: 0.88, beltY: 1.38, roofY: 1.44, halfWBottom: 0.45, halfWShoulder: 0.47, halfWRoof: 0.41 },
        { zFrac: 0.50, floorY: 0.46, midY: 0.80, beltY: 1.24, roofY: 1.28, halfWBottom: 0.40, halfWShoulder: 0.43, halfWRoof: 0.36 },
      ];
    case 'sedan':
    default:
      return [
        { zFrac: -0.50, floorY: 0.29, midY: 0.50, beltY: 0.78, roofY: 0.82, halfWBottom: 0.41, halfWShoulder: 0.45, halfWRoof: 0.39 },
        { zFrac: -0.39, floorY: 0.26, midY: 0.54, beltY: 0.85, roofY: 0.90, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.43 },
        { zFrac: -0.25, floorY: 0.26, midY: 0.56, beltY: 0.89, roofY: 1.08, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.38 },
        { zFrac: -0.09, floorY: 0.26, midY: 0.56, beltY: 0.90, roofY: 1.36, halfWBottom: 0.46, halfWShoulder: 0.49, halfWRoof: 0.36 },
        { zFrac: 0.08, floorY: 0.26, midY: 0.56, beltY: 0.89, roofY: 1.35, halfWBottom: 0.46, halfWShoulder: 0.49, halfWRoof: 0.36 },
        { zFrac: 0.23, floorY: 0.26, midY: 0.54, beltY: 0.85, roofY: 0.91, halfWBottom: 0.47, halfWShoulder: 0.50, halfWRoof: 0.43 },
        { zFrac: 0.41, floorY: 0.26, midY: 0.50, beltY: 0.77, roofY: 0.82, halfWBottom: 0.45, halfWShoulder: 0.48, halfWRoof: 0.41 },
        { zFrac: 0.50, floorY: 0.28, midY: 0.42, beltY: 0.60, roofY: 0.64, halfWBottom: 0.38, halfWShoulder: 0.41, halfWRoof: 0.34 },
      ];
  }
}

/**
 * Builds a true 3D multi-station lofted car body shell with tumblehome, sculpted
 * fenders, rounded crown, smooth normals, UVs, and closed front/rear endcaps!
 */
function buildLoftedBody(type: ModelType, length: number, width: number): THREE.BufferGeometry {
  const stations = bodyStations(type);
  const ringPts = 10; // symmetric closed cross-section around perimeter
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const getRing = (s: BodyStation): [number, number, number][] => {
    const z = s.zFrac * length;
    const wb = s.halfWBottom * width;
    const ws = s.halfWShoulder * width;
    const wr = s.halfWRoof * width;
    return [
      [0, s.floorY, z],
      [-wb, s.floorY + 0.02, z],
      [-ws, s.midY, z],
      [-ws * 0.97, s.beltY, z],
      [-wr, s.roofY - 0.03, z],
      [0, s.roofY, z],
      [wr, s.roofY - 0.03, z],
      [ws * 0.97, s.beltY, z],
      [ws, s.midY, z],
      [wb, s.floorY + 0.02, z],
    ];
  };

  for (let i = 0; i < stations.length; i += 1) {
    const st = stations[i]!;
    const ring = getRing(st);
    const v = (st.zFrac + 0.5);
    for (let j = 0; j < ringPts; j += 1) {
      const [x, y, z] = ring[j]!;
      positions.push(x, y, z);
      uvs.push(j / ringPts, v);
    }
  }

  // Connect adjacent station rings
  for (let i = 0; i < stations.length - 1; i += 1) {
    for (let j = 0; j < ringPts; j += 1) {
      const nextJ = (j + 1) % ringPts;
      const a = i * ringPts + j;
      const b = i * ringPts + nextJ;
      const c = (i + 1) * ringPts + nextJ;
      const d = (i + 1) * ringPts + j;
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  // Close rear endcap (station 0, outward normal -Z)
  const rearCenterIdx = positions.length / 3;
  const s0 = stations[0]!;
  positions.push(0, (s0.floorY + s0.beltY) * 0.5, s0.zFrac * length);
  uvs.push(0.5, 0.0);
  for (let j = 0; j < ringPts; j += 1) {
    const nextJ = (j + 1) % ringPts;
    indices.push(rearCenterIdx, j, nextJ);
  }

  // Close front endcap (last station, outward normal +Z)
  const frontCenterIdx = positions.length / 3;
  const sN = stations[stations.length - 1]!;
  const base = (stations.length - 1) * ringPts;
  positions.push(0, (sN.floorY + sN.beltY) * 0.5, sN.zFrac * length);
  uvs.push(0.5, 1.0);
  for (let j = 0; j < ringPts; j += 1) {
    const nextJ = (j + 1) % ringPts;
    indices.push(frontCenterIdx, base + nextJ, base + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function addMesh(
  parent: THREE.Object3D,
  name: string,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: THREE.Vector3,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.copy(position);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

function addWheel(
  parent: THREE.Object3D,
  name: string,
  x: number,
  z: number,
  radius: number,
  tireWidth: number,
  caliperColor: number,
  isPlayer: boolean,
): THREE.Group {
  const pivot = new THREE.Group();
  pivot.name = name;
  // YXZ order guarantees steering (Y) runs before spin (X) — zero wobble/tumble!
  pivot.rotation.order = 'YXZ';
  pivot.position.set(x, radius, z);
  parent.add(pivot);

  const pbr = getPbrLibrary();
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x15181a,
    roughness: 0.88,
    metalness: 0.06,
    ...(pbr ? { normalMap: pbr.tireNormal, normalScale: new THREE.Vector2(0.9, 0.9) } : {}),
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: isPlayer ? 0x22262b : 0x9aa4a8,
    metalness: 0.92,
    roughness: 0.18,
  });
  const spokeMat = new THREE.MeshStandardMaterial({
    color: isPlayer ? 0xe0e6e8 : 0xc8d0d2,
    metalness: 0.94,
    roughness: 0.14,
  });

  // Rounded-sidewall tire cylinder
  const tire = addMesh(
    pivot,
    `${name}_tire`,
    new THREE.CylinderGeometry(radius, radius, tireWidth, isPlayer ? 18 : 12),
    tireMat,
    new THREE.Vector3(),
  );
  tire.rotation.z = Math.PI / 2;

  const rim = addMesh(
    pivot,
    `${name}_rim`,
    new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, tireWidth + 0.014, isPlayer ? 14 : 10),
    rimMat,
    new THREE.Vector3(),
  );
  rim.rotation.z = Math.PI / 2;

  if (isPlayer) {
    const rotor = addMesh(
      pivot,
      `${name}_rotor`,
      new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, tireWidth + 0.018, 12),
      new THREE.MeshStandardMaterial({ color: 0x7a8288, metalness: 0.88, roughness: 0.34 }),
      new THREE.Vector3(),
    );
    rotor.rotation.z = Math.PI / 2;

    const ring = addMesh(
      pivot,
      `${name}_accent`,
      new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, tireWidth + 0.008, 12),
      new THREE.MeshStandardMaterial({ color: caliperColor, metalness: 0.45, roughness: 0.32 }),
      new THREE.Vector3(),
    );
    ring.rotation.z = Math.PI / 2;
  }

  const spokeCount = isPlayer ? 6 : 5;
  const outerOffset = x < 0 ? -tireWidth * 0.49 : tireWidth * 0.49;
  for (let spoke = 0; spoke < spokeCount; spoke += 1) {
    const angle = spoke * Math.PI * 2 / spokeCount;
    const bar = addMesh(
      pivot,
      `${name}_spoke_${spoke}`,
      new THREE.BoxGeometry(0.032, radius * 0.94, 0.044),
      spokeMat,
      new THREE.Vector3(outerOffset, 0, 0),
    );
    bar.rotation.x = angle;
  }

  const hub = addMesh(
    pivot,
    `${name}_hub`,
    new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, tireWidth + 0.032, 8),
    spokeMat,
    new THREE.Vector3(),
  );
  hub.rotation.z = Math.PI / 2;

  return pivot;
}

function addExhaustTips(
  parent: THREE.Object3D,
  type: ModelType,
  length: number,
  width: number,
  flameColor: number,
): void {
  const isQuad = type === 'corvette' || type === 'mustang' || type === 'bmw';
  const isCenterTwin = type === 'gt3';
  const count = isQuad ? 4 : 2;
  const tipMaterial = new THREE.MeshStandardMaterial({
    color: 0x9aa2a6,
    metalness: 0.94,
    roughness: 0.16,
  });
  const flameMaterial = new THREE.MeshBasicMaterial({
    color: flameColor,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  for (let index = 0; index < count; index += 1) {
    let x: number;
    if (isCenterTwin) {
      x = (index - 0.5) * 0.17;
    } else if (type === 'corvette') {
      x = (index - 1.5) * 0.14;
    } else if (isQuad) {
      const pair = index < 2 ? -1 : 1;
      const local = index % 2 === 0 ? -0.07 : 0.07;
      x = pair * (width * 0.28) + local;
    } else {
      x = (index - 0.5) * Math.min(0.56, width * 0.30);
    }
    const tip = new THREE.Group();
    tip.name = `exhaust_${index + 1}`;
    tip.position.set(x, 0.31, -length / 2 - 0.01);
    parent.add(tip);
    const tube = addMesh(
      tip,
      `exhaust_tip_${index + 1}`,
      new THREE.CylinderGeometry(0.052, 0.052, 0.16, 8, 1, true),
      tipMaterial,
      new THREE.Vector3(0, 0, -0.02),
    );
    tube.rotation.x = Math.PI / 2;
    for (let flame = 0; flame < 2; flame += 1) {
      const mesh = new THREE.Mesh(FLAME_GEOMETRY, flameMaterial);
      mesh.name = `flame_${index * 2 + flame + 1}`;
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.z = -0.12 - flame * 0.05;
      mesh.visible = false;
      tip.add(mesh);
    }
  }
}

export function attachExhaustFlamePool(root: THREE.Group, spec: CarSpec): void {
  const existingFlames: THREE.Object3D[] = [];
  root.traverse((object) => {
    if (/^flame_\d+$/.test(object.name)) existingFlames.push(object);
  });
  if (existingFlames.length > 0) return;

  const tipNodes: THREE.Object3D[] = [];
  root.traverse((object) => {
    if (/^exhaust_\d+$/.test(object.name)) tipNodes.push(object);
  });
  if (tipNodes.length === 0) {
    const bodyMotion = root.getObjectByName('bodyMotion') ?? root;
    for (const side of [-1, 1]) {
      const tip = new THREE.Group();
      tip.name = `exhaust_${side === -1 ? 1 : 2}`;
      tip.position.set(side * spec.widthM * 0.28, 0.31, -spec.lengthM / 2 + 0.025);
      bodyMotion.add(tip);
      tipNodes.push(tip);
    }
  }
  const material = new THREE.MeshBasicMaterial({
    color: spec.id === 'corvette-c8-z06' || spec.id === 'porsche-911-gt3' ? 0x8cc8ff : 0xffa146,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  let flameIndex = 0;
  for (const tip of tipNodes) {
    for (let layer = 0; layer < 2 && flameIndex < 8; layer += 1) {
      const mesh = new THREE.Mesh(FLAME_GEOMETRY, material);
      flameIndex += 1;
      mesh.name = `flame_${flameIndex}`;
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.z = -0.1 - layer * 0.04;
      mesh.visible = false;
      tip.add(mesh);
    }
  }
}

function buildModel(options: ModelOptions, isPlayer: boolean): THREE.Group {
  const { dimensions, type, color } = options;
  const { length, width } = dimensions;
  const root = new THREE.Group();
  root.name = options.id;
  const motion = new THREE.Group();
  motion.name = 'bodyMotion';
  motion.position.y = -VEHICLE_RIDE_HEIGHT;
  root.add(motion);

  const pbr = getPbrLibrary();
  const paint = bodyMaterial(color, isPlayer);
  const darkMaterial = new THREE.MeshStandardMaterial({ color: 0x101316, roughness: 0.62, metalness: 0.25 });
  const carbonMaterial = new THREE.MeshStandardMaterial({
    color: pbr ? 0xffffff : 0x1c2024,
    ...(pbr ? {
      map: pbr.carbon.map,
      normalMap: pbr.carbon.normalMap,
      roughnessMap: pbr.carbon.roughnessMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
    } : {}),
    roughness: 0.32,
    metalness: 0.62,
  });

  // 1. TRUE 3D MULTI-STATION LOFTED CAR BODY (tumblehome + fender haunches + tapered nose/tail!)
  addMesh(
    motion,
    'body',
    buildLoftedBody(type, length, width),
    paint,
    new THREE.Vector3(),
  );

  // 2. Dark recessed wheel-well arch liners tucked behind each tire
  const axleZ = dimensions.wheelbase / 2;
  const wellMat = new THREE.MeshStandardMaterial({ color: 0x0a0c0e, roughness: 0.95 });
  const wellR = dimensions.wheelRadius * 1.12;
  for (const [wx, wz] of [
    [-dimensions.frontTrack / 2, axleZ],
    [dimensions.frontTrack / 2, axleZ],
    [-dimensions.rearTrack / 2, -axleZ],
    [dimensions.rearTrack / 2, -axleZ],
  ] as const) {
    const well = addMesh(
      motion,
      `well_${wx > 0 ? 'r' : 'l'}_${wz > 0 ? 'f' : 'r'}`,
      new THREE.CylinderGeometry(wellR, wellR, 0.32, 10, 1, false, 0, Math.PI),
      wellMat,
      new THREE.Vector3(wx * 0.94, dimensions.wheelRadius, wz),
    );
    well.rotation.z = Math.PI / 2;
  }

  // 3. Real GLSL Interior-Mapped Glass Panels (windshield, side windows, rear window!)
  if (type !== 'truck') {
    const glassMat: THREE.Material = isPlayer && typeof document !== 'undefined'
      ? createCarGlassInteriorMaterial()
      : new THREE.MeshPhysicalMaterial({
        color: 0x0c161e,
        roughness: 0.06,
        metalness: 0.9,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
      });

    // Rear window sloping down the rear deck (proud so it always reads crisply!)
    const rwZ = type === 'suv' ? -length * 0.43 : type === 'hatchback' ? -length * 0.41 : type === 'corvette' ? -length * 0.22 : -length * 0.21;
    const rwY = type === 'suv' ? 1.40 : type === 'hatchback' ? 1.24 : type === 'corvette' ? 1.02 : type === 'miata' ? 1.01 : 1.12;
    const rw = addMesh(
      motion,
      'rear_window',
      new THREE.BoxGeometry(width * (type === 'suv' ? 0.72 : 0.64), type === 'suv' ? 0.44 : 0.36, 0.05),
      glassMat,
      new THREE.Vector3(0, rwY, rwZ),
    );
    rw.rotation.x = type === 'suv' ? 0.32 : type === 'hatchback' ? 0.42 : type === 'gt3' ? 1.08 : 1.02;

    // Front windshield sloping smoothly from hood up to roof edge
    const fwZ = type === 'corvette' ? length * 0.22 : type === 'suv' ? length * 0.23 : length * 0.16;
    const fwY = type === 'suv' ? 1.38 : type === 'miata' ? 1.00 : 1.10;
    const fw = addMesh(
      motion,
      'front_windshield',
      new THREE.BoxGeometry(width * 0.66, type === 'suv' ? 0.56 : 0.48, 0.05),
      glassMat,
      new THREE.Vector3(0, fwY, fwZ),
    );
    fw.rotation.x = type === 'suv' ? -0.52 : -0.95;

    // Side greenhouse window bands tucked cleanly onto the sloped tumblehome
    for (const side of [-1, 1]) {
      const sideWin = addMesh(
        motion,
        `side_glass_${side}`,
        new THREE.BoxGeometry(0.04, type === 'suv' ? 0.42 : 0.26, length * (type === 'suv' ? 0.56 : type === 'miata' ? 0.26 : 0.34)),
        glassMat,
        new THREE.Vector3(side * width * 0.415, type === 'suv' ? 1.38 : type === 'miata' ? 0.99 : 1.08, type === 'suv' ? -length * 0.12 : 0),
      );
      sideWin.rotation.z = side * (type === 'suv' ? 0.16 : 0.38);
    }
  }

  // 4. Sculpted Wheels & Tires
  const tireWidth = isPlayer ? (type === 'miata' ? 0.21 : 0.27) : (type === 'truck' ? 0.30 : 0.22);
  const wheels = [
    addWheel(motion, 'wheel_fl', -dimensions.frontTrack / 2, axleZ, dimensions.wheelRadius, tireWidth, options.caliperColor, isPlayer),
    addWheel(motion, 'wheel_fr', dimensions.frontTrack / 2, axleZ, dimensions.wheelRadius, tireWidth, options.caliperColor, isPlayer),
    addWheel(motion, 'wheel_rl', -dimensions.rearTrack / 2, -axleZ, dimensions.wheelRadius, isPlayer ? tireWidth + 0.03 : tireWidth, options.caliperColor, isPlayer),
    addWheel(motion, 'wheel_rr', dimensions.rearTrack / 2, -axleZ, dimensions.wheelRadius, isPlayer ? tireWidth + 0.03 : tireWidth, options.caliperColor, isPlayer),
  ];
  for (const wheel of wheels) wheel.userData.steerable = wheel.name.startsWith('wheel_f');

  // 5. Carbon aero trim (splitter, diffuser + strakes, side skirts, mirrors, plate, reverse lamps)
  addMesh(
    motion,
    'front_splitter',
    new THREE.BoxGeometry(width * 0.78, 0.05, 0.24),
    carbonMaterial,
    new THREE.Vector3(0, 0.27, length / 2 - 0.06),
  );
  addMesh(
    motion,
    'rear_diffuser',
    new THREE.BoxGeometry(width * 0.76, 0.15, 0.22),
    carbonMaterial,
    new THREE.Vector3(0, 0.29, -length / 2 + 0.04),
  );
  if (isPlayer) {
    for (let fin = -2; fin <= 2; fin += 1) {
      addMesh(
        motion,
        `diffuser_fin_${fin + 2}`,
        new THREE.BoxGeometry(0.025, 0.14, 0.20),
        darkMaterial,
        new THREE.Vector3(fin * width * 0.12, 0.29, -length / 2 - 0.02),
      );
    }
    addMesh(
      motion,
      'rear_plate',
      new THREE.BoxGeometry(0.42, 0.11, 0.03),
      new THREE.MeshStandardMaterial({ color: 0xe6e7de, roughness: 0.45 }),
      new THREE.Vector3(0, 0.49, -length / 2 - 0.015),
    );
    const revMat = new THREE.MeshStandardMaterial({
      color: 0xd8dde0,
      emissive: 0xffffff,
      emissiveIntensity: 0,
      roughness: 0.25,
      toneMapped: false,
    });
    for (const side of [-1, 1]) {
      addMesh(
        motion,
        `reverse_light_${side}`,
        new THREE.BoxGeometry(0.18, 0.06, 0.035),
        revMat.clone(),
        new THREE.Vector3(side * width * 0.24, 0.49, -length / 2 - 0.022),
      );
    }
  }
  for (const side of [-1, 1]) {
    addMesh(
      motion,
      `side_skirt_${side}`,
      new THREE.BoxGeometry(0.08, 0.09, dimensions.wheelbase * 0.68),
      carbonMaterial,
      new THREE.Vector3(side * (width * 0.46), 0.26, 0),
    );
    addMesh(
      motion,
      `mirror_${side}`,
      new THREE.BoxGeometry(0.15, 0.07, 0.15),
      isPlayer ? carbonMaterial : paint,
      new THREE.Vector3(side * (width * 0.49), type === 'suv' ? 1.12 : 0.87, length * 0.21),
    );
  }

  // 6. HDR Emissive Lighting (running tail + BLAZING bright brake lights + CHMSL!)
  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xf4f8ff,
    emissiveIntensity: isPlayer ? 2.4 : 1.6,
    toneMapped: false,
  });
  const tailMaterial = new THREE.MeshStandardMaterial({
    color: 0x7a0c0e,
    emissive: 0xff161c,
    emissiveIntensity: 0.55, // Crisp running tail glow — makes BRAKING flare dramatically!
    toneMapped: false,
  });
  for (const side of [-1, 1]) {
    addMesh(
      motion,
      `headlight_${side}`,
      new THREE.BoxGeometry(0.32, 0.085, 0.06),
      headlightMaterial,
      new THREE.Vector3(side * width * 0.29, type === 'truck' ? 0.92 : type === 'suv' ? 0.74 : 0.48, length / 2 + 0.008),
    );
    addMesh(
      motion,
      `brake_light_${side}`,
      new THREE.BoxGeometry(type === 'mustang' ? 0.10 : 0.36, 0.11, 0.06),
      tailMaterial.clone(),
      new THREE.Vector3(side * width * 0.28, type === 'truck' ? 0.70 : type === 'suv' ? 0.86 : 0.62, -length / 2 - 0.015),
    );
  }
  if (isPlayer) {
    // Center high-mount stop lamp (3rd brake light!)
    addMesh(
      motion,
      'brake_light_chmsl',
      new THREE.BoxGeometry(width * 0.28, 0.035, 0.04),
      new THREE.MeshStandardMaterial({
        color: 0x52080a,
        emissive: 0xff1118,
        emissiveIntensity: 0.12,
        toneMapped: false,
      }),
      new THREE.Vector3(0, type === 'corvette' ? 0.93 : type === 'gt3' ? 0.98 : 0.90, -length * 0.34),
    );
    if (type === 'gt3' || type === 'supra' || type === 'corvette' || type === 'tesla') {
      addMesh(
        motion,
        'tail_light_bar',
        new THREE.BoxGeometry(width * 0.68, 0.042, 0.045),
        tailMaterial.clone(),
        new THREE.Vector3(0, 0.62, -length / 2 - 0.016),
      );
    }
  }

  addDetails(motion, options, darkMaterial, carbonMaterial, paint, tailMaterial);
  if (isPlayer && type !== 'tesla') {
    addExhaustTips(motion, type, length, width, options.flameColor);
  }

  // Wide soft ground contact shadow
  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x040706,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  const shadow = addMesh(
    root,
    'blob_shadow',
    new THREE.CircleGeometry(1, 18),
    shadowMaterial,
    new THREE.Vector3(0, -VEHICLE_RIDE_HEIGHT + 0.01, 0),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(width * 0.56, length * 0.48, 1);
  root.userData.dimensions = dimensions;
  return root;
}

function addSwanNeckWing(
  parent: THREE.Object3D,
  width: number,
  y: number,
  z: number,
  carbonMaterial: THREE.Material,
): void {
  addMesh(
    parent,
    'rear_wing',
    new THREE.BoxGeometry(width * 0.86, 0.05, 0.27),
    carbonMaterial,
    new THREE.Vector3(0, y, z),
  );
  for (const side of [-1, 1]) {
    addMesh(
      parent,
      `wing_endplate_${side}`,
      new THREE.BoxGeometry(0.032, 0.19, 0.30),
      carbonMaterial,
      new THREE.Vector3(side * width * 0.43, y - 0.01, z),
    );
    addMesh(
      parent,
      `wing_strut_${side}`,
      new THREE.BoxGeometry(0.038, 0.24, 0.12),
      carbonMaterial,
      new THREE.Vector3(side * width * 0.18, y - 0.11, z + 0.04),
    );
  }
}

function addDetails(
  parent: THREE.Object3D,
  options: ModelOptions,
  darkMaterial: THREE.Material,
  carbonMaterial: THREE.Material,
  paint: THREE.Material,
  tailMaterial: THREE.MeshStandardMaterial,
): void {
  const { type, dimensions } = options;
  const { length, width } = dimensions;
  if (type === 'corvette') {
    for (const side of [-1, 1]) {
      addMesh(
        parent,
        `side_intake_${side}`,
        new THREE.BoxGeometry(0.07, 0.28, 0.54),
        carbonMaterial,
        new THREE.Vector3(side * width * 0.48, 0.62, -length * 0.14),
      );
    }
    for (let vent = 0; vent < 4; vent += 1) {
      addMesh(
        parent,
        `rear_deck_vent_${vent}`,
        new THREE.BoxGeometry(0.08, 0.025, 0.44),
        darkMaterial,
        new THREE.Vector3((vent - 1.5) * 0.15, 0.87, -length * 0.30),
      );
    }
    addSwanNeckWing(parent, width, 1.04, -length * 0.43, carbonMaterial);
  } else if (type === 'gt3') {
    addSwanNeckWing(parent, width, 1.12, -length * 0.42, carbonMaterial);
    addMesh(
      parent,
      'hood_vent',
      new THREE.BoxGeometry(width * 0.34, 0.025, 0.24),
      darkMaterial,
      new THREE.Vector3(0, 0.72, length * 0.38),
    );
    addMesh(
      parent,
      'front_grille',
      new THREE.BoxGeometry(width * 0.66, 0.15, 0.04),
      darkMaterial,
      new THREE.Vector3(0, 0.39, length * 0.50),
    );
  } else if (type === 'bmw') {
    for (const side of [-1, 1]) {
      addMesh(
        parent,
        `kidney_grille_${side}`,
        new THREE.BoxGeometry(width * 0.13, 0.26, 0.045),
        darkMaterial,
        new THREE.Vector3(side * width * 0.09, 0.50, length * 0.502),
      );
    }
    addMesh(
      parent,
      'trunk_lip',
      new THREE.BoxGeometry(width * 0.62, 0.05, 0.17),
      carbonMaterial,
      new THREE.Vector3(0, 0.86, -length * 0.45),
    );
  } else if (type === 'supra') {
    addMesh(
      parent,
      'ducktail',
      new THREE.BoxGeometry(width * 0.62, 0.09, 0.18),
      paint,
      new THREE.Vector3(0, 0.85, -length * 0.45),
    );
    addMesh(
      parent,
      'front_grille',
      new THREE.BoxGeometry(width * 0.64, 0.16, 0.04),
      darkMaterial,
      new THREE.Vector3(0, 0.40, length * 0.50),
    );
  } else if (type === 'mustang') {
    addMesh(
      parent,
      'hood_bulge',
      new THREE.BoxGeometry(width * 0.42, 0.045, length * 0.25),
      paint,
      new THREE.Vector3(0, 0.88, length * 0.26),
    );
    addMesh(
      parent,
      'lip_spoiler',
      new THREE.BoxGeometry(width * 0.62, 0.055, 0.18),
      carbonMaterial,
      new THREE.Vector3(0, 0.86, -length * 0.45),
    );
    for (const side of [-1, 1]) {
      for (let bar = 0; bar < 3; bar += 1) {
        addMesh(
          parent,
          `tri_bar_tail_${side}_${bar}`,
          new THREE.BoxGeometry(0.038, 0.14, 0.035),
          tailMaterial.clone(),
          new THREE.Vector3(side * width * (0.24 + bar * 0.055), 0.62, -length * 0.50 - 0.022),
        );
      }
    }
  } else if (type === 'miata') {
    addMesh(
      parent,
      'front_mouth',
      new THREE.BoxGeometry(width * 0.48, 0.13, 0.04),
      darkMaterial,
      new THREE.Vector3(0, 0.39, length * 0.50),
    );
    for (const side of [-1, 1]) {
      addMesh(
        parent,
        `roll_hoop_${side}`,
        new THREE.BoxGeometry(0.16, 0.16, 0.10),
        darkMaterial,
        new THREE.Vector3(side * width * 0.22, 0.98, -length * 0.12),
      );
    }
  } else if (type === 'tesla') {
    // Sleek smooth EV nose (no grille!), subtle lower cooling slot, panoramic glass roof & carbon lip spoiler
    addMesh(
      parent,
      'ev_lower_slot',
      new THREE.BoxGeometry(width * 0.52, 0.06, 0.04),
      darkMaterial,
      new THREE.Vector3(0, 0.34, length * 0.498),
    );
    addMesh(
      parent,
      'panoramic_roof',
      new THREE.BoxGeometry(width * 0.68, 0.03, length * 0.36),
      new THREE.MeshPhysicalMaterial({
        color: 0x0a1116,
        roughness: 0.06,
        metalness: 0.85,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
      }),
      new THREE.Vector3(0, 1.375, length * 0.01),
    );
    addMesh(
      parent,
      'plaid_lip_spoiler',
      new THREE.BoxGeometry(width * 0.64, 0.04, 0.14),
      carbonMaterial,
      new THREE.Vector3(0, 0.88, -length * 0.455),
    );
  } else if (type === 'suv') {
    for (const side of [-1, 1]) {
      addMesh(
        parent,
        `roof_rail_${side}`,
        new THREE.BoxGeometry(0.05, 0.06, length * 0.48),
        darkMaterial,
        new THREE.Vector3(side * width * 0.33, 1.77, -0.06 * length),
      );
    }
  } else if (type === 'truck') {
    addMesh(
      parent,
      'truck_cabin_glass',
      new THREE.BoxGeometry(width * 0.78, 0.56, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x16242c, metalness: 0.8, roughness: 0.12 }),
      new THREE.Vector3(0, 1.96, length * 0.33),
    );
    addMesh(
      parent,
      'truck_grille',
      new THREE.BoxGeometry(width * 0.68, 0.48, 0.05),
      darkMaterial,
      new THREE.Vector3(0, 0.94, length * 0.502),
    );
    addMesh(
      parent,
      'truck_rear_bumper',
      new THREE.BoxGeometry(width * 0.92, 0.14, 0.12),
      darkMaterial,
      new THREE.Vector3(0, 0.48, -length * 0.505),
    );
  }
}

function dimensionsFromPreset(spec: CarSpec): ModelDimensions {
  const radius = driveWheelRadiusM(spec.tire);
  return {
    length: spec.lengthM,
    width: spec.widthM,
    wheelbase: spec.wheelbaseM,
    frontTrack: spec.frontTrackM,
    rearTrack: spec.rearTrackM,
    wheelRadius: radius,
  };
}

function modelTypeForPreset(id: string): ModelType {
  switch (id) {
    case 'corvette-c8-z06': return 'corvette';
    case 'bmw-m4-competition': return 'bmw';
    case 'toyota-gr-supra-30': return 'supra';
    case 'porsche-911-gt3': return 'gt3';
    case 'mazda-mx5-nd': return 'miata';
    case 'tesla-model-s-plaid': return 'tesla';
    default: return 'mustang';
  }
}

function caliperColorForPreset(id: string): number {
  switch (id) {
    case 'corvette-c8-z06': return 0xe84830;
    case 'porsche-911-gt3': return 0xf0be2e;
    case 'bmw-m4-competition': return 0x2f75d6;
    case 'toyota-gr-supra-30': return 0xd83232;
    case 'mazda-mx5-nd': return 0xd93838;
    case 'tesla-model-s-plaid': return 0xd6242a;
    default: return 0xe63a2e;
  }
}

export function buildCarModel(spec: CarSpec, color = spec.color): THREE.Group {
  const type = modelTypeForPreset(spec.id);
  return buildModel({
    id: spec.id,
    type,
    color,
    dimensions: dimensionsFromPreset(spec),
    flameColor: type === 'corvette' || type === 'gt3' ? 0x7bc2ff : 0xffa146,
    caliperColor: caliperColorForPreset(spec.id),
  }, true);
}

export function buildGenericPlayerModel(color = 0xe4a544): THREE.Group {
  return buildModel({
    id: 'custom-player-car',
    type: 'sedan',
    color,
    dimensions: {
      length: 4.4,
      width: 1.9,
      wheelbase: 2.6,
      frontTrack: 1.55,
      rearTrack: 1.55,
      wheelRadius: 0.34,
    },
    flameColor: 0xffa146,
    caliperColor: 0xc8f052,
  }, true);
}

export function buildTrafficModel(
  type: TrafficBodyType,
  color: number,
  length: number,
  width: number,
): THREE.Group {
  const key = `${type}:${color}:${length}:${width}`;
  let template = TRAFFIC_TEMPLATES.get(key);
  if (!template) {
    const wheelbase = type === 'truck' ? 5.2 : length * 0.61;
    template = buildModel({
      id: `traffic-${type}`,
      type,
      color,
      dimensions: {
        length,
        width,
        wheelbase,
        frontTrack: width * 0.84,
        rearTrack: width * 0.84,
        wheelRadius: type === 'truck' ? 0.48 : 0.34,
      },
      flameColor: 0xffa146,
      caliperColor: 0x555555,
    }, false);
    TRAFFIC_TEMPLATES.set(key, template);
  }
  const vehicle = template.clone(true);
  vehicle.traverse((object) => {
    if (
      !(object instanceof THREE.Mesh) ||
      (!object.name.startsWith('brake_light_') && !object.name.startsWith('tri_bar_tail_'))
    ) return;
    object.material = Array.isArray(object.material)
      ? object.material.map((material) => material.clone())
      : object.material.clone();
  });
  return vehicle;
}

export function setCarWheels(
  root: THREE.Object3D,
  spinRadians: number,
  steeringAngle: number,
): void {
  for (const name of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
    const wheel = root.getObjectByName(name);
    if (!wheel) continue;
    wheel.rotation.order = 'YXZ';
    wheel.rotation.x = spinRadians;
    wheel.rotation.y = name.startsWith('wheel_f') ? steeringAngle : 0;
  }
}

export function setBrakeLights(root: THREE.Object3D, braking: boolean): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const isBrake =
      obj.name === 'brake_light_-1' ||
      obj.name === 'brake_light_1' ||
      obj.name === 'tail_light_bar' ||
      obj.name.startsWith('tri_bar_tail_');
    const isChmsl = obj.name === 'brake_light_chmsl';
    if (!isBrake && !isChmsl) return;
    const material = obj.material;
    if (!(material instanceof THREE.MeshStandardMaterial)) return;
    if (isChmsl) {
      material.emissiveIntensity = braking ? 4.0 : 0.08;
      material.color.setHex(braking ? 0xff1e24 : 0x52080a);
    } else {
      material.emissiveIntensity = braking ? 3.8 : 0.55;
      material.color.setHex(braking ? 0xff2228 : 0x7a0c0e);
    }
  });
}

export function setReverseLights(root: THREE.Object3D, reversing: boolean): void {
  for (const name of ['reverse_light_-1', 'reverse_light_1']) {
    const light = root.getObjectByName(name);
    if (light instanceof THREE.Mesh && light.material instanceof THREE.MeshStandardMaterial) {
      light.material.emissiveIntensity = reversing ? 3.4 : 0;
      light.material.color.setHex(reversing ? 0xffffff : 0xd8dde0);
    }
  }
}

export function setModelPaint(root: THREE.Object3D, color: number): void {
  let found = false;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const n = obj.name.toLowerCase();
    if (n !== 'body' && !n.includes('paint') && n !== 'main') return;
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const material of materials) {
      if (material instanceof THREE.MeshStandardMaterial) {
        material.color.setHex(color);
        found = true;
      }
    }
  });
  if (!found) {
    const body = root.getObjectByName('body');
    if (body instanceof THREE.Mesh && body.material instanceof THREE.MeshStandardMaterial) {
      body.material.color.setHex(color);
    }
  }
}

export function triangleCount(root: THREE.Object3D): number {
  let triangles = 0;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const indexCount = object.geometry.index?.count;
    const positionCount = object.geometry.getAttribute('position').count;
    triangles += Math.floor((indexCount ?? positionCount) / 3);
  });
  return triangles;
}

export function disposeModelResources(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    if (!object.geometry.userData.shared) geometries.add(object.geometry);
    const meshMaterials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of meshMaterials) {
      if (material.userData.shared) continue;
      materials.add(material);
      let materialTextures: Array<THREE.Texture | null> = [];
      if (material instanceof THREE.MeshStandardMaterial) {
        materialTextures = [
          material.map,
          material.alphaMap,
          material.aoMap,
          material.envMap,
          material.lightMap,
          material.bumpMap,
          material.normalMap,
          material.displacementMap,
          material.emissiveMap,
          material.metalnessMap,
          material.roughnessMap,
        ];
      } else if (material instanceof THREE.MeshBasicMaterial) {
        materialTextures = [material.map, material.alphaMap, material.aoMap, material.envMap, material.lightMap];
      }
      const texture = materialTextures[0];
      if (texture && !texture.userData.shared && !isSharedPbrTexture(texture)) textures.add(texture);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const texture of textures) texture.dispose();
  for (const material of materials) material.dispose();
}
