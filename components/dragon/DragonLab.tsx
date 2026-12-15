"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CELESTIAL_POSE_LIST,
  evaluateChoreography,
  type CelestialPoseName,
} from "./celestialPoses";
import {
  CelestialDragonStage,
  type CelestialDragonStageHandle,
  type CelestialStageDiagnostics,
} from "./CelestialDragonStage";
import { DragonProgress, type DragonProgressHandle } from "./DragonProgress";

type LabMode = "sequence" | "ascension" | CelestialPoseName;

/**
 * Phase 10 — Development-Only Visual Development Laboratory (`?dragonLab=1`).
 * Never mounted in production builds (`process.env.NODE_ENV === "production"`).
 *
 * Provides:
 * - Large isolated character preview (Desktop / Mobile framing toggle)
 * - Play / Pause, timeline scrubbing, slow-motion (0.25x, 0.5x, 1.0x)
 * - Animation state & all 8 authored key-pose selectors
 * - Progress simulation slider (0%–100%)
 * - Optional 11-bone Skeleton & Weighted-Mesh wireframe overlays
 * - Live frame-time & triangle-culling diagnostics HUD
 */
export function DragonLab({ onExit }: { onExit: () => void }) {
  const stageRef = useRef<CelestialDragonStageHandle>(null);
  const progressRef = useRef<DragonProgressHandle>(null);

  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<0.25 | 0.5 | 1>(1);
  const [mode, setMode] = useState<LabMode>("sequence");
  const [timeSec, setTimeSec] = useState(0.6);
  const [simProgress, setSimProgress] = useState(50);
  const [viewportMode, setViewportMode] = useState<"desktop" | "mobile">("desktop");
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [showMesh, setShowMesh] = useState(false);

  const [diag, setDiag] = useState<CelestialStageDiagnostics & { activePose: string }>({
    frameMs: 0,
    visibleTriangles: 0,
    totalTriangles: 0,
    usingFallbackPoster: false,
    activePose: "forwardGlide",
  });

  const timeRef = useRef(timeSec);
  const speedRef = useRef(speed);
  const modeRef = useRef(mode);
  const progressValRef = useRef(simProgress);
  const skeletonRef = useRef(showSkeleton);
  const meshRef = useRef(showMesh);

  useEffect(() => {
    speedRef.current = speed;
    modeRef.current = mode;
    progressValRef.current = simProgress;
    skeletonRef.current = showSkeleton;
    meshRef.current = showMesh;
    progressRef.current?.setVisualProgress(
      simProgress / 100,
      simProgress >= 100 ? "Sẵn sàng mở trang…" : "Đang mở những trang ký ức…",
    );
  }, [speed, mode, simProgress, showSkeleton, showMesh]);

  const initialPose = useMemo(
    () =>
      evaluateChoreography({
        timeSec: 0.6,
        mode: "intro",
        ascensionT: 0,
        flightDrift: 0.5,
      }).pose,
    [],
  );

  // Render whenever scrubbing/toggles change while paused
  useEffect(() => {
    if (playing) return;
    timeRef.current = timeSec;
    const isAscension = mode === "ascension";
    const isForcedPose = mode !== "sequence" && mode !== "ascension";
    const result = evaluateChoreography({
      timeSec,
      mode: isAscension ? "ascension" : isForcedPose ? "pose" : "intro",
      ascensionT: isAscension ? (timeSec % 1.4) / 1.4 : 0,
      forcedPose: isForcedPose ? mode : undefined,
      flightDrift: simProgress / 100,
    });
    const d = stageRef.current?.renderPose(result.pose, {
      showSkeleton,
      showMesh,
    });
    if (d) {
      setDiag({ ...d, activePose: result.activePoseName });
    }
  }, [playing, timeSec, mode, simProgress, showSkeleton, showMesh, viewportMode]);

  // Continuous playback loop when playing
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = 0;
    let hudAccum = 0;

    const tick = (now: number) => {
      rafId = 0;
      const dt = lastTs === 0 ? 0.016 : Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      timeRef.current = (timeRef.current + dt * speedRef.current) % 6.0;

      const curMode = modeRef.current;
      const isAscension = curMode === "ascension";
      const isForcedPose = curMode !== "sequence" && curMode !== "ascension";
      const result = evaluateChoreography({
        timeSec: timeRef.current,
        mode: isAscension ? "ascension" : isForcedPose ? "pose" : "intro",
        ascensionT: isAscension ? (timeRef.current % 1.4) / 1.4 : 0,
        forcedPose: isForcedPose ? curMode : undefined,
        flightDrift: progressValRef.current / 100,
      });

      const d = stageRef.current?.renderPose(result.pose, {
        showSkeleton: skeletonRef.current,
        showMesh: meshRef.current,
      });

      hudAccum += dt;
      if (hudAccum >= 0.12 && d) {
        hudAccum = 0;
        setTimeSec(timeRef.current);
        setDiag({ ...d, activePose: result.activePoseName });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [playing, viewportMode]);

  return (
    <div className="dragon-lab-overlay" role="dialog" aria-label="Celestial Dragon Development Lab">
      <div className="dragon-lab-topbar">
        <div>
          <strong>Celestial Dragon — Visual Development Lab (Dev Only)</strong>
          <span className="dragon-lab-sub">
            2.5D Weighted-Mesh 11-Bone Skeletal Rig · Fixed Anatomical Length
          </span>
        </div>
        <div className="dragon-lab-metrics">
          <span>
            Pose: <strong>{diag.activePose}</strong>
          </span>
          <span>
            Draw: <strong>{diag.frameMs.toFixed(2)} ms</strong>
          </span>
          <span>
            Tris:{" "}
            <strong>
              {diag.visibleTriangles}/{diag.totalTriangles}
            </strong>
          </span>
          <button type="button" className="dragon-lab-btn" onClick={onExit}>
            Exit Lab
          </button>
        </div>
      </div>

      <div className={`dragon-lab-viewport is-${viewportMode}`}>
        <CelestialDragonStage
          ref={stageRef}
          isMobile={viewportMode === "mobile"}
          initialPose={initialPose}
        />
        <div className="dragon-lab-rail-wrap">
          <DragonProgress
            ref={progressRef}
            initialProgress={simProgress / 100}
            isIndeterminate={false}
            statusLabel="Đang mở những trang ký ức…"
          />
        </div>
      </div>

      <div className="dragon-lab-controls">
        <div className="dragon-lab-row">
          <button
            type="button"
            className={`dragon-lab-btn ${playing ? "is-active" : ""}`}
            onClick={() => setPlaying(p => !p)}
          >
            {playing ? "Pause" : "Play"}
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
            className={`dragon-lab-btn ${viewportMode === "desktop" ? "is-active" : ""}`}
            onClick={() => setViewportMode("desktop")}
          >
            Desktop
          </button>
          <button
            type="button"
            className={`dragon-lab-btn ${viewportMode === "mobile" ? "is-active" : ""}`}
            onClick={() => setViewportMode("mobile")}
          >
            Mobile (390px)
          </button>

          <button
            type="button"
            className={`dragon-lab-btn ${showSkeleton ? "is-active" : ""}`}
            onClick={() => setShowSkeleton(v => !v)}
          >
            Skeleton (11 Bones)
          </button>
          <button
            type="button"
            className={`dragon-lab-btn ${showMesh ? "is-active" : ""}`}
            onClick={() => setShowMesh(v => !v)}
          >
            Mesh Wireframe
          </button>
        </div>

        <div className="dragon-lab-row dragon-lab-sliders">
          <label>
            <span>Timeline: {timeSec.toFixed(2)}s</span>
            <input
              type="range"
              min={0}
              max={6}
              step={0.02}
              value={timeSec}
              onChange={e => {
                setPlaying(false);
                setTimeSec(Number(e.target.value));
              }}
            />
          </label>
          <label>
            <span>Progress Sim: {simProgress}%</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={simProgress}
              onChange={e => setSimProgress(Number(e.target.value))}
            />
          </label>
        </div>

        <div className="dragon-lab-row dragon-lab-poses">
          <button
            type="button"
            className={`dragon-lab-btn ${mode === "sequence" ? "is-active" : ""}`}
            onClick={() => setMode("sequence")}
          >
            Full Intro Sequence
          </button>
          <button
            type="button"
            className={`dragon-lab-btn ${mode === "ascension" ? "is-active" : ""}`}
            onClick={() => setMode("ascension")}
          >
            Ascension Exit
          </button>
          {CELESTIAL_POSE_LIST.map(p => (
            <button
              key={p.id}
              type="button"
              className={`dragon-lab-btn ${mode === p.id ? "is-active" : ""}`}
              onClick={() => setMode(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
