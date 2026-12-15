"use client";

import { useMemo } from "react";
import { computeDragonPose } from "./dragonGeometry";
import { DragonIllustration } from "./DragonIllustration";

interface DragonAmbientProps {
  theme: "dark" | "light";
  visible: boolean;
}

/**
 * Stage D (Rest): Serene, ultra-lightweight Imperial Dragon ink-wash watermark
 * settled into the page background after the introduction completes.
 *
 * Performance guarantee:
 * - ZERO continuous JavaScript `requestAnimationFrame` loops after the introduction!
 * - Uses a precomputed static anatomical vector pose (`useMemo`, computed once).
 * - On desktop (fine pointer, no reduced motion), applies a negligible CSS-only
 *   GPU breathing drift; on mobile and `prefers-reduced-motion`, completely static (0% CPU).
 * - Low restrained opacity so it never competes with photos, typography, or forum cards.
 */
export function DragonAmbient({ theme, visible }: DragonAmbientProps) {
  const restingPose = useMemo(
    () =>
      computeDragonPose({
        isMobile: false,
        progress: 0.92,
        timeSec: 1.4,
        ascension: 0,
      }),
    [],
  );

  if (!visible) return null;

  return (
    <div
      className={`dragon-ambient is-${theme}`}
      aria-hidden="true"
      data-testid="dragon-ambient"
    >
      <div className="dragon-ambient-figure">
        <DragonIllustration initialPose={restingPose} className="dragon-ambient-svg" />
      </div>
    </div>
  );
}
