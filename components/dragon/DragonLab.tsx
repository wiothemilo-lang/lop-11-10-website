"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ACT_ASCEND_DURATION,
  ACT_MANIFEST_END,
  CelestialFlightController,
  CINEMATIC_ACT_LIST,
  type CinematicAct,
} from "./celestialFlight";
import { evaluateChoreography } from "./celestialPoses";
import {
  CelestialDragonStage,
  type CelestialDebugOptions,
  type CelestialDragonStageHandle,
  type CelestialStageDiagnostics,
  type CelestialStageLayout,
} from "./CelestialDragonStage";
import { DragonProgress, type DragonProgressHandle } from "./DragonProgress";

const TOTAL_LAB_TIMELINE_SEC = 4.1;
const LAB_ASCEND_TRIGGER_SEC = 2.95;

/**
 * Section 14 — Cinematic Director's Visual Development Laboratory (`?dragonLab=1`).
 * Never mounted in production builds (`process.env.NODE_ENV === "production"`).
 *
 * Uses the EXACT SAME production `CelestialFlightController`, `CelestialVfxEngine`,
 * and `CelestialDragonStage` as the live loading experience so director preview matches
 * production frame-for-frame.
 */
export function DragonLab({ onExit }: { onExit: () => void }) {
  const stageRef = useRef<CelestialDragonStageHandle>(null);
  const progressRef = useRef<DragonProgressHandle>(null);
  const railTrackRef = useRef<HTMLDivElement | null>(null);
  const flightRef = useRef<CelestialFlightController | null>(null);

  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<0.25 | 0.5 | 1>(1);
  const [timeSec, setTimeSec] = useState(0);
  const [simProgress, setSimProgress] = useState(50);
  const [autoProgress, setAutoProgress] = useState(true);
  const [simReady, setSimReady] = useState(true);
  const [viewportMode, setViewportMode] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [canvasActive, setCanvasActive] = useState(false);

  const [debugOpts, setDebugOpts] = useState<Required<CelestialDebugOptions>>({
    showSkeleton: false,
    showMesh: false,
    showTrajectory: false,
    showVelocity: false,
    showRailAnchor: false,
    showDepthLayers: false,
    enableVfx: true,
  });

  const [diag, setDiag] = useState<
    CelestialStageDiagnostics & { act: CinematicAct; speedPx: number }
  >({
    frameMs: 0,
    visibleTriangles: 0,
    farTriangles: 0,
    nearTriangles: 0,
    totalTriangles: 0,
    activeParticles: 0,
    usingFallbackPoster: false,
    act: "starlight",
    speedPx: 0,
  });

  const timeRef = useRef(0);
  const speedRef = useRef(speed);
  const autoProgressRef = useRef(autoProgress);
  const simProgressRef = useRef(simProgress);
  const simReadyRef = useRef(simReady);
  const debugRef = useRef(debugOpts);

  useEffect(() => {
    speedRef.current = speed;
    autoProgressRef.current = autoProgress;
    simProgressRef.current = simProgress;
    simReadyRef.current = simReady;
    debugRef.current = debugOpts;
  }, [speed, autoProgress, simProgress, simReady, debugOpts]);

  const ensureController = useCallback(() => {
    const layout = stageRef.current?.getLayout() ?? {
      viewport: {
        width: viewportMode === "mobile" ? 390 : viewportMode === "tablet" ? 768 : 1080,
        height: viewportMode === "mobile" ? 560 : 520,
        isMobile: viewportMode === "mobile",
      },
      rail: undefined,
    };
    if (!flightRef.current) {
      flightRef.current = new CelestialFlightController(layout.viewport, layout.rail);
    } else {
      flightRef.current.setLayout(layout.viewport, layout.rail);
    }
    return flightRef.current;
  }, [viewportMode]);

  const handleLayoutChange = useCallback((layout: CelestialStageLayout) => {
    if (flightRef.current) {
      flightRef.current.setLayout(layout.viewport, layout.rail);
    }
  }, []);

  const replayFromBeginning = useCallback(() => {
    const ctrl = ensureController();
    ctrl.reset();
    stageRef.current?.resetVfx();
    timeRef.current = 0;
    setTimeSec(0);
    setAutoProgress(true);
    setPlaying(true);
  }, [ensureController]);

  const jumpToAct = useCallback(
    (actId: CinematicAct, sampleSec: number) => {
      setPlaying(false);
      if (actId === "hover") {
        setSimReady(false);
        setAutoProgress(false);
        setSimProgress(86);
      } else {
        setSimReady(true);
      }
      timeRef.current = sampleSec;
      setTimeSec(sampleSec);
    },
    [],
  );

  // Deterministic scrub rendering whenever paused or controls change
  useEffect(() => {
    if (playing) return;
    const ctrl = ensureController();
    stageRef.current?.resetVfx();
    const effectiveProgress = autoProgress
      ? timeSec < ACT_MANIFEST_END
        ? (timeSec / ACT_MANIFEST_END) * 0.25
        : Math.min(simReady ? 1 : 0.86, 0.25 + ((timeSec - ACT_MANIFEST_END) / 1.85) * 0.75)
      : simProgress / 100;

    const flight = ctrl.scrubTo({
      targetTimeSec: timeSec,
      progress: effectiveProgress,
      isAppReady: simReady,
      triggerAscensionAtSec: simReady ? LAB_ASCEND_TRIGGER_SEC : undefined,
    });
    const { pose } = evaluateChoreography({
      timeSec,
      mode: flight.act === "ascend" || flight.act === "dissolve" ? "ascension" : "intro",
      ascensionT: flight.ascendT,
      flightDrift: flight.progress,
    });

    const d = stageRef.current?.renderFrame({
      flight,
      basePose: pose,
      dt: 0.016,
      debug: debugOpts,
      warmVfx: true,
    });
    progressRef.current?.setVisualProgress(
      flight.progress,
      flight.act === "hover"
        ? "Đang đồng bộ dữ liệu lớp…"
        : flight.act === "ascend" || flight.act === "dissolve"
          ? "Sẵn sàng mở trang…"
          : "Đang mở những trang ký ức…",
    );
    if (d) {
      setDiag({ ...d, act: flight.act, speedPx: flight.speed });
    }
  }, [playing, timeSec, autoProgress, simProgress, simReady, debugOpts, viewportMode, ensureController]);

  // Real-time continuous playback using the production controller
  useEffect(() => {
    if (!playing) return;
    const ctrl = ensureController();
    let rafId = 0;
    let lastTs = 0;
    let hudAccum = 0;

    const tick = (now: number) => {
      rafId = 0;
      const rawDt = lastTs === 0 ? 0.016 : Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const dt = rawDt * speedRef.current;

      timeRef.current += dt;
      const ready = simReadyRef.current;

      if (ready && timeRef.current >= LAB_ASCEND_TRIGGER_SEC && !ctrl.getIsAscending()) {
        ctrl.beginAscension();
      }

      // Loop seamlessly back to Act I after full 5-act completion
      if (
        (ready && timeRef.current >= LAB_ASCEND_TRIGGER_SEC + ACT_ASCEND_DURATION + 0.25) ||
        (!ready && timeRef.current >= TOTAL_LAB_TIMELINE_SEC)
      ) {
        if (ready) {
          ctrl.reset();
          stageRef.current?.resetVfx();
          timeRef.current = 0;
        }
      }

      const t = timeRef.current;
      const progress = autoProgressRef.current
        ? t < ACT_MANIFEST_END
          ? (t / ACT_MANIFEST_END) * 0.25
          : Math.min(ready ? 1 : 0.86, 0.25 + ((t - ACT_MANIFEST_END) / 1.8) * 0.75)
        : simProgressRef.current / 100;

      const flight = ctrl.step({ dt, progress, isAppReady: ready });
      const { pose } = evaluateChoreography({
        timeSec: t,
        mode: flight.act === "ascend" || flight.act === "dissolve" ? "ascension" : "intro",
        ascensionT: flight.ascendT,
        flightDrift: flight.progress,
      });

      const d = stageRef.current?.renderFrame({
        flight,
        basePose: pose,
        dt,
        debug: debugRef.current,
      });

      progressRef.current?.setVisualProgress(
        flight.progress,
        flight.act === "hover"
          ? "Đang đồng bộ dữ liệu lớp…"
          : flight.act === "ascend" || flight.act === "dissolve"
            ? "Sẵn sàng mở trang…"
            : "Đang mở những trang ký ức…",
      );

      hudAccum += rawDt;
      if (hudAccum >= 0.1 && d) {
        hudAccum = 0;
        setTimeSec(Math.min(TOTAL_LAB_TIMELINE_SEC, t));
        setDiag({ ...d, act: flight.act, speedPx: flight.speed });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [playing, viewportMode, ensureController]);

  const toggleDebug = (key: keyof CelestialDebugOptions) => {
    setDebugOpts(prev => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="dragon-lab-overlay" role="dialog" aria-label="Celestial Descent Director Lab">
      <div className="dragon-lab-topbar">
        <div>
          <strong>CELESTIAL DESCENT — Director&apos;s Preview Lab (Dev Only)</strong>
          <span className="dragon-lab-sub">
            Production Flight Controller · Full-Screen Depth-Sorted 2.5D Rig · Object-Pooled VFX
          </span>
        </div>
        <div className="dragon-lab-metrics">
          <span>
            Act: <strong>{diag.act}</strong>
          </span>
          <span>
            Draw: <strong>{diag.frameMs.toFixed(2)} ms</strong>
          </span>
          <span>
            Tris (Far/Near):{" "}
            <strong>
              {diag.farTriangles}/{diag.nearTriangles} ({diag.visibleTriangles}/{diag.totalTriangles})
            </strong>
          </span>
          <span>
            Sparks: <strong>{diag.activeParticles}</strong>
          </span>
          <span>
            Speed: <strong>{Math.round(diag.speedPx)} px/s</strong>
          </span>
          <button type="button" className="dragon-lab-btn" onClick={onExit}>
            Exit Lab
          </button>
        </div>
      </div>

      {/* Live Shared-Coordinate Director Viewport */}
      <div className={`dragon-lab-viewport is-${viewportMode}`}>
        <CelestialDragonStage
          ref={stageRef}
          isMobile={viewportMode === "mobile"}
          railElementRef={railTrackRef}
          onLayoutChange={handleLayoutChange}
          onCanvasActiveChange={setCanvasActive}
        />

        <div className="dragon-lab-chrome">
          <div className="dragon-lab-brand-preview">
            <span className="dragon-lab-brand-title">Lớp 11/10</span>
            <span className="dragon-lab-brand-sub">THPT Huỳnh Ngọc Huệ · Niên khóa 2025–2028</span>
          </div>

          <div className="dragon-lab-rail-wrap">
            <DragonProgress
              ref={progressRef}
              initialProgress={simProgress / 100}
              isIndeterminate={!simReady}
              statusLabel={simReady ? "Đang mở những trang ký ức…" : "Đang đồng bộ dữ liệu lớp…"}
              railTrackRef={railTrackRef}
              canvasHandlesRail={canvasActive}
            />
          </div>
        </div>
      </div>

      {/* Director Controls */}
      <div className="dragon-lab-controls">
        <div className="dragon-lab-row">
          <button
            type="button"
            className={`dragon-lab-btn ${playing ? "is-active" : ""}`}
            onClick={() => setPlaying(p => !p)}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <button type="button" className="dragon-lab-btn" onClick={replayFromBeginning}>
            Replay Act I → V
          </button>

          {([0.25, 0.5, 1] as const).map(s => (
            <button
              key={s}
              type="button"
              className={`dragon-lab-btn ${speed === s ? "is-active" : ""}`}
              onClick={() => setSpeed(s)}
            >
              {s}×
            </button>
          ))}

          <button
            type="button"
            className={`dragon-lab-btn ${simReady ? "is-active" : ""}`}
            onClick={() => setSimReady(r => !r)}
          >
            {simReady ? "Readiness: Ready" : "Readiness: Stalled (Hover)"}
          </button>

          {(["desktop", "tablet", "mobile"] as const).map(vp => (
            <button
              key={vp}
              type="button"
              className={`dragon-lab-btn ${viewportMode === vp ? "is-active" : ""}`}
              onClick={() => setViewportMode(vp)}
            >
              {vp === "desktop" ? "Desktop" : vp === "tablet" ? "Tablet (768px)" : "Mobile (390px)"}
            </button>
          ))}
        </div>

        <div className="dragon-lab-row">
          <button
            type="button"
            className={`dragon-lab-btn ${debugOpts.showTrajectory ? "is-active" : ""}`}
            onClick={() => toggleDebug("showTrajectory")}
          >
            Trajectory
          </button>
          <button
            type="button"
            className={`dragon-lab-btn ${debugOpts.showVelocity ? "is-active" : ""}`}
            onClick={() => toggleDebug("showVelocity")}
          >
            Velocity &amp; Tangent
          </button>
          <button
            type="button"
            className={`dragon-lab-btn ${debugOpts.showSkeleton ? "is-active" : ""}`}
            onClick={() => toggleDebug("showSkeleton")}
          >
            Skeleton (11 Bones)
          </button>
          <button
            type="button"
            className={`dragon-lab-btn ${debugOpts.showMesh ? "is-active" : ""}`}
            onClick={() => toggleDebug("showMesh")}
          >
            Mesh Wireframe
          </button>
          <button
            type="button"
            className={`dragon-lab-btn ${debugOpts.showRailAnchor ? "is-active" : ""}`}
            onClick={() => toggleDebug("showRailAnchor")}
          >
            Rail Anchor
          </button>
          <button
            type="button"
            className={`dragon-lab-btn ${debugOpts.showDepthLayers ? "is-active" : ""}`}
            onClick={() => toggleDebug("showDepthLayers")}
          >
            Depth Layers (Far/Near)
          </button>
          <button
            type="button"
            className={`dragon-lab-btn ${debugOpts.enableVfx ? "is-active" : ""}`}
            onClick={() => toggleDebug("enableVfx")}
          >
            VFX: {debugOpts.enableVfx ? "On" : "Off"}
          </button>
        </div>

        <div className="dragon-lab-row dragon-lab-sliders">
          <label>
            <span>Timeline: {timeSec.toFixed(2)}s / {TOTAL_LAB_TIMELINE_SEC.toFixed(2)}s</span>
            <input
              type="range"
              min={0.02}
              max={TOTAL_LAB_TIMELINE_SEC}
              step={0.02}
              value={Math.min(TOTAL_LAB_TIMELINE_SEC, timeSec)}
              onChange={e => {
                setPlaying(false);
                const nextT = Number(e.target.value);
                timeRef.current = nextT;
                setTimeSec(nextT);
              }}
            />
          </label>
          <label>
            <span>
              Progress Sim ({autoProgress ? "Auto" : "Manual"}): {simProgress}%
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={simProgress}
              onChange={e => {
                setAutoProgress(false);
                setSimProgress(Number(e.target.value));
              }}
            />
          </label>
        </div>

        <div className="dragon-lab-row dragon-lab-poses">
          {CINEMATIC_ACT_LIST.map(a => (
            <button
              key={a.id}
              type="button"
              className={`dragon-lab-btn ${diag.act === a.id ? "is-active" : ""}`}
              onClick={() => jumpToAct(a.id, a.sampleTimeSec)}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
