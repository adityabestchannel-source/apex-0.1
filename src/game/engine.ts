import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  CameraMode,
  CarPhysicsState,
  GamePhase,
  InputState,
  LiveryId,
  RaceConfig,
  StandingsEntry,
  TelemetrySnapshot,
} from './types';
import { createProceduralTextures, ProceduralTexturePack } from './textures';
import { LIVERIES, createSharedCarMaterials, SharedCarMaterials } from './materials';
import { buildDetailedSupercar } from './carBuilder';
import { buildGrandPrixCircuit, TrackBuildResult } from './trackBuilder';
import { ParticlePoolSystem } from './particles';
import { updateCarPhysics } from './physics';
import { RacingAudioEngine } from './audio';

// Module-scope pre-allocated math helpers (zero GC in render loop)
const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _shakeVec = new THREE.Vector3();

const AI_NAMES = ['L. VANCE', 'M. ROSSI', 'K. TAKAHASHI', 'E. BERGMANN', 'S. MORENO'];
const AI_LIVERIES: LiveryId[] = ['cobalt', 'rosso', 'papaya', 'british', 'stealth'];

export class RacingGameEngine {
  private readonly container: HTMLElement;
  private readonly onTelemetry: (snap: TelemetrySnapshot) => void;

  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly showroomSoftbox: THREE.RectAreaLight | null = null;
  private readonly textures: ProceduralTexturePack;
  private readonly sharedCarMats: SharedCarMaterials;
  private readonly track: TrackBuildResult;
  private readonly particles: ParticlePoolSystem;
  public readonly audio: RacingAudioEngine;

  private cars: CarPhysicsState[] = [];
  private playerCar!: CarPhysicsState;

  private phase: GamePhase = 'title';
  private config: RaceConfig = {
    liveryId: 'rosso',
    totalLaps: 3,
    aiDifficulty: 'pro',
  };
  private cameraMode: CameraMode = 'chase';

  private input: InputState = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
    nitro: false,
  };

  private frameId = 0;
  private disposed = false;
  private lastTimestamp = 0;
  private titleOrbitAngle = 0.55;
  private countdownTimer = 0;
  private lastBeepStep = 99;
  private raceElapsedMs = 0;
  private hitstopTimer = 0;
  private cameraShake = 0;
  private uiEmitAccumulator = 0;

  private readonly camPos = new THREE.Vector3(0, 6, -12);
  private readonly camLook = new THREE.Vector3(0, 1.2, 10);

  constructor(
    container: HTMLElement,
    onTelemetry: (snap: TelemetrySnapshot) => void,
  ) {
    this.container = container;
    this.onTelemetry = onTelemetry;

    // 1. Software WebGL Detection
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // 2. Modern Renderer Setup
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // 3. Scene, Sky Gradient Background & Horizon Fog
    this.scene = new THREE.Scene();
    const skyColor = 0xc5daf0;
    this.scene.background = new THREE.Color(skyColor);
    this.scene.fog = new THREE.FogExp2(skyColor, 0.0022);

    this.camera = new THREE.PerspectiveCamera(
      60,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.25,
      1100,
    );

    // 4. Mandatory Studio Environment Reflections (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // 5. Warm/Cool 3-Point Lighting Rig (<= 3 shadow casters) + Showroom RectAreaLight
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x3b4d2b, 0.85);
    this.scene.add(hemiLight);

    const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
    sun.position.set(55, 72, 42);
    sun.castShadow = !this.isSoftwareGl;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 220;
    const d = 58;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sunLight = sun;

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.7);
    rimLight.position.set(-45, 28, -50);
    this.scene.add(rimLight);

    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softbox = new THREE.RectAreaLight(0xffffff, 4.5, 9, 4);
      softbox.position.set(0, 6.5, -18);
      softbox.lookAt(0, 0.6, -24);
      this.scene.add(softbox);
      this.showroomSoftbox = softbox;
    }

    // 6. Textures, Shared Materials, Circuit, Particles & Audio
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.sharedCarMats = createSharedCarMaterials(this.textures, this.isSoftwareGl);
    this.track = buildGrandPrixCircuit(this.textures);
    this.scene.add(this.track.group);

    this.particles = new ParticlePoolSystem(this.scene);
    this.audio = new RacingAudioEngine();

    // 7. Spawn Grid of 6 Supercars (Player in Pole/Showcase on Title, P4 on Grid)
    this.spawnCars();
    this.placeCarsOnGrid(true);

    // Pre-warm shaders on hardware GPUs
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);

    this.emitTelemetry();
    this.lastTimestamp = performance.now();
    this.startLoop();
  }

  private spawnCars(): void {
    for (const c of this.cars) {
      this.scene.remove(c.rig.root);
      c.rig.dispose();
    }
    this.cars = [];

    const playerLivery = LIVERIES[this.config.liveryId];
    const playerRig = buildDetailedSupercar(playerLivery, this.sharedCarMats);
    this.scene.add(playerRig.root);

    this.playerCar = this.createCarState('player', 'YOU (APEX-01)', true, playerLivery, playerRig, 1.0);
    this.cars.push(this.playerCar);

    // 5 AI Rivals with distinct liveries & balanced speed curves
    const diffMult =
      this.config.aiDifficulty === 'apex'
        ? 1.03
        : this.config.aiDifficulty === 'pro'
          ? 0.96
          : 0.87;

    const rivalPool = AI_LIVERIES.filter((id) => id !== this.config.liveryId);
    if (rivalPool.length < 5) rivalPool.push('gulf');

    for (let i = 0; i < 5; i++) {
      const liv = LIVERIES[rivalPool[i % rivalPool.length]];
      const rig = buildDetailedSupercar(liv, this.sharedCarMats);
      this.scene.add(rig.root);
      const pace = diffMult * (0.985 - i * 0.022);
      const ai = this.createCarState(`ai-${i}`, AI_NAMES[i], false, liv, rig, pace);
      this.cars.push(ai);
    }
  }

  private createCarState(
    id: string,
    name: string,
    isPlayer: boolean,
    livery: typeof LIVERIES[LiveryId],
    rig: ReturnType<typeof buildDetailedSupercar>,
    aiSpeedFactor: number,
  ): CarPhysicsState {
    return {
      id,
      name,
      isPlayer,
      livery,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      heading: 0,
      angularVelocity: 0,
      speed: 0,
      forwardSpeed: 0,
      lateralSpeed: 0,
      steerAngle: 0,
      wheelSpin: 0,
      pitch: 0,
      roll: 0,
      gear: 1,
      rpm: 1400,
      nitro: 100,
      isBoosting: false,
      isDrifting: false,
      driftSlip: 0,
      surface: 'asphalt',
      trackT: 0,
      lateralOffset: 0,
      lap: 1,
      maxProgress: 0,
      lapStartTime: 0,
      lastLapTime: null,
      bestLapTime: null,
      finished: false,
      finishTime: null,
      aiTargetOffset: 0,
      aiSpeedFactor,
      aiSkillNoise: Math.random(),
      aiOvertakeTimer: Math.random() * 0.5,
      rig,
    };
  }

  private placeCarsOnGrid(isTitleShowcase: boolean): void {
    // Grid slots behind Start/Finish line (t = 1 - dist/totalLength)
    // In Title showcase, place player car prominently right behind the start gantry at P1 (-8m)
    const slots = isTitleShowcase
      ? [
          { distBehind: 10, lat: 0.0 },   // Player Hero Centerpiece
          { distBehind: 22, lat: -3.2 },
          { distBehind: 26, lat: 3.2 },
          { distBehind: 35, lat: -3.2 },
          { distBehind: 40, lat: 3.2 },
          { distBehind: 49, lat: -3.2 },
        ]
      : [
          { distBehind: 30, lat: 2.6 },   // Player starts P4 for exciting overtakes!
          { distBehind: 9, lat: -2.6 },   // P1
          { distBehind: 16, lat: 2.6 },   // P2
          { distBehind: 23, lat: -2.6 },  // P3
          { distBehind: 37, lat: -2.6 },  // P5
          { distBehind: 44, lat: 2.6 },   // P6
        ];

    this.cars.forEach((car, idx) => {
      const slot = slots[idx];
      const t = (1 - slot.distBehind / this.track.totalLength) % 1;
      const sample = this.track.sampleAtT(t);
      car.position.set(
        sample.pos.x + sample.right.x * slot.lat,
        sample.pos.y,
        sample.pos.z + sample.right.z * slot.lat,
      );
      car.velocity.set(0, 0, 0);
      car.heading = Math.atan2(sample.tangent.x, sample.tangent.z);
      car.angularVelocity = 0;
      car.speed = 0;
      car.forwardSpeed = 0;
      car.lateralSpeed = 0;
      car.steerAngle = 0;
      car.pitch = 0;
      car.roll = 0;
      car.gear = 1;
      car.rpm = 1400;
      car.nitro = 100;
      car.isBoosting = false;
      car.isDrifting = false;
      car.driftSlip = 0;
      car.surface = 'asphalt';
      car.trackT = t;
      car.lateralOffset = slot.lat;
      car.lap = 1;
      car.maxProgress = t - 1; // negative until crossing start line for Lap 1
      car.lapStartTime = 0;
      car.lastLapTime = null;
      car.bestLapTime = null;
      car.finished = false;
      car.finishTime = null;

      car.rig.root.position.copy(car.position);
      car.rig.root.rotation.set(0, car.heading, 0);
      car.rig.bodyGroup.rotation.set(0, 0, 0);
      car.rig.frontLeftHub.rotation.y = 0;
      car.rig.frontRightHub.rotation.y = 0;
      for (const f of car.rig.exhaustFlames) f.visible = false;
    });

    if (this.showroomSoftbox) {
      this.showroomSoftbox.visible = isTitleShowcase;
      this.showroomSoftbox.position.set(
        this.playerCar.position.x + 2,
        this.playerCar.position.y + 6,
        this.playerCar.position.z + 4,
      );
      this.showroomSoftbox.lookAt(this.playerCar.position);
    }

    // Snap camera immediately for grid view
    const fwdX = Math.sin(this.playerCar.heading);
    const fwdZ = Math.cos(this.playerCar.heading);
    this.camPos.set(
      this.playerCar.position.x - fwdX * 7.8,
      this.playerCar.position.y + 3.0,
      this.playerCar.position.z - fwdZ * 7.8,
    );
    this.camLook.set(
      this.playerCar.position.x + fwdX * 6,
      this.playerCar.position.y + 1.1,
      this.playerCar.position.z + fwdZ * 6,
    );
  }

  public setConfig(partial: Partial<RaceConfig>): void {
    const prevLivery = this.config.liveryId;
    const prevDiff = this.config.aiDifficulty;
    this.config = { ...this.config, ...partial };
    if (
      this.phase === 'title' &&
      (partial.liveryId !== prevLivery || partial.aiDifficulty !== prevDiff)
    ) {
      this.spawnCars();
      this.placeCarsOnGrid(true);
      this.emitTelemetry();
    }
  }

  public getConfig(): RaceConfig {
    return this.config;
  }

  public startRace(): void {
    this.audio.init();
    this.spawnCars();
    this.placeCarsOnGrid(false);
    this.phase = 'countdown';
    this.countdownTimer = 3.6;
    this.lastBeepStep = 99;
    this.raceElapsedMs = 0;
    this.cameraShake = 0;
    this.hitstopTimer = 0;
    for (const mat of this.track.startLightMats) {
      mat.emissiveIntensity = 0;
    }
    this.emitTelemetry();
  }

  public togglePause(): void {
    if (this.phase === 'racing') {
      this.phase = 'paused';
      this.audio.updateDriving(1400, false, false, 0, 0, 'asphalt', false);
      this.emitTelemetry();
    } else if (this.phase === 'paused') {
      this.phase = 'racing';
      this.emitTelemetry();
    }
  }

  public returnToTitle(): void {
    this.phase = 'title';
    this.audio.updateDriving(1400, false, false, 0, 0, 'asphalt', false);
    this.spawnCars();
    this.placeCarsOnGrid(true);
    this.emitTelemetry();
  }

  public cycleCameraMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'far', 'hood', 'bumper'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.cameraMode = next;
    this.emitTelemetry();
    return next;
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.emitTelemetry();
  }

  public setTouchInput(partial: Partial<InputState>): void {
    this.audio.init();
    this.input = { ...this.input, ...partial };
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleBlur = (): void => {
    this.input.throttle = false;
    this.input.brake = false;
    this.input.left = false;
    this.input.right = false;
    this.input.handbrake = false;
    this.input.nitro = false;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (code === 'ArrowUp' || code === 'KeyW') this.input.throttle = true;
    if (code === 'ArrowDown' || code === 'KeyS') this.input.brake = true;
    if (code === 'ArrowLeft' || code === 'KeyA') this.input.left = true;
    if (code === 'ArrowRight' || code === 'KeyD') this.input.right = true;
    if (code === 'Space') {
      if (this.phase === 'title') {
        e.preventDefault();
        this.startRace();
        return;
      }
      this.input.handbrake = true;
    }
    if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyN') {
      this.input.nitro = true;
    }
    if (!e.repeat) {
      if (code === 'KeyC' && (this.phase === 'racing' || this.phase === 'countdown')) {
        this.cycleCameraMode();
      } else if (code === 'Escape' || code === 'KeyP') {
        if (this.phase === 'racing' || this.phase === 'paused') {
          this.togglePause();
        }
      } else if (code === 'Enter' && this.phase === 'title') {
        this.startRace();
      } else if (code === 'KeyR' && (this.phase === 'racing' || this.phase === 'finished')) {
        this.startRace();
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    if (code === 'ArrowUp' || code === 'KeyW') this.input.throttle = false;
    if (code === 'ArrowDown' || code === 'KeyS') this.input.brake = false;
    if (code === 'ArrowLeft' || code === 'KeyA') this.input.left = false;
    if (code === 'ArrowRight' || code === 'KeyD') this.input.right = false;
    if (code === 'Space') this.input.handbrake = false;
    if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyN') {
      this.input.nitro = false;
    }
  };

  private startLoop(): void {
    const tick = (now: number) => {
      if (this.disposed) return;
      const rawDt = (now - this.lastTimestamp) / 1000;
      this.lastTimestamp = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      this.step(dt);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(() => tick(performance.now()));
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.afterDraw(() => tick(performance.now()));
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private step(dt: number): void {
    // Update Shadow Light to follow player car tightly for crisp contact shadows
    this.sunLight.position.set(
      this.playerCar.position.x + 55,
      this.playerCar.position.y + 72,
      this.playerCar.position.z + 42,
    );
    this.sunLight.target.position.copy(this.playerCar.position);
    this.sunLight.target.updateMatrixWorld();

    if (this.phase === 'title') {
      this.titleOrbitAngle += dt * 0.24;
      const radius = 6.2;
      const px = this.playerCar.position.x;
      const py = this.playerCar.position.y;
      const pz = this.playerCar.position.z;

      _camTargetPos.set(
        px + Math.sin(this.titleOrbitAngle) * radius,
        py + 1.85 + Math.sin(this.titleOrbitAngle * 0.7) * 0.35,
        pz + Math.cos(this.titleOrbitAngle) * radius,
      );
      _camTargetLook.set(px, py + 0.72, pz + 0.25);

      this.camPos.lerp(_camTargetPos, 1 - Math.exp(-5 * dt));
      this.camLook.lerp(_camTargetLook, 1 - Math.exp(-6 * dt));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 46, 5, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.phase === 'paused') {
      return;
    }

    // Countdown sequence (3..2..1..GO)
    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      const ceilStep = Math.ceil(this.countdownTimer);
      // Light up 5 gantry pods progressively
      const litPods = THREE.MathUtils.clamp(Math.ceil((3.6 - this.countdownTimer) / 0.65), 0, 5);
      for (let i = 0; i < 5; i++) {
        this.track.startLightMats[i].emissiveIntensity = i < litPods ? 4.5 : 0;
      }

      if (ceilStep !== this.lastBeepStep && ceilStep >= 1 && ceilStep <= 3) {
        this.lastBeepStep = ceilStep;
        this.audio.playCountdownBeep(false);
        this.emitTelemetry();
      }

      if (this.countdownTimer <= 0) {
        this.phase = 'racing';
        for (const mat of this.track.startLightMats) {
          mat.emissiveIntensity = 0; // Lights out & away we go!
        }
        this.audio.playCountdownBeep(true);
        this.emitTelemetry();
      }
    }

    // Hitstop pause on heavy collisions (30-60ms visceral crunch)
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.particles.update(dt * 0.25);
      this.updateCamera(dt);
      return;
    }

    if (this.phase === 'racing' || this.phase === 'finished') {
      this.raceElapsedMs += dt * 1000;
    }

    const canDrive = this.phase === 'racing' || this.phase === 'finished';
    const prevPlayerLap = this.playerCar.lap;

    const events = updateCarPhysics(
      this.cars,
      this.input,
      this.track,
      this.particles,
      dt,
      this.raceElapsedMs,
      canDrive,
    );

    if (events.impactIntensity > 0) {
      this.cameraShake = Math.min(0.65, this.cameraShake + events.impactIntensity * 0.45);
      this.audio.playCollision(events.impactIntensity);
      if (events.heavyImpactHitstop) {
        this.hitstopTimer = 0.045;
      }
    }

    // Check Lap completion & Race Finish
    for (const car of this.cars) {
      if (!car.finished && car.lap > this.config.totalLaps) {
        car.finished = true;
        car.finishTime = this.raceElapsedMs;
        if (car.isPlayer && this.phase === 'racing') {
          this.phase = 'finished';
          this.audio.playLapChime(true);
          this.emitTelemetry();
        }
      }
    }

    if (this.playerCar.lap > prevPlayerLap && !this.playerCar.finished) {
      this.audio.playLapChime(false);
    }

    this.particles.update(dt);
    this.updateCamera(dt);

    // Update Web Audio engine sound
    this.audio.updateDriving(
      this.playerCar.rpm,
      this.input.throttle,
      this.playerCar.isBoosting,
      this.playerCar.driftSlip,
      this.playerCar.speed,
      this.playerCar.surface,
      this.phase === 'racing' || this.phase === 'countdown',
    );

    // Emit React HUD telemetry at ~25 Hz so React never chokes the 60fps loop
    this.uiEmitAccumulator += dt;
    if (this.uiEmitAccumulator >= 0.04) {
      this.uiEmitAccumulator = 0;
      this.emitTelemetry();
    }
  }

  private updateCamera(dt: number): void {
    const p = this.playerCar;
    const fwdX = Math.sin(p.heading);
    const fwdZ = Math.cos(p.heading);

    let targetFov = 60 + Math.min(18, (p.speed / 80) * 16) + (p.isBoosting ? 8 : 0);

    if (this.cameraMode === 'chase') {
      const distBack = 6.9 + Math.min(1.4, p.speed * 0.018);
      _camTargetPos.set(
        p.position.x - fwdX * distBack,
        p.position.y + 2.55,
        p.position.z - fwdZ * distBack,
      );
      _camTargetLook.set(
        p.position.x + fwdX * 8.5,
        p.position.y + 1.05,
        p.position.z + fwdZ * 8.5,
      );
    } else if (this.cameraMode === 'far') {
      const distBack = 10.2 + Math.min(2.0, p.speed * 0.02);
      _camTargetPos.set(
        p.position.x - fwdX * distBack,
        p.position.y + 3.9,
        p.position.z - fwdZ * distBack,
      );
      _camTargetLook.set(
        p.position.x + fwdX * 10.0,
        p.position.y + 1.1,
        p.position.z + fwdZ * 10.0,
      );
    } else if (this.cameraMode === 'hood') {
      _camTargetPos.set(
        p.position.x + fwdX * 0.55,
        p.position.y + 1.24,
        p.position.z + fwdZ * 0.55,
      );
      _camTargetLook.set(
        p.position.x + fwdX * 22,
        p.position.y + 1.0,
        p.position.z + fwdZ * 22,
      );
      targetFov += 4;
    } else {
      // bumper
      _camTargetPos.set(
        p.position.x + fwdX * 2.25,
        p.position.y + 0.62,
        p.position.z + fwdZ * 2.25,
      );
      _camTargetLook.set(
        p.position.x + fwdX * 25,
        p.position.y + 0.6,
        p.position.z + fwdZ * 25,
      );
      targetFov += 8;
    }

    const posLambda = this.cameraMode === 'hood' || this.cameraMode === 'bumper' ? 35 : 10.5;
    const lookLambda = this.cameraMode === 'hood' || this.cameraMode === 'bumper' ? 40 : 14;

    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _camTargetPos.x, posLambda, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _camTargetPos.y, posLambda, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _camTargetPos.z, posLambda, dt);

    this.camLook.x = THREE.MathUtils.damp(this.camLook.x, _camTargetLook.x, lookLambda, dt);
    this.camLook.y = THREE.MathUtils.damp(this.camLook.y, _camTargetLook.y, lookLambda, dt);
    this.camLook.z = THREE.MathUtils.damp(this.camLook.z, _camTargetLook.z, lookLambda, dt);

    // Decaying camera shake + high-speed vibration
    const speedRumble = p.speed > 55 ? ((p.speed - 55) / 35) * 0.025 : 0;
    const shakeMag = this.cameraShake + speedRumble;
    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.2);

    _shakeVec.set(
      (Math.random() - 0.5) * shakeMag,
      (Math.random() - 0.5) * shakeMag * 0.7,
      (Math.random() - 0.5) * shakeMag,
    );

    this.camera.position.copy(this.camPos).add(_shakeVec);
    this.camera.lookAt(this.camLook);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
    this.camera.updateProjectionMatrix();
  }

  private computeStandings(): StandingsEntry[] {
    const sorted = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) {
        return (a.finishTime ?? 0) - (b.finishTime ?? 0);
      }
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return b.maxProgress - a.maxProgress;
    });

    const leaderProgress = sorted[0]?.maxProgress ?? 0;
    return sorted.map((c, idx) => {
      const progGap = Math.max(0, leaderProgress - c.maxProgress);
      const distGap = progGap * this.track.totalLength;
      const gapSeconds = distGap / 52;
      return {
        id: c.id,
        name: c.name,
        position: idx + 1,
        isPlayer: c.isPlayer,
        liveryColor: c.livery.cssSwatch,
        bestLapTime: c.bestLapTime,
        finishTime: c.finishTime,
        gapSeconds,
      };
    });
  }

  private emitTelemetry(): void {
    const standings = this.computeStandings();
    const playerStanding = standings.find((s) => s.isPlayer);

    // Check wrong-way indicator
    const tQuery = this.track.sampleAtT(this.playerCar.trackT);
    const fwdX = Math.sin(this.playerCar.heading);
    const fwdZ = Math.cos(this.playerCar.heading);
    const align = fwdX * tQuery.tangent.x + fwdZ * tQuery.tangent.z;
    const wrongWay = this.phase === 'racing' && this.playerCar.speed > 6 && align < -0.35;

    this.onTelemetry({
      phase: this.phase,
      countdownValue: Math.max(0, Math.ceil(this.countdownTimer)),
      speedKmh: Math.round(this.playerCar.speed * 3.6),
      rpm: Math.round(this.playerCar.rpm),
      gear: this.playerCar.gear,
      nitro: Math.round(this.playerCar.nitro),
      isBoosting: this.playerCar.isBoosting,
      isDrifting: this.playerCar.isDrifting,
      surface: this.playerCar.surface,
      position: playerStanding?.position ?? 1,
      totalCars: this.cars.length,
      lap: Math.min(this.playerCar.lap, this.config.totalLaps),
      totalLaps: this.config.totalLaps,
      currentLapMs:
        this.phase === 'racing'
          ? Math.max(0, this.raceElapsedMs - this.playerCar.lapStartTime)
          : 0,
      bestLapMs: this.playerCar.bestLapTime,
      lastLapMs: this.playerCar.lastLapTime,
      raceTimeMs: this.raceElapsedMs,
      cameraMode: this.cameraMode,
      wrongWay,
      minimapPoints: this.track.minimapOutline,
      minimapBlips: this.cars.map((c) => ({
        x: c.position.x,
        z: c.position.z,
        heading: c.heading,
        isPlayer: c.isPlayer,
        color: c.livery.cssSwatch,
      })),
      standings,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);

    this.audio.dispose();
    this.particles.dispose();
    this.track.dispose();
    for (const c of this.cars) {
      c.rig.dispose();
    }
    this.sharedCarMats.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
