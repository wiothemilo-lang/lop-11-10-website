"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { evaluateChoreography } from "./celestialPoses";
import type { CelestialDragonStageHandle } from "./CelestialDragonStage";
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
  mode: "progress" | "transitioning" | "settled" | "lab";
  progress: number;
}

/**
 * Dev-only deterministic preview & laboratory query parser:
 * - `?dragonLab=1` -> opens interactive Phase 10 Visual Development Laboratory
 * - `?dragonPreview=0|25|50|75|100|transitioning|settled` -> deterministic visual gate captures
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
  const normalized = raw.trim().toLowerCase();
  if (normalized === "transitioning") return { mode: "transitioning", progress: 1 };
  if (normalized === "settled") return { mode: "settled", progress: 1 };
  const num = Number(normalized);
  if (Number.isFinite(num) && num >= 0 && num <= 100) {
    return { mode: "progress", progress: num / 100 };
  }
  return null;
}

const DEFAULT_TIMEOUT_MS = 4500;
const INTRO_MIN_DURATION_SEC = 1.65;
const COMPLETE_SPEED = 2.4;
const ASCENSION_DURATION_SEC = 1.05;
const MAX_DELTA_SEC = 0.05; // Clamps delta-time so hidden tab restoration never jumps

export function useDragonAnimation({
  isAppReady,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  ignoreSessionStorage = false,
  onCurtainActiveChange,
}: UseDragonAnimationOptions) {
  const stageRef = useRef<CelestialDragonStageHandle>(null);
  const progressRef = useRef<DragonProgressHandle>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);

  const [isMobile, setIsMobile] = useState(false);
  const isMobileRef = useRef(false);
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

  // Cache viewport/container breakpoint via ResizeObserver (zero per-frame getBoundingClientRect)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const updateBreakpoint = (width: number) => {
      const mobile = width < 640;
      if (mobile !== isMobileRef.current) {
        isMobileRef.current = mobile;
        setIsMobile(mobile);
      }
    };

    updateBreakpoint(window.innerWidth);

    if (typeof ResizeObserver !== "undefined" && stageContainerRef.current) {
      const ro = new ResizeObserver(entries => {
        const w = entries[0]?.contentRect.width ?? window.innerWidth;
        updateBreakpoint(w);
      });
      ro.observe(stageContainerRef.current);
      return () => ro.disconnect();
    }

    const onResize = () => updateBreakpoint(window.innerWidth);
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Main delta-time decoupled creature animation controller
  useEffect(() => {
    if (typeof window === "undefined") return;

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

        const isAsc = devPreview.mode === "transitioning";
        const previewTime = devPreview.progress * 2.2;
        const { pose } = evaluateChoreography({
          timeSec: previewTime,
          mode: isAsc ? "ascension" : "intro",
          ascensionT: isAsc ? 0.45 : 0,
          flightDrift: devPreview.progress,
        });
        stageRef.current?.renderPose(pose);
        progressRef.current?.setVisualProgress(
          devPreview.progress,
          devPreview.progress >= 1 ? "Sẵn sàng mở trang…" : "Đang mở những trang ký ức…",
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

    // 2. Once-per-session gating so repeat visits & tab switches don't replay the intro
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

    let rafId = 0;
    let lastTimestamp = 0;
    let elapsedTimeSec = 0;
    let visualProgress = 0;
    let ascensionElapsed = 0;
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
          : Math.min(MAX_DELTA_SEC, Math.max(0, (now - lastTimestamp) / 1000));
      lastTimestamp = now;
      elapsedTimeSec += dt;

      try {
        if (cur.state === "initializing" || cur.state === "loading") {
          const targetCeiling = appReadyRef.current ? 1 : 0.88;
          const speed = appReadyRef.current
            ? 1 / INTRO_MIN_DURATION_SEC
            : 0.5 * (1 - visualProgress * 0.72);
          visualProgress = Math.min(targetCeiling, visualProgress + dt * speed);

          const next = dispatch({ type: "TICK", progress: visualProgress });
          // Decoupled choreography: if loading stalls, dragon hovers & breathes naturally
          const { pose } = evaluateChoreography({
            timeSec: elapsedTimeSec,
            mode: "intro",
            ascensionT: 0,
            flightDrift: visualProgress,
          });
          stageRef.current?.renderPose(pose);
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
          const { pose } = evaluateChoreography({
            timeSec: elapsedTimeSec,
            mode: "intro",
            ascensionT: 0,
            flightDrift: visualProgress,
          });
          stageRef.current?.renderPose(pose);
          progressRef.current?.setVisualProgress(visualProgress, "Sẵn sàng mở trang…");
          if (visualProgress >= 1) {
            dispatch({ type: "BEGIN_TRANSITION" });
            ascensionElapsed = 0;
          }
        } else if (cur.state === "transitioning") {
          ascensionElapsed += dt;
          const ascensionT = Math.min(1, ascensionElapsed / ASCENSION_DURATION_SEC);
          // Authored Ascension exit: head raises -> gathers -> flies upward -> dissolves into mist
          const { pose } = evaluateChoreography({
            timeSec: elapsedTimeSec,
            mode: "ascension",
            ascensionT,
            flightDrift: 1,
          });
          stageRef.current?.renderPose(pose);
          progressRef.current?.setVisualProgress(1, "Sẵn sàng mở trang…");
          if (ascensionT >= 1) {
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
    isDevLab,
    isDevTransitionPreview,
    stageRef,
    progressRef,
    stageContainerRef,
    skip,
  };
}
