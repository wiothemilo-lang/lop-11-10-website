// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DragonLoader } from "../DragonLoader";
import { computeDragonPose } from "./dragonGeometry";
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

describe("dragonStateMachine & dragonGeometry", () => {
  it("walks cleanly through initializing -> loading -> completing -> transitioning -> settled", () => {
    let ctx = createInitialDragonContext(false);
    expect(ctx.state).toBe("initializing");

    ctx = transitionDragonMachine(ctx, { type: "START" });
    expect(ctx.state).toBe("loading");

    // Holds at 0.88 ceiling while app is not yet ready
    ctx = transitionDragonMachine(ctx, { type: "TICK", progress: 0.96 });
    expect(ctx.state).toBe("loading");
    expect(ctx.progress).toBe(0.88);

    // Readiness advances to completing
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

  it("produces coherent dragon anatomy across 0%, 25%, 50%, 75%, 100% on desktop & mobile", () => {
    for (const isMobile of [false, true]) {
      for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
        const pose = computeDragonPose({ isMobile, progress, timeSec: 1.5 });
        expect(pose.legs).toHaveLength(4);
        expect(pose.bodyPath).toContain("M ");
        expect(pose.bodyPath).toContain("Z");
        expect(pose.bellyPath).toContain("Z");
        expect(pose.bellyRibsPath.length).toBeGreaterThan(20);
        expect(pose.scalesPath.length).toBeGreaterThan(20);
        expect(pose.dorsalFinsPath.length).toBeGreaterThan(20);
        expect(pose.tailPlumePath).toContain("Z");
        expect(Number.isFinite(pose.head.x)).toBe(true);
        expect(Number.isFinite(pose.head.y)).toBe(true);
        expect(pose.head.x).toBeGreaterThan(0);
        expect(pose.head.x).toBeLessThan(pose.viewBoxWidth);
      }
    }
  });
});

describe("DragonLoader regression suite", () => {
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

  it("completes normal loading sequence and settles into DragonAmbient", () => {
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

    // Advance through loading + completing + transitioning (~2.6s)
    act(() => {
      flushRaf(40, 85);
    });

    expect(container.querySelector(".imperial-curtain")).toBeNull();
    expect(container.querySelector('[data-testid="dragon-ambient"]')).not.toBeNull();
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
      skipBtn?.click(); // repeated skip must remain safe/idempotent
    });

    expect(container.querySelector(".imperial-curtain")).toBeNull();
    expect(container.querySelector('[data-testid="dragon-ambient"]')).not.toBeNull();
  });

  it("works cleanly even when Canvas getContext returns null and logo image fails to load", () => {
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(null);

    act(() => {
      root.render(<DragonLoader isAppReady={true} ignoreSessionStorage={true} />);
    });

    // Simulate failed class-logo image asset
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    act(() => {
      img?.dispatchEvent(new Event("error"));
    });

    // Dragon SVG renders independently of Canvas and finishes normally
    expect(container.querySelector(".dragon-svg")).not.toBeNull();
    act(() => {
      flushRaf(40, 85);
    });

    expect(container.querySelector(".imperial-curtain")).toBeNull();
    expect(container.querySelector('[data-testid="dragon-ambient"]')).not.toBeNull();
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
    expect(container.querySelector('[data-testid="dragon-ambient"]')).not.toBeNull();
  });

  it("honors prefers-reduced-motion initially and on runtime media query changes", () => {
    // 1. Initial reduced motion
    mql = createMockMatchMedia(true);
    act(() => {
      root.render(<DragonLoader isAppReady={true} ignoreSessionStorage={true} />);
    });
    act(() => flushRaf(16, 2));
    expect(container.querySelector(".imperial-curtain")).toBeNull();

    // 2. Runtime switch to reduced motion mid-loading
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

    // Hide tab for 60 seconds
    hidden = true;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    nowMs += 60_000;

    // Restore tab — delta must be clamped so curtain does NOT instantaneously jump to settled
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
    expect(container.querySelector('[data-testid="dragon-ambient"]')).not.toBeNull();
  });

  it("adapts dragon framing cleanly on mobile resize and theme switches without replaying intro", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    act(() => {
      root.render(<DragonLoader isAppReady={true} theme="dark" ignoreSessionStorage={true} />);
    });
    act(() => flushRaf(16, 2));

    const svg = container.querySelector(".dragon-svg");
    expect(svg?.getAttribute("viewBox")).toBe("0 0 460 235");

    // Skip to settled and switch theme dark -> light
    act(() => {
      container.querySelector<HTMLButtonElement>(".imperial-skip-btn")?.click();
    });
    expect(container.querySelector(".dragon-ambient.is-dark")).not.toBeNull();

    act(() => {
      root.render(<DragonLoader isAppReady={true} theme="light" ignoreSessionStorage={true} />);
    });
    expect(container.querySelector(".imperial-curtain")).toBeNull();
    expect(container.querySelector(".dragon-ambient.is-light")).not.toBeNull();
  });
});
