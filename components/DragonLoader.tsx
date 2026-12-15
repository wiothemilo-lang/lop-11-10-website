"use client";

import { useEffect, useRef } from "react";
import { ClassLogo } from "./ClassLogo";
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
 * CELESTIAL DESCENT — The Guardian Awakens.
 *
 * Five-act cinematic summoning sequence built on the existing AAA 2.5D weighted-mesh dragon:
 * - Act I (Starlight): Distant star ignites high in a midnight-blue celestial sky.
 * - Act II (Skyfall): Accelerating golden shooting star dives diagonally with historical trail.
 * - Act III (Manifest): Sculpted bronze-gold dragon emerges head-first along the same trajectory.
 * - Act IV (Serpentine Rail Flight): Banks into the real DOM progress rail, weaves above/below
 *   with per-triangle far/near depth occlusion around the unified leading pearl, and hovers if stalled.
 * - Act V (Ascension & Dissolve): Captures live flight kinematics (zero snap), rises skyward,
 *   and dissolves cleanly into the landing page with zero permanent post-intro loops.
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

  // Escape key immediately skips during any cinematic act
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

  // Dev-only Director's Visual Laboratory (`?dragonLab=1`, stripped in production)
  if (process.env.NODE_ENV !== "production" && isDevLab) {
    return <DragonLab onExit={skip} />;
  }

  // Once settled, unmount completely — clean landing page with zero lingering loops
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
      ref={curtainRef}
      className={`imperial-curtain ${state === "transitioning" ? "is-transitioning" : ""}`}
      data-dragon-state={state}
      data-preview-transition={isDevTransitionPreview ? "true" : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={`Màn hình mở đầu Lớp ${classNameLabel}`}
    >
      {/* Full-Screen Shared Cinematic Coordinate Canvas (Sky -> Far Dragon -> Rail & Pearl -> Near Dragon) */}
      <CelestialDragonStage
        ref={stageRef}
        isMobile={isMobile}
        railElementRef={railTrackRef}
        onLayoutChange={handleLayoutChange}
        onCanvasActiveChange={setCanvasActive}
        onAssetError={handleAssetError}
      />

      {/* Quiet Editorial Foreground Chrome — recedes cleanly so the Celestial Descent commands the viewport */}
      <div className="imperial-curtain-chrome">
        <header className="imperial-header">
          <div className="imperial-brand-row">
            <ClassLogo size="md" alt={`Logo lớp ${classNameLabel}`} interactive={false} />
            <div className="imperial-brand-copy">
              <h1 className="imperial-brand-title">Lớp {classNameLabel}</h1>
              <span className="imperial-brand-sub">
                <span>{schoolName}</span>
                <span className="imperial-sub-sep" aria-hidden="true">
                  ·
                </span>
                <span className="imperial-nowrap">Niên khóa {cohort}</span>
              </span>
            </div>
          </div>
        </header>

        <div className="imperial-rail-anchor">
          <DragonProgress
            ref={progressRef}
            initialProgress={progress}
            isIndeterminate={!isAppReady}
            statusLabel={statusLabel}
            railTrackRef={railTrackRef}
            canvasHandlesRail={canvasActive}
          />
        </div>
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
