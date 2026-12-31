import * as THREE from 'three';
import { ProceduralRoad, type Biome, type RoadSurfaceSample } from './road';
import { BIOME_PALETTE, type BiomePalette, sceneryTreeCount } from './map-settings';
import type { Quality, SceneryDensity } from './map-settings';
import { createBuildingInteriorMaterial, getPbrLibrary } from './pbr-textures';

export const LANE_WIDTH = 3.6;
export const MEDIAN_HALF_WIDTH = 0.7;
export const LANES_PER_SIDE = 4;
// 4 lanes each side (8 lanes total) divided by a concrete Jersey median barrier!
export const SAME_DIRECTION_LANE_OFFSETS = [2.5, 6.1, 9.7, 13.3];
export const ONCOMING_LANE_OFFSETS = [-2.5, -6.1, -9.7, -13.3];
export const LANE_OFFSETS = [...ONCOMING_LANE_OFFSETS, ...SAME_DIRECTION_LANE_OFFSETS];
export const ROAD_HALF_WIDTH = MEDIAN_HALF_WIDTH + LANE_WIDTH * LANES_PER_SIDE; // 15.1 m (30.2 m total expressway!)
const SHOULDER_WIDTH = 2.4;
const CHUNK_LENGTH = 50;
const ROAD_BEHIND = 100;
const ROAD_AHEAD = 850;

const BIOME_COLORS: Record<Biome, BiomePalette> = BIOME_PALETTE;

const PBR = getPbrLibrary();

const ROAD_MATERIAL = new THREE.MeshStandardMaterial({
  color: PBR ? 0xffffff : 0x31373a,
  ...(PBR ? {
    map: PBR.asphalt.map,
    normalMap: PBR.asphalt.normalMap,
    roughnessMap: PBR.asphalt.roughnessMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
  } : {}),
  roughness: 0.9,
  metalness: 0.1,
  side: THREE.DoubleSide,
});

const SHOULDER_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0x454a4a,
  roughness: 0.96,
  ...(PBR ? { normalMap: PBR.terrainNormal, normalScale: new THREE.Vector2(0.5, 0.5) } : {}),
  side: THREE.DoubleSide,
});

export function setRoadRoughness(roughness: number): void {
  const clamped = Math.max(0, Math.min(1, roughness));
  ROAD_MATERIAL.roughness = clamped;
  const wet = clamped < 0.7;
  ROAD_MATERIAL.metalness = wet ? 0.26 : 0.08;
  if (PBR) {
    ROAD_MATERIAL.normalScale.set(wet ? 0.16 : 0.36, wet ? 0.16 : 0.36);
  }
}

const MARKING_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xe6e4cc, side: THREE.DoubleSide });
const CENTER_LINE_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xf0c234, side: THREE.DoubleSide });
const EDGE_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xf0ead2, side: THREE.DoubleSide });

const POST_MATERIAL = new THREE.MeshStandardMaterial({ color: 0x3b4246, roughness: 0.62, metalness: 0.52 });
const REFLECTOR_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0xffd26a,
  emissive: 0xffae2e,
  emissiveIntensity: 0.6,
  roughness: 0.25,
  toneMapped: false,
});
const LAMP_HEAD_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0xfff0cc,
  emissive: 0xffd896,
  emissiveIntensity: 0.5,
  roughness: 0.2,
  toneMapped: false,
});

const BUILDING_INTERIOR_MAT = typeof document !== 'undefined'
  ? createBuildingInteriorMaterial(4, 6)
  : new THREE.MeshStandardMaterial({ color: 0x2a343d, roughness: 0.4, metalness: 0.6 });

export function setNightLights(intensity: number, skyTint?: THREE.Color): void {
  const alpha = Math.max(0, Math.min(1, intensity));
  REFLECTOR_MATERIAL.emissiveIntensity = 0.55 + alpha * 2.2;
  LAMP_HEAD_MATERIAL.emissiveIntensity = 0.4 + alpha * 2.6;
  if (BUILDING_INTERIOR_MAT instanceof THREE.ShaderMaterial) {
    BUILDING_INTERIOR_MAT.uniforms.uNightGlow.value = alpha;
    if (skyTint) (BUILDING_INTERIOR_MAT.uniforms.uSkyTint.value as THREE.Color).copy(skyTint);
  }
}

const TREE_TRUNK_GEOMETRY = new THREE.CylinderGeometry(0.22, 0.38, 3.0, 6);
const TREE_CROWN_LOW_GEOMETRY = new THREE.ConeGeometry(2.3, 4.2, 7);
const TREE_CROWN_TOP_GEOMETRY = new THREE.ConeGeometry(1.55, 3.6, 7);
const HILL_GEOMETRY = new THREE.DodecahedronGeometry(28, 1);
const ROCK_GEOMETRY = new THREE.DodecahedronGeometry(1.2, 0);
const CACTUS_TRUNK_GEOMETRY = new THREE.CylinderGeometry(0.32, 0.46, 3.1, 6);
const POST_GEOMETRY = new THREE.BoxGeometry(0.14, 1.05, 0.14);
const REFLECTOR_GEOMETRY = new THREE.BoxGeometry(0.16, 0.22, 0.08);
const LAMP_POLE_GEOMETRY = new THREE.CylinderGeometry(0.09, 0.14, 7.6, 6);
const LAMP_ARM_GEOMETRY = new THREE.BoxGeometry(2.4, 0.14, 0.14);
const LAMP_HEAD_GEOMETRY = new THREE.BoxGeometry(0.9, 0.16, 0.34);
const GANTRY_PILLAR_GEOMETRY = new THREE.CylinderGeometry(0.28, 0.34, 8.2, 8);
const GANTRY_BEAM_GEOMETRY = new THREE.BoxGeometry(ROAD_HALF_WIDTH * 2 + SHOULDER_WIDTH * 2 + 2.2, 0.42, 0.42);
const GUARDRAIL_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0x9aa4a9,
  roughness: 0.42,
  metalness: 0.72,
  side: THREE.DoubleSide,
});
const MEDIAN_BARRIER_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0x8f9496,
  roughness: 0.9,
  metalness: 0.08,
  side: THREE.DoubleSide,
});
const GANTRY_MESSAGES = [
  ['DOWNSHIFT', 'PASS CLOSE · DON\'T TOUCH'],
  ['NEXT EXIT', 'APEX PASS  14 KM'],
  ['KEEP MANUAL', 'HOLD THE BITE POINT'],
  ['EXIT 39', 'OLD BREAKWATER  2 KM'],
  ['HIGHWAY 9', 'SHIFT CLEAN · THREAD GAPS'],
] as const;
const GANTRY_SIGN_TEXTURES: THREE.CanvasTexture[] = [];

function getGantrySignMaterial(index: number): THREE.MeshStandardMaterial {
  if (typeof document === 'undefined') {
    return new THREE.MeshStandardMaterial({ color: 0x164a36, roughness: 0.5 });
  }
  const idx = index % GANTRY_MESSAGES.length;
  let tex = GANTRY_SIGN_TEXTURES[idx];
  if (!tex) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const [top, sub] = GANTRY_MESSAGES[idx]!;
      ctx.fillStyle = '#124634';
      ctx.fillRect(0, 0, 512, 128);
      ctx.strokeStyle = '#f2efe4';
      ctx.lineWidth = 6;
      ctx.strokeRect(10, 10, 492, 108);
      ctx.fillStyle = '#f5f2e8';
      ctx.font = 'bold 42px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(top, 256, 48);
      ctx.fillStyle = '#ffbe55';
      ctx.font = 'bold 26px Consolas, monospace';
      ctx.fillText(sub, 256, 90);
    }
    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    GANTRY_SIGN_TEXTURES[idx] = tex;
  }
  return new THREE.MeshStandardMaterial({
    map: tex,
    emissive: 0x265c42,
    emissiveIntensity: 0.35,
    roughness: 0.45,
    metalness: 0.1,
  });
}

function appendQuad(
  positions: number[],
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  d: THREE.Vector3,
  uvs?: number[],
  u0 = 0,
  u1 = 1,
  v0 = 0,
  v1 = 1,
): void {
  positions.push(a.x, a.y, a.z, b.x, b.y, b.z, d.x, d.y, d.z);
  positions.push(b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
  if (uvs) {
    uvs.push(u0, v0, u0, v1, u1, v0);
    uvs.push(u0, v1, u1, v1, u1, v0);
  }
}

function geometryFromPositions(positions: number[], uvs?: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (uvs && uvs.length > 0) {
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  }
  geometry.computeVertexNormals();
  return geometry;
}

const AUTUMN_CROWN_COLORS = [0xc25428, 0xdc782a, 0xe8ad38, 0x92331f];
const SHARED_GEOMETRIES = new Set<THREE.BufferGeometry>([
  TREE_TRUNK_GEOMETRY,
  TREE_CROWN_LOW_GEOMETRY,
  TREE_CROWN_TOP_GEOMETRY,
  HILL_GEOMETRY,
  ROCK_GEOMETRY,
  CACTUS_TRUNK_GEOMETRY,
  POST_GEOMETRY,
  REFLECTOR_GEOMETRY,
  LAMP_POLE_GEOMETRY,
  LAMP_ARM_GEOMETRY,
  LAMP_HEAD_GEOMETRY,
  GANTRY_PILLAR_GEOMETRY,
  GANTRY_BEAM_GEOMETRY,
]);
const SHARED_MATERIALS = new Set<THREE.Material>([
  ROAD_MATERIAL,
  SHOULDER_MATERIAL,
  MARKING_MATERIAL,
  EDGE_MATERIAL,
  CENTER_LINE_MATERIAL,
  POST_MATERIAL,
  REFLECTOR_MATERIAL,
  LAMP_HEAD_MATERIAL,
  GUARDRAIL_MATERIAL,
  MEDIAN_BARRIER_MATERIAL,
  BUILDING_INTERIOR_MAT,
]);

function autumnCrownColor(index: number): number {
  return AUTUMN_CROWN_COLORS[index % AUTUMN_CROWN_COLORS.length] ?? 0xc25428;
}

export class LoopTrack {
  road: ProceduralRoad;
  readonly length = Number.POSITIVE_INFINITY;
  readonly chunks = new THREE.Group();
  private readonly chunkGroups = new Map<number, THREE.Group>();
  private origin = new THREE.Vector3();
  private originDistance = 0;
  private quality: Quality = 'medium';
  private sceneryDensity: SceneryDensity = 'medium';

  constructor(
    private readonly scene: THREE.Scene,
    seed = '0',
    curviness = 5,
    hilliness = 4,
    fixedBiome: Biome | null = null,
    quality: Quality = 'medium',
    sceneryDensity: SceneryDensity = 'medium',
  ) {
    this.quality = quality;
    this.sceneryDensity = sceneryDensity;
    this.road = new ProceduralRoad(seed, curviness, hilliness, fixedBiome);
    this.scene.add(this.chunks);
    this.reset(seed);
  }

  get seed(): string {
    return this.road.seedText;
  }

  get biome(): Biome | null {
    return this.road.fixedBiome as Biome | null;
  }

  configure(
    curviness: number,
    hilliness: number,
    fixedBiome: Biome | null,
    quality: Quality,
    sceneryDensity: SceneryDensity,
  ): void {
    this.quality = quality;
    this.sceneryDensity = sceneryDensity;
    this.road = new ProceduralRoad(this.road.seedText, curviness, hilliness, fixedBiome);
  }

  reset(seed: string): void {
    for (const chunk of this.chunkGroups.values()) {
      this.chunks.remove(chunk);
      this.disposeChunk(chunk);
    }
    this.chunkGroups.clear();
    this.road.reset(seed);
    const start = this.road.sampleAt(0);
    this.origin.set(start.x, start.y, start.z);
    this.originDistance = 0;
    this.updateWindow(0);
  }

  point(distance: number, lateral = 0): THREE.Vector3 {
    return this.sample(distance, lateral).position;
  }

  absolutePoint(distance: number, lateral = 0): THREE.Vector3 {
    return this.road.sample(distance, lateral).position;
  }

  sample(distance: number, lateral = 0): RoadSurfaceSample {
    const sample = this.road.sample(distance, lateral);
    sample.position.sub(this.origin);
    return sample;
  }

  tangent(distance: number): THREE.Vector3 {
    return this.road.sample(distance).tangent;
  }

  advance(distance: number, meters: number): number {
    return distance + meters;
  }

  wrap(distance: number): number {
    return distance;
  }

  forwardGap(from: number, to: number): number {
    return to - from;
  }

  signedGap(from: number, to: number): number {
    return to - from;
  }

  nearestPoint(x: number, z: number, hintDistance: number, searchMeters = 250) {
    return this.road.nearestPoint(
      x + this.origin.x,
      z + this.origin.z,
      hintDistance,
      searchMeters,
    );
  }

  biomeAt(distance: number): Biome {
    return this.road.sampleAt(distance).biome;
  }

  updateWindow(playerDistance: number): THREE.Vector3 {
    this.road.generateTo(playerDistance + ROAD_AHEAD + CHUNK_LENGTH);
    const playerSample = this.road.sampleAt(playerDistance);
    const shift = new THREE.Vector3();
    if (playerDistance - this.originDistance >= 5000) {
      shift.set(
        playerSample.x - this.origin.x,
        playerSample.y - this.origin.y,
        playerSample.z - this.origin.z,
      );
      this.origin.copy(playerSample);
      this.originDistance = playerDistance;
      for (const chunk of this.chunkGroups.values()) chunk.position.sub(shift);
    }

    const firstChunk = Math.floor((playerDistance - ROAD_BEHIND) / CHUNK_LENGTH);
    const lastChunk = Math.floor((playerDistance + ROAD_AHEAD) / CHUNK_LENGTH);
    for (const [chunkId, chunk] of this.chunkGroups) {
      if (chunkId < firstChunk || chunkId > lastChunk) {
        this.chunks.remove(chunk);
        this.disposeChunk(chunk);
        this.chunkGroups.delete(chunkId);
      }
    }
    for (let chunkId = firstChunk; chunkId <= lastChunk; chunkId += 1) {
      if (this.chunkGroups.has(chunkId)) continue;
      const chunk = this.createChunk(chunkId);
      this.chunkGroups.set(chunkId, chunk);
      this.chunks.add(chunk);
    }
    const fog = this.scene.fog;
    if (fog instanceof THREE.Fog) fog.color.setHex(BIOME_COLORS[playerSample.biome].fog);
    return shift;
  }

  private createChunk(chunkId: number): THREE.Group {
    const start = chunkId * CHUNK_LENGTH;
    const end = start + CHUNK_LENGTH;
    const middleDistance = start + CHUNK_LENGTH / 2;
    const middle = this.road.sampleAt(middleDistance);
    const middlePosition = this.road.sample(middleDistance).position;
    const group = new THREE.Group();
    group.position.copy(middlePosition).sub(this.origin);
    const biomeColors = BIOME_COLORS[middle.biome];

    const terrainPositions: number[] = [];
    const roadPositions: number[] = [];
    const roadUvs: number[] = [];
    const shoulderPositions: number[] = [];
    const edgePositions: number[] = [];
    const markingPositions: number[] = [];
    const centerPositions: number[] = [];
    const guardrailPositions: number[] = [];
    const medianPositions: number[] = [];

    for (let distance = start; distance < end; distance += 2) {
      const nextDist = Math.min(end, distance + 2);
      const localA = (offset: number): THREE.Vector3 => this.road.sample(distance, offset).position.sub(middlePosition);
      const localB = (offset: number): THREE.Vector3 => this.road.sample(nextDist, offset).position.sub(middlePosition);

      // Continuous steel W-beam highway guardrails along both outer shoulders!
      for (const side of [-1, 1]) {
        const railOffset = side * (ROAD_HALF_WIDTH + SHOULDER_WIDTH - 0.12);
        const aLow = localA(railOffset);
        const bLow = localB(railOffset);
        const aHigh = aLow.clone();
        const bHigh = bLow.clone();
        aLow.y += 0.42;
        bLow.y += 0.42;
        aHigh.y += 0.78;
        bHigh.y += 0.78;
        appendQuad(guardrailPositions, aLow, bLow, bHigh, aHigh);
      }

      // Concrete Jersey median barrier dividing 4 oncoming lanes from 4 forward lanes
      const mLeftA = localA(-0.42);
      const mLeftB = localB(-0.42);
      const mRightA = localA(0.42);
      const mRightB = localB(0.42);
      const mTopLeftA = localA(-0.18); mTopLeftA.y += 0.92;
      const mTopLeftB = localB(-0.18); mTopLeftB.y += 0.92;
      const mTopRightA = localA(0.18); mTopRightA.y += 0.92;
      const mTopRightB = localB(0.18); mTopRightB.y += 0.92;
      appendQuad(medianPositions, mLeftA, mLeftB, mTopLeftB, mTopLeftA);
      appendQuad(medianPositions, mTopRightA, mTopRightB, mRightB, mRightA);
      appendQuad(medianPositions, mTopLeftA, mTopLeftB, mTopRightB, mTopRightA);

      appendQuad(terrainPositions, localA(-150), localB(-150), localB(150), localA(150));
      appendQuad(
        shoulderPositions,
        localA(-ROAD_HALF_WIDTH - SHOULDER_WIDTH),
        localB(-ROAD_HALF_WIDTH - SHOULDER_WIDTH),
        localB(ROAD_HALF_WIDTH + SHOULDER_WIDTH),
        localA(ROAD_HALF_WIDTH + SHOULDER_WIDTH),
      );
      appendQuad(
        roadPositions,
        localA(-ROAD_HALF_WIDTH),
        localB(-ROAD_HALF_WIDTH),
        localB(ROAD_HALF_WIDTH),
        localA(ROAD_HALF_WIDTH),
        roadUvs,
        0,
        2.5,
        distance / 12,
        nextDist / 12,
      );

      // Solid yellow shoulder stripes flanking the concrete Jersey median
      for (const line of [-MEDIAN_HALF_WIDTH - 0.14, MEDIAN_HALF_WIDTH + 0.14]) {
        appendQuad(
          centerPositions,
          localA(line - 0.06),
          localB(line - 0.06),
          localB(line + 0.06),
          localA(line + 0.06),
        );
      }

      for (const edge of [-ROAD_HALF_WIDTH + 0.22, ROAD_HALF_WIDTH - 0.22]) {
        appendQuad(
          edgePositions,
          localA(edge - Math.sign(edge) * 0.12),
          localB(edge - Math.sign(edge) * 0.12),
          localB(edge + Math.sign(edge) * 0.12),
          localA(edge + Math.sign(edge) * 0.12),
        );
      }

      // Dashed white lane dividers between all 4 lanes on EACH side (6 dashed lines total!)
      if (Math.floor(distance / 8) % 2 === 0) {
        const laneDividers = [
          -(MEDIAN_HALF_WIDTH + LANE_WIDTH),
          -(MEDIAN_HALF_WIDTH + LANE_WIDTH * 2),
          -(MEDIAN_HALF_WIDTH + LANE_WIDTH * 3),
          MEDIAN_HALF_WIDTH + LANE_WIDTH,
          MEDIAN_HALF_WIDTH + LANE_WIDTH * 2,
          MEDIAN_HALF_WIDTH + LANE_WIDTH * 3,
        ];
        for (const line of laneDividers) {
          appendQuad(
            markingPositions,
            localA(line - 0.055),
            localB(line - 0.055),
            localB(line + 0.055),
            localA(line + 0.055),
          );
        }
      }
    }

    const terrain = new THREE.Mesh(
      geometryFromPositions(terrainPositions),
      new THREE.MeshStandardMaterial({
        color: biomeColors.ground,
        roughness: 0.96,
        ...(PBR ? {
          normalMap: PBR.terrainNormal,
          roughnessMap: PBR.terrainRoughness,
          normalScale: new THREE.Vector2(0.7, 0.7),
        } : {}),
        side: THREE.DoubleSide,
      }),
    );
    terrain.position.y = -0.22;
    terrain.receiveShadow = true;
    group.add(terrain);

    const shoulder = new THREE.Mesh(geometryFromPositions(shoulderPositions), SHOULDER_MATERIAL);
    shoulder.position.y = -0.04;
    shoulder.receiveShadow = true;
    group.add(shoulder);

    const road = new THREE.Mesh(geometryFromPositions(roadPositions, roadUvs), ROAD_MATERIAL);
    road.receiveShadow = true;
    group.add(road);

    const markings = new THREE.Mesh(geometryFromPositions(markingPositions), MARKING_MATERIAL);
    markings.position.y = 0.015;
    group.add(markings);

    const centers = new THREE.Mesh(geometryFromPositions(centerPositions), CENTER_LINE_MATERIAL);
    centers.position.y = 0.015;
    group.add(centers);

    const edges = new THREE.Mesh(geometryFromPositions(edgePositions), EDGE_MATERIAL);
    edges.position.y = 0.015;
    group.add(edges);

    const guardrails = new THREE.Mesh(geometryFromPositions(guardrailPositions), GUARDRAIL_MATERIAL);
    group.add(guardrails);

    const median = new THREE.Mesh(geometryFromPositions(medianPositions), MEDIAN_BARRIER_MATERIAL);
    median.receiveShadow = true;
    group.add(median);

    this.addRoadsideFurniture(group, chunkId, start, middlePosition);
    this.addChunkScenery(group, chunkId, start, middlePosition, biomeColors, middle.biome);
    return group;
  }

  private addRoadsideFurniture(
    group: THREE.Group,
    chunkId: number,
    start: number,
    middlePosition: THREE.Vector3,
  ): void {
    // Delineator reflector posts along both road shoulders every ~16.6 m
    const postSamples = 3;
    const postTotal = postSamples * 2;
    const posts = new THREE.InstancedMesh(POST_GEOMETRY, POST_MATERIAL, postTotal);
    const reflectors = new THREE.InstancedMesh(REFLECTOR_GEOMETRY, REFLECTOR_MATERIAL, postTotal);
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    let idx = 0;

    for (let i = 0; i < postSamples; i += 1) {
      const dist = start + (i + 0.5) * (CHUNK_LENGTH / postSamples);
      const s = this.road.sampleAt(dist);
      quat.setFromAxisAngle(up, s.heading);
      for (const side of [-1, 1]) {
        const p = this.road.sample(dist, side * (ROAD_HALF_WIDTH + SHOULDER_WIDTH - 0.15)).position.sub(middlePosition);
        pos.set(p.x, p.y + 0.52, p.z);
        mat.compose(pos, quat, one);
        posts.setMatrixAt(idx, mat);
        pos.set(p.x, p.y + 0.88, p.z);
        mat.compose(pos, quat, one);
        reflectors.setMatrixAt(idx, mat);
        idx += 1;
      }
    }
    group.add(posts, reflectors);

    // Double-arm highway streetlights mounted right on the center Jersey median (like Gappin!)
    if (this.quality !== 'fast') {
      const lampDist = start + CHUNK_LENGTH * 0.5;
      const lampSample = this.road.sampleAt(lampDist);
      const lampBase = this.road.sample(lampDist, 0).position.sub(middlePosition);
      const lampGroup = new THREE.Group();
      lampGroup.position.copy(lampBase);
      lampGroup.rotation.y = lampSample.heading;

      const pole = new THREE.Mesh(LAMP_POLE_GEOMETRY, POST_MATERIAL);
      pole.position.y = 4.2;
      const armLeft = new THREE.Mesh(LAMP_ARM_GEOMETRY, POST_MATERIAL);
      armLeft.position.set(-1.35, 7.95, 0);
      const headLeft = new THREE.Mesh(LAMP_HEAD_GEOMETRY, LAMP_HEAD_MATERIAL);
      headLeft.position.set(-2.35, 7.85, 0);
      const armRight = new THREE.Mesh(LAMP_ARM_GEOMETRY, POST_MATERIAL);
      armRight.position.set(1.35, 7.95, 0);
      const headRight = new THREE.Mesh(LAMP_HEAD_GEOMETRY, LAMP_HEAD_MATERIAL);
      headRight.position.set(2.35, 7.85, 0);
      lampGroup.add(pole, armLeft, headLeft, armRight, headRight);
      group.add(lampGroup);

      // Highway overhead gantry truss & glowing green expressway signboard every 400 m!
      if (chunkId >= 2 && chunkId % 8 === 2) {
        const gDist = start + CHUNK_LENGTH * 0.5;
        const gSample = this.road.sampleAt(gDist);
        const gBase = this.road.sample(gDist, 0).position.sub(middlePosition);
        const gantry = new THREE.Group();
        gantry.position.copy(gBase);
        gantry.rotation.y = gSample.heading;
        const span = ROAD_HALF_WIDTH + SHOULDER_WIDTH + 0.9;
        const leftPillar = new THREE.Mesh(GANTRY_PILLAR_GEOMETRY, POST_MATERIAL);
        leftPillar.position.set(-span, 4.1, 0);
        const rightPillar = new THREE.Mesh(GANTRY_PILLAR_GEOMETRY, POST_MATERIAL);
        rightPillar.position.set(span, 4.1, 0);
        const beam = new THREE.Mesh(GANTRY_BEAM_GEOMETRY, POST_MATERIAL);
        beam.position.set(0, 7.6, 0);
        const signMat = getGantrySignMaterial(Math.floor(chunkId / 8));
        const sign = new THREE.Mesh(new THREE.BoxGeometry(9.2, 2.2, 0.28), signMat);
        sign.position.set(2.4, 7.8, 0.28);
        gantry.add(leftPillar, rightPillar, beam, sign);
        group.add(gantry);
      }

      // Occasional modern glass tower / showroom with real 3D GLSL Interior Mapping!
      if (chunkId % 3 === 1 && chunkId >= 1) {
        const bSide = chunkId % 6 === 1 ? 1 : -1;
        const bDist = start + CHUNK_LENGTH * 0.6;
        const bSample = this.road.sampleAt(bDist);
        const bPos = this.road.sample(bDist, bSide * (ROAD_HALF_WIDTH + SHOULDER_WIDTH + 22 + this.road.randomAt(bDist, 99) * 14)).position.sub(middlePosition);
        const bWidth = 10 + this.road.randomAt(bDist, 105) * 6;
        const bHeight = 14 + this.road.randomAt(bDist, 113) * 14;
        const bDepth = 10 + this.road.randomAt(bDist, 121) * 6;
        const building = new THREE.Mesh(
          new THREE.BoxGeometry(bWidth, bHeight, bDepth),
          BUILDING_INTERIOR_MAT,
        );
        building.position.set(bPos.x, bPos.y + bHeight / 2 - 0.5, bPos.z);
        building.rotation.y = bSample.heading;
        group.add(building);
      }
    }
  }

  private addChunkScenery(
    group: THREE.Group,
    chunkId: number,
    start: number,
    middlePosition: THREE.Vector3,
    biomeColors: BiomePalette,
    biome: Biome,
  ): void {
    const treeCount = sceneryTreeCount(this.quality, this.sceneryDensity);
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: biome === 'snow' ? 0x4b4642 : 0x56412f, roughness: 0.95 });
    const crownLowMaterial = new THREE.MeshStandardMaterial({ color: biomeColors.foliage, flatShading: true, roughness: 0.92 });
    const crownTopMaterial = new THREE.MeshStandardMaterial({ color: biomeColors.foliage, flatShading: true, roughness: 0.9 });
    if (biome === 'autumn') {
      crownLowMaterial.color.setHex(autumnCrownColor(chunkId));
      crownTopMaterial.color.setHex(autumnCrownColor(chunkId + 1));
    } else if (biome === 'snow') {
      crownLowMaterial.color.setHex(0x4c6866);
      crownTopMaterial.color.setHex(0xedf4f7);
    } else if (biome === 'desert') {
      crownLowMaterial.color.setHex(0x73804e);
      crownTopMaterial.color.setHex(0x88945d);
    }
    const rockMaterial = new THREE.MeshStandardMaterial({
      color: biome === 'desert' ? 0x9b7955 : biome === 'snow' ? 0x8e9da3 : 0x767c7a,
      flatShading: true,
      roughness: 0.96,
    });
    const cactusMaterial = new THREE.MeshStandardMaterial({ color: 0x4e7036, flatShading: true, roughness: 0.92 });

    const trunks = new THREE.InstancedMesh(TREE_TRUNK_GEOMETRY, trunkMaterial, Math.max(1, treeCount));
    const crownsLow = new THREE.InstancedMesh(TREE_CROWN_LOW_GEOMETRY, crownLowMaterial, Math.max(1, treeCount));
    const crownsTop = new THREE.InstancedMesh(TREE_CROWN_TOP_GEOMETRY, crownTopMaterial, Math.max(1, treeCount));
    const rocks = new THREE.InstancedMesh(ROCK_GEOMETRY, rockMaterial, Math.max(1, Math.floor(treeCount / 2)));
    const cacti = new THREE.InstancedMesh(CACTUS_TRUNK_GEOMETRY, cactusMaterial, Math.max(1, Math.floor(treeCount / 3)));

    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);

    let trunkIndex = 0;
    let rockIndex = 0;
    let cactusIndex = 0;

    for (let i = 0; i < treeCount; i += 1) {
      const distance = start + this.road.randomAt(start + i * 3.9, chunkId * 67 + i) * CHUNK_LENGTH;
      const side = i % 2 === 0 ? -1 : 1;
      const lateral = side * (ROAD_HALF_WIDTH + SHOULDER_WIDTH + 4 + this.road.randomAt(distance, i + 13) * 32);
      const pt = this.road.sample(distance, lateral).position.sub(middlePosition);
      const height = 0.72 + this.road.randomAt(distance, i + 29) * 0.85;
      rotation.setFromAxisAngle(up, this.road.randomAt(distance, i + 17) * Math.PI * 2);

      if (biome !== 'desert') {
        position.set(pt.x, pt.y + 1.5 * height, pt.z);
        scale.set(height * 0.85, height, height * 0.85);
        matrix.compose(position, rotation, scale);
        trunks.setMatrixAt(trunkIndex, matrix);

        position.set(pt.x, pt.y + 3.8 * height, pt.z);
        scale.set(height, height, height);
        matrix.compose(position, rotation, scale);
        crownsLow.setMatrixAt(trunkIndex, matrix);

        position.set(pt.x, pt.y + 5.7 * height, pt.z);
        scale.set(height * 0.92, height, height * 0.92);
        matrix.compose(position, rotation, scale);
        crownsTop.setMatrixAt(trunkIndex, matrix);
        trunkIndex += 1;
      } else if (this.road.randomAt(distance, i + 71) < 0.45 && cactusIndex < cacti.count) {
        position.set(pt.x, pt.y + 1.45 * height, pt.z);
        scale.set(height * 0.85, height * 1.1, height * 0.85);
        matrix.compose(position, rotation, scale);
        cacti.setMatrixAt(cactusIndex, matrix);
        cactusIndex += 1;
      }

      if (this.road.randomAt(distance, i + 51) < (biome === 'desert' ? 0.6 : 0.3) && rockIndex < rocks.count) {
        const rockLat = lateral + side * (2 + this.road.randomAt(distance, i + 43) * 14);
        const rp = this.road.sample(distance, rockLat).position.sub(middlePosition);
        const rs = 0.55 + this.road.randomAt(distance, i + 61) * 1.4;
        position.set(rp.x, rp.y + rs * 0.35, rp.z);
        scale.set(rs * 1.3, rs * 0.72, rs);
        matrix.compose(position, rotation, scale);
        rocks.setMatrixAt(rockIndex, matrix);
        rockIndex += 1;
      }
    }

    if (trunkIndex > 0) {
      trunks.count = trunkIndex;
      crownsLow.count = trunkIndex;
      crownsTop.count = trunkIndex;
      trunks.castShadow = this.quality !== 'fast';
      crownsLow.castShadow = this.quality !== 'fast';
      crownsTop.castShadow = this.quality !== 'fast';
      group.add(trunks, crownsLow, crownsTop);
    } else {
      trunks.dispose();
      crownsLow.dispose();
      crownsTop.dispose();
      trunkMaterial.dispose();
      crownLowMaterial.dispose();
      crownTopMaterial.dispose();
    }

    if (rockIndex > 0) {
      rocks.count = rockIndex;
      rocks.castShadow = this.quality === 'high';
      group.add(rocks);
    } else {
      rocks.dispose();
      rockMaterial.dispose();
    }

    if (cactusIndex > 0) {
      cacti.count = cactusIndex;
      cacti.castShadow = this.quality !== 'fast';
      group.add(cacti);
    } else {
      cacti.dispose();
      cactusMaterial.dispose();
    }

    // Broad sculpted distant mountain ridges instead of sharp toy cones
    for (const side of [-1, 1]) {
      const hillSample = this.road.sampleAt(start + CHUNK_LENGTH * (side < 0 ? 0.25 : 0.75));
      const hillLat = side * (95 + this.road.randomAt(start, chunkId + side * 7) * 55);
      const hillPoint = this.road.sample(hillSample.distance, hillLat).position.sub(middlePosition);
      const hill = new THREE.Mesh(
        HILL_GEOMETRY,
        new THREE.MeshStandardMaterial({ color: biomeColors.hill, flatShading: true, roughness: 1 }),
      );
      const wScale = 1.4 + this.road.randomAt(start, chunkId + side * 3) * 1.1;
      const hScale = 0.75 + this.road.randomAt(start, chunkId + side * 11) * 1.2;
      hill.scale.set(wScale, hScale, wScale * 1.15);
      hill.position.set(hillPoint.x, hillPoint.y - 2 + hScale * 10, hillPoint.z);
      hill.rotation.y = this.road.randomAt(start, chunkId + side) * Math.PI * 2;
      group.add(hill);
    }
  }

  private disposeChunk(chunk: THREE.Group): void {
    chunk.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      if (!SHARED_GEOMETRIES.has(object.geometry)) object.geometry.dispose();
      if (Array.isArray(object.material)) {
        for (const material of object.material) {
          if (!SHARED_MATERIALS.has(material)) material.dispose();
        }
      } else if (!SHARED_MATERIALS.has(object.material)) {
        object.material.dispose();
      }
    });
  }
}
