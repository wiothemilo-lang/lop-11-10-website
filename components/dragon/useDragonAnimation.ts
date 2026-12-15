"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  computeDragonPose,
  type DragonPose,
} from "./dragonGeometry";
import {
  createInitialDragonContext,
  readSessionSeen,
  transitionDragonMachine,
  writeSessionSeen,
  type DragonLoaderState,
  type DragonMachineContext,
} from "./dragonStateMachine";
import type { DragonIllustrationHandle } from "./DragonIllustration";
import type { DragonProgressHandle } from "./DragonProgress";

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
  mode: "progress" | "transitioning" | "settled";
  progress: number;
}

/**
 * Dev-only deterministic preview parser (`?dragonPreview=0|25|50|75|100|transitioning|settled`).
 * Strictly disabled in production builds so no debug hooks are exposed to users.
 */
function parseDevPreview(): DevPreviewState | null {
  if (process.env.NODE_ENV === "production") return null;
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("dragonPreview");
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
const INTRO_MIN_DURATION_SEC = 1.45;
const COMPLETE_SPEED = 2.4;
const TRANSITION_DURATION_SEC = 0.85;
const MAX_DELTA_SEC = 0.05; // Prevents large jump after hidden tab restoration

export function useDragonAnimation({
  isAppReady,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  ignoreSessionStorage = false,
  onCurtainActiveChange,
}: UseDragonAnimationOptions) {
  const dragonRef = useRef<DragonIllustrationHandle>(null);
  const progressRef = useRef<DragonProgressHandle>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);

  const [isMobile, setIsMobile] = useState(false);
  const isMobileRef = useRef(false);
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

  // Forward real application readiness into the state machine
  useEffect(() => {
    appReadyRef.current = isAppReady;
    if (isAppReady) {
      dispatch({ type: "APP_READY" });
    }
  }, [isAppReady, dispatch]);

  // Idempotent, immediately responsive skip handler
  const skip = useCallback(() => {
    dispatch({ type: "SKIP" });
  }, [dispatch]);

  // Observe viewport/container width via ResizeObserver (never per-frame getBoundingClientRect)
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

  // Main delta-time animation controller, reduced-motion listener, visibility pause & failure timeout
  useEffect(() => {
    if (typeof window === "undefined") return;

    const devPreview = parseDevPreview();
    if (devPreview) {
      const rafPreview = window.requestAnimationFrame(() => {
        if (devPreview.mode === "settled") {
          dispatch({ type: "FINISH_TRANSITION" });
          return;
        }
        const pose = computeDragonPose({
          isMobile: isMobileRef.current,
          progress: devPreview.progress,
          timeSec: 1.2 + devPreview.progress * 2.4,
          ascension: devPreview.mode === "transitioning" ? 0.55 : 0,
        });
        dragonRef.current?.applyPose(pose);
        progressRef.current?.setVisualProgress(
          devPreview.progress,
          devPreview.progress >= 1 ? "Sẵn sàng mở trang…" : "Đang mở những trang ký ức…",
        );
        if (devPreview.mode === "transitioning") {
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

    // 1. Respect prefers-reduced-motion immediately AND subscribe to runtime changes
    const mq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    if (mq?.matches) {
      const id = window.requestAnimationFrame(() => dispatch({ type: "REDUCED_MOTION" }));
      return () => window.cancelAnimationFrame(id);
    }

    // 2. Once-per-session check so repeat visits & tab switches don't replay the blocking intro
    if (!ignoreSessionStorage && readSessionSeen()) {
      const id = window.requestAnimationFrame(() => dispatch({ type: "SESSION_REPLAYED" }));
      return () => window.cancelAnimationFrame(id);
    }

    // Start the loading sequence
    const startRaf = window.requestAnimationFrame(() => {
      dispatch({ type: "START" });
      onCurtainChangeRef.current?.(true);
    });

    // 3. Bounded failure timeout guarantees user is NEVER trapped behind the curtain
    const timeoutId = window.setTimeout(() => {
      if (machineRef.current.state !== "settled") {
        dispatch({ type: "TIMEOUT" });
      }
    }, timeoutMs);

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        dispatch({ type: "REDUCED_MOTION" });
      }
    };
    mq?.addEventListener?.("change", onReducedMotionChange);

    let rafId = 0;
    let lastTimestamp = 0;
    let elapsedTimeSec = 0;
    let visualProgress = 0;
    let transitionElapsed = 0;
    let disposed = false;

    const tick = (now: number) => {
      rafId = 0;
      if (disposed) return;

      const cur = machineRef.current;
      if (cur.state === "settled") return;

      if (document.hidden) {
        // Reset lastTimestamp so resuming later produces zero time spike
        lastTimestamp = 0;
        return;
      }

      const dt =
        lastTimestamp === 0 ? 0.016 : Math.min(MAX_DELTA_SEC, Math.max(0, (now - lastTimestamp) / 1000));
      lastTimestamp = now;
      elapsedTimeSec += dt;

      try {
        if (cur.state === "initializing" || cur.state === "loading") {
          // Smooth delta-time progression; slows gracefully near 88% if app isn't ready yet
          const targetCeiling = appReadyRef.current ? 1 : 0.88;
          const speed = appReadyRef.current
            ? 1 / INTRO_MIN_DURATION_SEC
            : 0.55 * (1 - visualProgress * 0.72);
          visualProgress = Math.min(targetCeiling, visualProgress + dt * speed);

          const next = dispatch({ type: "TICK", progress: visualProgress });
          const pose = computeDragonPose({
            isMobile: isMobileRef.current,
            progress: visualProgress,
            timeSec: elapsedTimeSec,
            ascension: 0,
          });
          dragonRef.current?.applyPose(pose);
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
          const pose = computeDragonPose({
            isMobile: isMobileRef.current,
            progress: visualProgress,
            timeSec: elapsedTimeSec,
            ascension: 0,
          });
          dragonRef.current?.applyPose(pose);
          progressRef.current?.setVisualProgress(visualProgress, "Sẵn sàng mở trang…");
          if (visualProgress >= 1) {
            dispatch({ type: "BEGIN_TRANSITION" });
            transitionElapsed = 0;
          }
        } else if (cur.state === "transitioning") {
          transitionElapsed += dt;
          const ascension = Math.min(1, transitionElapsed / TRANSITION_DURATION_SEC);
          const pose = computeDragonPose({
            isMobile: isMobileRef.current,
            progress: 1,
            timeSec: elapsedTimeSec,
            ascension,
          });
          dragonRef.current?.applyPose(pose);
          progressRef.current?.setVisualProgress(1, "Sẵn sàng mở trang…");
          if (ascension >= 1) {
            dispatch({ type: "FINISH_TRANSITION" });
            return;
          }
        }
      } catch {
        // Defensive resilience: any geometry/render error settles immediately instead of trapping user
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

  // Re-apply pose immediately when mobile/desktop breakpoint switches during preview or active load
  useEffect(() => {
    const devPreview = parseDevPreview();
    if (!devPreview && machineRef.current.state === "settled") return;
    const progress = devPreview ? devPreview.progress : machineRef.current.progress;
    const ascension =
      devPreview?.mode === "transitioning" || machineRef.current.state === "transitioning"
        ? 0.55
        : 0;
    const pose: DragonPose = computeDragonPose({
      isMobile,
      progress,
      timeSec: 1.2 + progress * 2.4,
      ascension,
    });
    dragonRef.current?.applyPose(pose);
  }, [isMobile]);

  const state: DragonLoaderState = machine.state;

  return {
    state,
    showCurtain: machine.showCurtain,
    progress: machine.progress,
    exitReason: machine.exitReason,
    isMobile,
    isDevTransitionPreview,
    dragonRef,
    progressRef,
    stageContainerRef,
    skip,
  };
}
