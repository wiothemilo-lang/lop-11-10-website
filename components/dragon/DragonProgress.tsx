"use client";

import { forwardRef, useImperativeHandle, useRef, type RefObject } from "react";

export interface DragonProgressHandle {
  /** Updates progress fill, ARIA semantics, and tabular numeral text directly without React re-renders. */
  setVisualProgress: (progress: number, statusText?: string) => void;
}

interface DragonProgressProps {
  initialProgress: number;
  /** True while app readiness is still pending (uses indeterminate ARIA semantics when exact network progress is unknown). */
  isIndeterminate: boolean;
  statusLabel: string;
  /** Optional external ref to the semantic progress rail track so Canvas locks 1:1 to real DOM bounds. */
  railTrackRef?: RefObject<HTMLDivElement | null>;
  /** When true, the unified depth-sorted Canvas draws the illuminated rail & leading pearl (zero duplicate beads). */
  canvasHandlesRail?: boolean;
}

/**
 * Refined Imperial-Gold Progress Rail.
 *
 * Strictly separates semantic `role="progressbar"` from external interactive controls
 * (like the Skip button), uses `tabular-nums`, and coordinates 1:1 with the full-screen
 * Celestial Canvas so the dragon weaves seamlessly behind and in front of the actual rail.
 */
export const DragonProgress = forwardRef<DragonProgressHandle, DragonProgressProps>(
  function DragonProgress(
    { initialProgress, isIndeterminate, statusLabel, railTrackRef, canvasHandlesRail = false },
    ref,
  ) {
    const clampedInit = Math.min(1, Math.max(0, initialProgress));
    const initPct = Math.round(clampedInit * 100);

    const internalBarRef = useRef<HTMLDivElement | null>(null);
    const fillRef = useRef<HTMLDivElement>(null);
    const beadRef = useRef<HTMLSpanElement>(null);
    const pctTextRef = useRef<HTMLSpanElement>(null);
    const statusTextRef = useRef<HTMLSpanElement>(null);

    const assignRailRef = (node: HTMLDivElement | null) => {
      internalBarRef.current = node;
      if (railTrackRef) {
        (railTrackRef as { current: HTMLDivElement | null }).current = node;
      }
    };

    useImperativeHandle(ref, () => ({
      setVisualProgress(progress: number, nextStatus?: string) {
        const clamped = Math.min(1, Math.max(0, progress));
        const pct = Math.round(clamped * 100);
        if (fillRef.current) {
          fillRef.current.style.transform = `scaleX(${clamped.toFixed(4)})`;
        }
        if (beadRef.current) {
          beadRef.current.style.left = `${(clamped * 100).toFixed(2)}%`;
        }
        if (pctTextRef.current) {
          pctTextRef.current.textContent = `${String(pct).padStart(2, "0")}%`;
        }
        if (internalBarRef.current) {
          if (internalBarRef.current.hasAttribute("aria-valuenow")) {
            internalBarRef.current.setAttribute("aria-valuenow", String(pct));
          }
          internalBarRef.current.setAttribute("aria-valuetext", `Tiến trình mở màn ${pct}%`);
        }
        if (nextStatus && statusTextRef.current && statusTextRef.current.textContent !== nextStatus) {
          statusTextRef.current.textContent = nextStatus;
        }
      },
    }));

    return (
      <div className="imperial-progress">
        <div
          ref={assignRailRef}
          className={`imperial-rail ${canvasHandlesRail ? "is-canvas-driven" : ""}`}
          role="progressbar"
          aria-label="Tiến trình mở màn không gian ký ức lớp 11/10"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={isIndeterminate ? undefined : initPct}
          aria-valuetext={
            isIndeterminate ? statusLabel : `Tiến trình mở màn ${initPct}%`
          }
        >
          {/* Fallback DOM rail visuals — hidden cleanly when unified Canvas rail & pearl are active */}
          <span className="imperial-rail-cap is-left" aria-hidden="true" />
          <span className="imperial-rail-cap is-right" aria-hidden="true" />
          <span className="imperial-rail-tick" style={{ left: "25%" }} aria-hidden="true" />
          <span className="imperial-rail-tick" style={{ left: "50%" }} aria-hidden="true" />
          <span className="imperial-rail-tick" style={{ left: "75%" }} aria-hidden="true" />

          <div className="imperial-rail-track" aria-hidden="true">
            <div
              ref={fillRef}
              className="imperial-rail-fill"
              style={{ transform: `scaleX(${clampedInit.toFixed(4)})` }}
            />
          </div>

          <span
            ref={beadRef}
            className="imperial-rail-bead"
            style={{ left: `${(clampedInit * 100).toFixed(2)}%` }}
            aria-hidden="true"
          />
        </div>

        <div className="imperial-progress-meta">
          <span ref={statusTextRef} className="imperial-progress-status">
            {statusLabel}
          </span>
          <span ref={pctTextRef} className="imperial-progress-pct">
            {String(initPct).padStart(2, "0")}%
          </span>
        </div>
      </div>
    );
  },
);
