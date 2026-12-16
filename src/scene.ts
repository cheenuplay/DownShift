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

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 900),
    new THREE.MeshStandardMaterial({ color: 0x708264, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.15;
  ground.receiveShadow = true;
  scene.add(ground);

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

  const trunkGeometry = new THREE.CylinderGeometry(0.35, 0.55, 3, 5);
  const crownGeometry = new THREE.ConeGeometry(2.4, 6, 6);
  const trunks = new THREE.InstancedMesh(trunkGeometry, new THREE.MeshStandardMaterial({ color: 0x5c4832 }), 140);
  const crowns = new THREE.InstancedMesh(crownGeometry, new THREE.MeshStandardMaterial({ color: 0x42634a, flatShading: true }), 140);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  let treeIndex = 0;
  for (let x = -170; x <= 170; x += 34) {
    for (let z = -150; z <= 150; z += 45) {
      if (treeIndex >= 140 || (Math.abs(x) < 126 && Math.abs(z) < 96)) continue;
      const jitterX = x + (Math.random() - 0.5) * 14;
      const jitterZ = z + (Math.random() - 0.5) * 16;
      const height = 0.8 + Math.random() * 0.7;
      position.set(jitterX, 1.5, jitterZ);
      scale.set(1, height, 1);
      matrix.compose(position, rotation, scale);
      trunks.setMatrixAt(treeIndex, matrix);
      position.y = 5 + height * 2;
      scale.set(height, height, height);
      matrix.compose(position, rotation, scale);
      crowns.setMatrixAt(treeIndex, matrix);
      treeIndex += 1;
    }
  }
  trunks.count = treeIndex;
  crowns.count = treeIndex;
  trunks.castShadow = true;
  crowns.castShadow = true;
  scene.add(trunks, crowns);

  const hills = new THREE.Group();
  const hillGeometry = new THREE.ConeGeometry(42, 64, 5);
  const hillMaterial = new THREE.MeshStandardMaterial({ color: 0x647b71, flatShading: true });
  for (let i = 0; i < 16; i += 1) {
    const hill = new THREE.Mesh(hillGeometry, hillMaterial);
    const angle = (i / 16) * Math.PI * 2;
    hill.position.set(Math.cos(angle) * 300, 23, Math.sin(angle) * 250);
    hill.rotation.y = angle;
    hills.add(hill);
  }
  scene.add(hills);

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
    hills.position.x = cameraPosition.x * 0.08;
    hills.position.z = cameraPosition.z * 0.08;
  };

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  });

  return { scene, renderer, camera, updateEnvironment };
}
