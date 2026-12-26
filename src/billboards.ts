import * as THREE from 'three';

export interface BillboardPlacement {
  distance: number;
  side: -1 | 1;
  lateral: number;
  seed: number;
  design: number;
}

export function createBillboardPlacements(seedText: string, endDistance = 20_000): BillboardPlacement[] {
  let seed = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    seed ^= seedText.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  let state = seed >>> 0;
  const random = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const placements: BillboardPlacement[] = [];
  let distance = 150 + random() * 150;
  let side: -1 | 1 = -1;
  let index = 0;
  while (distance < endDistance) {
    const setback = 14 + random() * 6;
    placements.push({
      distance,
      side,
      lateral: side * setback,
      seed: Math.floor(random() * 0xffffffff),
      design: index % 10,
    });
    distance += 150 + random() * 250;
    side = side === -1 ? 1 : -1;
    index += 1;
  }
  return placements;
}

export function billboardPlacementsFromRoad(seedText: string, endDistance = 20_000): BillboardPlacement[] {
  return createBillboardPlacements(seedText, endDistance);
}

export interface BillboardContent {
  text: string;
  bg: string;
  fg: string;
  image?: string;
}

export class BillboardManager {
  readonly group = new THREE.Group();
  private readonly meshes = new Map<number, THREE.Group>();
  private placements: BillboardPlacement[] = [];
  private contents: BillboardContent[] = [];
  private enabled = true;
  private densityScale = 1;
  private loaded = false;

  constructor(private readonly scene: THREE.Scene) {
    this.scene.add(this.group);
  }

  async reset(
    seedText: string,
    track: { sample(distance: number, lateral?: number): { position: THREE.Vector3; lateral: THREE.Vector3 } },
  ): Promise<void> {
    this.clear();
    this.placements = createBillboardPlacements(seedText);
    if (!this.loaded) {
      this.loaded = true;
      try {
        const response = await fetch('/billboards.json');
        if (response.ok) {
          const data: unknown = await response.json();
          if (Array.isArray(data)) {
            this.contents = data.filter((item): item is BillboardContent =>
              typeof item === 'object' && item !== null &&
              typeof (item as Record<string, unknown>).text === 'string' &&
              typeof (item as Record<string, unknown>).bg === 'string' &&
              typeof (item as Record<string, unknown>).fg === 'string',
            );
          }
        }
      } catch {
        this.contents = [];
      }
    }
    this.update(0, track);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
  }

  setDensityScale(scale: number): void {
    this.densityScale = scale < 0.75 ? 0.5 : 1;
  }

  update(
    playerDistance: number,
    track: { sample(distance: number, lateral?: number): { position: THREE.Vector3; lateral: THREE.Vector3 } },
  ): void {
    if (!this.enabled) return;
    for (const [index, mesh] of this.meshes) {
      const placement = this.placements[index];
      if (!placement || placement.distance < playerDistance - 150 || placement.distance > playerDistance + 850) {
        this.disposeBillboard(mesh);
        this.group.remove(mesh);
        this.meshes.delete(index);
      }
    }
    for (let index = 0; index < this.placements.length; index += 1) {
      const placement = this.placements[index];
      if (!placement) continue;
      if (this.densityScale < 1 && index % 2 === 1) {
        const existing = this.meshes.get(index);
        if (existing) {
          this.disposeBillboard(existing);
          this.group.remove(existing);
          this.meshes.delete(index);
        }
        continue;
      }
      if (placement.distance < playerDistance - 150 || placement.distance > playerDistance + 850) continue;
      if (this.meshes.has(index)) continue;
      this.meshes.set(index, this.createMesh(placement, track));
    }
  }

  private clear(): void {
    for (const mesh of this.meshes.values()) {
      this.disposeBillboard(mesh);
      this.group.remove(mesh);
    }
    this.meshes.clear();
  }

  private disposeBillboard(root: THREE.Group): void {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.map?.dispose();
          m.emissiveMap?.dispose();
        }
        m.dispose();
      }
    });
  }

  private createMesh(
    placement: BillboardPlacement,
    track: { sample(distance: number, lateral?: number): { position: THREE.Vector3; lateral: THREE.Vector3; tangent?: THREE.Vector3 } },
  ): THREE.Group {
    const surface = track.sample(placement.distance, placement.lateral);
    const content = this.contents[placement.design % Math.max(1, this.contents.length)] ??
      { text: ['GEAR UP', 'REV MATCH', 'MAX GRIP', 'NEXT EXIT'][placement.design % 4] ?? 'GEAR UP', bg: '#c8f052', fg: '#101815' };

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const context = canvas.getContext('2d');
    if (context) {
      context.fillStyle = content.bg;
      context.fillRect(0, 0, canvas.width, canvas.height);

      // Subtle dark accent band + crisp border framing
      context.strokeStyle = content.fg;
      context.globalAlpha = 0.25;
      context.lineWidth = 8;
      context.strokeRect(14, 14, 484, 228);
      context.globalAlpha = 1;

      context.fillStyle = content.fg;
      context.fillRect(28, 30, 456, 14);
      context.font = '900 50px Arial';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(content.text, 256, 134, 446);

      context.globalAlpha = 0.72;
      context.font = '700 18px Consolas, monospace';
      context.fillText('DOWNSHIFT HIGHWAY CIRCUIT', 256, 206);
      context.globalAlpha = 1;
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const isWide = placement.design % 5 === 0;
    const panelW = isWide ? 11 : 8.5;
    const panelH = isWide ? 4.8 : 4.1;
    const panelY = isWide ? 5.6 : 5.0;

    const panelMat = new THREE.MeshStandardMaterial({
      map: texture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: texture,
      emissiveIntensity: 0.28,
      roughness: 0.65,
    });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(panelW, panelH, 0.24), panelMat);
    panel.position.y = panelY;

    const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x1d2326, roughness: 0.55, metalness: 0.55 });
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(panelW + 0.4, 0.24, 0.36), frameMaterial);
    topCap.position.y = panelY + panelH / 2 + 0.1;
    const bottomCap = new THREE.Mesh(new THREE.BoxGeometry(panelW + 0.4, 0.24, 0.36), frameMaterial);
    bottomCap.position.y = panelY - panelH / 2 - 0.1;

    const poleHeight = panelY - panelH / 2;
    const poleGeo = new THREE.CylinderGeometry(0.22, 0.3, poleHeight, 8);
    const pole = new THREE.Mesh(poleGeo, frameMaterial);
    pole.position.y = poleHeight / 2;

    const lamp = new THREE.Mesh(
      new THREE.BoxGeometry(panelW * 0.72, 0.08, 0.12),
      new THREE.MeshBasicMaterial({ color: 0xfff3d4 }),
    );
    lamp.position.set(0, panelY + panelH / 2 + 0.02, 0.45);

    const billboard = new THREE.Group();
    billboard.add(panel, topCap, bottomCap, pole, lamp);
    billboard.position.copy(surface.position);

    // Angle cleanly toward oncoming player driver
    const towardRoad = surface.position.clone().addScaledVector(surface.lateral, -placement.side * 12);
    if (surface.tangent) towardRoad.addScaledVector(surface.tangent, -18);
    billboard.lookAt(towardRoad);

    this.group.add(billboard);
    return billboard;
  }
}
