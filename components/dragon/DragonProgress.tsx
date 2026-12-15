"use client";

import { forwardRef, useImperativeHandle, useRef } from "react";

export interface DragonProgressHandle {
  /** Updates progress fill, leading pearl marker, and tabular numeral text directly without React re-renders. */
  setVisualProgress: (progress: number, statusText?: string) => void;
}

interface DragonProgressProps {
  initialProgress: number;
  /** True while app readiness is still pending (uses indeterminate ARIA semantics when exact network progress is unknown). */
  isIndeterminate: boolean;
  statusLabel: string;
}

/**
 * Refined Imperial-Gold Progress Rail.
 *
 * Strictly separates semantic `role="progressbar"` from external interactive controls
 * (like the Skip button), uses `tabular-nums`, and updates fill/readout via direct refs
 * to avoid per-frame React re-renders.
 */
export const DragonProgress = forwardRef<DragonProgressHandle, DragonProgressProps>(
  function DragonProgress({ initialProgress, isIndeterminate, statusLabel }, ref) {
    const clampedInit = Math.min(1, Math.max(0, initialProgress));
    const initPct = Math.round(clampedInit * 100);

    const barRoleRef = useRef<HTMLDivElement>(null);
    const fillRef = useRef<HTMLDivElement>(null);
    const beadRef = useRef<HTMLSpanElement>(null);
    const pctTextRef = useRef<HTMLSpanElement>(null);
    const statusTextRef = useRef<HTMLSpanElement>(null);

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
        if (barRoleRef.current) {
          if (barRoleRef.current.hasAttribute("aria-valuenow")) {
            barRoleRef.current.setAttribute("aria-valuenow", String(pct));
          }
          barRoleRef.current.setAttribute("aria-valuetext", `Tiến trình mở màn ${pct}%`);
        }
        if (nextStatus && statusTextRef.current && statusTextRef.current.textContent !== nextStatus) {
          statusTextRef.current.textContent = nextStatus;
        }
      },
    }));

    return (
      <div className="imperial-progress">
        <div
          ref={barRoleRef}
          className="imperial-rail"
          role="progressbar"
          aria-label="Tiến trình mở màn không gian ký ức lớp 11/10"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={isIndeterminate ? undefined : initPct}
          aria-valuetext={
            isIndeterminate ? statusLabel : `Tiến trình mở màn ${initPct}%`
          }
        >
          {/* Architectural end caps & hairline milestone ticks (25%, 50%, 75%) */}
          <span className="imperial-rail-cap is-left" aria-hidden="true" />
          <span className="imperial-rail-cap is-right" aria-hidden="true" />
          <span className="imperial-rail-tick" style={{ left: "25%" }} aria-hidden="true" />
          <span className="imperial-rail-tick" style={{ left: "50%" }} aria-hidden="true" />
          <span className="imperial-rail-tick" style={{ left: "75%" }} aria-hidden="true" />

          {/* Brushed antique-gold fill bar (GPU transform: scaleX) */}
          <div className="imperial-rail-track" aria-hidden="true">
            <div
              ref={fillRef}
              className="imperial-rail-fill"
              style={{ transform: `scaleX(${clampedInit.toFixed(4)})` }}
            />
          </div>

          {/* Leading pearl marker synchronized with dragon snout */}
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
          <span className="imperial-progress-readout">
            <span className="imperial-progress-caption">Mở màn</span>
            <span ref={pctTextRef} className="imperial-progress-pct">
              {String(initPct).padStart(2, "0")}%
            </span>
          </span>
        </div>
      </div>
    );
  },
);
