import { useCallback, useEffect, useRef, useState } from 'react';
import { RacingGameEngine } from './game/engine';
import { CameraMode, InputState, RaceConfig, TelemetrySnapshot } from './game/types';
import { GameHUD } from './components/GameHUD';

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  phase: 'title',
  countdownValue: 3,
  speedKmh: 0,
  rpm: 1400,
  gear: 1,
  nitro: 100,
  isBoosting: false,
  isDrifting: false,
  surface: 'asphalt',
  position: 1,
  totalCars: 6,
  lap: 1,
  totalLaps: 3,
  currentLapMs: 0,
  bestLapMs: null,
  lastLapMs: null,
  raceTimeMs: 0,
  cameraMode: 'chase',
  wrongWay: false,
  minimapPoints: [],
  minimapBlips: [],
  standings: [],
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingGameEngine | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);
  const [config, setConfig] = useState<RaceConfig>({
    liveryId: 'rosso',
    totalLaps: 3,
    aiDifficulty: 'pro',
  });
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new RacingGameEngine(container, (snap) => {
      setTelemetry(snap);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleUpdateConfig = useCallback((partial: Partial<RaceConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...partial };
      engineRef.current?.setConfig(partial);
      return next;
    });
  }, []);

  const handleStartRace = useCallback(() => {
    engineRef.current?.startRace();
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleReturnToTitle = useCallback(() => {
    engineRef.current?.returnToTitle();
  }, []);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCameraMode();
  }, []);

  const handleSetCameraMode = useCallback((mode: CameraMode) => {
    engineRef.current?.setCameraMode(mode);
  }, []);

  const handleToggleMute = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const isNowMuted = engine.audio.toggleMute();
    setMuted(isNowMuted);
  }, []);

  const handleTouchInput = useCallback((partial: Partial<InputState>) => {
    engineRef.current?.setTouchInput(partial);
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0b0e14]">
      {/* Isolated WebGL Mount Container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Sibling Low-Occlusion Game HUD */}
      <GameHUD
        telemetry={telemetry}
        config={config}
        muted={muted}
        onUpdateConfig={handleUpdateConfig}
        onStartRace={handleStartRace}
        onTogglePause={handleTogglePause}
        onReturnToTitle={handleReturnToTitle}
        onCycleCamera={handleCycleCamera}
        onSetCameraMode={handleSetCameraMode}
        onToggleMute={handleToggleMute}
        onTouchInput={handleTouchInput}
      />
    </main>
  );
}
