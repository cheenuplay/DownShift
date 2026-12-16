import * as THREE from 'three';

export const LANE_WIDTH = 3.6;
export const LANE_OFFSETS = [-1.5, -0.5, 0.5, 1.5].map((lane) => lane * LANE_WIDTH);
const ROAD_HALF_WIDTH = LANE_WIDTH * 2;
const SEGMENTS = 900;

class OvalPath extends THREE.Curve<THREE.Vector3> {
  constructor() {
    super();
  }

  getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const angle = t * Math.PI * 2;
    return target.set(112 * Math.cos(angle), 0, 84 * Math.sin(angle));
  }
}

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

export class LoopTrack {
  private readonly path = new OvalPath();
  readonly length = this.path.getLength();

  constructor(private readonly scene: THREE.Scene) {
    this.buildRoad();
  }

  point(progress: number, lateral = 0): THREE.Vector3 {
    const p = this.wrap(progress);
    const center = this.path.getPointAt(p);
    const tangent = this.path.getTangentAt(p);
    const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);
    return center.addScaledVector(normal, lateral);
  }

  tangent(progress: number): THREE.Vector3 {
    return this.path.getTangentAt(this.wrap(progress)).normalize();
  }

  advance(progress: number, meters: number): number {
    return this.wrap(progress + meters / this.length);
  }

  wrap(progress: number): number {
    return ((progress % 1) + 1) % 1;
  }

  forwardGap(from: number, to: number): number {
    return this.wrap(to - from) * this.length;
  }

  signedGap(from: number, to: number): number {
    let gap = this.wrap(to - from) * this.length;
    if (gap > this.length / 2) gap -= this.length;
    return gap;
  }

  private buildRoad(): void {
    const roadVertices: number[] = [];
    for (let i = 0; i < SEGMENTS; i += 1) {
      const t0 = i / SEGMENTS;
      const t1 = (i + 1) / SEGMENTS;
      const p0 = this.point(t0);
      const p1 = this.point(t1);
      const tng0 = this.tangent(t0);
      const tng1 = this.tangent(t1);
      const n0 = new THREE.Vector3(-tng0.z, 0, tng0.x);
      const n1 = new THREE.Vector3(-tng1.z, 0, tng1.x);
      const left0 = p0.clone().addScaledVector(n0, ROAD_HALF_WIDTH);
      const right0 = p0.clone().addScaledVector(n0, -ROAD_HALF_WIDTH);
      const left1 = p1.clone().addScaledVector(n1, ROAD_HALF_WIDTH);
      const right1 = p1.clone().addScaledVector(n1, -ROAD_HALF_WIDTH);
      appendQuad(roadVertices, left0, left1, right1, right0);
    }

    const roadGeometry = new THREE.BufferGeometry();
    roadGeometry.setAttribute('position', new THREE.Float32BufferAttribute(roadVertices, 3));
    roadGeometry.computeVertexNormals();
    const road = new THREE.Mesh(
      roadGeometry,
      new THREE.MeshStandardMaterial({ color: 0x343b3c, roughness: 0.95, side: THREE.DoubleSide }),
    );
    road.receiveShadow = true;
    this.scene.add(road);

    const markingVertices: number[] = [];
    const dashCount = 250;
    for (let i = 0; i < dashCount; i += 1) {
      const progress = (i + 0.18) / dashCount;
      for (const offset of [-LANE_WIDTH, 0, LANE_WIDTH]) {
        const dashLength = 1.15;
        const a = this.point(progress, offset);
        const b = this.point(this.advance(progress, dashLength), offset);
        const normal = new THREE.Vector3(-(b.z - a.z), 0, b.x - a.x).normalize().multiplyScalar(0.055);
        appendQuad(markingVertices, a.clone().add(normal), b.clone().add(normal), b.clone().sub(normal), a.clone().sub(normal));
      }
    }
    const markings = new THREE.BufferGeometry();
    markings.setAttribute('position', new THREE.Float32BufferAttribute(markingVertices, 3));
    markings.computeVertexNormals();
    const lines = new THREE.Mesh(
      markings,
      new THREE.MeshBasicMaterial({ color: 0xd7d5bb, side: THREE.DoubleSide }),
    );
    lines.position.y = 0.025;
    this.scene.add(lines);

    const edgeVertices: number[] = [];
    for (let i = 0; i < SEGMENTS; i += 1) {
      const t0 = i / SEGMENTS;
      const t1 = (i + 1) / SEGMENTS;
      for (const edge of [-ROAD_HALF_WIDTH + 0.25, ROAD_HALF_WIDTH - 0.25]) {
        const a = this.point(t0, edge);
        const b = this.point(t1, edge);
        const normal = new THREE.Vector3(-(b.z - a.z), 0, b.x - a.x).normalize().multiplyScalar(0.12);
        appendQuad(edgeVertices, a.clone().add(normal), b.clone().add(normal), b.clone().sub(normal), a.clone().sub(normal));
      }
    }
    const edgeGeometry = new THREE.BufferGeometry();
    edgeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(edgeVertices, 3));
    edgeGeometry.computeVertexNormals();
    this.scene.add(new THREE.Mesh(edgeGeometry, new THREE.MeshBasicMaterial({ color: 0xe7d8ac, side: THREE.DoubleSide })));
  }
}
