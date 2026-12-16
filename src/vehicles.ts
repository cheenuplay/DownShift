import * as THREE from 'three';

export const VEHICLE_RIDE_HEIGHT = 0.35;

export function createVehicleModel(color: number, truck = false): THREE.Group {
  const vehicle = new THREE.Group();
  const model = new THREE.Group();
  const length = truck ? 6.8 : 4.25;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(truck ? 2 : 1.82, truck ? 1.1 : 0.72, length),
    new THREE.MeshStandardMaterial({ color, roughness: 0.58, metalness: 0.12 }),
  );
  body.position.y = truck ? 0.78 : 0.55;
  body.castShadow = true;
  model.add(body);

  if (truck) {
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 1.35, 2.0),
      new THREE.MeshStandardMaterial({ color: 0xc3d0ca, roughness: 0.6 }),
    );
    cabin.position.set(0, 1.6, 1.45);
    cabin.castShadow = true;
    model.add(cabin);
  } else {
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.45, 0.72, 2.15),
      new THREE.MeshStandardMaterial({ color: 0x9fb8bb, roughness: 0.35, metalness: 0.2 }),
    );
    cabin.position.set(0, 1.19, -0.05);
    cabin.castShadow = true;
    model.add(cabin);
  }

  const wheelGeometry = new THREE.CylinderGeometry(0.34, 0.34, 0.22, 8);
  const wheelMaterial = new THREE.MeshStandardMaterial({ color: 0x161a1a, roughness: 0.94 });
  const axlePositions = truck ? [-2.1, 0.3, 2.15] : [-1.35, 1.35];
  for (const z of axlePositions) {
    for (const x of [-0.92, 0.92]) {
      const wheel = new THREE.Mesh(wheelGeometry, wheelMaterial);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.35, z);
      model.add(wheel);
    }
  }

  const lampMaterial = new THREE.MeshBasicMaterial({ color: 0xfff1c2 });
  for (const x of [-0.57, 0.57]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.16, 0.08), lampMaterial);
    lamp.position.set(x, 0.7, length / 2 + 0.025);
    model.add(lamp);
  }
  model.position.y = -VEHICLE_RIDE_HEIGHT;
  vehicle.add(model);
  return vehicle;
}

export function createPlayerModel(): THREE.Group {
  const car = createVehicleModel(0xe4a544);
  car.scale.setScalar(1.03);
  return car;
}
