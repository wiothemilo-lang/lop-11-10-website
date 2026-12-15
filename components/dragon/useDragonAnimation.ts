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
import type {
  CelestialDragonStageHandle,
  CelestialStageLayout,
} from "./CelestialDragonStage";
import type { DragonProgressHandle } from "./DragonProgress";
import {
  createInitialDragonContext,
  readSessionSeen,
  transitionDragonMachine,
  writeSessionSeen,
  type DragonLoaderState,
  type DragonMachineContext,
} from "./dragonStateMachine";

export interface UseDragonAnimationOptions {
  /** True once critical SSR or client settings/data are ready to show. */
  isAppReady: boolean;
  /** Maximum time (ms) before the loader forces completion even if readiness hangs. */
  timeoutMs?: number;
  /** Skip sessionStorage check (useful in unit tests). */
  ignoreSessionStorage?: boolean;
  /** Callback invoked when the blocking curtain active state changes. */
  onCurtainActiveChange?: (active: boolean) => void;
}

export interface DevPreviewState {
  mode: "progress" | "act" | "transitioning" | "settled" | "lab";
  progress: number;
  act?: CinematicAct;
}

/**
 * Dev-only deterministic preview & director's lab query parser:
 * - `?dragonLab=1` -> opens interactive Director's Visual Laboratory
 * - `?dragonPreview=starlight|skyfall|manifest|approachRail|weave|hover|ascend|dissolve`
 * - `?dragonPreview=0|25|50|75|100|transitioning|settled`
 * Strictly disabled in production builds (`NODE_ENV === "production"`).
 */
function parseDevPreview(): DevPreviewState | null {
  if (process.env.NODE_ENV === "production") return null;
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get("dragonLab") === "1") {
    return { mode: "lab", progress: 0.5 };
  }
  const raw = params.get("dragonPreview");
  if (!raw) return null;
  const normalized = raw.trim();
  const lower = normalized.toLowerCase();
  if (lower === "transitioning") return { mode: "transitioning", progress: 1 };
  if (lower === "settled") return { mode: "settled", progress: 1 };

  const matchedAct = CINEMATIC_ACT_LIST.find(a => a.id.toLowerCase() === lower);
  if (matchedAct) {
    return {
      mode: "act",
      act: matchedAct.id,
      progress:
        matchedAct.id === "starlight"
          ? 0.04
          : matchedAct.id === "skyfall"
            ? 0.14
            : matchedAct.id === "manifest"
              ? 0.24
              : matchedAct.id === "approachRail"
                ? 0.36
                : matchedAct.id === "weave"
                  ? 0.62
                  : matchedAct.id === "hover"
                    ? 0.86
                    : 1,
    };
  }

  const num = Number(lower);
  if (Number.isFinite(num) && num >= 0 && num <= 100) {
    return { mode: "progress", progress: num / 100 };
  }
  return null;
}

const DEFAULT_TIMEOUT_MS = 4500;
const INTRO_DURATION_READY_SEC = 2.05; // Brisk full 5-act showcase when page is already ready
const COMPLETE_SPEED = 2.2;
const MAX_DELTA_SEC = 0.05; // Clamps delta-time so hidden tab restoration never jumps

export function useDragonAnimation({
  isAppReady,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  ignoreSessionStorage = false,
  onCurtainActiveChange,
}: UseDragonAnimationOptions) {
  const stageRef = useRef<CelestialDragonStageHandle>(null);
  const progressRef = useRef<DragonProgressHandle>(null);
  const railTrackRef = useRef<HTMLDivElement | null>(null);
  const curtainRef = useRef<HTMLDivElement | null>(null);

  const flightRef = useRef<CelestialFlightController | null>(null);

  const [isMobile, setIsMobile] = useState(false);
  const isMobileRef = useRef(false);
  const [canvasActive, setCanvasActive] = useState(false);
  const [isDevLab, setIsDevLab] = useState(false);
  const [isDevTransitionPreview, setIsDevTransitionPreview] = useState(false);

  const [machine, setMachine] = useState<DragonMachineContext>(() =>
    createInitialDragonContext(isAppReady),
  );
  const machineRef = useRef<DragonMachineContext>(machine);
  const appReadyRef = useRef(isAppReady);
  const onCurtainChangeRef = useRef(onCurtainActiveChange);

  useEffect(() => {
    onCurtainChangeRef.current = onCurtainActiveChange;
  }, [onCurtainActiveChange]);

  const dispatch = useCallback((event: Parameters<typeof transitionDragonMachine>[1]) => {
    const next = transitionDragonMachine(machineRef.current, event);
    if (next !== machineRef.current) {
      const prevCurtain = machineRef.current.showCurtain;
      const prevState = machineRef.current.state;
      machineRef.current = next;
      if (next.state === "settled") {
        writeSessionSeen();
      }
      if (next.state !== prevState || next.showCurtain !== prevCurtain) {
        setMachine(next);
      }
      if (next.showCurtain !== prevCurtain) {
        onCurtainChangeRef.current?.(next.showCurtain);
      }
    }
    return next;
  }, []);

  useEffect(() => {
    appReadyRef.current = isAppReady;
    if (isAppReady) {
      dispatch({ type: "APP_READY" });
    }
  }, [isAppReady, dispatch]);

  const skip = useCallback(() => {
    setIsDevLab(false);
    dispatch({ type: "SKIP" });
  }, [dispatch]);

  const handleLayoutChange = useCallback((layout: CelestialStageLayout) => {
    if (layout.viewport.isMobile !== isMobileRef.current) {
      isMobileRef.current = layout.viewport.isMobile;
      setIsMobile(layout.viewport.isMobile);
    }
    if (flightRef.current) {
      flightRef.current.setLayout(layout.viewport, layout.rail);
    }
  }, []);

  const handleAssetError = useCallback(() => {
    // Prioritize immediate usable page content if texture decode fails
    if (appReadyRef.current && machineRef.current.state !== "settled") {
      dispatch({ type: "ERROR" });
    }
  }, [dispatch]);

  // Initial mobile check for SSR/jsdom parity before ResizeObserver fires
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mobile = window.innerWidth < 640;
    if (mobile !== isMobileRef.current) {
      isMobileRef.current = mobile;
      setIsMobile(mobile);
    }
  }, []);

  // Main authoritative delta-time cinematic flight & loading loop
  useEffect(() => {
    if (typeof window === "undefined") return;

    const getController = () => {
      const layout = stageRef.current?.getLayout() ?? {
        viewport: {
          width: window.innerWidth || 1280,
          height: window.innerHeight || 720,
          isMobile: (window.innerWidth || 1280) < 640,
        },
        rail: undefined,
      };
      if (!flightRef.current) {
        flightRef.current = new CelestialFlightController(layout.viewport, layout.rail);
      } else {
        flightRef.current.setLayout(layout.viewport, layout.rail);
      }
      return flightRef.current;
    };

    const devPreview = parseDevPreview();
    if (devPreview) {
      const rafPreview = window.requestAnimationFrame(() => {
        if (devPreview.mode === "lab") {
          setIsDevLab(true);
          dispatch({ type: "START" });
          return;
        }
        if (devPreview.mode === "settled") {
          dispatch({ type: "FINISH_TRANSITION" });
          return;
        }

        const ctrl = getController();
        const isAsc =
          devPreview.mode === "transitioning" ||
          devPreview.act === "ascend" ||
          devPreview.act === "dissolve";
        const isStall = devPreview.act === "hover";

        let targetTime = 1.65;
        let triggerAscAt: number | undefined;
        if (devPreview.mode === "act" && devPreview.act) {
          const entry = CINEMATIC_ACT_LIST.find(a => a.id === devPreview.act);
          targetTime = entry?.sampleTimeSec ?? 1.65;
          if (devPreview.act === "ascend") triggerAscAt = 2.7;
          if (devPreview.act === "dissolve") triggerAscAt = 2.95;
        } else if (devPreview.mode === "transitioning") {
          targetTime = 3.15;
          triggerAscAt = 2.65;
        } else {
          // Map 0..100% deterministic captures across the full 5-act arc
          if (devPreview.progress <= 0.02) targetTime = 0.14;
          else if (devPreview.progress <= 0.28) targetTime = 0.46;
          else if (devPreview.progress <= 0.55) targetTime = 1.55;
          else if (devPreview.progress <= 0.80) targetTime = 1.95;
          else targetTime = 2.25;
        }

        const flight = ctrl.scrubTo({
          targetTimeSec: targetTime,
          progress: devPreview.progress,
          isAppReady: !isStall,
          triggerAscensionAtSec: triggerAscAt,
        });
        const { pose } = evaluateChoreography({
          timeSec: targetTime,
          mode: isAsc ? "ascension" : "intro",
          ascensionT: flight.ascendT,
          flightDrift: devPreview.progress,
        });

        // Paint once after image load settle too (warmVfx seeds realistic sparks & tail ribbon)
        const paintPreview = () => {
          stageRef.current?.renderFrame({ flight, basePose: pose, dt: 0.016, warmVfx: true });
        };
        paintPreview();
        window.setTimeout(paintPreview, 180);

        progressRef.current?.setVisualProgress(
          devPreview.progress,
          isAsc
            ? "Sẵn sàng mở trang…"
            : isStall
              ? "Đang đồng bộ dữ liệu lớp…"
              : "Đang mở những trang ký ức…",
        );

        if (isAsc) {
          setIsDevTransitionPreview(true);
          dispatch({ type: "BEGIN_TRANSITION" });
        } else {
          dispatch({ type: "START" });
          setMachine(prev => ({
            ...prev,
            state: devPreview.progress >= 1 ? "completing" : "loading",
            progress: devPreview.progress,
            showCurtain: true,
          }));
        }
      });
      return () => window.cancelAnimationFrame(rafPreview);
    }

    // 1. Honor prefers-reduced-motion initially and on live runtime change
    const mq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    if (mq?.matches) {
      const id = window.requestAnimationFrame(() => dispatch({ type: "REDUCED_MOTION" }));
      return () => window.cancelAnimationFrame(id);
    }

    // 2. Once-per-session gating so repeat visits & view switches never replay the intro
    if (!ignoreSessionStorage && readSessionSeen()) {
      const id = window.requestAnimationFrame(() => dispatch({ type: "SESSION_REPLAYED" }));
      return () => window.cancelAnimationFrame(id);
    }

    const startRaf = window.requestAnimationFrame(() => {
      dispatch({ type: "START" });
      onCurtainChangeRef.current?.(true);
    });

    // 3. Bounded readiness failure timeout
    const timeoutId = window.setTimeout(() => {
      if (machineRef.current.state !== "settled") {
        dispatch({ type: "TIMEOUT" });
      }
    }, timeoutMs);

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      if (e.matches) dispatch({ type: "REDUCED_MOTION" });
    };
    mq?.addEventListener?.("change", onReducedMotionChange);

    const controller = getController();
    controller.reset();
    stageRef.current?.resetVfx();

    let rafId = 0;
    let lastTimestamp = 0;
    let elapsedTimeSec = 0;
    let visualProgress = 0;
    let disposed = false;

    const tick = (now: number) => {
      rafId = 0;
      if (disposed) return;

      const cur = machineRef.current;
      if (cur.state === "settled") return;

      if (document.hidden) {
        lastTimestamp = 0;
        return;
      }

      const dt =
        lastTimestamp === 0
          ? 0.016
          : Math.min(MAX_DELTA_SEC, Math.max(0.001, (now - lastTimestamp) / 1000));
      lastTimestamp = now;
      elapsedTimeSec += dt;

      try {
        if (cur.state === "initializing" || cur.state === "loading") {
          // Pace authoritative visual progress so Acts I–III sweep cleanly to ~26%,
          // then Act IV serpentine rail flight spans 26% -> 100% across the visible bar!
          const targetCeiling = appReadyRef.current ? 1 : 0.88;
          let speed: number;
          if (elapsedTimeSec < ACT_MANIFEST_END) {
            speed = 0.27 / ACT_MANIFEST_END;
          } else if (appReadyRef.current) {
            speed = 0.74 / Math.max(0.85, INTRO_DURATION_READY_SEC - ACT_MANIFEST_END);
          } else {
            speed = 0.42 * (1 - visualProgress * 0.78);
          }
          visualProgress = Math.min(targetCeiling, visualProgress + dt * speed);

          const next = dispatch({ type: "TICK", progress: visualProgress });
          const flight = controller.step({
            dt,
            progress: visualProgress,
            isAppReady: appReadyRef.current,
          });
          const { pose } = evaluateChoreography({
            timeSec: elapsedTimeSec,
            mode: "intro",
            ascensionT: 0,
            flightDrift: visualProgress,
          });

          stageRef.current?.renderFrame({ flight, basePose: pose, dt });
          progressRef.current?.setVisualProgress(
            visualProgress,
            visualProgress >= 0.82 && !appReadyRef.current
              ? "Đang đồng bộ dữ liệu lớp…"
              : "Đang mở những trang ký ức…",
          );

          if (next.state === "completing") {
            visualProgress = next.progress;
          }
        } else if (cur.state === "completing") {
          visualProgress = Math.min(1, visualProgress + dt * COMPLETE_SPEED);
          const flight = controller.step({
            dt,
            progress: visualProgress,
            isAppReady: true,
          });
          const { pose } = evaluateChoreography({
            timeSec: elapsedTimeSec,
            mode: "intro",
            ascensionT: 0,
            flightDrift: visualProgress,
          });

          stageRef.current?.renderFrame({ flight, basePose: pose, dt });
          progressRef.current?.setVisualProgress(visualProgress, "Sẵn sàng mở trang…");

          if (visualProgress >= 1) {
            controller.beginAscension();
            dispatch({ type: "BEGIN_TRANSITION" });
          }
        } else if (cur.state === "transitioning") {
          if (!controller.getIsAscending()) {
            controller.beginAscension();
          }
          const flight = controller.step({
            dt,
            progress: 1,
            isAppReady: true,
          });
          const { pose } = evaluateChoreography({
            timeSec: elapsedTimeSec,
            mode: "ascension",
            ascensionT: flight.ascendT,
            flightDrift: 1,
          });

          stageRef.current?.renderFrame({ flight, basePose: pose, dt });
          progressRef.current?.setVisualProgress(1, "Sẵn sàng mở trang…");

          // Coordinate seamless unified curtain dissolution with Act V dragon ascension
          if (curtainRef.current) {
            curtainRef.current.style.opacity = flight.curtainOpacity.toFixed(3);
          }

          if (flight.ascendT >= 1 || controller.getAscendProgress() >= 1) {
            dispatch({ type: "FINISH_TRANSITION" });
            return;
          }
        }
      } catch {
        dispatch({ type: "ERROR" });
        return;
      }

      if (machineRef.current.state !== "settled") {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        lastTimestamp = 0;
      } else if (!disposed && machineRef.current.state !== "settled" && !rafId) {
        lastTimestamp = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(startRaf);
      if (rafId) window.cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      mq?.removeEventListener?.("change", onReducedMotionChange);
    };
  }, [dispatch, timeoutMs, ignoreSessionStorage]);

  const state: DragonLoaderState = machine.state;

  return {
    state,
    showCurtain: machine.showCurtain,
    progress: machine.progress,
    exitReason: machine.exitReason,
    isMobile,
    canvasActive,
    setCanvasActive,
    isDevLab,
    isDevTransitionPreview,
    stageRef,
    progressRef,
    railTrackRef,
    curtainRef,
    handleLayoutChange,
    handleAssetError,
    skip,
    ascendDurationSec: ACT_ASCEND_DURATION,
  };
}
