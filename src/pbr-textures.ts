// GEAR Up: DownShift - Procedural PBR texture & tangent-space normal map generator.
// Pure Canvas2D generation with zero external asset downloads; safely returns null
// in headless Node/Vitest environments where `document` is undefined.

import * as THREE from 'three';

function heightToNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.0): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d');
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const oCtx = out.getContext('2d');
  if (!hCtx || !oCtx) return out;

  const src = hCtx.getImageData(0, 0, w, h).data;
  const dst = oCtx.createImageData(w, h);
  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return (src[(wy * w + wx) * 4] ?? 128) / 255;
  };

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      // Sobel 3x3 gradient for crisp wrap-safe normal vectors
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      dst.data[idx] = Math.round(((-dx * invLen) * 0.5 + 0.5) * 255);
      dst.data[idx + 1] = Math.round(((-dy * invLen) * 0.5 + 0.5) * 255);
      dst.data[idx + 2] = Math.round(((dz * invLen) * 0.5 + 0.5) * 255);
      dst.data[idx + 3] = 255;
    }
  }
  oCtx.putImageData(dst, 0, 0);
  return out;
}

function makeTexture(canvas: HTMLCanvasElement, srgb: boolean, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface GamePbrLibrary {
  asphalt: PbrTextureSet;
  terrainNormal: THREE.CanvasTexture;
  terrainRoughness: THREE.CanvasTexture;
  carbon: PbrTextureSet;
  paintFlakeNormal: THREE.CanvasTexture;
  tireNormal: THREE.CanvasTexture;
}

let cachedLibrary: GamePbrLibrary | null | undefined;

function pseudoNoise(i: number, seed: number): number {
  let n = Math.imul(i ^ seed, 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 15), n | 1);
  return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
}

function buildAsphaltSet(): PbrTextureSet {
  const size = 256;
  const albedo = document.createElement('canvas');
  const height = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = height.width = rough.width = size;
  albedo.height = height.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const hCtx = height.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  aCtx.fillStyle = '#2d3336';
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  // Fine mineral aggregate across albedo, height, and roughness
  for (let i = 0; i < 6500; i += 1) {
    const x = Math.floor(pseudoNoise(i, 11) * size);
    const y = Math.floor(pseudoNoise(i, 23) * size);
    const g = pseudoNoise(i, 37);
    const shade = Math.round(34 + g * 34);
    const hVal = Math.round(80 + g * 120);
    const rVal = Math.round(170 + (1 - g) * 75);
    aCtx.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
    aCtx.fillRect(x, y, 2, 2);
    hCtx.fillStyle = `rgb(${hVal},${hVal},${hVal})`;
    hCtx.fillRect(x, y, 2, 2);
    rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
    rCtx.fillRect(x, y, 2, 2);
  }

  // Worn darker wheel paths with smoother (lower roughness) polished sheen
  for (const laneCenter of [32, 96, 160, 224]) {
    for (const offset of [-16, 6]) {
      aCtx.fillStyle = 'rgba(16, 20, 22, 0.30)';
      aCtx.fillRect(laneCenter + offset, 0, 10, size);
      hCtx.fillStyle = 'rgba(95, 95, 95, 0.35)';
      hCtx.fillRect(laneCenter + offset, 0, 10, size);
      rCtx.fillStyle = 'rgba(90, 90, 90, 0.45)';
      rCtx.fillRect(laneCenter + offset, 0, 10, size);
    }
  }

  // Subtle puddle glossy patches in roughness map (comes alive in rain!)
  for (let i = 0; i < 10; i += 1) {
    const px = pseudoNoise(i, 101) * size;
    const py = pseudoNoise(i, 131) * size;
    const rad = 12 + pseudoNoise(i, 173) * 18;
    const grad = rCtx.createRadialGradient(px, py, 2, px, py, rad);
    grad.addColorStop(0, 'rgba(38, 38, 38, 0.55)');
    grad.addColorStop(1, 'rgba(38, 38, 38, 0)');
    rCtx.fillStyle = grad;
    rCtx.beginPath();
    rCtx.arc(px, py, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Painted directional lane chevrons (left 2 oncoming ↓, right 2 forward ↑)
  aCtx.fillStyle = 'rgba(235, 232, 210, 0.28)';
  const drawChevron = (cx: number, cy: number, up: boolean) => {
    const dir = up ? -1 : 1;
    aCtx.beginPath();
    aCtx.moveTo(cx, cy + dir * 20);
    aCtx.lineTo(cx - 11, cy - dir * 2);
    aCtx.lineTo(cx - 5, cy - dir * 2);
    aCtx.lineTo(cx - 5, cy - dir * 18);
    aCtx.lineTo(cx + 5, cy - dir * 18);
    aCtx.lineTo(cx + 5, cy - dir * 2);
    aCtx.lineTo(cx + 11, cy - dir * 2);
    aCtx.closePath();
    aCtx.fill();
  };
  drawChevron(32, 128, false);
  drawChevron(96, 128, false);
  drawChevron(160, 128, true);
  drawChevron(224, 128, true);

  return {
    map: makeTexture(albedo, true),
    normalMap: makeTexture(heightToNormalCanvas(height, 2.2), false),
    roughnessMap: makeTexture(rough, false),
  };
}

function buildCarbonSet(): PbrTextureSet {
  const size = 64;
  const albedo = document.createElement('canvas');
  const height = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = height.width = rough.width = size;
  albedo.height = height.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const hCtx = height.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const diag = ((x / cell) + (y / cell)) % 2 === 0;
      aCtx.fillStyle = diag ? '#2b3035' : '#14171a';
      aCtx.fillRect(x, y, cell, cell);
      hCtx.fillStyle = diag ? '#b8b8b8' : '#505050';
      hCtx.fillRect(x, y, cell, cell);
      rCtx.fillStyle = diag ? '#585858' : '#969696';
      rCtx.fillRect(x, y, cell, cell);
    }
  }

  return {
    map: makeTexture(albedo, true, 6, 6),
    normalMap: makeTexture(heightToNormalCanvas(height, 1.8), false, 6, 6),
    roughnessMap: makeTexture(rough, false, 6, 6),
  };
}

function buildPaintFlakeNormal(): THREE.CanvasTexture {
  const size = 128;
  const height = document.createElement('canvas');
  height.width = height.height = size;
  const ctx = height.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 3200; i += 1) {
    const x = Math.floor(pseudoNoise(i, 211) * size);
    const y = Math.floor(pseudoNoise(i, 223) * size);
    const v = Math.round(112 + pseudoNoise(i, 229) * 32);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 1, 1);
  }
  return makeTexture(heightToNormalCanvas(height, 0.55), false, 8, 8);
}

function buildTireNormal(): THREE.CanvasTexture {
  const size = 128;
  const height = document.createElement('canvas');
  height.width = height.height = size;
  const ctx = height.getContext('2d')!;
  ctx.fillStyle = '#909090';
  ctx.fillRect(0, 0, size, size);
  // Circumferential grooves & angled tread sipes
  ctx.fillStyle = '#2c2c2c';
  for (const gx of [24, 52, 76, 104]) {
    ctx.fillRect(gx, 0, 5, size);
  }
  ctx.strokeStyle = '#383838';
  ctx.lineWidth = 3;
  for (let y = -16; y < size + 16; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size / 2, y + 10);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  return makeTexture(heightToNormalCanvas(height, 2.4), false, 1, 3);
}

function buildTerrainMaps(): { normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 128;
  const height = document.createElement('canvas');
  const rough = document.createElement('canvas');
  height.width = rough.width = size;
  height.height = rough.height = size;
  const hCtx = height.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#ebebeb';
  rCtx.fillRect(0, 0, size, size);
  for (let i = 0; i < 4000; i += 1) {
    const x = Math.floor(pseudoNoise(i, 307) * size);
    const y = Math.floor(pseudoNoise(i, 313) * size);
    const g = pseudoNoise(i, 331);
    const hv = Math.round(70 + g * 120);
    const rv = Math.round(190 + (1 - g) * 60);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, 2, 2);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, 2, 2);
  }
  return {
    normalMap: makeTexture(heightToNormalCanvas(height, 1.9), false, 8, 8),
    roughnessMap: makeTexture(rough, false, 8, 8),
  };
}

export function getPbrLibrary(): GamePbrLibrary | null {
  if (cachedLibrary !== undefined) return cachedLibrary;
  if (typeof document === 'undefined') {
    cachedLibrary = null;
    return null;
  }
  try {
    const terrain = buildTerrainMaps();
    cachedLibrary = {
      asphalt: buildAsphaltSet(),
      terrainNormal: terrain.normalMap,
      terrainRoughness: terrain.roughnessMap,
      carbon: buildCarbonSet(),
      paintFlakeNormal: buildPaintFlakeNormal(),
      tireNormal: buildTireNormal(),
    };
  } catch {
    cachedLibrary = null;
  }
  return cachedLibrary;
}

/**
 * GLSL 3D Interior Mapping Material for roadside glass buildings!
 * Projects a ray-box parallax room grid inside flat facade quads so every window
 * exhibits convincing 3D interior depth (floor, walls, ceiling light, warm/cool rooms)
 * as the player drives past — zero extra geometry!
 */
export function createBuildingInteriorMaterial(
  roomsX = 4,
  roomsY = 6,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uNightGlow: { value: 0.25 },
      uRooms: { value: new THREE.Vector2(roomsX, roomsY) },
      uSkyTint: { value: new THREE.Color(0x9fb8c9) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vObjPos;
      varying vec3 vObjNormal;
      varying vec3 vCamObjPos;
      void main() {
        vUv = uv;
        vObjPos = position;
        vObjNormal = normalize(normal);
        vec4 camWorld = vec4(cameraPosition, 1.0);
        vCamObjPos = (inverse(modelMatrix) * camWorld).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNightGlow;
      uniform vec2 uRooms;
      uniform vec3 uSkyTint;
      varying vec2 vUv;
      varying vec3 vObjPos;
      varying vec3 vObjNormal;
      varying vec3 vCamObjPos;

      float hash21(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      void main() {
        // Side wall frame / roof cap stays solid dark architectural concrete
        if (abs(vObjNormal.y) > 0.7) {
          gl_FragColor = vec4(0.11, 0.13, 0.15, 1.0);
          return;
        }

        vec2 gridUv = vUv * uRooms;
        vec2 roomId = floor(gridUv);
        vec2 f = fract(gridUv);

        // Mullion window frame border
        float frame = step(f.x, 0.08) + step(0.92, f.x) + step(f.y, 0.10) + step(0.90, f.y);
        if (frame > 0.5) {
          gl_FragColor = vec4(0.08, 0.10, 0.12, 1.0);
          return;
        }

        // True ray-box interior parallax inside each window cell!
        vec3 viewDir = normalize(vObjPos - vCamObjPos);
        vec2 innerUv = (f - 0.5) * 2.0; // -1..1
        vec3 ray = vec3(innerUv.x, innerUv.y, -1.0);
        // Offset view slightly using world-space normal vs view vector
        vec2 p = vec2(dot(viewDir, vec3(vObjNormal.z, 0.0, -vObjNormal.x)), viewDir.y) * 0.9;
        float depth = 1.65;
        vec2 tWall = (sign(p + 0.0001) - innerUv) / (p + 0.0001);
        float tHit = min(min(abs(tWall.x), abs(tWall.y)), depth);
        vec2 hitUv = innerUv + p * tHit;

        float rnd = hash21(roomId);
        bool lit = rnd > mix(0.68, 0.28, uNightGlow);
        vec3 warmCol = vec3(1.45, 1.02, 0.52);
        vec3 coolCol = vec3(0.68, 1.08, 1.42);
        vec3 roomBase = mix(warmCol, coolCol, step(0.68, hash21(roomId + 19.3)));

        // Floor/ceiling/back wall shading from ray hit distance
        float isBack = smoothstep(depth - 0.25, depth, tHit);
        float isCeil = smoothstep(0.55, 0.95, hitUv.y);
        float isFloor = smoothstep(-0.55, -0.95, hitUv.y);
        float ao = 0.42 + 0.58 * (1.0 - tHit / depth);

        vec3 interior = vec3(0.06, 0.08, 0.10);
        if (lit) {
          float glow = (0.35 + uNightGlow * 1.15) * (isBack * 0.7 + isCeil * 1.25 + isFloor * 0.35 + 0.22);
          interior = roomBase * glow * ao;
        } else {
          interior = uSkyTint * 0.12 * ao;
        }

        // Subtle glass Fresnel exterior reflection layered over interior
        float fresnel = pow(1.0 - max(0.0, abs(dot(vObjNormal, -viewDir))), 3.0);
        vec3 col = mix(interior, uSkyTint * 0.75, clamp(fresnel * 0.65, 0.0, 0.65));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    toneMapped: false, // Allows lit rooms to bloom softly at night!
  });
}

/**
 * Interior Mapping shader for vehicle cabin glass — subtly reveals a fake-3D
 * cockpit (dark floor, bucket seats, faint dashboard glow) that shifts with view angle!
 */
export function createCarGlassInteriorMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSkyTint: { value: new THREE.Color(0x9fb8c9) },
      uDashGlow: { value: new THREE.Color(0xc8f052) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSkyTint;
      uniform vec3 uDashGlow;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vWorldNormal);
        float ndv = abs(dot(N, V));
        float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 2.4);

        // Parallax offset into fake-3D dark cockpit interior
        vec2 offset = V.xz * 0.25;
        vec2 seatUv = fract(vUv * vec2(2.0, 1.0) + offset);
        float headrest = smoothstep(0.32, 0.22, abs(seatUv.x - 0.5)) * smoothstep(0.15, 0.55, seatUv.y);
        vec3 cockpit = mix(vec3(0.03, 0.04, 0.05), vec3(0.08, 0.09, 0.11), headrest);

        // Subtle glowing green/amber dash cluster reflection deep inside windshield
        float dashBand = smoothstep(0.28, 0.10, abs(vUv.y - 0.26)) * smoothstep(0.35, 0.10, abs(vUv.x - 0.35));
        cockpit += uDashGlow * dashBand * 0.14;

        vec3 glassReflect = uSkyTint * (0.28 + fresnel * 0.95);
        vec3 col = mix(cockpit, glassReflect, clamp(0.22 + fresnel * 0.72, 0.0, 0.88));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}
