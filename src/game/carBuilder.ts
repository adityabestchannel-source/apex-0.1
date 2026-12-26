import * as THREE from 'three';
import { CarModelRig, LiverySpec } from './types';
import { SharedCarMaterials, createCarPaintMaterial } from './materials';

export function buildDetailedSupercar(
  livery: LiverySpec,
  shared: SharedCarMaterials,
): CarModelRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const paintMat = track(createCarPaintMaterial(livery.primaryHex));
  const accentPaintMat = track(createCarPaintMaterial(livery.secondaryHex));
  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: livery.caliperHex,
      roughness: 0.3,
      metalness: 0.45,
    }),
  );
  const brakeLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xef4444,
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.2,
    }),
  );

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // 0. Contact shadow grounding plane at y = 0.025
  const shadowGeo = track(new THREE.PlaneGeometry(2.65, 5.25));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowPlane = new THREE.Mesh(shadowGeo, shared.contactShadow);
  shadowPlane.position.set(0, 0.025, 0);
  shadowPlane.renderOrder = 1;
  root.add(shadowPlane);

  // 1. Primary Silhouette: Sculpted Aerodynamic Fuselage (ExtrudeGeometry side profile)
  // Profile in (z, y) space: car faces +Z, rear is -Z
  const sideShape = new THREE.Shape();
  sideShape.moveTo(-2.15, 0.22); // rear bottom
  sideShape.lineTo(2.18, 0.19);  // front bottom
  sideShape.lineTo(2.26, 0.27);  // front nose tip
  sideShape.quadraticCurveTo(2.15, 0.48, 1.65, 0.57); // sloped nose
  sideShape.quadraticCurveTo(1.22, 0.63, 0.85, 0.66); // hood cowl
  sideShape.quadraticCurveTo(0.45, 0.94, 0.05, 1.07); // windshield sweep
  sideShape.quadraticCurveTo(-0.42, 1.11, -0.82, 0.99); // roofline
  sideShape.quadraticCurveTo(-1.45, 0.82, -2.06, 0.72); // fastback rear deck
  sideShape.lineTo(-2.18, 0.62); // rear tail lip
  sideShape.lineTo(-2.15, 0.22);

  const fuselageGeo = track(
    new THREE.ExtrudeGeometry(sideShape, {
      depth: 1.56,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.09,
      bevelSegments: 4,
      curveSegments: 16,
    }),
  );
  // Rotate so X = width (centered), Y = up, Z = forward (+Z)
  // Shape X -> +Z, Shape Y -> +Y, Extrude Z -> +X
  fuselageGeo.rotateY(-Math.PI / 2);
  fuselageGeo.translate(1.56 / 2, 0, 0);
  fuselageGeo.computeVertexNormals();

  const fuselageMesh = new THREE.Mesh(fuselageGeo, paintMat);
  fuselageMesh.castShadow = true;
  fuselageMesh.receiveShadow = true;
  bodyGroup.add(fuselageMesh);

  // 2. Widebody Fender Haunches (sculpted over all 4 wheel arches)
  const fenderShape = new THREE.Shape();
  fenderShape.moveTo(-0.55, 0.24);
  fenderShape.quadraticCurveTo(-0.52, 0.72, 0, 0.75);
  fenderShape.quadraticCurveTo(0.52, 0.72, 0.55, 0.24);
  fenderShape.lineTo(0.42, 0.24);
  fenderShape.quadraticCurveTo(0.38, 0.61, 0, 0.62);
  fenderShape.quadraticCurveTo(-0.38, 0.61, -0.42, 0.24);
  fenderShape.closePath();

  const fenderGeo = track(
    new THREE.ExtrudeGeometry(fenderShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 3,
      curveSegments: 14,
    }),
  );
  fenderGeo.rotateY(-Math.PI / 2);
  fenderGeo.translate(0.12, 0, 0);

  const wheelCoords: Array<[number, number]> = [
    [-0.88, 1.38],  // FL
    [0.88, 1.38],   // FR
    [-0.91, -1.32], // RL
    [0.91, -1.32],  // RR
  ];
  for (const [wx, wz] of wheelCoords) {
    const fender = new THREE.Mesh(fenderGeo, paintMat);
    fender.position.set(wx > 0 ? 0.87 : -0.87, 0.04, wz);
    fender.castShadow = true;
    fender.receiveShadow = true;
    bodyGroup.add(fender);
  }

  // Side intake blades & rocker panels (carbon + accent trim)
  const sideSkirtGeo = track(new THREE.BoxGeometry(1.94, 0.11, 2.35));
  const sideSkirt = new THREE.Mesh(sideSkirtGeo, shared.carbon);
  sideSkirt.position.set(0, 0.18, 0.02);
  sideSkirt.castShadow = true;
  bodyGroup.add(sideSkirt);

  const intakeBladeGeo = track(new THREE.BoxGeometry(0.06, 0.36, 0.82));
  for (const side of [-1, 1]) {
    const blade = new THREE.Mesh(intakeBladeGeo, shared.carbon);
    blade.position.set(side * 0.94, 0.46, -0.48);
    blade.rotation.y = side * 0.09;
    blade.castShadow = true;
    bodyGroup.add(blade);

    const accentPin = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.03, 0.05, 1.9)),
      accentPaintMat,
    );
    accentPin.position.set(side * 0.98, 0.24, 0.02);
    bodyGroup.add(accentPin);
  }

  // 3. Carbon Fiber Front Splitter & Dive Canards
  const splitterGeo = track(new THREE.BoxGeometry(1.98, 0.045, 0.56));
  const splitter = new THREE.Mesh(splitterGeo, shared.carbon);
  splitter.position.set(0, 0.155, 2.08);
  splitter.castShadow = true;
  bodyGroup.add(splitter);

  const canardGeo = track(new THREE.BoxGeometry(0.16, 0.025, 0.32));
  for (const side of [-1, 1]) {
    const canard = new THREE.Mesh(canardGeo, shared.carbon);
    canard.position.set(side * 0.97, 0.25, 1.98);
    canard.rotation.z = side * 0.18;
    canard.rotation.y = side * -0.15;
    bodyGroup.add(canard);
  }

  // 4. Racing Livery Center Stripe & Roof Dorsal Fin
  const hoodStripeGeo = track(new THREE.BoxGeometry(0.32, 0.02, 1.25));
  const hoodStripe = new THREE.Mesh(hoodStripeGeo, accentPaintMat);
  hoodStripe.position.set(0, 0.625, 1.48);
  hoodStripe.rotation.x = 0.16;
  bodyGroup.add(hoodStripe);

  const roofScoopGeo = track(new THREE.BoxGeometry(0.26, 0.12, 0.72));
  const roofScoop = new THREE.Mesh(roofScoopGeo, shared.carbon);
  roofScoop.position.set(0, 1.12, -0.48);
  roofScoop.castShadow = true;
  bodyGroup.add(roofScoop);

  // 5. Cockpit Interior Tub + Twin Bucket Seats (visible through glass)
  const cockpitTub = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.22, 0.28, 1.15)),
    shared.cockpitDark,
  );
  cockpitTub.position.set(0, 0.72, -0.15);
  bodyGroup.add(cockpitTub);

  const seatGeo = track(new THREE.BoxGeometry(0.38, 0.44, 0.24));
  for (const sx of [-0.32, 0.32]) {
    const seat = new THREE.Mesh(seatGeo, shared.cockpitDark);
    seat.position.set(sx, 0.82, -0.35);
    seat.rotation.x = -0.22;
    bodyGroup.add(seat);
  }

  // 6. Optical Glass Teardrop Canopy
  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-0.85, 0.75);
  canopyShape.lineTo(0.82, 0.69);
  canopyShape.quadraticCurveTo(0.42, 0.98, 0.05, 1.09);
  canopyShape.quadraticCurveTo(-0.42, 1.13, -0.85, 0.98);
  canopyShape.closePath();

  const canopyGeo = track(
    new THREE.ExtrudeGeometry(canopyShape, {
      depth: 1.22,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.06,
      bevelSegments: 3,
      curveSegments: 14,
    }),
  );
  canopyGeo.rotateY(-Math.PI / 2);
  canopyGeo.translate(1.22 / 2, 0, 0);
  const canopyMesh = new THREE.Mesh(canopyGeo, shared.glassCanopy);
  canopyMesh.renderOrder = 2;
  bodyGroup.add(canopyMesh);

  // 7. Swan-Neck Carbon GT Rear Wing
  const wingFoilShape = new THREE.Shape();
  wingFoilShape.moveTo(-0.24, 0.04);
  wingFoilShape.quadraticCurveTo(0, -0.02, 0.22, 0.01);
  wingFoilShape.lineTo(0.22, 0.045);
  wingFoilShape.quadraticCurveTo(-0.02, 0.03, -0.24, 0.07);
  wingFoilShape.closePath();

  const wingBladeGeo = track(
    new THREE.ExtrudeGeometry(wingFoilShape, {
      depth: 1.94,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.01,
      bevelSegments: 2,
    }),
  );
  wingBladeGeo.rotateY(-Math.PI / 2);
  wingBladeGeo.translate(1.94 / 2, 0, 0);
  const wingBlade = new THREE.Mesh(wingBladeGeo, shared.carbon);
  wingBlade.position.set(0, 1.14, -2.06);
  wingBlade.rotation.x = 0.09;
  wingBlade.castShadow = true;
  bodyGroup.add(wingBlade);

  const pylonGeo = track(new THREE.BoxGeometry(0.045, 0.42, 0.16));
  const endplateGeo = track(new THREE.BoxGeometry(0.03, 0.26, 0.56));
  for (const side of [-1, 1]) {
    const pylon = new THREE.Mesh(pylonGeo, shared.carbon);
    pylon.position.set(side * 0.42, 0.94, -1.96);
    pylon.rotation.x = 0.18;
    pylon.castShadow = true;
    bodyGroup.add(pylon);

    const endplate = new THREE.Mesh(endplateGeo, paintMat);
    endplate.position.set(side * 0.98, 1.13, -2.05);
    endplate.castShadow = true;
    bodyGroup.add(endplate);
  }

  // 8. Multi-Fin Rear Diffuser & Twin Titanium Exhausts + Afterburner Cones
  const diffuserBase = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.74, 0.16, 0.42)),
    shared.carbon,
  );
  diffuserBase.position.set(0, 0.22, -2.1);
  bodyGroup.add(diffuserBase);

  const finGeo = track(new THREE.BoxGeometry(0.03, 0.18, 0.36));
  for (const fx of [-0.55, -0.28, 0, 0.28, 0.55]) {
    const fin = new THREE.Mesh(finGeo, shared.carbon);
    fin.position.set(fx, 0.19, -2.16);
    bodyGroup.add(fin);
  }

  const exhaustFlames: THREE.Mesh[] = [];
  const exhaustGeo = track(new THREE.CylinderGeometry(0.062, 0.068, 0.22, 16));
  exhaustGeo.rotateX(Math.PI / 2);
  const flameGeo = track(new THREE.ConeGeometry(0.075, 0.65, 12));
  flameGeo.rotateX(-Math.PI / 2);
  flameGeo.translate(0, 0, -0.32);

  for (const ex of [-0.22, 0.22]) {
    const pipe = new THREE.Mesh(exhaustGeo, shared.titaniumExhaust);
    pipe.position.set(ex, 0.31, -2.2);
    bodyGroup.add(pipe);

    const flameMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(ex, 0.31, -2.28);
    flame.visible = false;
    bodyGroup.add(flame);
    exhaustFlames.push(flame);
  }

  // 9. Recessed LED Headlights & Full-Width LED Tail-Light Bar
  const headGeo = track(new THREE.BoxGeometry(0.32, 0.07, 0.18));
  for (const side of [-1, 1]) {
    const head = new THREE.Mesh(headGeo, shared.headlightEmissive);
    head.position.set(side * 0.64, 0.44, 2.08);
    head.rotation.y = side * 0.24;
    head.rotation.x = 0.18;
    bodyGroup.add(head);
  }

  const tailBar = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.56, 0.06, 0.08)),
    brakeLightMat,
  );
  tailBar.position.set(0, 0.62, -2.22);
  bodyGroup.add(tailBar);

  // 10. Aero Side Mirrors on Stalks
  const mirrorHousingGeo = track(new THREE.BoxGeometry(0.18, 0.08, 0.12));
  const mirrorStalkGeo = track(new THREE.BoxGeometry(0.14, 0.03, 0.05));
  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(mirrorStalkGeo, shared.carbon);
    stalk.position.set(side * 0.88, 0.72, 0.46);
    stalk.rotation.z = side * 0.25;
    bodyGroup.add(stalk);

    const housing = new THREE.Mesh(mirrorHousingGeo, paintMat);
    housing.position.set(side * 0.96, 0.75, 0.44);
    housing.castShadow = true;
    bodyGroup.add(housing);
  }

  // 11. 4 Articulated Wheel & Brake Assemblies (Tire + Rim + Rotor + Fixed Caliper)
  const tireRadius = 0.345;
  const tireWidth = 0.31;

  // Lathe profile for tire with rounded sidewalls
  const tireProfile = [
    new THREE.Vector2(0.22, -tireWidth / 2),
    new THREE.Vector2(tireRadius - 0.025, -tireWidth / 2),
    new THREE.Vector2(tireRadius, -tireWidth / 2 + 0.03),
    new THREE.Vector2(tireRadius, tireWidth / 2 - 0.03),
    new THREE.Vector2(tireRadius - 0.025, tireWidth / 2),
    new THREE.Vector2(0.22, tireWidth / 2),
  ];
  const tireGeo = track(new THREE.LatheGeometry(tireProfile, 28));
  tireGeo.rotateZ(Math.PI / 2);

  const rimBarrelGeo = track(new THREE.CylinderGeometry(0.225, 0.225, tireWidth * 0.82, 24));
  rimBarrelGeo.rotateZ(Math.PI / 2);
  const spokeGeo = track(new THREE.BoxGeometry(0.03, 0.41, 0.032));
  const centerLockGeo = track(new THREE.CylinderGeometry(0.048, 0.058, 0.06, 12));
  centerLockGeo.rotateZ(Math.PI / 2);
  const rotorGeo = track(new THREE.CylinderGeometry(0.175, 0.175, 0.032, 24));
  rotorGeo.rotateZ(Math.PI / 2);
  const caliperGeo = track(new THREE.BoxGeometry(0.085, 0.14, 0.095));

  const wheelMeshes: THREE.Group[] = [];
  let frontLeftHub!: THREE.Group;
  let frontRightHub!: THREE.Group;

  wheelCoords.forEach(([wx, wz], idx) => {
    const isFront = idx < 2;
    const isRight = wx > 0;
    const hub = new THREE.Group();
    hub.position.set(wx, tireRadius, wz);
    root.add(hub);

    if (idx === 0) frontLeftHub = hub;
    if (idx === 1) frontRightHub = hub;

    // Fixed brake caliper inside hub (does not spin with wheel, steers with front hub)
    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(isRight ? -0.02 : 0.02, 0.04, isFront ? -0.11 : 0.11);
    hub.add(caliper);

    // Spinning wheel sub-group
    const wheelSpinGroup = new THREE.Group();
    hub.add(wheelSpinGroup);
    wheelMeshes.push(wheelSpinGroup);

    const tire = new THREE.Mesh(tireGeo, shared.matteTire);
    tire.castShadow = true;
    wheelSpinGroup.add(tire);

    const barrel = new THREE.Mesh(rimBarrelGeo, shared.cockpitDark);
    wheelSpinGroup.add(barrel);

    const rotor = new THREE.Mesh(rotorGeo, shared.brakeRotor);
    rotor.position.x = isRight ? 0.04 : -0.04;
    wheelSpinGroup.add(rotor);

    // 5-spoke forged alloy face
    const faceOffset = isRight ? 0.11 : -0.11;
    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(spokeGeo, shared.alloyRim);
      spoke.position.x = faceOffset;
      spoke.rotation.x = (s / 5) * Math.PI * 2;
      wheelSpinGroup.add(spoke);
    }

    const centerLock = new THREE.Mesh(centerLockGeo, caliperMat);
    centerLock.position.x = isRight ? 0.13 : -0.13;
    wheelSpinGroup.add(centerLock);
  });

  return {
    root,
    bodyGroup,
    frontLeftHub,
    frontRightHub,
    wheelMeshes,
    brakeLightMat,
    exhaustFlames,
    paintMaterials: [paintMat, accentPaintMat],
    caliperMaterials: [caliperMat],
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
