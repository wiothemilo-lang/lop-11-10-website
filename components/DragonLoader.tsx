"use client";

import { useEffect, useMemo, useRef } from "react";
import { ClassLogo } from "./ClassLogo";
import { computeDragonPose } from "./dragon/dragonGeometry";
import { DragonIllustration } from "./dragon/DragonIllustration";
import { DragonProgress } from "./dragon/DragonProgress";
import { DragonAmbient } from "./dragon/DragonAmbient";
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
 * Imperial Dragon — Cinematic Ink & Gold Loading Experience Orchestrator.
 *
 * Coordinates:
 * - State machine (`initializing -> loading -> completing -> transitioning -> settled`)
 * - Handcrafted layered SVG Eastern Dragon (`DragonIllustration`)
 * - Imperial-Gold Progress Rail (`DragonProgress`) with separated accessible Skip control
 * - Restrained ambient resting dragon watermark (`DragonAmbient`, 0 JS loops after intro)
 * - Focus restoration upon dismissal
 */
export function DragonLoader({
  classNameLabel = "11/10",
  schoolName = "THPT Huỳnh Ngọc Huệ",
  cohort = "2025–2028",
  theme = "dark",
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
    isDevTransitionPreview,
    dragonRef,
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

  // Restore keyboard focus cleanly to <main> landmark without triggering an amber button outline on the navbar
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

  // Allow Escape key to skip immediately while curtain is active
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
      computeDragonPose({
        isMobile,
        progress: 0,
        timeSec: 0,
        ascension: 0,
      }),
    [isMobile],
  );

  const statusLabel =
    state === "completing" || state === "transitioning"
      ? "Sẵn sàng mở trang…"
      : !isAppReady
        ? "Đang đồng bộ dữ liệu lớp…"
        : "Đang mở những trang ký ức…";

  return (
    <>
      {/* Stage D: Serene ink-wash Eastern Dragon settled into the page background */}
      <DragonAmbient theme={theme} visible={state === "settled"} />

      {/* Stages A–C: Editorial Loading Curtain */}
      {showCurtain && (
        <div
          className={`imperial-curtain ${state === "transitioning" ? "is-transitioning" : ""}`}
          data-dragon-state={state}
          data-preview-transition={isDevTransitionPreview ? "true" : undefined}
          role="dialog"
          aria-modal="true"
          aria-label={`Màn hình mở đầu Lớp ${classNameLabel}`}
        >
          <div ref={stageContainerRef} className="imperial-curtain-shell">
            {/* 1–3. Crest & Editorial Typography */}
            <header className="imperial-header">
              <span className="imperial-eyebrow">Không gian ký ức</span>
              <div className="imperial-brand-row">
                <ClassLogo size="md" alt={`Logo lớp ${classNameLabel}`} interactive={false} />
                <div className="imperial-brand-copy">
                  <h1 className="imperial-brand-title">Lớp {classNameLabel}</h1>
                  <span className="imperial-brand-sub">
                    {schoolName} ·{" "}
                    <span className="imperial-nowrap">Niên khóa {cohort}</span>
                  </span>
                </div>
              </div>
            </header>

            {/* 4. Sculpted Imperial Eastern Dragon Illustration */}
            <div className="imperial-dragon-stage">
              <DragonIllustration ref={dragonRef} initialPose={initialPose} />
            </div>

            {/* 5–6. Refined Imperial-Gold Progress Rail & Status */}
            <DragonProgress
              ref={progressRef}
              initialProgress={progress}
              isIndeterminate={!isAppReady}
              statusLabel={statusLabel}
            />
          </div>

          {/* 7. Accessible Skip Control — strictly outside role="progressbar", >= 44x44px */}
          <button
            ref={skipBtnRef}
            type="button"
            className="imperial-skip-btn"
            onClick={skip}
          >
            Bỏ qua
          </button>
        </div>
      )}
    </>
  );
}
