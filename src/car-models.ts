import * as THREE from 'three';
import { driveWheelRadiusM, type CarSpec } from './car-presets';

export const VEHICLE_RIDE_HEIGHT = 0.35;

export type TrafficBodyType = 'hatchback' | 'sedan' | 'suv' | 'truck';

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
  type: TrafficBodyType | 'corvette' | 'bmw' | 'supra' | 'mustang';
  color: number;
  dimensions: ModelDimensions;
  flameColor: number;
}

const TRAFFIC_TEMPLATES = new Map<string, THREE.Group>();
const FLAME_GEOMETRY = new THREE.ConeGeometry(0.07, 0.32, 5);
FLAME_GEOMETRY.userData.shared = true;

function bodyMaterial(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.42,
    metalness: 0.28,
    name: 'body-paint',
  });
}

function profilePoints(type: ModelOptions['type'], length: number): readonly [number, number][] {
  const half = length / 2;
  switch (type) {
    case 'corvette':
      return [
        [-half, 0.32], [-half, 0.72], [-0.34 * length, 0.78], [-0.19 * length, 1.18],
        [-0.035 * length, 1.37], [0.105 * length, 1.34], [0.25 * length, 0.84],
        [0.43 * length, 0.77], [half, 0.52], [half, 0.32],
      ];
    case 'bmw':
      return [
        [-half, 0.32], [-half, 0.74], [-0.31 * length, 0.78], [-0.14 * length, 1.3],
        [0.025 * length, 1.42], [0.19 * length, 1.27], [0.32 * length, 0.88],
        [0.45 * length, 0.8], [half, 0.52], [half, 0.32],
      ];
    case 'supra':
      return [
        [-half, 0.32], [-half, 0.73], [-0.34 * length, 0.8], [-0.19 * length, 1.15],
        [-0.025 * length, 1.39], [0.12 * length, 1.35], [0.25 * length, 0.84],
        [0.42 * length, 0.79], [half, 0.54], [half, 0.32],
      ];
    case 'mustang':
      return [
        [-half, 0.32], [-half, 0.75], [-0.32 * length, 0.79], [-0.1 * length, 1.32],
        [0.075 * length, 1.4], [0.23 * length, 1.25], [0.34 * length, 0.85],
        [0.46 * length, 0.78], [half, 0.5], [half, 0.32],
      ];
    case 'truck':
      return [
        [-half, 0.38], [-half, 2.65], [0.12 * length, 2.65], [0.22 * length, 1.9],
        [0.44 * length, 1.55], [half, 1.25], [half, 0.38],
      ];
    case 'suv':
      return [
        [-half, 0.34], [-half, 1.48], [-0.22 * length, 1.65], [0.18 * length, 1.65],
        [0.36 * length, 1.25], [half, 0.92], [half, 0.34],
      ];
    case 'hatchback':
      return [
        [-half, 0.32], [-half, 1.25], [-0.17 * length, 1.48], [0.16 * length, 1.46],
        [0.38 * length, 0.83], [half, 0.68], [half, 0.32],
      ];
    case 'sedan':
      return [
        [-half, 0.32], [-half, 0.74], [-0.3 * length, 0.8], [-0.13 * length, 1.35],
        [0.12 * length, 1.35], [0.31 * length, 0.82], [0.46 * length, 0.76],
        [half, 0.5], [half, 0.32],
      ];
  }
}

function extrudedSideShape(
  type: ModelOptions['type'],
  length: number,
  width: number,
  points = profilePoints(type, length),
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const first = points[0];
  if (!first) throw new Error('A vehicle side profile must contain at least one point');
  shape.moveTo(first[0], first[1]);
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    if (point) shape.lineTo(point[0], point[1]);
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: false,
    curveSegments: 1,
  });
  geometry.rotateY(-Math.PI / 2);
  geometry.translate(width / 2, 0, 0);
  return geometry;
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
): THREE.Group {
  const pivot = new THREE.Group();
  pivot.name = name;
  pivot.position.set(x, radius, z);
  parent.add(pivot);
  const tire = addMesh(
    pivot,
    `${name}_tire`,
    new THREE.CylinderGeometry(radius, radius, 0.22, 10),
    new THREE.MeshStandardMaterial({ color: 0x171a1a, roughness: 0.93 }),
    new THREE.Vector3(),
  );
  tire.rotation.z = Math.PI / 2;
  const rim = addMesh(
    pivot,
    `${name}_rim`,
    new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, 0.232, 8),
    new THREE.MeshStandardMaterial({ color: 0x9ca6a6, metalness: 0.75, roughness: 0.3 }),
    new THREE.Vector3(),
  );
  rim.rotation.z = Math.PI / 2;
  for (let spoke = 0; spoke < 5; spoke += 1) {
    const angle = spoke * Math.PI * 2 / 5;
    const bar = addMesh(
      pivot,
      `${name}_spoke_${spoke}`,
      new THREE.BoxGeometry(radius * 0.1, radius * 0.75, 0.03),
      new THREE.MeshStandardMaterial({ color: 0xc3cccc, metalness: 0.8, roughness: 0.25 }),
      new THREE.Vector3(0, 0, 0),
    );
    bar.rotation.x = angle;
    bar.rotation.z = Math.PI / 2;
  }
  return pivot;
}

function addExhaustTips(
  parent: THREE.Object3D,
  type: ModelOptions['type'],
  length: number,
  width: number,
  flameColor: number,
): void {
  const count = type === 'corvette' || type === 'mustang' || type === 'bmw' ? 4 : 2;
  const tipMaterial = new THREE.MeshStandardMaterial({
    color: 0x777e81,
    metalness: 0.88,
    roughness: 0.25,
  });
  const flameMaterial = new THREE.MeshBasicMaterial({
    color: flameColor,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let index = 0; index < count; index += 1) {
    const x = count === 4
      ? (index - 1.5) * Math.min(0.28, width * 0.12)
      : (index - 0.5) * Math.min(0.48, width * 0.24);
    const tip = new THREE.Group();
    tip.name = `exhaust_${index + 1}`;
    tip.position.set(x, 0.31, -length / 2 + 0.025);
    parent.add(tip);
    const tube = addMesh(
      tip,
      `exhaust_tip_${index + 1}`,
      new THREE.CylinderGeometry(0.055, 0.055, 0.14, 8, 1, true),
      tipMaterial,
      new THREE.Vector3(0, 0, -0.02),
    );
    tube.rotation.x = Math.PI / 2;
    for (let flame = 0; flame < 2; flame += 1) {
      const mesh = new THREE.Mesh(FLAME_GEOMETRY, flameMaterial);
      mesh.name = `flame_${index * 2 + flame + 1}`;
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.z = -0.11 - flame * 0.04;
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
      tip.position.set(side * spec.widthM * 0.3, 0.31, -spec.lengthM / 2 + 0.025);
      bodyMotion.add(tip);
      tipNodes.push(tip);
    }
  }
  const material = new THREE.MeshBasicMaterial({
    color: spec.id === 'corvette-c8-z06' ? 0x9bcaff : 0xffa146,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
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

function buildModel(options: ModelOptions): THREE.Group {
  const { dimensions, type, color } = options;
  const root = new THREE.Group();
  root.name = options.id;
  const motion = new THREE.Group();
  motion.name = 'bodyMotion';
  motion.position.y = -VEHICLE_RIDE_HEIGHT;
  root.add(motion);

  const paint = bodyMaterial(color);
  addMesh(
    motion,
    'body',
    extrudedSideShape(type, dimensions.length, dimensions.width),
    paint.clone(),
    new THREE.Vector3(),
  );

  const cabinStart = type === 'corvette' ? -0.12 : -0.2;
  const cabinEnd = type === 'mustang' ? 0.2 : 0.15;
  const cabinPoints: readonly [number, number][] = [
    [cabinStart * dimensions.length, 0.84],
    [cabinStart * dimensions.length + 0.13 * dimensions.length, 1.24],
    [cabinEnd * dimensions.length, 1.22],
    [cabinEnd * dimensions.length + 0.13 * dimensions.length, 0.84],
  ];
  addMesh(
    motion,
    'glass',
    extrudedSideShape(type, dimensions.length, dimensions.width * 0.62, cabinPoints),
    new THREE.MeshStandardMaterial({
      color: 0x4c6870,
      roughness: 0.22,
      metalness: 0.45,
      transparent: true,
      opacity: 0.9,
    }),
    new THREE.Vector3(),
  );

  const axleZ = dimensions.wheelbase / 2;
  const wheels = [
    addWheel(motion, 'wheel_fl', -dimensions.frontTrack / 2, axleZ, dimensions.wheelRadius),
    addWheel(motion, 'wheel_fr', dimensions.frontTrack / 2, axleZ, dimensions.wheelRadius),
    addWheel(motion, 'wheel_rl', -dimensions.rearTrack / 2, -axleZ, dimensions.wheelRadius),
    addWheel(motion, 'wheel_rr', dimensions.rearTrack / 2, -axleZ, dimensions.wheelRadius),
  ];
  for (const wheel of wheels) wheel.userData.steerable = wheel.name.startsWith('wheel_f');

  const darkMaterial = new THREE.MeshStandardMaterial({ color: 0x15191a, roughness: 0.7, metalness: 0.2 });
  addMesh(
    motion,
    'front_splitter',
    new THREE.BoxGeometry(dimensions.width * 0.82, 0.06, 0.28),
    darkMaterial,
    new THREE.Vector3(0, 0.33, dimensions.length / 2 - 0.12),
  );
  addMesh(
    motion,
    'rear_diffuser',
    new THREE.BoxGeometry(dimensions.width * 0.76, 0.12, 0.32),
    darkMaterial,
    new THREE.Vector3(0, 0.28, -dimensions.length / 2 + 0.16),
  );
  for (const side of [-1, 1]) {
    addMesh(
      motion,
      `side_skirt_${side}`,
      new THREE.BoxGeometry(0.1, 0.12, dimensions.wheelbase * 0.66),
      darkMaterial,
      new THREE.Vector3(side * (dimensions.width * 0.43), 0.32, 0),
    );
    const mirror = addMesh(
      motion,
      `mirror_${side}`,
      new THREE.BoxGeometry(0.12, 0.08, 0.17),
      paint,
      new THREE.Vector3(side * (dimensions.width * 0.43), 0.91, dimensions.length * 0.22),
    );
    mirror.castShadow = false;
  }

  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff0cc,
    emissive: 0xffe6aa,
    emissiveIntensity: 1.6,
  });
  const tailMaterial = new THREE.MeshStandardMaterial({
    color: 0x9e1618,
    emissive: 0x7d090b,
    emissiveIntensity: 0.55,
  });
  for (const side of [-1, 1]) {
    addMesh(
      motion,
      `headlight_${side}`,
      new THREE.BoxGeometry(0.28, 0.11, 0.05),
      headlightMaterial,
      new THREE.Vector3(side * dimensions.width * 0.32, 0.55, dimensions.length / 2 - 0.03),
    );
    addMesh(
      motion,
      `brake_light_${side}`,
      new THREE.BoxGeometry(type === 'mustang' ? 0.12 : 0.34, 0.14, 0.06),
      tailMaterial.clone(),
      new THREE.Vector3(side * dimensions.width * 0.31, 0.56, -dimensions.length / 2 + 0.03),
    );
  }
  addDetails(motion, options, darkMaterial, paint.clone());
  addExhaustTips(motion, type, dimensions.length, dimensions.width, options.flameColor);

  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x07100d,
    transparent: true,
    opacity: 0.23,
    depthWrite: false,
  });
  const shadow = addMesh(
    root,
    'blob_shadow',
    new THREE.CircleGeometry(1, 12),
    shadowMaterial,
    new THREE.Vector3(0, -VEHICLE_RIDE_HEIGHT + 0.008, 0),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(dimensions.width * 0.62, dimensions.length * 0.42, 1);
  root.userData.dimensions = dimensions;
  return root;
}

function addDetails(
  parent: THREE.Object3D,
  options: ModelOptions,
  darkMaterial: THREE.Material,
  paint: THREE.Material,
): void {
  const { type, dimensions } = options;
  const { length, width } = dimensions;
  if (type === 'corvette') {
    for (const side of [-1, 1]) {
      addMesh(
        parent,
        `side_intake_${side}`,
        new THREE.BoxGeometry(0.06, 0.28, 0.42),
        darkMaterial,
        new THREE.Vector3(side * width * 0.48, 0.62, -length * 0.13),
      );
    }
    for (let vent = 0; vent < 4; vent += 1) {
      addMesh(
        parent,
        `rear_deck_vent_${vent}`,
        new THREE.BoxGeometry(0.08, 0.025, 0.45),
        darkMaterial,
        new THREE.Vector3((vent - 1.5) * 0.14, 0.76, -length * 0.3),
      );
    }
    addMesh(
      parent,
      'rear_wing',
      new THREE.BoxGeometry(width * 0.72, 0.07, 0.25),
      darkMaterial,
      new THREE.Vector3(0, 0.96, -length * 0.39),
    );
  } else if (type === 'bmw') {
    addMesh(
      parent,
      'generic_kidney_grille',
      new THREE.BoxGeometry(width * 0.26, 0.26, 0.035),
      darkMaterial,
      new THREE.Vector3(0, 0.55, length * 0.49),
    );
    addMesh(
      parent,
      'trunk_lip',
      new THREE.BoxGeometry(width * 0.55, 0.05, 0.18),
      paint,
      new THREE.Vector3(0, 0.84, -length * 0.42),
    );
  } else if (type === 'supra') {
    addMesh(
      parent,
      'ducktail',
      new THREE.BoxGeometry(width * 0.55, 0.055, 0.19),
      paint,
      new THREE.Vector3(0, 0.81, -length * 0.42),
    );
  } else if (type === 'mustang') {
    addMesh(
      parent,
      'lip_spoiler',
      new THREE.BoxGeometry(width * 0.58, 0.05, 0.17),
      paint,
      new THREE.Vector3(0, 0.83, -length * 0.43),
    );
    for (const side of [-1, 1]) {
      for (let bar = 0; bar < 3; bar += 1) {
        addMesh(
          parent,
          `tri_bar_tail_${side}_${bar}`,
          new THREE.BoxGeometry(0.035, 0.12, 0.025),
          new THREE.MeshStandardMaterial({ color: 0xff3438, emissive: 0xb31018, emissiveIntensity: 0.8 }),
          new THREE.Vector3(side * width * 0.31, 0.58, -length * 0.49 + bar * 0.055),
        );
      }
    }
  } else if (type === 'truck') {
    addMesh(
      parent,
      'truck_cabin_glass',
      new THREE.BoxGeometry(width * 0.72, 0.65, 0.035),
      new THREE.MeshStandardMaterial({ color: 0x516a70, metalness: 0.25, roughness: 0.2 }),
      new THREE.Vector3(0, 1.85, length * 0.35),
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

export function buildCarModel(spec: CarSpec, color = spec.color): THREE.Group {
  const type = spec.id === 'corvette-c8-z06'
    ? 'corvette'
    : spec.id === 'bmw-m4-competition'
      ? 'bmw'
      : spec.id === 'toyota-gr-supra-30'
        ? 'supra'
        : 'mustang';
  return buildModel({
    id: spec.id,
    type,
    color,
    dimensions: dimensionsFromPreset(spec),
    flameColor: type === 'corvette' ? 0x7bbcff : 0xffa146,
  });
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
  });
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
        frontTrack: width * 0.82,
        rearTrack: width * 0.82,
        wheelRadius: type === 'truck' ? 0.48 : 0.34,
      },
      flameColor: 0xffa146,
    });
    TRAFFIC_TEMPLATES.set(key, template);
  }
  const vehicle = template.clone(true);
  vehicle.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !object.name.startsWith('brake_light_')) return;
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
    wheel.rotation.x = spinRadians;
    wheel.rotation.y = name.startsWith('wheel_f') ? steeringAngle : 0;
  }
}

export function setBrakeLights(root: THREE.Object3D, braking: boolean): void {
  for (const name of ['brake_light_-1', 'brake_light_1']) {
    const light = root.getObjectByName(name);
    if (!light || !(light instanceof THREE.Mesh)) continue;
    const material = light.material;
    if (material instanceof THREE.MeshStandardMaterial) {
      material.emissiveIntensity = braking ? 3.2 : 0.55;
      material.color.setHex(braking ? 0xff2b30 : 0x9e1618);
    }
  }
}

export function setModelPaint(root: THREE.Object3D, color: number): void {
  const body = root.getObjectByName('body');
  if (!(body instanceof THREE.Mesh)) return;
  const materials = Array.isArray(body.material) ? body.material : [body.material];
  for (const material of materials) {
    if (material instanceof THREE.MeshStandardMaterial) material.color.setHex(color);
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
      for (const texture of materialTextures) {
        if (texture && !texture.userData.shared) textures.add(texture);
      }
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const texture of textures) texture.dispose();
  for (const material of materials) material.dispose();
}

