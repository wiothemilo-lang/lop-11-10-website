// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DragonLoader } from "../DragonLoader";
import {
  CelestialFlightController,
  mapProgressToRailPoint,
  type RailBounds,
  type ViewportMetrics,
} from "./celestialFlight";
import {
  AUTHORED_POSES,
  CELESTIAL_POSE_LIST,
  evaluateChoreography,
} from "./celestialPoses";
import {
  buildDragonMesh,
  composeFlightPose,
  deformMeshWorld,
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

describe("Celestial Descent — Flight Continuity, Rail Mapping & Skeletal Rig Invariants", () => {
  const desktopVp: ViewportMetrics = { width: 1366, height: 768, isMobile: false };
  const desktopRail: RailBounds = { x: 343, y: 545, width: 680, height: 16 };

  it("maintains continuous five-act flight trajectory with zero teleporting and snap-free ascension capture", () => {
    const ctrl = new CelestialFlightController(desktopVp, desktopRail);
    const seenActs = new Set<string>();

    let prev = ctrl.step({ dt: 0.016, progress: 0, isAppReady: true });
    seenActs.add(prev.act);
    expect(prev.act).toBe("starlight");
    expect(prev.dragonOpacity).toBe(0); // Dragon must NOT appear stationary at t=0

    // Step across Acts I -> IV (0 -> 2.1s)
    for (let i = 1; i <= 130; i += 1) {
      const progress = Math.min(1, i / 120);
      const next = ctrl.step({ dt: 0.016, progress, isAppReady: true });
      seenActs.add(next.act);

      const jumpDist = Math.hypot(next.x - prev.x, next.y - prev.y);
      expect(jumpDist).toBeLessThan(65); // Smooth velocity-bounded travel per 16ms frame
      expect(Number.isFinite(next.x)).toBe(true);
      expect(Number.isFinite(next.y)).toBe(true);
      expect(Number.isFinite(next.angle)).toBe(true);
      prev = next;
    }

    expect(seenActs.has("starlight")).toBe(true);
    expect(seenActs.has("skyfall")).toBe(true);
    expect(seenActs.has("manifest")).toBe(true);
    expect(seenActs.has("approachRail")).toBe(true);
    expect(seenActs.has("weave")).toBe(true);

    // Trigger Act V Ascension mid-flight -> MUST NOT snap!
    const preAscendX = prev.x;
    const preAscendY = prev.y;
    ctrl.beginAscension();
    const firstAscend = ctrl.step({ dt: 0.016, progress: 1, isAppReady: true });
    expect(Math.hypot(firstAscend.x - preAscendX, firstAscend.y - preAscendY)).toBeLessThan(12);
    expect(firstAscend.act).toBe("ascend");

    // Step through completion to dissolve
    let finalSnap = firstAscend;
    for (let i = 0; i < 65; i += 1) {
      finalSnap = ctrl.step({ dt: 0.016, progress: 1, isAppReady: true });
      seenActs.add(finalSnap.act);
    }
    expect(seenActs.has("dissolve")).toBe(true);
    expect(finalSnap.ascendT).toBe(1);
    expect(finalSnap.dragonOpacity).toBeLessThan(0.05);
  });

  it("maps progress accurately to DOM rail bounds and generates alternating far/near bone depths during weave", () => {
    expect(mapProgressToRailPoint(desktopRail, 0)).toEqual({ x: 343, y: 545 });
    expect(mapProgressToRailPoint(desktopRail, 0.5)).toEqual({ x: 683, y: 545 });
    expect(mapProgressToRailPoint(desktopRail, 1)).toEqual({ x: 1023, y: 545 });

    const ctrl = new CelestialFlightController(desktopVp, desktopRail);
    const snap = ctrl.scrubTo({ targetTimeSec: 1.85, progress: 0.6, isAppReady: true });
    expect(snap.railOcclusionActive).toBe(true);
    expect(snap.pearlX).toBeCloseTo(desktopRail.x + desktopRail.width * snap.progress, 2);
    expect(snap.pearlY).toBe(desktopRail.y);

    const { pose } = evaluateChoreography({ timeSec: 1.85, mode: "intro", ascensionT: 0 });
    const bones = solveSkeleton(composeFlightPose(pose, snap), {
      helixPhase: snap.helixPhase,
      railOcclusionActive: true,
    });
    const hasBehind = bones.some(b => b.depth < 0);
    const hasFront = bones.some(b => b.depth >= 0);
    // Authentic segment-level occlusion: some spine segments pass behind rail while others are in front!
    expect(hasBehind).toBe(true);
    expect(hasFront).toBe(true);
  });

  it("enters graceful stall hover without teleporting when readiness stalls and rescales cleanly on resize", () => {
    const ctrl = new CelestialFlightController(desktopVp, desktopRail);
    const stalled = ctrl.scrubTo({ targetTimeSec: 2.6, progress: 0.86, isAppReady: false });
    expect(stalled.act).toBe("hover");

    // Step during stall hover -> remains hovering smoothly near pearl
    const nextHover = ctrl.step({ dt: 0.016, progress: 0.86, isAppReady: false });
    expect(nextHover.act).toBe("hover");
    expect(Math.hypot(nextHover.x - stalled.x, nextHover.y - stalled.y)).toBeLessThan(25);

    // Resize from desktop to mobile mid-flight -> coordinates rescale smoothly without NaN
    const mobileVp: ViewportMetrics = { width: 390, height: 844, isMobile: true };
    const mobileRail: RailBounds = { x: 24, y: 610, width: 342, height: 16 };
    ctrl.setLayout(mobileVp, mobileRail);
    const afterResize = ctrl.step({ dt: 0.016, progress: 0.86, isAppReady: false });
    expect(Number.isFinite(afterResize.x)).toBe(true);
    expect(Number.isFinite(afterResize.y)).toBe(true);
    expect(afterResize.pearlX).toBeCloseTo(mobileRail.x + mobileRail.width * 0.86, 1);
  });

  it("preserves exact fixed bone segment lengths across all 8 authored poses and dynamic flight poses", () => {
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

    // Also verify dynamic world-flight composed poses across Acts II, IV, V preserve exact bone ratios
    const ctrl = new CelestialFlightController(desktopVp, desktopRail);
    for (const sampleT of [0.5, 1.8, 3.1]) {
      const flight = ctrl.scrubTo({
        targetTimeSec: sampleT,
        progress: 0.7,
        isAppReady: true,
        triggerAscensionAtSec: 2.7,
      });
      const composed = composeFlightPose(AUTHORED_POSES.extendedFlight, flight);
      const solved = solveSkeleton(composed, {
        helixPhase: flight.helixPhase,
        railOcclusionActive: flight.railOcclusionActive,
      });
      for (let i = 1; i < solved.length; i += 1) {
        const p = solved[solved[i].parentIndex];
        const actualLen = Math.hypot(solved[i].x - p.x, solved[i].y - p.y);
        expect(Math.abs(actualLen - restLengths[i])).toBeLessThan(1e-5);
      }
    }
  });

  it("builds normalized LBS mesh weights summing to 1.0 and deforms world vertices + depth without NaN", () => {
    const mesh = buildDragonMesh(16, 9);
    for (const v of mesh.vertices) {
      expect(Math.abs(v.w0 + v.w1 + v.w2 - 1)).toBeLessThan(1e-5);
    }

    const outXY = new Float32Array(mesh.vertices.length * 2);
    const outDepth = new Float32Array(mesh.vertices.length);
    const ctrl = new CelestialFlightController(desktopVp, desktopRail);
    const flight = ctrl.scrubTo({ targetTimeSec: 1.8, progress: 0.6, isAppReady: true });
    const { pose } = evaluateChoreography({ timeSec: 1.8, mode: "intro", ascensionT: 0 });
    const composed = composeFlightPose(pose, flight);
    const bones = solveSkeleton(composed, {
      helixPhase: flight.helixPhase,
      railOcclusionActive: true,
    });

    deformMeshWorld(
      mesh,
      bones,
      composed,
      {
        rootScreenX: flight.x,
        rootScreenY: flight.y,
        baseFrameHeight: 300,
        perspectiveScale: flight.perspectiveScale,
      },
      outXY,
      outDepth,
    );

    for (let i = 0; i < outXY.length; i += 1) {
      expect(Number.isFinite(outXY[i])).toBe(true);
    }
    for (let i = 0; i < outDepth.length; i += 1) {
      expect(Number.isFinite(outDepth[i])).toBe(true);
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

describe("DragonLoader regression suite (Celestial Descent)", () => {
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

  it("completes full five-act cinematic on early readiness and cleanly unmounts with zero permanent loops", () => {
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

    // Advance smoothly across Acts I–V (~3.5s)
    act(() => {
      flushRaf(40, 110);
    });

    expect(container.querySelector(".imperial-curtain")).toBeNull();
    expect(rafQueue).toHaveLength(0);
    expect(onCurtain).toHaveBeenLastCalledWith(false);
    expect(window.sessionStorage.getItem(DRAGON_SESSION_KEY)).toBe("1");
  });

  it("supports immediate idempotent skip during any cinematic act and keeps skip outside progressbar", () => {
    for (const framesBeforeSkip of [1, 10, 25, 45]) {
      window.sessionStorage.clear();
      act(() => {
        root.render(<DragonLoader isAppReady={true} ignoreSessionStorage={true} />);
      });
      act(() => flushRaf(32, framesBeforeSkip));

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
      act(() => root.unmount());
      root = createRoot(container);
    }
  });

  it("does NOT flash static fallback poster when Canvas is available, and falls back gracefully when Canvas is null", () => {
    const mockCtx = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      clip: vi.fn(),
      transform: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      strokeRect: vi.fn(),
      setLineDash: vi.fn(),
      drawImage: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    } as unknown as CanvasRenderingContext2D;

    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(mockCtx);

    act(() => {
      root.render(<DragonLoader isAppReady={true} ignoreSessionStorage={true} />);
    });
    // Normal Canvas path must NOT display a static dragon poster before Act I starlight!
    expect(container.querySelector(".celestial-poster-fallback")).toBeNull();

    // Now test null Canvas 2D fallback + asset failure resilience
    act(() => root.unmount());
    root = createRoot(container);
    getContextSpy.mockReturnValue(null);

    act(() => {
      root.render(<DragonLoader isAppReady={true} ignoreSessionStorage={true} />);
    });

    const poster = container.querySelector<HTMLImageElement>(".celestial-poster-fallback");
    expect(poster).not.toBeNull();

    // Asset failure yields immediately to usable page content
    act(() => {
      poster?.dispatchEvent(new Event("error"));
    });
    expect(container.querySelector(".imperial-curtain")).toBeNull();
    getContextSpy.mockRestore();
  });

  it("enforces bounded readiness timeout when loading stalls so users are never trapped", () => {
    act(() => {
      root.render(
        <DragonLoader isAppReady={false} timeoutMs={1200} ignoreSessionStorage={true} />,
      );
    });
    act(() => flushRaf(40, 25));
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
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(null);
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
    getContextSpy.mockRestore();
  });
});
