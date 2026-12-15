// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DragonLoader } from "../DragonLoader";
import {
  AUTHORED_POSES,
  CELESTIAL_POSE_LIST,
  evaluateChoreography,
} from "./celestialPoses";
import {
  buildDragonMesh,
  deformMeshVertices,
  DRAGON_BONES,
  solveSkeleton,
} from "./celestialRig";
import {
  createInitialDragonContext,
  DRAGON_SESSION_KEY,
  transitionDragonMachine,
} from "./dragonStateMachine";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function createMockMatchMedia(initialMatches = false) {
  let matches = initialMatches;
  const listeners = new Set<(e: MediaQueryListEvent) => void>();

  const mql = {
    get matches() {
      return matches;
    },
    media: "(prefers-reduced-motion: reduce)",
    addEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
      listeners.add(cb);
    },
    removeEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
      listeners.delete(cb);
    },
    dispatchChange(next: boolean) {
      matches = next;
      const evt = { matches: next, media: mql.media } as MediaQueryListEvent;
      listeners.forEach(cb => cb(evt));
    },
  };
  return mql;
}

describe("Celestial Dragon skeletal rig, fixed-length bones & authored poses", () => {
  it("preserves exact fixed bone segment lengths across all 8 authored poses (zero stretching)", () => {
    const restBones = solveSkeleton({
      offsetX: 0,
      offsetY: 0,
      scale: 1,
      rotations: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      breath: 0,
      maneDrag: 0,
      blink: 0,
      opacity: 1,
    });

    const restLengths = restBones.map(b => {
      if (b.parentIndex < 0) return 0;
      const p = restBones[b.parentIndex];
      return Math.hypot(b.x - p.x, b.y - p.y);
    });

    for (const entry of CELESTIAL_POSE_LIST) {
      const pose = AUTHORED_POSES[entry.id];
      const solved = solveSkeleton(pose);
      expect(solved).toHaveLength(DRAGON_BONES.length);

      for (let i = 1; i < solved.length; i += 1) {
        const p = solved[solved[i].parentIndex];
        const actualLen = Math.hypot(solved[i].x - p.x, solved[i].y - p.y);
        const expectedLen = restLengths[i] * pose.scale;
        expect(Math.abs(actualLen - expectedLen)).toBeLessThan(1e-5);
      }
    }
  });

  it("builds normalized LBS mesh weights summing to 1.0 and deforms cleanly without NaN", () => {
    const mesh = buildDragonMesh(16, 9);
    for (const v of mesh.vertices) {
      expect(Math.abs(v.w0 + v.w1 + v.w2 - 1)).toBeLessThan(1e-5);
    }

    const out = new Float32Array(mesh.vertices.length * 2);
    const { pose } = evaluateChoreography({
      timeSec: 1.8,
      mode: "intro",
      ascensionT: 0,
      flightDrift: 0.6,
    });
    const bones = solveSkeleton(pose);
    deformMeshVertices(mesh, bones, pose, 0, 0, 960, 540, out);

    for (let i = 0; i < out.length; i += 1) {
      expect(Number.isFinite(out[i])).toBe(true);
    }
  });

  it("walks cleanly through initializing -> loading -> completing -> transitioning -> settled", () => {
    let ctx = createInitialDragonContext(false);
    expect(ctx.state).toBe("initializing");

    ctx = transitionDragonMachine(ctx, { type: "START" });
    expect(ctx.state).toBe("loading");

    ctx = transitionDragonMachine(ctx, { type: "TICK", progress: 0.96 });
    expect(ctx.state).toBe("loading");
    expect(ctx.progress).toBe(0.88);

    ctx = transitionDragonMachine(ctx, { type: "APP_READY" });
    expect(ctx.state).toBe("completing");

    ctx = transitionDragonMachine(ctx, { type: "TICK", progress: 1 });
    expect(ctx.state).toBe("transitioning");
    expect(ctx.showCurtain).toBe(true);

    ctx = transitionDragonMachine(ctx, { type: "FINISH_TRANSITION" });
    expect(ctx.state).toBe("settled");
    expect(ctx.showCurtain).toBe(false);
    expect(ctx.exitReason).toBe("completed");
  });
});

describe("DragonLoader regression suite (Celestial Dragon 2.5D Rig)", () => {
  let container: HTMLDivElement;
  let root: Root;
  let rafQueue: Array<{ id: number; cb: FrameRequestCallback }>;
  let nextRafId: number;
  let nowMs: number;
  let mql: ReturnType<typeof createMockMatchMedia>;
  let origMatchMedia: typeof window.matchMedia;
  let origRAF: typeof window.requestAnimationFrame;
  let origCAF: typeof window.cancelAnimationFrame;

  const flushRaf = (stepMs = 16, frames = 1) => {
    for (let f = 0; f < frames; f += 1) {
      nowMs += stepMs;
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const item of batch) {
        item.cb(nowMs);
      }
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    window.sessionStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    rafQueue = [];
    nextRafId = 1;
    nowMs = 100;

    origRAF = window.requestAnimationFrame;
    origCAF = window.cancelAnimationFrame;
    origMatchMedia = window.matchMedia;

    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    window.cancelAnimationFrame = vi.fn((id: number) => {
      rafQueue = rafQueue.filter(item => item.id !== id);
    });

    mql = createMockMatchMedia(false);
    window.matchMedia = vi.fn(() => mql as unknown as MediaQueryList);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.requestAnimationFrame = origRAF;
    window.cancelAnimationFrame = origCAF;
    window.matchMedia = origMatchMedia;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("completes normal loading sequence and cleanly unmounts with zero permanent loops", () => {
    const onCurtain = vi.fn();
    act(() => {
      root.render(
        <DragonLoader
          isAppReady={true}
          ignoreSessionStorage={true}
          onCurtainActiveChange={onCurtain}
        />,
      );
    });

    // Advance through intro + completing + ascension (~3.1s)
    act(() => {
      flushRaf(40, 100);
    });

    expect(container.querySelector(".imperial-curtain")).toBeNull();
    expect(rafQueue).toHaveLength(0);
    expect(onCurtain).toHaveBeenLastCalledWith(false);
    expect(window.sessionStorage.getItem(DRAGON_SESSION_KEY)).toBe("1");
  });

  it("supports immediate skip and idempotent repeated skips, keeping skip outside progressbar", () => {
    act(() => {
      root.render(<DragonLoader isAppReady={true} ignoreSessionStorage={true} />);
    });
    act(() => flushRaf(16, 2));

    const progressbar = container.querySelector('[role="progressbar"]');
    const skipBtn = container.querySelector<HTMLButtonElement>(".imperial-skip-btn");
    expect(progressbar).not.toBeNull();
    expect(skipBtn).not.toBeNull();
    expect(progressbar?.contains(skipBtn)).toBe(false);

    act(() => {
      skipBtn?.click();
      skipBtn?.click();
    });

    expect(container.querySelector(".imperial-curtain")).toBeNull();
  });

  it("falls back to static poster when Canvas context is null and handles failed asset loading gracefully", () => {
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(null);

    act(() => {
      root.render(<DragonLoader isAppReady={true} ignoreSessionStorage={true} />);
    });

    // Static poster img is present as fallback while Canvas is unavailable
    const poster = container.querySelector<HTMLImageElement>(".celestial-poster-fallback");
    expect(poster).not.toBeNull();

    // Simulate failed poster image load — must never trap user
    act(() => {
      poster?.dispatchEvent(new Event("error"));
    });
    act(() => {
      flushRaf(40, 100);
    });

    expect(container.querySelector(".imperial-curtain")).toBeNull();
    getContextSpy.mockRestore();
  });

  it("enforces bounded readiness timeout so users are never trapped when readiness hangs", () => {
    act(() => {
      root.render(
        <DragonLoader isAppReady={false} timeoutMs={1200} ignoreSessionStorage={true} />,
      );
    });
    act(() => flushRaf(40, 10));
    expect(container.querySelector(".imperial-curtain")).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(1250);
    });

    expect(container.querySelector(".imperial-curtain")).toBeNull();
  });

  it("honors prefers-reduced-motion initially and on runtime media query changes", () => {
    mql = createMockMatchMedia(true);
    act(() => {
      root.render(<DragonLoader isAppReady={true} ignoreSessionStorage={true} />);
    });
    act(() => flushRaf(16, 2));
    expect(container.querySelector(".imperial-curtain")).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    mql = createMockMatchMedia(false);
    act(() => {
      root.render(<DragonLoader isAppReady={true} ignoreSessionStorage={true} />);
    });
    act(() => flushRaf(16, 2));
    expect(container.querySelector(".imperial-curtain")).not.toBeNull();

    act(() => {
      mql.dispatchChange(true);
    });
    expect(container.querySelector(".imperial-curtain")).toBeNull();
  });

  it("pauses on hidden tab and resumes without large delta-time jumps", () => {
    let hidden = false;
    const origHidden = Object.getOwnPropertyDescriptor(Document.prototype, "hidden");
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden,
    });

    act(() => {
      root.render(<DragonLoader isAppReady={true} ignoreSessionStorage={true} />);
    });
    act(() => flushRaf(30, 5));

    hidden = true;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    nowMs += 60_000;

    hidden = false;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      flushRaf(16, 1);
    });
    expect(container.querySelector(".imperial-curtain")).not.toBeNull();

    if (origHidden) {
      Object.defineProperty(Document.prototype, "hidden", origHidden);
    }
  });

  it("cleans up animation frames and timers cleanly on unmount", () => {
    act(() => {
      root.render(<DragonLoader isAppReady={true} ignoreSessionStorage={true} />);
    });
    act(() => flushRaf(16, 2));
    act(() => root.unmount());
    root = createRoot(container);
    expect(window.cancelAnimationFrame).toHaveBeenCalled();
    expect(rafQueue).toHaveLength(0);
  });

  it("skips blocking introduction on repeat visit within the same browser session", () => {
    window.sessionStorage.setItem(DRAGON_SESSION_KEY, "1");
    act(() => {
      root.render(<DragonLoader isAppReady={true} />);
    });
    act(() => flushRaf(16, 2));
    expect(container.querySelector(".imperial-curtain")).toBeNull();
  });

  it("selects mobile-optimized WebP on mobile viewport and never replays on theme switches", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    act(() => {
      root.render(<DragonLoader isAppReady={true} theme="dark" ignoreSessionStorage={true} />);
    });
    act(() => flushRaf(16, 2));

    const poster = container.querySelector<HTMLImageElement>(".celestial-poster-fallback");
    expect(poster?.getAttribute("src")).toBe("/dragon/celestial-dragon-mobile.webp");

    act(() => {
      container.querySelector<HTMLButtonElement>(".imperial-skip-btn")?.click();
    });
    expect(container.querySelector(".imperial-curtain")).toBeNull();

    act(() => {
      root.render(<DragonLoader isAppReady={true} theme="light" ignoreSessionStorage={true} />);
    });
    expect(container.querySelector(".imperial-curtain")).toBeNull();
  });
});
