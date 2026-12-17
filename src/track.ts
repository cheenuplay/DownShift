import * as THREE from 'three';
import { ProceduralRoad, type Biome, type RoadSurfaceSample } from './road';

export const LANE_WIDTH = 3.6;
export const SAME_DIRECTION_LANE_OFFSETS = [1.8, 5.4];
export const ONCOMING_LANE_OFFSETS = [-1.8, -5.4];
export const LANE_OFFSETS = [...ONCOMING_LANE_OFFSETS, ...SAME_DIRECTION_LANE_OFFSETS];
export const ROAD_HALF_WIDTH = LANE_WIDTH * 2;
const CHUNK_LENGTH = 50;
const ROAD_BEHIND = 100;
const ROAD_AHEAD = 850;

const BIOME_COLORS: Record<Biome, { ground: number; foliage: number; hill: number; fog: number }> = {
  green: { ground: 0x708264, foliage: 0x42634a, hill: 0x647b71, fog: 0xc9d9d4 },
  desert: { ground: 0xb69b69, foliage: 0x8e8952, hill: 0xa1845d, fog: 0xdcc9a5 },
  autumn: { ground: 0x806c4f, foliage: 0xb15b35, hill: 0x80634c, fog: 0xdac0a0 },
  snow: { ground: 0xc1c9c7, foliage: 0x647c7b, hill: 0xaebcbd, fog: 0xdbe7ed },
};

const ROAD_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0x343b3c,
  roughness: 0.95,
  side: THREE.DoubleSide,
});
const MARKING_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xd7d5bb, side: THREE.DoubleSide });
const CENTER_LINE_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xd4b72e, side: THREE.DoubleSide });
const EDGE_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xe7d8ac, side: THREE.DoubleSide });
const TREE_TRUNK_GEOMETRY = new THREE.CylinderGeometry(0.25, 0.4, 2.8, 5);
const TREE_CROWN_GEOMETRY = new THREE.ConeGeometry(2.1, 5.2, 6);
const HILL_GEOMETRY = new THREE.ConeGeometry(20, 32, 5);

function appendQuad(
  positions: number[],
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  d: THREE.Vector3,
): void {
  positions.push(a.x, a.y, a.z, b.x, b.y, b.z, d.x, d.y, d.z);
  positions.push(b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
}

function geometryFromPositions(positions: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export class LoopTrack {
  readonly road: ProceduralRoad;
  readonly length = Number.POSITIVE_INFINITY;
  readonly chunks = new THREE.Group();
  private readonly chunkGroups = new Map<number, THREE.Group>();
  private origin = new THREE.Vector3();
  private originDistance = 0;

  constructor(private readonly scene: THREE.Scene, seed = '0') {
    this.road = new ProceduralRoad(seed);
    this.scene.add(this.chunks);
    this.reset(seed);
  }

  get seed(): string {
    return this.road.seedText;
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
    let shift = new THREE.Vector3();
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
    const edgePositions: number[] = [];
    const markingPositions: number[] = [];
    const centerPositions: number[] = [];
    for (let distance = start; distance < end; distance += 2) {
      const localA = (offset: number): THREE.Vector3 => this.road.sample(distance, offset).position.sub(middlePosition);
      const localB = (offset: number): THREE.Vector3 => this.road.sample(Math.min(end, distance + 2), offset).position.sub(middlePosition);
      appendQuad(terrainPositions, localA(-90), localB(-90), localB(90), localA(90));
      appendQuad(roadPositions, localA(-ROAD_HALF_WIDTH), localB(-ROAD_HALF_WIDTH), localB(ROAD_HALF_WIDTH), localA(ROAD_HALF_WIDTH));
      for (const line of [-0.14, 0.14]) {
        appendQuad(
          centerPositions,
          localA(line - 0.045),
          localB(line - 0.045),
          localB(line + 0.045),
          localA(line + 0.045),
        );
      }

      for (const edge of [-ROAD_HALF_WIDTH + 0.22, ROAD_HALF_WIDTH - 0.22]) {
        const innerA = localA(edge - Math.sign(edge) * 0.12);
        const innerB = localB(edge - Math.sign(edge) * 0.12);
        const outerA = localA(edge + Math.sign(edge) * 0.12);
        const outerB = localB(edge + Math.sign(edge) * 0.12);
        appendQuad(edgePositions, innerA, innerB, outerB, outerA);
      }

      if (Math.floor(distance / 8) % 2 === 0) {
        for (const line of [-LANE_WIDTH, LANE_WIDTH]) {
          appendQuad(
            markingPositions,
            localA(line - 0.05),
            localB(line - 0.05),
            localB(line + 0.05),
            localA(line + 0.05),
          );
        }
      }
    }

    const terrain = new THREE.Mesh(
      geometryFromPositions(terrainPositions),
      new THREE.MeshStandardMaterial({ color: biomeColors.ground, roughness: 1, side: THREE.DoubleSide }),
    );
    terrain.position.y = -0.2;
    terrain.receiveShadow = true;
    group.add(terrain);
    const road = new THREE.Mesh(geometryFromPositions(roadPositions), ROAD_MATERIAL);
    road.receiveShadow = true;
    group.add(road);
    group.add(new THREE.Mesh(geometryFromPositions(markingPositions), MARKING_MATERIAL));
    group.add(new THREE.Mesh(geometryFromPositions(centerPositions), CENTER_LINE_MATERIAL));
    group.add(new THREE.Mesh(geometryFromPositions(edgePositions), EDGE_MATERIAL));

    this.addChunkScenery(group, chunkId, start, middlePosition, biomeColors);
    return group;
  }

  private addChunkScenery(
    group: THREE.Group,
    chunkId: number,
    start: number,
    middlePosition: THREE.Vector3,
    colors: { foliage: number; hill: number },
  ): void {
    const treeCount = 12;
    const trunks = new THREE.InstancedMesh(
      TREE_TRUNK_GEOMETRY,
      new THREE.MeshStandardMaterial({ color: 0x5c4832 }),
      treeCount,
    );
    const crowns = new THREE.InstancedMesh(
      TREE_CROWN_GEOMETRY,
      new THREE.MeshStandardMaterial({ color: colors.foliage, flatShading: true }),
      treeCount,
    );
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    for (let i = 0; i < treeCount; i += 1) {
      const distance = start + this.road.randomAt(start + i * 3.9, chunkId * 67 + i) * CHUNK_LENGTH;
      const side = i % 2 === 0 ? -1 : 1;
      const lateral = side * (ROAD_HALF_WIDTH + 5 + this.road.randomAt(distance, i + 13) * 20);
      const tree = this.road.sample(distance, lateral).position.sub(middlePosition);
      const height = 0.75 + this.road.randomAt(distance, i + 29) * 0.6;
      position.set(tree.x, tree.y + 1.4, tree.z);
      scale.set(1, height, 1);
      matrix.compose(position, rotation, scale);
      trunks.setMatrixAt(i, matrix);
      position.y = tree.y + 4.2 * height;
      scale.set(height, height, height);
      matrix.compose(position, rotation, scale);
      crowns.setMatrixAt(i, matrix);
    }
    trunks.castShadow = true;
    crowns.castShadow = true;
    group.add(trunks, crowns);

    for (const side of [-1, 1]) {
      const hillSample = this.road.sampleAt(start + CHUNK_LENGTH * (side < 0 ? 0.25 : 0.75));
      const hillPoint = this.road.sample(hillSample.distance, side * 115).position.sub(middlePosition);
      const hill = new THREE.Mesh(
        HILL_GEOMETRY,
        new THREE.MeshStandardMaterial({ color: colors.hill, flatShading: true, roughness: 1 }),
      );
      hill.position.set(hillPoint.x, hillPoint.y + 12, hillPoint.z);
      hill.rotation.y = this.road.randomAt(start, chunkId + side) * Math.PI;
      group.add(hill);
    }
  }

  private disposeChunk(chunk: THREE.Group): void {
    chunk.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      if (
        object.geometry !== TREE_TRUNK_GEOMETRY &&
        object.geometry !== TREE_CROWN_GEOMETRY &&
        object.geometry !== HILL_GEOMETRY
      ) {
        object.geometry.dispose();
      }
      if (Array.isArray(object.material)) {
        for (const material of object.material) {
          if (material !== ROAD_MATERIAL && material !== MARKING_MATERIAL && material !== EDGE_MATERIAL && material !== CENTER_LINE_MATERIAL) {
            material.dispose();
          }
        }
      } else if (
        object.material !== ROAD_MATERIAL &&
        object.material !== MARKING_MATERIAL &&
        object.material !== EDGE_MATERIAL &&
        object.material !== CENTER_LINE_MATERIAL
      ) {
        object.material.dispose();
      }
    });
  }
}
