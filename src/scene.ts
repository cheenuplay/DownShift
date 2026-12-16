import * as THREE from 'three';

export interface GameScene {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  updateEnvironment(cameraPosition: THREE.Vector3): void;
}

export function createScene(container: HTMLElement): GameScene {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xc9d9d4, 170, 520);

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(900, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: 'varying vec3 vWorldPosition; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vWorldPosition=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: 'varying vec3 vWorldPosition; void main(){ float h=normalize(vWorldPosition).y; vec3 low=vec3(0.79,0.86,0.82); vec3 high=vec3(0.24,0.47,0.58); gl_FragColor=vec4(mix(low,high,smoothstep(-0.15,0.75,h)),1.0); }',
    }),
  );
  scene.add(sky);

  scene.add(new THREE.HemisphereLight(0xdcecff, 0x53634c, 2.1));
  const sun = new THREE.DirectionalLight(0xffedcc, 2.7);
  sun.position.set(-100, 160, -80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -180;
  sun.shadow.camera.right = 180;
  sun.shadow.camera.top = 180;
  sun.shadow.camera.bottom = -180;
  scene.add(sun);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.1, 1200);
  camera.position.set(0, 6, -14);
  camera.lookAt(0, 1, 4);

  const updateEnvironment = (cameraPosition: THREE.Vector3): void => {
    sky.position.copy(cameraPosition);
  };

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  });

  return { scene, renderer, camera, updateEnvironment };
}
