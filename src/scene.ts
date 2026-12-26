import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { SkyLighting } from './time-of-day';
import type { Quality } from './map-settings';

export interface GameScene {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  motionBlurPass: ShaderPass;
  wetReflector: Reflector;
  updateEnvironment(cameraPosition: THREE.Vector3): void;
  updatePlanarReflection(
    position: THREE.Vector3,
    heading: number,
    pitch: number,
    wetness: number,
    quality: Quality,
  ): void;
  renderFrame(quality: Quality, absKmh: number, nightIntensity: number): void;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  skyUniforms: {
    skyLow: THREE.IUniform;
    skyHigh: THREE.IUniform;
    sunDir: THREE.IUniform;
    sunColor: THREE.IUniform;
    starIntensity: THREE.IUniform;
    time: THREE.IUniform;
    cloudOpacity: THREE.IUniform;
  };
  fog: THREE.Fog;
  pmrem: THREE.PMREMGenerator;
  envRenderTarget: THREE.WebGLRenderTarget | null;
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    vec4 w = modelMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  uniform vec3 skyLow;
  uniform vec3 skyHigh;
  uniform vec3 sunDir;
  uniform vec3 sunColor;
  uniform float starIntensity;
  uniform float time;
  uniform float cloudOpacity;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vWorldDir);
    float h = d.y;

    vec3 col = mix(skyLow, skyHigh, smoothstep(-0.08, 0.68, h));
    float haze = exp(-max(0.0, h) * 8.0) * 0.25;
    col += skyLow * haze;

    // Bright HDR sun disc + atmospheric corona (blooms softly via UnrealBloomPass!)
    float sunDot = max(0.0, dot(d, normalize(sunDir)));
    float sunUp = smoothstep(-0.08, 0.12, sunDir.y);
    float halo = pow(sunDot, 12.0) * 0.35 + pow(sunDot, 180.0) * 0.85;
    float disc = smoothstep(0.9990, 0.9996, sunDot);
    col += sunColor * (halo + disc * 3.0) * sunUp;

    if (h > 0.02 && cloudOpacity > 0.01) {
      vec2 uv = d.xz / (h + 0.18) * 1.4 + vec2(time * 0.008, time * 0.004);
      float c = smoothstep(0.47, 0.78, fbm(uv));
      float fade = smoothstep(0.02, 0.25, h) * smoothstep(0.95, 0.55, h);
      vec3 cloudCol = mix(skyLow * 1.08, vec3(1.0, 0.97, 0.92), sunUp * 0.7 + 0.2);
      col = mix(col, cloudCol, c * fade * cloudOpacity);
    }

    if (starIntensity > 0.01 && h > 0.04) {
      vec2 starUv = floor(d.xz / (h + 0.22) * 170.0);
      float s = hash(starUv);
      float sparkle = smoothstep(0.9965, 1.0, s);
      float twinkle = 0.7 + 0.3 * sin(time * 2.4 + s * 60.0);
      col += vec3(1.05, 1.1, 1.25) * sparkle * twinkle * starIntensity * smoothstep(0.04, 0.3, h);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

// Radial Speed Motion Blur Shader (preserves razor-sharp car center, streaks edges with speed!)
const MOTION_BLUR_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uBlurStrength: { value: 0.0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.54) },
    uChroma: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uBlurStrength;
    uniform vec2 uCenter;
    uniform float uChroma;
    varying vec2 vUv;

    void main() {
      if (uBlurStrength < 0.0002) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }

      vec2 dir = vUv - uCenter;
      float dist = length(dir);
      // Mask protects center (player car + horizon line) so only peripheral world streaks
      float mask = smoothstep(0.18, 0.72, dist);
      vec2 stepVec = dir * uBlurStrength * mask;

      vec3 sum = vec3(0.0);
      const int SAMPLES = 10;
      for (int i = 0; i < SAMPLES; i++) {
        float t = float(i) / float(SAMPLES - 1) - 0.5;
        vec2 uv = clamp(vUv + stepVec * t, 0.001, 0.999);
        sum += texture2D(tDiffuse, uv).rgb;
      }
      vec3 blurred = sum / float(SAMPLES);

      // Subtle chromatic aberration fringe at very high speed
      if (uChroma > 0.0001) {
        vec2 cShift = dir * uChroma * mask;
        blurred.r = mix(blurred.r, texture2D(tDiffuse, clamp(vUv + cShift, 0.001, 0.999)).r, 0.55);
        blurred.b = mix(blurred.b, texture2D(tDiffuse, clamp(vUv - cShift, 0.001, 0.999)).b, 0.55);
      }

      gl_FragColor = vec4(blurred, 1.0);
    }
  `,
};

function createWetPlanarReflector(scene: THREE.Scene): Reflector {
  const geo = new THREE.PlaneGeometry(14.2, 160);
  const customShader = {
    name: 'WetRoadReflectorShader',
    uniforms: {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      uOpacity: { value: 0.28 },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vProjUv;
      varying vec2 vPlaneUv;
      void main() {
        vPlaneUv = uv;
        vProjUv = textureMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform sampler2D tDiffuse;
      uniform float uOpacity;
      varying vec4 vProjUv;
      varying vec2 vPlaneUv;
      void main() {
        vec4 refl = texture2DProj(tDiffuse, vProjUv);
        // Smooth edge feathering across lane edges & far horizon so zero rectangular seam!
        float edgeX = smoothstep(0.0, 0.16, vPlaneUv.x) * smoothstep(1.0, 0.84, vPlaneUv.x);
        float edgeY = smoothstep(0.0, 0.18, vPlaneUv.y) * smoothstep(1.0, 0.65, vPlaneUv.y);
        float alpha = uOpacity * edgeX * edgeY;
        gl_FragColor = vec4(refl.rgb * color, alpha);
      }
    `,
  };
  const reflector = new Reflector(geo, {
    clipBias: 0.004,
    textureWidth: 512,
    textureHeight: 512,
    color: 0x8ea0b0,
    multisample: 0,
    shader: customShader,
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.set(0, 0.018, -40);
  reflector.visible = false;
  const mat = reflector.material as THREE.ShaderMaterial;
  mat.transparent = true;
  mat.depthWrite = false;
  scene.add(reflector);
  return reflector;
}

export function createScene(container: HTMLElement): GameScene {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xc9d9d4, 160, 720);

  const skyUniforms = {
    skyLow: { value: new THREE.Color(0.79, 0.86, 0.82) },
    skyHigh: { value: new THREE.Color(0.24, 0.47, 0.58) },
    sunDir: { value: new THREE.Vector3(-0.3, 0.6, -0.7).normalize() },
    sunColor: { value: new THREE.Color(1.0, 0.92, 0.8) },
    starIntensity: { value: 0 },
    time: { value: 0 },
    cloudOpacity: { value: 0.35 },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(950, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: skyUniforms,
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
    }),
  );
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xdcecff, 0x465440, 1.9);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff0d4, 2.8);
  sun.position.set(-100, 160, -80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.camera.left = -90;
  sun.shadow.camera.right = 90;
  sun.shadow.camera.top = 90;
  sun.shadow.camera.bottom = -90;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 420;
  scene.add(sun);
  scene.add(sun.target);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const pixelRatio = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  container.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.1, 1400);
  camera.position.set(0, 6, -14);
  camera.lookAt(0, 1, 4);

  // Real-time Planar Reflection overlay for wet roads
  const wetReflector = createWetPlanarReflector(scene);

  // HDR Post-Processing Composer: Linear HalfFloat -> HDR Bloom -> Speed Motion Blur -> ACES Output
  const rtWidth = Math.max(1, Math.floor(window.innerWidth * pixelRatio));
  const rtHeight = Math.max(1, Math.floor(window.innerHeight * pixelRatio));
  const hdrTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
    type: THREE.HalfFloatType,
    samples: 0,
  });
  const composer = new EffectComposer(renderer, hdrTarget);
  composer.addPass(new RenderPass(scene, camera));

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.34, // strength (boosted smoothly at dusk/night!)
    0.45, // radius
    1.04, // HDR threshold — only true emissives & sun bloom!
  );
  composer.addPass(bloomPass);

  const motionBlurPass = new ShaderPass(MOTION_BLUR_SHADER);
  composer.addPass(motionBlurPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const updateEnvironment = (cameraPosition: THREE.Vector3): void => {
    sky.position.copy(cameraPosition);
  };

  const updatePlanarReflection = (
    position: THREE.Vector3,
    heading: number,
    pitch: number,
    wetness: number,
    quality: Quality,
  ): void => {
    const active = quality !== 'fast' && wetness > 0.05;
    wetReflector.visible = active;
    if (!active) return;

    const mat = wetReflector.material as THREE.ShaderMaterial;
    if (mat.uniforms.uOpacity) {
      mat.uniforms.uOpacity.value = Math.min(0.32, wetness * 0.28);
    }

    // Align planar reflector tightly with the player's road patch slightly above asphalt
    const forward = new THREE.Vector3(-Math.sin(heading), 0, -Math.cos(heading));
    wetReflector.position.copy(position).addScaledVector(forward, 26);
    wetReflector.position.y = position.y - 0.325;
    wetReflector.rotation.order = 'YXZ';
    wetReflector.rotation.set(-Math.PI / 2 + pitch, heading, 0);
  };

  const renderFrame = (quality: Quality, absKmh: number, nightIntensity: number): void => {
    if (quality === 'fast') {
      renderer.render(scene, camera);
      return;
    }

    // Scale HDR Bloom smoothly between daylight crispness and night neon cinema!
    bloomPass.strength = 0.26 + nightIntensity * 0.36;

    // Scale Radial Speed Motion Blur from 60 km/h up to 280+ km/h
    const speedNorm = THREE.MathUtils.clamp((absKmh - 55) / 215, 0, 1);
    const blurAmt = speedNorm * speedNorm * (quality === 'high' ? 0.022 : 0.015);
    motionBlurPass.uniforms.uBlurStrength.value = blurAmt;
    motionBlurPass.uniforms.uChroma.value = speedNorm > 0.55 ? (speedNorm - 0.55) * 0.008 : 0;

    composer.render();
  };

  window.addEventListener('resize', () => {
    const pr = Math.min(window.devicePixelRatio, 2);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(pr);
    composer.setSize(window.innerWidth, window.innerHeight);
    bloomPass.resolution.set(window.innerWidth, window.innerHeight);
  });

  return {
    scene,
    renderer,
    camera,
    composer,
    bloomPass,
    motionBlurPass,
    wetReflector,
    updateEnvironment,
    updatePlanarReflection,
    renderFrame,
    sun,
    hemi,
    skyUniforms,
    fog: scene.fog,
    pmrem,
    envRenderTarget: null,
  };
}

const skyLastHour = new WeakMap<GameScene, number>();

function rebuildEnvMap(world: GameScene, skyLow: THREE.Color, skyHigh: THREE.Color): void {
  const envScene = new THREE.Scene();
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(10, 16, 8),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uLow: { value: skyLow.clone() },
        uHigh: { value: skyHigh.clone() },
      },
      vertexShader: 'varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'varying vec3 vDir; uniform vec3 uLow; uniform vec3 uHigh; void main(){ float h=vDir.y; vec3 ground=uLow*0.28; vec3 sky=mix(uLow,uHigh,smoothstep(0.0,0.7,h)); gl_FragColor=vec4(h<0.0?mix(ground,uLow,smoothstep(-0.4,0.0,h)):sky,1.0); }',
    }),
  );
  envScene.add(sphere);
  const next = world.pmrem.fromScene(envScene, 0.04);
  if (world.envRenderTarget) world.envRenderTarget.dispose();
  world.envRenderTarget = next;
  world.scene.environment = next.texture;
  sphere.geometry.dispose();
  (sphere.material as THREE.Material).dispose();
}

export function updateWorldLighting(
  world: GameScene,
  lighting: SkyLighting,
  quality: Quality,
  anchorPosition?: THREE.Vector3,
  elapsedTime = 0,
): void {
  const { sun, hemi, skyUniforms, fog, renderer } = world;
  const {
    skyLow, skyHigh, fogColor, fogNear, fogFar,
    ambientIntensity, sunIntensity, sunAzimuth, sunAltitude, sunColor, starIntensity,
  } = lighting;

  skyUniforms.time.value = elapsedTime;
  renderer.shadowMap.enabled = quality !== 'fast';

  const lastHour = skyLastHour.get(world) ?? -999;
  const hourChanged = Math.abs(lighting.hour - lastHour) >= 0.08;
  if (hourChanged || lastHour < -100) {
    skyUniforms.skyLow.value.setRGB(skyLow.r, skyLow.g, skyLow.b);
    skyUniforms.skyHigh.value.setRGB(skyHigh.r, skyHigh.g, skyHigh.b);
    skyUniforms.sunColor.value.setRGB(sunColor.r, sunColor.g, sunColor.b);
    skyUniforms.starIntensity.value = starIntensity;
    if (quality !== 'fast') {
      rebuildEnvMap(world, skyUniforms.skyLow.value as THREE.Color, skyUniforms.skyHigh.value as THREE.Color);
    }
    skyLastHour.set(world, lighting.hour);
  }

  const height = Math.max(-0.5, sunAltitude);
  const horizontal = Math.max(0.15, Math.cos(Math.max(0, sunAltitude) * Math.PI / 2));
  const sunDirX = Math.sin(sunAzimuth) * horizontal;
  const sunDirY = height;
  const sunDirZ = -Math.cos(sunAzimuth) * horizontal;
  (skyUniforms.sunDir.value as THREE.Vector3).set(sunDirX, sunDirY, sunDirZ).normalize();

  if (fog instanceof THREE.Fog) {
    fog.color.setRGB(fogColor.r, fogColor.g, fogColor.b);
    fog.near = fogNear;
    fog.far = fogFar;
  }

  hemi.intensity = Math.max(0.32, ambientIntensity * 1.15);
  hemi.color.setRGB(
    Math.min(1, skyHigh.r * 0.65 + 0.35),
    Math.min(1, skyHigh.g * 0.65 + 0.35),
    Math.min(1, skyHigh.b * 0.65 + 0.38),
  );
  hemi.groundColor.setRGB(
    0.16 + fogColor.r * 0.25,
    0.17 + fogColor.g * 0.25,
    0.16 + fogColor.b * 0.22,
  );

  const dist = 160;
  const anchor = anchorPosition ?? new THREE.Vector3();
  sun.position.set(
    anchor.x + sunDirX * dist,
    anchor.y + Math.max(0.15, sunAltitude) * dist + 25,
    anchor.z + sunDirZ * dist,
  );
  sun.target.position.copy(anchor);
  sun.intensity = sunIntensity;
  sun.color.setRGB(sunColor.r, sunColor.g, sunColor.b);
}

interface HeadlightRig {
  cone: THREE.Group;
  patch: THREE.Mesh;
  spotLight: THREE.SpotLight | null;
  spotLightRight: THREE.SpotLight | null;
}

export function createHeadlightRig(quality: Quality): HeadlightRig {
  // Subtle close-range volumetric lens glow right at the bumper (no ugly giant floating cones!)
  const coneGroup = new THREE.Group();
  coneGroup.visible = false;

  // Dual-beam soft projector light pool hugging the asphalt cleanly
  const patchMat = new THREE.ShaderMaterial({
    uniforms: { patchAlpha: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader:
      'varying vec2 vUv; uniform float patchAlpha; ' +
      'void main(){ ' +
      'vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y); ' +
      'float leftBeam = exp(-pow((p.x + 0.16) / (0.14 + p.y * 0.42), 2.0)); ' +
      'float rightBeam = exp(-pow((p.x - 0.16) / (0.14 + p.y * 0.42), 2.0)); ' +
      'float combined = clamp(leftBeam + rightBeam, 0.0, 1.15); ' +
      'float along = smoothstep(0.0, 0.08, p.y) * smoothstep(1.0, 0.18, p.y); ' +
      'float sideEdge = smoothstep(1.0, 0.72, abs(p.x)); ' +
      'float glow = combined * along * sideEdge; ' +
      'gl_FragColor = vec4(1.0, 0.94, 0.80, glow * patchAlpha); }',
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(14, 38), patchMat);
  patch.rotation.order = 'YXZ';
  patch.rotation.x = -Math.PI / 2;
  patch.visible = false;

  const rig: HeadlightRig = { cone: coneGroup, patch, spotLight: null, spotLightRight: null };
  // Real twin projector SpotLights in both Medium and High quality!
  if (quality !== 'fast') {
    const makeBeam = (): THREE.SpotLight => {
      const spot = new THREE.SpotLight(0xfff3dc, 0);
      spot.angle = Math.PI / 4.6;
      spot.penumbra = 0.92;
      spot.distance = 145;
      spot.decay = 1.3;
      spot.castShadow = false;
      return spot;
    };
    rig.spotLight = makeBeam();
    rig.spotLightRight = makeBeam();
  }
  return rig;
}

export function updateHeadlightRig(
  rig: HeadlightRig,
  position: THREE.Vector3,
  heading: number,
  nightIntensity: number,
): void {
  const alpha = Math.max(0, Math.min(1, nightIntensity));
  const show = alpha > 0.06;

  rig.cone.visible = false; // No fake polygonal cones!
  rig.patch.visible = show;

  if (rig.patch.material instanceof THREE.ShaderMaterial) {
    rig.patch.material.uniforms.patchAlpha.value = show ? alpha * 0.24 : 0;
  }

  const forward = new THREE.Vector3(-Math.sin(heading), 0, -Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));

  const patchPosition = position.clone().addScaledVector(forward, 20.5).add(new THREE.Vector3(0, 0.04, 0));
  rig.patch.position.copy(patchPosition);
  rig.patch.rotation.order = 'YXZ';
  rig.patch.rotation.set(-Math.PI / 2, heading, 0);

  if (rig.spotLight) {
    rig.spotLight.position.copy(position).addScaledVector(forward, 2.1).addScaledVector(right, -0.68).add(new THREE.Vector3(0, 0.65, 0));
    rig.spotLight.target.position.copy(position).addScaledVector(forward, 46).addScaledVector(right, -1.2).add(new THREE.Vector3(0, -0.4, 0));
    rig.spotLight.intensity = show ? alpha * 95 : 0;
  }
  if (rig.spotLightRight) {
    rig.spotLightRight.position.copy(position).addScaledVector(forward, 2.1).addScaledVector(right, 0.68).add(new THREE.Vector3(0, 0.65, 0));
    rig.spotLightRight.target.position.copy(position).addScaledVector(forward, 46).addScaledVector(right, 1.2).add(new THREE.Vector3(0, -0.4, 0));
    rig.spotLightRight.intensity = show ? alpha * 95 : 0;
  }
}
