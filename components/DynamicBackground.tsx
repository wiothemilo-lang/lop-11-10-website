"use client";

import { useEffect, useRef } from "react";

interface DynamicBackgroundProps {
  /** "landing" = rich full-bleed darkroom aurora + starlight; "forum" = subtler ambient backdrop */
  variant?: "landing" | "forum";
  /** Current visual theme so forum light mode stays crisp and legible */
  theme?: "dark" | "light";
  /** Pause expensive animations while a foreground overlay (e.g. DragonLoader curtain) is active */
  paused?: boolean;
}

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
  warm: boolean;
}

/**
 * Resource-optimized Dynamic Background (Aurora Mesh + Architectural Grid +
 * rAF-throttled Cursor Spotlight + Lightweight Starlight Canvas).
 *
 * Performance guarantees:
 * - Zero external dependencies (no WebGL/Three.js bundle overhead)
 * - CSS aurora layers animate strictly via GPU-composited `transform: translate3d`
 * - Canvas starlight capped at 30fps, DPR <= 1.5, <= 26 motes (14 on mobile)
 * - Auto-pauses when tab is hidden (`visibilitychange`), offscreen (`IntersectionObserver`),
 *   or when `prefers-reduced-motion: reduce` is active.
 */
export function DynamicBackground({
  variant = "landing",
  theme = "dark",
  paused = false,
}: DynamicBackgroundProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (paused) return;
    const root = rootRef.current;
    if (!root) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reducedMotion.matches) return;

    const isFinePointer = window.matchMedia("(pointer: fine)").matches;

    // 1. rAF-throttled cursor spotlight (zero React re-renders, desktop only)
    let spotRaf = 0;
    let targetX = 50;
    let targetY = 28;
    let currentX = 50;
    let currentY = 28;

    const tickSpot = () => {
      spotRaf = 0;
      currentX += (targetX - currentX) * 0.14;
      currentY += (targetY - currentY) * 0.14;
      root.style.setProperty("--spot-x", `${currentX.toFixed(2)}%`);
      root.style.setProperty("--spot-y", `${currentY.toFixed(2)}%`);
      if (Math.abs(targetX - currentX) > 0.15 || Math.abs(targetY - currentY) > 0.15) {
        spotRaf = window.requestAnimationFrame(tickSpot);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (document.hidden) return;
      targetX = (e.clientX / Math.max(window.innerWidth, 1)) * 100;
      targetY = (e.clientY / Math.max(window.innerHeight, 1)) * 100;
      if (!spotRaf) {
        spotRaf = window.requestAnimationFrame(tickSpot);
      }
    };

    if (isFinePointer) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
    }

    // 2. Ultra-lightweight 2D Canvas starlight dust (dark mode only)
    const canvas = canvasRef.current;
    if (!canvas || theme !== "dark") {
      return () => {
        if (isFinePointer) window.removeEventListener("pointermove", onPointerMove);
        if (spotRaf) window.cancelAnimationFrame(spotRaf);
      };
    }

    const ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
    if (!ctx) {
      return () => {
        if (isFinePointer) window.removeEventListener("pointermove", onPointerMove);
        if (spotRaf) window.cancelAnimationFrame(spotRaf);
      };
    }

    let width = 0;
    let height = 0;
    let dpr = 1;
    let motes: Mote[] = [];
    let animId = 0;
    let isVisible = true;
    let lastFrame = 0;
    const FRAME_INTERVAL = 1000 / 30; // Cap at 30fps for low battery/CPU draw

    const initMotes = () => {
      const isMobile = window.innerWidth < 768;
      const baseCount = variant === "landing" ? (isMobile ? 14 : 26) : isMobile ? 8 : 14;
      motes = Array.from({ length: baseCount }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.16,
        vy: -(0.08 + Math.random() * 0.18),
        r: 0.9 + Math.random() * 1.4,
        alpha: 0.18 + Math.random() * 0.36,
        phase: i * 0.7 + Math.random() * Math.PI * 2,
        warm: i % 3 !== 0,
      }));
    };

    const resize = () => {
      const rect = root.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      initMotes();
    };

    const draw = (now: number) => {
      animId = 0;
      if (!isVisible || document.hidden) return;
      if (now - lastFrame >= FRAME_INTERVAL) {
        lastFrame = now;
        ctx.clearRect(0, 0, width, height);
        const t = now * 0.0012;
        for (let i = 0; i < motes.length; i++) {
          const m = motes[i];
          m.x += m.vx;
          m.y += m.vy;
          if (m.y < -8) {
            m.y = height + 8;
            m.x = Math.random() * width;
          }
          if (m.x < -8) m.x = width + 8;
          if (m.x > width + 8) m.x = -8;

          const twinkle = 0.55 + 0.45 * Math.sin(t + m.phase);
          const a = m.alpha * twinkle;
          ctx.fillStyle = m.warm
            ? `rgba(218, 178, 118, ${a.toFixed(3)})`
            : `rgba(176, 198, 240, ${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      animId = window.requestAnimationFrame(draw);
    };

    const start = () => {
      if (!animId && isVisible && !document.hidden) {
        lastFrame = 0;
        animId = window.requestAnimationFrame(draw);
      }
    };

    const stop = () => {
      if (animId) {
        window.cancelAnimationFrame(animId);
        animId = 0;
      }
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    const observer = new IntersectionObserver(
      entries => {
        isVisible = entries[0]?.isIntersecting ?? true;
        if (isVisible) start();
        else stop();
      },
      { threshold: 0.01 },
    );

    resize();
    observer.observe(root);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("resize", resize, { passive: true });
    start();

    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", resize);
      if (isFinePointer) window.removeEventListener("pointermove", onPointerMove);
      if (spotRaf) window.cancelAnimationFrame(spotRaf);
    };
  }, [variant, theme, paused]);

  return (
    <div
      ref={rootRef}
      className={`dyn-bg dyn-bg-${variant} dyn-bg-${theme}`}
      aria-hidden="true"
    >
      <div className="dyn-bg-aurora dyn-bg-aurora-a" />
      <div className="dyn-bg-aurora dyn-bg-aurora-b" />
      <div className="dyn-bg-aurora dyn-bg-aurora-c" />
      <div className="dyn-bg-grid" />
      <div className="dyn-bg-spotlight" />
      {theme === "dark" && <canvas ref={canvasRef} className="dyn-bg-canvas" />}
    </div>
  );
}
