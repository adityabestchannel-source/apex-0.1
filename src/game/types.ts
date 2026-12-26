import * as THREE from 'three';

export type GamePhase = 'title' | 'countdown' | 'racing' | 'paused' | 'finished';

export type CameraMode = 'chase' | 'far' | 'hood' | 'bumper';

export type LiveryId = 'rosso' | 'gulf' | 'british' | 'stealth' | 'papaya' | 'cobalt';

export interface LiverySpec {
  id: LiveryId;
  name: string;
  code: string;
  primaryHex: number;
  secondaryHex: number;
  caliperHex: number;
  cssSwatch: string;
  accentCss: string;
}

export interface RaceConfig {
  liveryId: LiveryId;
  totalLaps: number;
  aiDifficulty: 'club' | 'pro' | 'apex';
}

export interface InputState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  nitro: boolean;
}

export interface CarModelRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontLeftHub: THREE.Group;
  frontRightHub: THREE.Group;
  wheelMeshes: THREE.Group[];
  brakeLightMat: THREE.MeshStandardMaterial;
  exhaustFlames: THREE.Mesh[];
  paintMaterials: THREE.MeshPhysicalMaterial[];
  caliperMaterials: THREE.MeshStandardMaterial[];
  dispose: () => void;
}

export interface CarPhysicsState {
  id: string;
  name: string;
  isPlayer: boolean;
  livery: LiverySpec;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  heading: number;
  angularVelocity: number;
  speed: number; // m/s
  forwardSpeed: number; // m/s signed
  lateralSpeed: number; // m/s
  steerAngle: number; // radians
  wheelSpin: number; // radians
  pitch: number; // chassis pitch
  roll: number; // chassis roll
  gear: number; // 1-6
  rpm: number; // 1200 - 8800
  nitro: number; // 0 - 100
  isBoosting: boolean;
  isDrifting: boolean;
  driftSlip: number; // 0..1
  surface: 'asphalt' | 'kerb' | 'gravel';
  trackT: number; // normalized [0, 1)
  lateralOffset: number; // meters from centerline
  lap: number; // 1-based current lap
  maxProgress: number; // total progress = (lap - 1) + trackT
  lapStartTime: number;
  lastLapTime: number | null;
  bestLapTime: number | null;
  finished: boolean;
  finishTime: number | null;
  // AI properties
  aiTargetOffset: number;
  aiSpeedFactor: number;
  aiSkillNoise: number;
  aiOvertakeTimer: number;
  // Visual rig reference
  rig: CarModelRig;
}

export interface MinimapBlip {
  x: number;
  z: number;
  heading: number;
  isPlayer: boolean;
  color: string;
}

export interface StandingsEntry {
  id: string;
  name: string;
  position: number;
  isPlayer: boolean;
  liveryColor: string;
  bestLapTime: number | null;
  finishTime: number | null;
  gapSeconds: number;
}

export interface TelemetrySnapshot {
  phase: GamePhase;
  countdownValue: number; // 3, 2, 1, 0 (GO)
  speedKmh: number;
  rpm: number;
  gear: number;
  nitro: number;
  isBoosting: boolean;
  isDrifting: boolean;
  surface: 'asphalt' | 'kerb' | 'gravel';
  position: number;
  totalCars: number;
  lap: number;
  totalLaps: number;
  currentLapMs: number;
  bestLapMs: number | null;
  lastLapMs: number | null;
  raceTimeMs: number;
  cameraMode: CameraMode;
  wrongWay: boolean;
  minimapPoints: Array<{ x: number; z: number }>;
  minimapBlips: MinimapBlip[];
  standings: StandingsEntry[];
}
