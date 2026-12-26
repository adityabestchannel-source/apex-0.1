import * as THREE from 'three';
import { ProceduralTexturePack } from './textures';

export interface TrackSamplePoint {
  t: number;
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  curvature: number;
}

export interface TrackQueryResult {
  t: number;
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  signedOffset: number;
  height: number;
  curvature: number;
}

export interface TrackBuildResult {
  group: THREE.Group;
  samples: TrackSamplePoint[];
  trackHalfWidth: number;
  barrierHalfWidth: number;
  totalLength: number;
  startLights: THREE.Mesh[];
  startLightMats: THREE.MeshStandardMaterial[];
  minimapOutline: Array<{ x: number; z: number }>;
  queryTrack: (x: number, z: number, hintT?: number) => TrackQueryResult;
  sampleAtT: (t: number) => TrackSamplePoint;
  dispose: () => void;
}

const SAMPLE_COUNT = 900;
const TRACK_HALF_WIDTH = 8.5;
const BARRIER_HALF_WIDTH = 13.8;

export function buildGrandPrixCircuit(
  textures: ProceduralTexturePack,
): TrackBuildResult {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const group = new THREE.Group();

  // Grand Prix Circuit Control Points (closed loop, main straight along +Z at x=0)
  // Start/finish is at t = 0 at (0, 0, 0) heading +Z
  const waypoints = [
    new THREE.Vector3(0, 0.0, 0),       // Start / Finish line (t = 0)
    new THREE.Vector3(0, 0.2, 115),     // Fast straight end -> Turn 1 braking
    new THREE.Vector3(26, 1.4, 210),    // Turn 1 apex (sweeping right-hander)
    new THREE.Vector3(105, 3.6, 248),   // Uphill climb out of T1
    new THREE.Vector3(198, 5.2, 218),   // Turn 2 fast crest
    new THREE.Vector3(245, 3.2, 138),   // Sweeping Esses entry
    new THREE.Vector3(195, 1.4, 58),    // Esses mid left
    new THREE.Vector3(248, 0.6, -24),   // Esses exit right
    new THREE.Vector3(236, 0.2, -135),  // Back straight
    new THREE.Vector3(172, 1.2, -225),  // Hairpin braking zone
    new THREE.Vector3(96, 2.4, -218),   // Tight Hairpin apex
    new THREE.Vector3(110, 3.4, -142),  // Technical chicane entry
    new THREE.Vector3(48, 2.2, -116),   // Chicane exit
    new THREE.Vector3(12, 0.8, -172),   // Parabolica entry
    new THREE.Vector3(-42, 0.2, -198),  // Parabolica apex
    new THREE.Vector3(-12, 0.0, -142),  // Parabolica exit
    new THREE.Vector3(0, 0.0, -80),     // Main straight entry
  ];

  const curve = new THREE.CatmullRomCurve3(waypoints, true, 'catmullrom', 0.45);
  const totalLength = curve.getLength();

  // Pre-sample curve with smooth up-aligned horizontal frames (no Frenet twist)
  const samples: TrackSamplePoint[] = [];
  const up = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const t = i / SAMPLE_COUNT;
    const pos = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    // Right vector in horizontal plane: tangent x up
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    samples.push({ t, pos, tangent, right, curvature: 0 });
  }

  // Compute signed horizontal curvature for AI braking & kerb placement
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const prev = samples[(i - 2 + SAMPLE_COUNT) % SAMPLE_COUNT];
    const next = samples[(i + 2) % SAMPLE_COUNT];
    const dTan = new THREE.Vector3().subVectors(next.tangent, prev.tangent);
    const curv = dTan.dot(samples[i].right);
    samples[i].curvature = curv;
  }

  // 1. Build Main Asphalt Ribbon + Outer Gravel Runoff + Raised FIA Kerbs + Armco Barriers
  const segCount = SAMPLE_COUNT;

  const buildRibbonGeometry = (
    leftOffset: number,
    rightOffset: number,
    yLeft: number,
    yRight: number,
    uvVScale: number,
  ): THREE.BufferGeometry => {
    const positions = new Float32Array((segCount + 1) * 2 * 3);
    const normals = new Float32Array((segCount + 1) * 2 * 3);
    const uvs = new Float32Array((segCount + 1) * 2 * 2);
    const indices: number[] = [];

    for (let i = 0; i <= segCount; i++) {
      const s = samples[i % segCount];
      const vCoord = (i / segCount) * uvVScale;

      const lx = s.pos.x - s.right.x * leftOffset;
      const ly = s.pos.y + yLeft;
      const lz = s.pos.z - s.right.z * leftOffset;

      const rx = s.pos.x + s.right.x * rightOffset;
      const ry = s.pos.y + yRight;
      const rz = s.pos.z + s.right.z * rightOffset;

      const vIdx = i * 2;
      positions[vIdx * 3] = lx;
      positions[vIdx * 3 + 1] = ly;
      positions[vIdx * 3 + 2] = lz;

      positions[(vIdx + 1) * 3] = rx;
      positions[(vIdx + 1) * 3 + 1] = ry;
      positions[(vIdx + 1) * 3 + 2] = rz;

      normals[vIdx * 3] = 0;
      normals[vIdx * 3 + 1] = 1;
      normals[vIdx * 3 + 2] = 0;
      normals[(vIdx + 1) * 3] = 0;
      normals[(vIdx + 1) * 3 + 1] = 1;
      normals[(vIdx + 1) * 3 + 2] = 0;

      uvs[vIdx * 2] = 0;
      uvs[vIdx * 2 + 1] = vCoord;
      uvs[(vIdx + 1) * 2] = 1;
      uvs[(vIdx + 1) * 2 + 1] = vCoord;

      if (i < segCount) {
        const a = vIdx;
        const b = vIdx + 1;
        const c = vIdx + 2;
        const d = vIdx + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return track(geo);
  };

  // Asphalt ribbon (y = 0)
  const asphaltGeo = buildRibbonGeometry(
    TRACK_HALF_WIDTH,
    TRACK_HALF_WIDTH,
    0,
    0,
    totalLength / 18,
  );
  const asphaltMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.asphaltMap,
      roughnessMap: textures.asphaltRoughnessMap,
      roughness: 0.85,
      metalness: 0.06,
    }),
  );
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphaltMesh.receiveShadow = true;
  group.add(asphaltMesh);

  // Gravel/Apron shoulders on both sides (offset -0.04m below asphalt so zero Z-fighting)
  const apronMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.gravelMap,
      roughness: 0.96,
      metalness: 0.0,
    }),
  );
  const leftApronGeo = buildRibbonGeometry(BARRIER_HALF_WIDTH + 0.5, -TRACK_HALF_WIDTH + 0.2, -0.04, -0.03, totalLength / 10);
  const rightApronGeo = buildRibbonGeometry(-TRACK_HALF_WIDTH + 0.2, BARRIER_HALF_WIDTH + 0.5, -0.03, -0.04, totalLength / 10);
  const leftApron = new THREE.Mesh(leftApronGeo, apronMat);
  const rightApron = new THREE.Mesh(rightApronGeo, apronMat);
  leftApron.receiveShadow = true;
  rightApron.receiveShadow = true;
  group.add(leftApron, rightApron);

  // Continuous FIA Red/White Rumble Kerb strips along corners & track edges (raised +0.025m)
  const kerbMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.kerbMap,
      roughness: 0.72,
      metalness: 0.05,
    }),
  );
  const leftKerbGeo = buildRibbonGeometry(TRACK_HALF_WIDTH + 0.95, -TRACK_HALF_WIDTH + 0.12, 0.025, 0.015, totalLength / 4.2);
  const rightKerbGeo = buildRibbonGeometry(-TRACK_HALF_WIDTH + 0.12, TRACK_HALF_WIDTH + 0.95, 0.015, 0.025, totalLength / 4.2);
  const leftKerb = new THREE.Mesh(leftKerbGeo, kerbMat);
  const rightKerb = new THREE.Mesh(rightKerbGeo, kerbMat);
  leftKerb.receiveShadow = true;
  rightKerb.receiveShadow = true;
  group.add(leftKerb, rightKerb);

  // Continuous Armco Guardrail Barriers at ±BARRIER_HALF_WIDTH
  const buildBarrierWall = (sideSign: -1 | 1): THREE.BufferGeometry => {
    const wallHeight = 1.05;
    const positions = new Float32Array((segCount + 1) * 2 * 3);
    const uvs = new Float32Array((segCount + 1) * 2 * 2);
    const indices: number[] = [];

    for (let i = 0; i <= segCount; i++) {
      const s = samples[i % segCount];
      const bx = s.pos.x + s.right.x * (BARRIER_HALF_WIDTH * sideSign);
      const bz = s.pos.z + s.right.z * (BARRIER_HALF_WIDTH * sideSign);
      const by = s.pos.y - 0.05;

      const vIdx = i * 2;
      positions[vIdx * 3] = bx;
      positions[vIdx * 3 + 1] = by;
      positions[vIdx * 3 + 2] = bz;

      positions[(vIdx + 1) * 3] = bx;
      positions[(vIdx + 1) * 3 + 1] = by + wallHeight;
      positions[(vIdx + 1) * 3 + 2] = bz;

      const uCoord = (i / segCount) * (totalLength / 8);
      uvs[vIdx * 2] = uCoord;
      uvs[vIdx * 2 + 1] = 0;
      uvs[(vIdx + 1) * 2] = uCoord;
      uvs[(vIdx + 1) * 2 + 1] = 1;

      if (i < segCount) {
        const a = vIdx;
        const b = vIdx + 1;
        const c = vIdx + 2;
        const d = vIdx + 3;
        if (sideSign > 0) {
          indices.push(a, c, b, b, c, d);
        } else {
          indices.push(a, b, c, b, d, c);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return track(geo);
  };

  const barrierMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.barrierMap,
      roughness: 0.45,
      metalness: 0.6,
      side: THREE.DoubleSide,
    }),
  );
  const leftBarrier = new THREE.Mesh(buildBarrierWall(-1), barrierMat);
  const rightBarrier = new THREE.Mesh(buildBarrierWall(1), barrierMat);
  leftBarrier.castShadow = true;
  leftBarrier.receiveShadow = true;
  rightBarrier.castShadow = true;
  rightBarrier.receiveShadow = true;
  group.add(leftBarrier, rightBarrier);

  // 2. Start/Finish Checkered Line & Overhead Gantry with 5 Red Countdown Lights
  const startSample = samples[0];
  const sfLineGeo = track(new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 1.95, 4.2));
  sfLineGeo.rotateX(-Math.PI / 2);
  const sfLineMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.startFinishMap,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const sfLine = new THREE.Mesh(sfLineGeo, sfLineMat);
  sfLine.position.copy(startSample.pos).add(new THREE.Vector3(0, 0.02, 0));
  sfLine.rotation.y = Math.atan2(startSample.tangent.x, startSample.tangent.z);
  sfLine.receiveShadow = true;
  group.add(sfLine);

  // Starting grid box markings behind start line
  const gridBoxGeo = track(new THREE.PlaneGeometry(2.1, 4.4));
  gridBoxGeo.rotateX(-Math.PI / 2);
  const gridBoxMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  for (let g = 0; g < 6; g++) {
    const tPos = (1 - (g * 7 + 8) / totalLength) % 1;
    const s = samples[Math.floor(tPos * SAMPLE_COUNT) % SAMPLE_COUNT];
    const lat = (g % 2 === 0 ? -1 : 1) * 2.6;
    const box = new THREE.Mesh(gridBoxGeo, gridBoxMat);
    box.position.set(
      s.pos.x + s.right.x * lat,
      s.pos.y + 0.02,
      s.pos.z + s.right.z * lat,
    );
    box.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    group.add(box);
  }

  // Start Gantry Bridge
  const gantryGroup = new THREE.Group();
  gantryGroup.position.copy(startSample.pos);
  gantryGroup.rotation.y = Math.atan2(startSample.tangent.x, startSample.tangent.z);
  group.add(gantryGroup);

  const gantrySteelMat = track(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.78, roughness: 0.32 }),
  );
  const pillarGeo = track(new THREE.BoxGeometry(0.9, 8.2, 1.1));
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, gantrySteelMat);
    pillar.position.set(side * (TRACK_HALF_WIDTH + 2.4), 4.1, 0);
    pillar.castShadow = true;
    gantryGroup.add(pillar);
  }

  const bridgeBeam = new THREE.Mesh(
    track(new THREE.BoxGeometry((TRACK_HALF_WIDTH + 2.8) * 2, 1.85, 1.35)),
    gantrySteelMat,
  );
  bridgeBeam.position.set(0, 7.6, 0);
  bridgeBeam.castShadow = true;
  gantryGroup.add(bridgeBeam);

  const bannerMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.gantryBannerMap,
      roughness: 0.45,
      metalness: 0.1,
    }),
  );
  const bannerGeo = track(new THREE.PlaneGeometry(18.6, 1.7));
  const bannerFront = new THREE.Mesh(bannerGeo, bannerMat);
  bannerFront.position.set(0, 7.6, 0.7);
  const bannerBack = new THREE.Mesh(bannerGeo, bannerMat);
  bannerBack.position.set(0, 7.6, -0.7);
  bannerBack.rotation.y = Math.PI;
  gantryGroup.add(bannerFront, bannerBack);

  // 5 Starting Countdown Red Light Pods on Gantry
  const startLights: THREE.Mesh[] = [];
  const startLightMats: THREE.MeshStandardMaterial[] = [];
  const podGeo = track(new THREE.BoxGeometry(0.75, 0.85, 0.4));
  const bulbGeo = track(new THREE.CylinderGeometry(0.22, 0.22, 0.18, 16));
  bulbGeo.rotateX(Math.PI / 2);

  for (let i = 0; i < 5; i++) {
    const lx = (i - 2) * 1.15;
    const pod = new THREE.Mesh(podGeo, gantrySteelMat);
    pod.position.set(lx, 6.2, -0.35);
    gantryGroup.add(pod);

    const lightMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x2a0808,
        emissive: 0xef4444,
        emissiveIntensity: 0.0,
        roughness: 0.2,
      }),
    );
    const bulb = new THREE.Mesh(bulbGeo, lightMat);
    bulb.position.set(lx, 6.2, -0.55);
    gantryGroup.add(bulb);
    startLights.push(bulb);
    startLightMats.push(lightMat);
  }

  // 3. Trackside Grandstands & Timing Tower along Main Straight
  const standConcreteMat = track(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.82, metalness: 0.15 }),
  );
  const standRoofMat = track(
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45, metalness: 0.35 }),
  );
  const seatRowMat = track(
    new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.65, metalness: 0.1 }),
  );

  for (const zCenter of [-38, 18, 72]) {
    const stand = new THREE.Group();
    stand.position.set(-23.5, 0, zCenter);
    const base = new THREE.Mesh(track(new THREE.BoxGeometry(10, 4.5, 42)), standConcreteMat);
    base.position.y = 2.25;
    base.castShadow = true;
    base.receiveShadow = true;
    stand.add(base);

    for (let tier = 0; tier < 4; tier++) {
      const row = new THREE.Mesh(track(new THREE.BoxGeometry(1.8, 0.85, 40)), seatRowMat);
      row.position.set(3.2 - tier * 1.9, 4.8 + tier * 0.9, 0);
      stand.add(row);
    }

    const roof = new THREE.Mesh(track(new THREE.BoxGeometry(12.5, 0.45, 43)), standRoofMat);
    roof.position.set(0.5, 9.8, 0);
    roof.rotation.z = -0.14;
    roof.castShadow = true;
    stand.add(roof);
    group.add(stand);
  }

  // Pit Race Control Tower on right side of start straight
  const tower = new THREE.Group();
  tower.position.set(22, 0, -10);
  const towerCore = new THREE.Mesh(track(new THREE.BoxGeometry(6.5, 16, 6.5)), standConcreteMat);
  towerCore.position.y = 8;
  towerCore.castShadow = true;
  tower.add(towerCore);
  const towerDeck = new THREE.Mesh(track(new THREE.BoxGeometry(8.8, 3.2, 8.8)), gantrySteelMat);
  towerDeck.position.y = 14.5;
  tower.add(towerDeck);
  const towerGlass = new THREE.Mesh(
    track(new THREE.BoxGeometry(9.0, 1.8, 9.0)),
    track(new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.4, roughness: 0.15, metalness: 0.8 })),
  );
  towerGlass.position.y = 14.5;
  tower.add(towerGlass);
  group.add(tower);

  // 4. Rolling Alpine-Coastal Terrain Mesh (extends seamlessly to horizon fog, zero void)
  const terrainSize = 1400;
  const terrainSegs = 96;
  const terrainGeo = track(new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs));
  terrainGeo.rotateX(-Math.PI / 2);

  // Fast coarse sample array for terrain sculpting
  const tPos = terrainGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const vx = tPos.getX(i);
    const vz = tPos.getZ(i);

    // Find closest track sample
    let minD2 = Infinity;
    let nearestY = 0;
    for (let j = 0; j < SAMPLE_COUNT; j += 4) {
      const sp = samples[j].pos;
      const dx = vx - sp.x;
      const dz = vz - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) {
        minD2 = d2;
        nearestY = sp.y;
      }
    }
    const dist = Math.sqrt(minD2);
    // Keep terrain cleanly below track inside barrier corridor, smoothly rise to alpine hills outside
    let h = nearestY - 0.35;
    if (dist > 17) {
      const blend = Math.min(1, (dist - 17) / 60);
      const ridge =
        Math.sin(vx * 0.014) * Math.cos(vz * 0.013) * 14 +
        Math.sin(vx * 0.032 + vz * 0.025) * 5.5 +
        Math.max(0, (dist - 150) * 0.12);
      h = THREE.MathUtils.lerp(nearestY - 0.35, nearestY * 0.4 + ridge + 2.5, blend);
    }
    tPos.setY(i, h);
  }
  terrainGeo.computeVertexNormals();

  const terrainMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.grassMap,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 5. InstancedMesh Trackside Pine Trees (multi-part trunk + 2-tier canopy, scale & color variation)
  const treeCount = 260;
  const trunkGeo = track(new THREE.CylinderGeometry(0.28, 0.45, 3.2, 7));
  trunkGeo.translate(0, 1.6, 0);
  const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.92 }));

  const canopyGeo = track(new THREE.ConeGeometry(2.6, 7.8, 8));
  canopyGeo.translate(0, 6.2, 0);
  const canopyMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }));

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);
  trunkInst.castShadow = true;
  canopyInst.castShadow = true;
  canopyInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let placed = 0;
  let tSeed = 4242;
  const tRand = () => {
    tSeed = (tSeed * 16807) % 2147483647;
    return (tSeed - 1) / 2147483646;
  };

  let attempts = 0;
  while (placed < treeCount && attempts < 3000) {
    attempts++;
    const tx = (tRand() - 0.5) * 680 + 85;
    const tz = (tRand() - 0.5) * 680 + 15;

    let minD2 = Infinity;
    let nearestY = 0;
    for (let j = 0; j < SAMPLE_COUNT; j += 5) {
      const sp = samples[j].pos;
      const dx = tx - sp.x;
      const dz = tz - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) {
        minD2 = d2;
        nearestY = sp.y;
      }
    }
    const dist = Math.sqrt(minD2);
    // Keep away from track, grandstands, and pit tower
    if (dist < 22) continue;
    if (tx > -45 && tx < 35 && tz > -75 && tz < 110) continue;

    const blend = Math.min(1, (dist - 17) / 60);
    const ridge =
      Math.sin(tx * 0.014) * Math.cos(tz * 0.013) * 14 +
      Math.sin(tx * 0.032 + tz * 0.025) * 5.5 +
      Math.max(0, (dist - 150) * 0.12);
    const ty = THREE.MathUtils.lerp(nearestY - 0.35, nearestY * 0.4 + ridge + 2.5, blend);

    const sc = 0.85 + tRand() * 0.35; // +-15%+ scale variation
    dummy.position.set(tx, ty - 0.2, tz);
    dummy.rotation.set(0, tRand() * Math.PI * 2, 0);
    dummy.scale.set(sc, sc * (0.9 + tRand() * 0.25), sc);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(placed, dummy.matrix);
    canopyInst.setMatrixAt(placed, dummy.matrix);

    const greenHue = 0.27 + tRand() * 0.07;
    const sat = 0.38 + tRand() * 0.18;
    const light = 0.22 + tRand() * 0.14;
    color.setHSL(greenHue, sat, light);
    canopyInst.setColorAt(placed, color);
    placed++;
  }
  trunkInst.count = placed;
  canopyInst.count = placed;
  trunkInst.instanceMatrix.needsUpdate = true;
  canopyInst.instanceMatrix.needsUpdate = true;
  if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  canopyInst.computeBoundingSphere();
  group.add(trunkInst, canopyInst);

  // 6. Instanced Trackside Light Poles every ~45m
  const poleCount = 46;
  const poleGeo = track(new THREE.CylinderGeometry(0.1, 0.14, 7.5, 8));
  poleGeo.translate(0, 3.75, 0);
  const poleMat = track(new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7, roughness: 0.35 }));
  const lampGeo = track(new THREE.BoxGeometry(1.2, 0.18, 0.45));
  const lampMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfef08a,
      emissiveIntensity: 0.9,
    }),
  );
  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, poleCount);
  const lampInst = new THREE.InstancedMesh(lampGeo, lampMat, poleCount);

  for (let i = 0; i < poleCount; i++) {
    const s = samples[Math.floor((i / poleCount) * SAMPLE_COUNT)];
    const side = i % 2 === 0 ? 1 : -1;
    const px = s.pos.x + s.right.x * (BARRIER_HALF_WIDTH + 1.1) * side;
    const pz = s.pos.z + s.right.z * (BARRIER_HALF_WIDTH + 1.1) * side;
    const yaw = Math.atan2(s.right.x * -side, s.right.z * -side);

    dummy.position.set(px, s.pos.y, pz);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(
      px + s.right.x * (-side * 0.7),
      s.pos.y + 7.45,
      pz + s.right.z * (-side * 0.7),
    );
    dummy.updateMatrix();
    lampInst.setMatrixAt(i, dummy.matrix);
  }
  poleInst.instanceMatrix.needsUpdate = true;
  lampInst.instanceMatrix.needsUpdate = true;
  poleInst.computeBoundingSphere();
  lampInst.computeBoundingSphere();
  group.add(poleInst, lampInst);

  // Minimap outline points (every 10 samples)
  const minimapOutline: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < SAMPLE_COUNT; i += 10) {
    minimapOutline.push({ x: samples[i].pos.x, z: samples[i].pos.z });
  }

  // Fast spatial query helper
  const sampleAtT = (t: number): TrackSamplePoint => {
    const wrapped = ((t % 1) + 1) % 1;
    const idx = Math.floor(wrapped * SAMPLE_COUNT) % SAMPLE_COUNT;
    return samples[idx];
  };

  const _tmpVec = new THREE.Vector3();

  const queryTrack = (x: number, z: number, hintT?: number): TrackQueryResult => {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintT !== undefined) {
      const centerIdx = Math.floor((((hintT % 1) + 1) % 1) * SAMPLE_COUNT);
      const windowRadius = 45;
      for (let offset = -windowRadius; offset <= windowRadius; offset++) {
        const idx = (centerIdx + offset + SAMPLE_COUNT) % SAMPLE_COUNT;
        const p = samples[idx].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
      // Fallback to global search if unexpectedly far from hint
      if (bestDistSq > 900) {
        bestDistSq = Infinity;
      }
    }

    if (bestDistSq === Infinity) {
      for (let i = 0; i < SAMPLE_COUNT; i++) {
        const p = samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    const curr = samples[bestIdx];
    const next = samples[(bestIdx + 1) % SAMPLE_COUNT];

    // Project onto segment [curr, next] in XZ for smooth sub-sample height & t
    const segDx = next.pos.x - curr.pos.x;
    const segDz = next.pos.z - curr.pos.z;
    const segLenSq = segDx * segDx + segDz * segDz || 1;
    const proj = THREE.MathUtils.clamp(
      ((x - curr.pos.x) * segDx + (z - curr.pos.z) * segDz) / segLenSq,
      0,
      1,
    );

    const point = _tmpVec.lerpVectors(curr.pos, next.pos, proj).clone();
    const tangent = curr.tangent.clone().lerp(next.tangent, proj).normalize();
    const right = curr.right.clone().lerp(next.right, proj).normalize();
    const signedOffset = (x - point.x) * right.x + (z - point.z) * right.z;
    const t = ((bestIdx + proj) / SAMPLE_COUNT) % 1;

    return {
      t,
      point,
      tangent,
      right,
      signedOffset,
      height: point.y,
      curvature: curr.curvature,
    };
  };

  return {
    group,
    samples,
    trackHalfWidth: TRACK_HALF_WIDTH,
    barrierHalfWidth: BARRIER_HALF_WIDTH,
    totalLength,
    startLights,
    startLightMats,
    minimapOutline,
    queryTrack,
    sampleAtT,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
