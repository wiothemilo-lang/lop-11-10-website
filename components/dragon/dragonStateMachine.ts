/**
 * Explicit, pure state machine for the Imperial Dragon loading experience.
 *
 * Lifecycle:
 *   initializing -> loading -> completing -> transitioning -> settled
 *
 * Safe exits from any non-settled state:
 *   SKIP | REDUCED_MOTION | SESSION_REPLAYED | TIMEOUT | ERROR -> settled (or transitioning on timeout)
 */

export type DragonLoaderState =
  | "initializing"
  | "loading"
  | "completing"
  | "transitioning"
  | "settled";

export type DragonExitReason =
  | "completed"
  | "skipped"
  | "reduced_motion"
  | "session_replayed"
  | "timeout"
  | "error";

export interface DragonMachineContext {
  state: DragonLoaderState;
  /** Visual progress in [0, 1], representing introductory sequence synchronized with readiness. */
  progress: number;
  /** True once the application has signaled usable content (SSR or client readiness). */
  appReady: boolean;
  /** True when the blocking loading curtain should still be mounted and cover the viewport. */
  showCurtain: boolean;
  /** Reason the sequence settled (null while still running). */
  exitReason: DragonExitReason | null;
}

export type DragonMachineEvent =
  | { type: "START" }
  | { type: "APP_READY" }
  | { type: "TICK"; progress: number }
  | { type: "BEGIN_TRANSITION" }
  | { type: "FINISH_TRANSITION" }
  | { type: "SKIP" }
  | { type: "REDUCED_MOTION" }
  | { type: "SESSION_REPLAYED" }
  | { type: "TIMEOUT" }
  | { type: "ERROR" };

export function createInitialDragonContext(appReady: boolean): DragonMachineContext {
  return {
    state: "initializing",
    progress: 0,
    appReady,
    showCurtain: true,
    exitReason: null,
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function transitionDragonMachine(
  ctx: DragonMachineContext,
  event: DragonMachineEvent,
): DragonMachineContext {
  if (ctx.state === "settled") {
    // Idempotent terminal state: repeated skips, timeouts, or ticks are safe no-ops.
    if (event.type === "APP_READY" && !ctx.appReady) {
      return { ...ctx, appReady: true };
    }
    return ctx;
  }

  switch (event.type) {
    case "START": {
      if (ctx.state !== "initializing") return ctx;
      return {
        ...ctx,
        state: "loading",
        showCurtain: true,
      };
    }

    case "APP_READY": {
      if (ctx.appReady) return ctx;
      const next: DragonMachineContext = { ...ctx, appReady: true };
      if (ctx.state === "loading" && ctx.progress >= 0.86) {
        return { ...next, state: "completing" };
      }
      return next;
    }

    case "TICK": {
      const nextProgress = clamp01(event.progress);
      if (ctx.state === "loading") {
        // Hold gracefully near 88% if app isn't ready yet; advance to completing once ready.
        const capped = ctx.appReady ? nextProgress : Math.min(nextProgress, 0.88);
        if (ctx.appReady && capped >= 0.92) {
          return { ...ctx, state: "completing", progress: capped };
        }
        return { ...ctx, progress: capped };
      }
      if (ctx.state === "completing") {
        if (nextProgress >= 1) {
          return { ...ctx, state: "transitioning", progress: 1 };
        }
        return { ...ctx, progress: nextProgress };
      }
      return ctx;
    }

    case "BEGIN_TRANSITION": {
      if (ctx.state === "transitioning") return ctx;
      return {
        ...ctx,
        state: "transitioning",
        progress: 1,
        showCurtain: true,
      };
    }

    case "FINISH_TRANSITION": {
      return {
        ...ctx,
        state: "settled",
        progress: 1,
        showCurtain: false,
        exitReason: ctx.exitReason ?? "completed",
      };
    }

    case "SKIP": {
      return {
        ...ctx,
        state: "settled",
        progress: 1,
        showCurtain: false,
        exitReason: "skipped",
      };
    }

    case "REDUCED_MOTION": {
      return {
        ...ctx,
        state: "settled",
        progress: 1,
        showCurtain: false,
        exitReason: "reduced_motion",
      };
    }

    case "SESSION_REPLAYED": {
      return {
        ...ctx,
        state: "settled",
        progress: 1,
        showCurtain: false,
        exitReason: "session_replayed",
      };
    }

    case "TIMEOUT": {
      return {
        ...ctx,
        state: "settled",
        progress: 1,
        appReady: true,
        showCurtain: false,
        exitReason: "timeout",
      };
    }

    case "ERROR": {
      return {
        ...ctx,
        state: "settled",
        progress: 1,
        showCurtain: false,
        exitReason: "error",
      };
    }
  }
}

export const DRAGON_SESSION_KEY = "hnh_11_10_dragon_intro_seen_v2";

export function readSessionSeen(): boolean {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return false;
    return window.sessionStorage.getItem(DRAGON_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeSessionSeen(): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    window.sessionStorage.setItem(DRAGON_SESSION_KEY, "1");
  } catch {
    // Ignore storage quota or private-mode security errors.
  }
}
