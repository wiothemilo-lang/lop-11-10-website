"use client";

import { useEffect, useMemo, useRef } from "react";
import { ClassLogo } from "./ClassLogo";
import { evaluateChoreography } from "./dragon/celestialPoses";
import { CelestialDragonStage } from "./dragon/CelestialDragonStage";
import { DragonLab } from "./dragon/DragonLab";
import { DragonProgress } from "./dragon/DragonProgress";
import { useDragonAnimation } from "./dragon/useDragonAnimation";
import "./dragon/dragon-loader.css";

export interface DragonLoaderProps {
  classNameLabel?: string;
  schoolName?: string;
  cohort?: string;
  theme?: "dark" | "light";
  /** Real application readiness signal from SSR or client Convex subscription. */
  isAppReady?: boolean;
  /** Maximum bounded wait before settling automatically. */
  timeoutMs?: number;
  /** Test helper to bypass sessionStorage once-per-session gating. */
  ignoreSessionStorage?: boolean;
  /** Fires whenever the blocking curtain mounts or dismisses (to coordinate `inert` & `DynamicBackground`). */
  onCurtainActiveChange?: (active: boolean) => void;
}

/**
 * CELESTIAL DRAGON — The Guardian of Memories.
 *
 * Orchestrates:
 * - Asset-first 2.5D Weighted-Mesh Skeletal Dragon (`CelestialDragonStage`)
 * - Decoupled authored pose-to-pose choreography (`celestialPoses.ts` + `celestialRig.ts`)
 * - Explicit state machine (`initializing -> loading -> completing -> transitioning -> settled`)
 * - Clean dissolution into the landing page (0 permanent post-intro animation loops)
 * - Accessible skip (`>= 44×44px`, Escape key), reduced-motion, and focus restoration
 */
export function DragonLoader({
  classNameLabel = "11/10",
  schoolName = "THPT Huỳnh Ngọc Huệ",
  cohort = "2025–2028",
  isAppReady = true,
  timeoutMs,
  ignoreSessionStorage = false,
  onCurtainActiveChange,
}: DragonLoaderProps) {
  const {
    state,
    showCurtain,
    progress,
    isMobile,
    isDevLab,
    isDevTransitionPreview,
    stageRef,
    progressRef,
    stageContainerRef,
    skip,
  } = useDragonAnimation({
    isAppReady,
    timeoutMs,
    ignoreSessionStorage,
    onCurtainActiveChange,
  });

  const skipBtnRef = useRef<HTMLButtonElement>(null);
  const wasCurtainVisible = useRef(showCurtain);

  // Restore keyboard focus cleanly to <main> landmark when curtain dismisses
  useEffect(() => {
    if (wasCurtainVisible.current && !showCurtain) {
      const mainLandmark = document.querySelector<HTMLElement>("main");
      if (mainLandmark && document.activeElement === document.body) {
        if (!mainLandmark.hasAttribute("tabindex")) {
          mainLandmark.setAttribute("tabindex", "-1");
        }
        mainLandmark.focus({ preventScroll: true });
      }
    }
    wasCurtainVisible.current = showCurtain;
  }, [showCurtain]);

  // Escape key immediately skips while curtain is active
  useEffect(() => {
    if (!showCurtain) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        skip();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showCurtain, skip]);

  const initialPose = useMemo(
    () =>
      evaluateChoreography({
        timeSec: 0,
        mode: "intro",
        ascensionT: 0,
        flightDrift: 0,
      }).pose,
    [],
  );

  // Dev-only Phase 10 Visual Development Laboratory (stripped in production)
  if (process.env.NODE_ENV !== "production" && isDevLab) {
    return <DragonLab onExit={skip} />;
  }

  // Phase 9: Once settled, unmount completely — clean landing page with zero lingering loops
  if (!showCurtain) {
    return null;
  }

  const statusLabel =
    state === "completing" || state === "transitioning"
      ? "Sẵn sàng mở trang…"
      : !isAppReady
        ? "Đang đồng bộ dữ liệu lớp…"
        : "Đang mở những trang ký ức…";

  return (
    <div
      className={`imperial-curtain ${state === "transitioning" ? "is-transitioning" : ""}`}
      data-dragon-state={state}
      data-preview-transition={isDevTransitionPreview ? "true" : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={`Màn hình mở đầu Lớp ${classNameLabel}`}
    >
      {/* Subtle atmospheric obsidian ink mist */}
      <div className="imperial-mist-layer" aria-hidden="true" />

      <div ref={stageContainerRef} className="imperial-curtain-shell">
        {/* Top Brand Crest & Editorial Typography */}
        <header className="imperial-header">
          <span className="imperial-eyebrow">Không gian ký ức</span>
          <div className="imperial-brand-row">
            <ClassLogo size="md" alt={`Logo lớp ${classNameLabel}`} interactive={false} />
            <div className="imperial-brand-copy">
              <h1 className="imperial-brand-title">Lớp {classNameLabel}</h1>
              <span className="imperial-brand-sub">
                {schoolName} · <span className="imperial-nowrap">Niên khóa {cohort}</span>
              </span>
            </div>
          </div>
        </header>

        {/* Main Visual Subject: AAA 2.5D Weighted-Mesh Celestial Dragon */}
        <div className="imperial-dragon-stage">
          <CelestialDragonStage
            ref={stageRef}
            isMobile={isMobile}
            initialPose={initialPose}
          />
        </div>

        {/* Minimal Imperial-Gold Progress Rail */}
        <DragonProgress
          ref={progressRef}
          initialProgress={progress}
          isIndeterminate={!isAppReady}
          statusLabel={statusLabel}
        />
      </div>

      {/* Accessible Skip Control — strictly outside role="progressbar", >= 44x44px */}
      <button
        ref={skipBtnRef}
        type="button"
        className="imperial-skip-btn"
        onClick={skip}
      >
        Bỏ qua
      </button>
    </div>
  );
}
