import React, { useMemo, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Flag,
  Pause,
  Play,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { LIVERIES } from '../game/materials';
import {
  CameraMode,
  InputState,
  LiveryId,
  RaceConfig,
  TelemetrySnapshot,
} from '../game/types';

interface GameHUDProps {
  telemetry: TelemetrySnapshot;
  config: RaceConfig;
  muted: boolean;
  onUpdateConfig: (partial: Partial<RaceConfig>) => void;
  onStartRace: () => void;
  onTogglePause: () => void;
  onReturnToTitle: () => void;
  onCycleCamera: () => void;
  onSetCameraMode: (mode: CameraMode) => void;
  onToggleMute: () => void;
  onTouchInput: (partial: Partial<InputState>) => void;
}

function formatLapTime(ms: number | null): string {
  if (ms === null || ms <= 0) return '--:--.--';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function ordinal(n: number): string {
  if (n === 1) return '1ST';
  if (n === 2) return '2ND';
  if (n === 3) return '3RD';
  return `${n}TH`;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'CHASE',
  far: 'WIDE',
  hood: 'HOOD',
  bumper: 'BUMPER',
};

export const GameHUD: React.FC<GameHUDProps> = ({
  telemetry,
  config,
  muted,
  onUpdateConfig,
  onStartRace,
  onTogglePause,
  onReturnToTitle,
  onCycleCamera,
  onSetCameraMode,
  onToggleMute,
  onTouchInput,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);

  // Precompute SVG minimap path & bounds
  const minimapData = useMemo(() => {
    const pts = telemetry.minimapPoints;
    if (pts.length === 0) return { path: '', minX: 0, maxX: 1, minZ: 0, maxZ: 1 };
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const pad = 28;
    minX -= pad;
    maxX += pad;
    minZ -= pad;
    maxZ += pad;
    const span = Math.max(maxX - minX, maxZ - minZ) || 1;
    const toSvg = (x: number, z: number) => {
      const sx = ((x - minX) / span) * 116 + 8;
      const sy = ((z - minZ) / span) * 116 + 8;
      return { sx, sy };
    };
    const path =
      pts
        .map((p, idx) => {
          const { sx, sy } = toSvg(p.x, p.z);
          return `${idx === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`;
        })
        .join(' ') + ' Z';
    return { path, minX, minZ, span };
  }, [telemetry.minimapPoints]);

  const toMinimapXY = (x: number, z: number) => {
    const span = minimapData.span || 1;
    return {
      sx: ((x - minimapData.minX) / span) * 116 + 8,
      sy: ((z - minimapData.minZ) / span) * 116 + 8,
    };
  };

  // RPM gauge arc math
  const rpmRatio = Math.min(1, Math.max(0, (telemetry.rpm - 1000) / 7800));
  const arcRadius = 56;
  const arcCirc = 2 * Math.PI * arcRadius;
  const arcSpan = arcCirc * 0.68; // 245 deg sweep
  const activeArc = arcSpan * rpmRatio;

  const liveryList = Object.values(LIVERIES);

  // 1. TITLE SCREEN SHELL
  if (telemetry.phase === 'title') {
    return (
      <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-5 sm:p-7">
        {/* Top Row: Bespoke Inline SVG Crest & Title Lockup + Audio Toggle */}
        <div className="flex items-start justify-between">
          <div className="flex flex-col gap-2">
            <svg
              width="320"
              height="74"
              viewBox="0 0 320 74"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-label="APEX GP"
              className="drop-shadow-[0_4px_16px_rgba(0,0,0,0.45)]"
            >
              {/* Motorsport wing chevron */}
              <path d="M6 14H48L34 36H6L20 14Z" fill="#E11D48" />
              <path d="M40 36H64L52 56H28L40 36Z" fill="#F8FAFC" />
              <text
                x="76"
                y="40"
                fill="#FFFFFF"
                fontFamily="Inter, system-ui, sans-serif"
                fontWeight="900"
                fontSize="36"
                letterSpacing="0.06em"
              >
                APEX GP
              </text>
              <text
                x="78"
                y="60"
                fill="#CBD5E1"
                fontFamily="Inter, system-ui, sans-serif"
                fontWeight="700"
                fontSize="12"
                letterSpacing="0.28em"
              >
                ALPINE GRAND PRIX CIRCUIT
              </text>
            </svg>
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-[#0b0e14]/85 text-slate-100 transition-colors hover:bg-[#161b26]"
            title={muted ? 'Unmute Audio' : 'Mute Audio'}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>

        {/* Unified Collapsible Bottom Dock */}
        <div className="pointer-events-auto mx-auto flex w-full max-w-[920px] flex-col items-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="mb-1.5 flex items-center gap-1.5 rounded-t-lg border border-b-0 border-white/15 bg-[#0b0e14]/90 px-3.5 py-1 text-[11px] font-semibold tracking-wider text-slate-300 uppercase hover:text-white"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" /> Show Race Setup
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" /> Hide Controls
              </>
            )}
          </button>

          {!dockCollapsed && (
            <div className="w-full rounded-xl border border-white/15 bg-[#0b0e14]/92 px-4 py-3.5 shadow-2xl sm:px-5">
              <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
                {/* Livery Swatches */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[10px] font-bold tracking-[0.2em] text-slate-400 uppercase">
                    Chassis Livery — {LIVERIES[config.liveryId].name}
                  </span>
                  <div className="flex items-center gap-2">
                    {liveryList.map((liv) => {
                      const active = liv.id === config.liveryId;
                      return (
                        <button
                          key={liv.id}
                          type="button"
                          onClick={() => onUpdateConfig({ liveryId: liv.id as LiveryId })}
                          className={`group relative flex h-8 w-8 items-center justify-center rounded-md border transition-transform ${
                            active
                              ? 'scale-105 border-white ring-2 ring-rose-500/70'
                              : 'border-white/20 hover:border-white/60'
                          }`}
                          style={{ backgroundColor: liv.cssSwatch }}
                          title={liv.name}
                        >
                          <span
                            className="h-2 w-2 rounded-xs"
                            style={{ backgroundColor: liv.accentCss }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Laps & Difficulty */}
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[10px] font-bold tracking-[0.2em] text-slate-400 uppercase">
                      Distance
                    </span>
                    <div className="flex overflow-hidden rounded-md border border-white/15 bg-[#121722]">
                      {[2, 3, 5].map((laps) => (
                        <button
                          key={laps}
                          type="button"
                          onClick={() => onUpdateConfig({ totalLaps: laps })}
                          className={`px-3 py-1.5 text-xs font-bold tabular-nums transition-colors ${
                            config.totalLaps === laps
                              ? 'bg-slate-100 text-slate-950'
                              : 'text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {laps} LAPS
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-[10px] font-bold tracking-[0.2em] text-slate-400 uppercase">
                      Grid Pace
                    </span>
                    <div className="flex overflow-hidden rounded-md border border-white/15 bg-[#121722]">
                      {(['club', 'pro', 'apex'] as const).map((tier) => (
                        <button
                          key={tier}
                          type="button"
                          onClick={() => onUpdateConfig({ aiDifficulty: tier })}
                          className={`px-3 py-1.5 text-xs font-bold uppercase transition-colors ${
                            config.aiDifficulty === tier
                              ? 'bg-slate-100 text-slate-950'
                              : 'text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          {tier}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Primary Start CTA */}
                <button
                  type="button"
                  onClick={onStartRace}
                  className="flex items-center justify-center gap-2.5 rounded-lg bg-rose-600 px-6 py-3 text-sm font-black tracking-wider text-white uppercase shadow-lg transition-colors hover:bg-rose-500 active:bg-rose-700"
                >
                  <Flag className="h-4 w-4" />
                  Start Grand Prix
                </button>
              </div>

              {/* Single flat control-hint line */}
              <div className="mt-3 border-t border-white/10 pt-2.5 text-center text-[11px] font-medium tracking-wide text-slate-400">
                WASD / Arrows Drive · Space Drift · Shift Nitro · C Camera · R Restart · Esc Pause
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 2. RACING / COUNTDOWN / PAUSED / FINISHED HUD
  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-6">
      {/* Top Perimeter Clusters */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Position, Lap, Timing */}
        <div className="flex items-stretch gap-2.5">
          <div className="flex flex-col justify-center rounded-lg border border-white/15 bg-[#0b0e14]/88 px-4 py-2">
            <span className="text-[10px] font-bold tracking-[0.2em] text-slate-400 uppercase">
              POS
            </span>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-black tracking-tight text-white tabular-nums sm:text-3xl">
                {ordinal(telemetry.position)}
              </span>
              <span className="text-xs font-bold text-slate-400 tabular-nums">
                /{telemetry.totalCars}
              </span>
            </div>
          </div>

          <div className="flex flex-col justify-center rounded-lg border border-white/15 bg-[#0b0e14]/88 px-4 py-2">
            <span className="text-[10px] font-bold tracking-[0.2em] text-slate-400 uppercase">
              LAP
            </span>
            <span className="text-2xl font-black tracking-tight text-white tabular-nums sm:text-3xl">
              {telemetry.lap}
              <span className="text-base font-bold text-slate-400">/{telemetry.totalLaps}</span>
            </span>
          </div>

          <div className="hidden flex-col justify-center rounded-lg border border-white/15 bg-[#0b0e14]/88 px-4 py-2 sm:flex">
            <div className="flex items-center justify-between gap-4">
              <span className="text-[10px] font-bold tracking-[0.18em] text-slate-400 uppercase">
                LAP TIME
              </span>
              <span className="text-sm font-bold text-white tabular-nums">
                {formatLapTime(telemetry.currentLapMs)}
              </span>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-4">
              <span className="text-[10px] font-bold tracking-[0.18em] text-emerald-400 uppercase">
                BEST LAP
              </span>
              <span className="text-xs font-semibold text-emerald-300 tabular-nums">
                {formatLapTime(telemetry.bestLapMs)}
              </span>
            </div>
          </div>
        </div>

        {/* Top-Right: Minimap & Action Controls */}
        <div className="flex items-start gap-2.5">
          <div className="hidden rounded-lg border border-white/15 bg-[#0b0e14]/85 p-2 sm:block">
            <svg width="132" height="132" viewBox="0 0 132 132">
              <path
                d={minimapData.path}
                fill="none"
                stroke="#334155"
                strokeWidth="7"
                strokeLinejoin="round"
              />
              <path
                d={minimapData.path}
                fill="none"
                stroke="#94a3b8"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
              {telemetry.minimapBlips.map((b, idx) => {
                const { sx, sy } = toMinimapXY(b.x, b.z);
                return (
                  <circle
                    key={idx}
                    cx={sx}
                    cy={sy}
                    r={b.isPlayer ? 4.8 : 3.2}
                    fill={b.isPlayer ? '#f43f5e' : b.color}
                    stroke="#ffffff"
                    strokeWidth={b.isPlayer ? 1.6 : 0.8}
                  />
                );
              })}
            </svg>
          </div>

          <div className="pointer-events-auto flex flex-col gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onCycleCamera}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0b0e14]/88 px-3 text-[11px] font-bold tracking-wider text-slate-200 uppercase hover:bg-[#161b26]"
                title="Cycle Camera (C)"
              >
                <Camera className="h-3.5 w-3.5 text-sky-400" />
                {CAMERA_LABELS[telemetry.cameraMode]}
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-[#0b0e14]/88 text-slate-200 hover:bg-[#161b26]"
                title={muted ? 'Unmute' : 'Mute'}
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={onTogglePause}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-[#0b0e14]/88 text-slate-200 hover:bg-[#161b26]"
                title="Pause (Esc)"
              >
                <Pause className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Center Status Alerts (Countdown / Wrong Way / Drift) */}
      <div className="flex flex-col items-center justify-center">
        {telemetry.phase === 'countdown' && (
          <div className="rounded-xl border border-rose-500/40 bg-[#0b0e14]/90 px-8 py-4 text-center shadow-2xl">
            <div className="text-[11px] font-bold tracking-[0.28em] text-rose-400 uppercase">
              Formation Grid Ready
            </div>
            <div className="mt-1 text-6xl font-black tracking-tight text-white tabular-nums">
              {telemetry.countdownValue > 0 ? telemetry.countdownValue : 'GO!'}
            </div>
          </div>
        )}

        {telemetry.wrongWay && (
          <div className="rounded-lg border border-amber-400/50 bg-amber-950/90 px-5 py-2 text-sm font-black tracking-[0.2em] text-amber-200 uppercase">
            Wrong Way — Turn Around
          </div>
        )}

        {telemetry.isDrifting && telemetry.phase === 'racing' && !telemetry.wrongWay && (
          <div className="mt-2 rounded-md border border-sky-400/40 bg-[#0b0e14]/85 px-3 py-1 text-[11px] font-extrabold tracking-[0.2em] text-sky-300 uppercase">
            Drift Charging Nitro
          </div>
        )}
      </div>

      {/* Bottom Row: Touch Controls (mobile/coarse) + Tachometer Cluster */}
      <div className="flex items-end justify-between gap-4">
        {/* Touch / On-screen Drive Pads for mobile or pointer users */}
        <div className="pointer-events-auto flex items-end gap-2 sm:hidden">
          <button
            type="button"
            onPointerDown={() => onTouchInput({ left: true })}
            onPointerUp={() => onTouchInput({ left: false })}
            onPointerLeave={() => onTouchInput({ left: false })}
            className="flex h-14 w-14 items-center justify-center rounded-xl border border-white/20 bg-[#0b0e14]/85 text-lg font-black text-white active:bg-white/20"
          >
            ◀
          </button>
          <button
            type="button"
            onPointerDown={() => onTouchInput({ right: true })}
            onPointerUp={() => onTouchInput({ right: false })}
            onPointerLeave={() => onTouchInput({ right: false })}
            className="flex h-14 w-14 items-center justify-center rounded-xl border border-white/20 bg-[#0b0e14]/85 text-lg font-black text-white active:bg-white/20"
          >
            ▶
          </button>
        </div>

        {/* Desktop unobtrusive Surface / Assist readout on bottom-left */}
        <div className="hidden items-center gap-2 sm:flex">
          <div className="rounded-lg border border-white/15 bg-[#0b0e14]/85 px-3 py-1.5 text-[11px] font-bold tracking-wider text-slate-300 uppercase">
            SURFACE:{' '}
            <span
              className={
                telemetry.surface === 'gravel'
                  ? 'text-amber-400'
                  : telemetry.surface === 'kerb'
                    ? 'text-rose-400'
                    : 'text-emerald-400'
              }
            >
              {telemetry.surface}
            </span>
          </div>
        </div>

        <div className="flex items-end gap-3">
          {/* Mobile Pedals */}
          <div className="pointer-events-auto flex items-end gap-2 sm:hidden">
            <button
              type="button"
              onPointerDown={() => onTouchInput({ brake: true })}
              onPointerUp={() => onTouchInput({ brake: false })}
              onPointerLeave={() => onTouchInput({ brake: false })}
              className="flex h-14 w-14 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-950/85 text-xs font-black text-rose-200 uppercase"
            >
              BRK
            </button>
            <button
              type="button"
              onPointerDown={() => onTouchInput({ nitro: true, throttle: true })}
              onPointerUp={() => onTouchInput({ nitro: false, throttle: false })}
              onPointerLeave={() => onTouchInput({ nitro: false, throttle: false })}
              className="flex h-14 w-12 items-center justify-center rounded-xl border border-sky-400/40 bg-sky-950/85 text-xs font-black text-sky-200 uppercase"
            >
              NOS
            </button>
            <button
              type="button"
              onPointerDown={() => onTouchInput({ throttle: true })}
              onPointerUp={() => onTouchInput({ throttle: false })}
              onPointerLeave={() => onTouchInput({ throttle: false })}
              className="flex h-14 w-14 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-950/85 text-xs font-black text-emerald-200 uppercase"
            >
              GAS
            </button>
          </div>

          {/* Bottom-Right Precision Motorsport Tachometer & Nitro Cluster */}
          <div className="flex items-center gap-3 rounded-xl border border-white/15 bg-[#0b0e14]/88 px-4 py-2.5 shadow-xl">
            {/* Nitro Vertical/Compact Gauge */}
            <div className="flex flex-col items-center gap-1">
              <Zap
                className={`h-3.5 w-3.5 ${
                  telemetry.isBoosting ? 'text-sky-300' : 'text-sky-500'
                }`}
              />
              <div className="relative h-20 w-2.5 overflow-hidden rounded-sm bg-slate-800">
                <div
                  className="absolute right-0 bottom-0 left-0 bg-sky-400 transition-[height] duration-75"
                  style={{ height: `${telemetry.nitro}%` }}
                />
              </div>
              <span className="text-[9px] font-bold tracking-wider text-slate-400 uppercase tabular-nums">
                NOS
              </span>
            </div>

            {/* SVG Circular RPM Dial + Speed + Gear */}
            <div className="relative flex h-[118px] w-[118px] items-center justify-center">
              <svg width="118" height="118" viewBox="0 0 132 132" className="-rotate-[212deg]">
                <circle
                  cx="66"
                  cy="66"
                  r={arcRadius}
                  fill="none"
                  stroke="#1e293b"
                  strokeWidth="9"
                  strokeDasharray={`${arcSpan} ${arcCirc}`}
                  strokeLinecap="round"
                />
                <circle
                  cx="66"
                  cy="66"
                  r={arcRadius}
                  fill="none"
                  stroke={telemetry.rpm > 7400 ? '#f43f5e' : telemetry.isBoosting ? '#38bdf8' : '#f8fafc'}
                  strokeWidth="9"
                  strokeDasharray={`${activeArc} ${arcCirc}`}
                  strokeLinecap="round"
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center pt-1">
                <span className="text-3xl leading-none font-black tracking-tight text-white tabular-nums">
                  {telemetry.speedKmh}
                </span>
                <span className="mt-0.5 text-[9px] font-bold tracking-[0.2em] text-slate-400 uppercase">
                  KM/H
                </span>
                <div className="mt-1.5 flex items-center gap-1 rounded bg-slate-800/90 px-2 py-0.5 text-[11px] font-black text-amber-300 tabular-nums">
                  G{telemetry.gear}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* PAUSE MODAL */}
      {telemetry.phase === 'paused' && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#06080c]/75 p-4">
          <div className="w-full max-w-md rounded-xl border border-white/15 bg-[#0b0e14] p-6 shadow-2xl">
            <h2 className="text-xl font-black tracking-wider text-white uppercase">
              Session Paused
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Lap {telemetry.lap} of {telemetry.totalLaps} · Current Position{' '}
              {ordinal(telemetry.position)}
            </p>

            {/* Camera quick selector inside pause menu */}
            <div className="mt-5">
              <span className="text-[10px] font-bold tracking-[0.2em] text-slate-400 uppercase">
                Camera View
              </span>
              <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                {(['chase', 'far', 'hood', 'bumper'] as CameraMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onSetCameraMode(mode)}
                    className={`rounded-md border py-1.5 text-[11px] font-bold uppercase ${
                      telemetry.cameraMode === mode
                        ? 'border-white bg-white text-slate-950'
                        : 'border-white/15 bg-[#121722] text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {CAMERA_LABELS[mode]}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onTogglePause}
                className="flex items-center justify-center gap-2 rounded-lg bg-rose-600 py-2.5 text-sm font-black tracking-wider text-white uppercase hover:bg-rose-500"
              >
                <Play className="h-4 w-4" /> Resume Race
              </button>
              <button
                type="button"
                onClick={onStartRace}
                className="flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#141a26] py-2.5 text-sm font-bold tracking-wider text-slate-200 uppercase hover:bg-[#1e2636]"
              >
                <RotateCcw className="h-4 w-4" /> Restart Session
              </button>
              <button
                type="button"
                onClick={onReturnToTitle}
                className="rounded-lg border border-white/10 py-2 text-xs font-bold tracking-wider text-slate-400 uppercase hover:bg-white/5 hover:text-white"
              >
                Return to Grid / Garage
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FINISH / PODIUM STANDINGS MODAL */}
      {telemetry.phase === 'finished' && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#06080c]/78 p-4">
          <div className="w-full max-w-lg rounded-xl border border-white/15 bg-[#0b0e14] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold tracking-[0.2em] text-amber-400 uppercase">
                  <Trophy className="h-4 w-4" /> Checkered Flag
                </div>
                <h2 className="mt-1 text-2xl font-black tracking-tight text-white uppercase">
                  Finished {ordinal(telemetry.position)} Place
                </h2>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  Best Lap
                </div>
                <div className="text-base font-black text-emerald-400 tabular-nums">
                  {formatLapTime(telemetry.bestLapMs)}
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-1.5">
              {telemetry.standings.map((row) => (
                <div
                  key={row.id}
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                    row.isPlayer
                      ? 'border-rose-500/60 bg-rose-950/35 text-white'
                      : 'border-white/10 bg-[#121722] text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 font-black tabular-nums">P{row.position}</span>
                    <span
                      className="h-3 w-3 rounded-xs border border-white/25"
                      style={{ backgroundColor: row.liveryColor }}
                    />
                    <span className="font-bold tracking-wide">{row.name}</span>
                  </div>
                  <div className="flex items-center gap-4 tabular-nums">
                    <span className="text-slate-400">
                      {row.bestLapTime ? formatLapTime(row.bestLapTime) : '--:--.--'}
                    </span>
                    <span className="w-16 text-right font-bold">
                      {row.position === 1
                        ? 'LEADER'
                        : `+${row.gapSeconds.toFixed(1)}s`}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={onStartRace}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-rose-600 py-2.5 text-sm font-black tracking-wider text-white uppercase hover:bg-rose-500"
              >
                <RotateCcw className="h-4 w-4" /> Race Again
              </button>
              <button
                type="button"
                onClick={onReturnToTitle}
                className="flex-1 rounded-lg border border-white/15 bg-[#141a26] py-2.5 text-sm font-bold tracking-wider text-slate-200 uppercase hover:bg-[#1e2636]"
              >
                Garage / Setup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
