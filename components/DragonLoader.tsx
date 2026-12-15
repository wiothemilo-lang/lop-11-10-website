"use client";

import { useEffect, useRef, useState } from "react";
import { ClassLogo } from "@/components/ClassLogo";

type Phase = "loading" | "swooping" | "ambient";

interface DragonLoaderProps {
  classNameLabel?: string;
  schoolName?: string;
  theme?: "dark" | "light";
}

interface Point {
  x: number;
  y: number;
}

interface Ember {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  r: number;
  gold: boolean;
}

const SEGMENTS = 34;

/** Smooth cubic Bezier interpolation for the swoop-out flight curve. */
function cubicBezier(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

/**
 * Eastern Dragon Loading Progress Bar → Seamless Swoop into Ambient Page Background.
 *
 * - Phase 1 (`loading`): Articulated Eastern Dragon (Rồng Phương Đông) glides across the
 *   Imperial Gold progress bar (0% → 100%) chasing a luminous pearl with golden cloud dust.
 * - Phase 2 (`swooping`): At 100%, the curtain dissolves while the dragon banks off the
 *   progress rail in a graceful sweeping S-curve arc directly into the background layer.
 * - Phase 3 (`ambient`): Softens into an ethereal ink-gold background silhouette gliding
 *   serenely along a grand figure-8 orbit (30fps cap, auto-paused on hidden tab).
 */
export function DragonLoader({
  classNameLabel = "11/10",
  schoolName = "THPT Huỳnh Ngọc Huệ",
  theme = "dark",
}: DragonLoaderProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const phaseRef = useRef<Phase>("loading");
  const themeRef = useRef<"dark" | "light">(theme);

  const [phase, setPhase] = useState<Phase>("loading");
  const [progress, setProgress] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  const skipToAmbient = () => {
    phaseRef.current = "ambient";
    setProgress(100);
    setPhase("ambient");
  };

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) {
      phaseRef.current = "ambient";
      const id = window.requestAnimationFrame(() => {
        setReducedMotion(true);
        setPhase("ambient");
        setProgress(100);
      });
      return () => window.cancelAnimationFrame(id);
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const getBarGeometry = () => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (rect && rect.width > 40) {
        return {
          barW: rect.width,
          startX: rect.left,
          endX: rect.right,
          barY: rect.top + rect.height * 0.5,
        };
      }
      const barW = Math.min(540, width * 0.78);
      const startX = (width - barW) * 0.5;
      const barY = height * 0.52;
      return { barW, startX, endX: startX + barW, barY };
    };

    const { startX: initX, barY: initY } = getBarGeometry();
    const spine: Point[] = Array.from({ length: SEGMENTS }, (_, i) => ({
      x: initX - i * 8,
      y: initY,
    }));
    const embers: Ember[] = [];

    const LOAD_DURATION = 1850;
    const SWOOP_DURATION = 1150;
    const startTime = performance.now();
    let swoopStart = 0;
    let swoopP0: Point = { x: initX, y: initY };
    let ambientStart = 0;
    let ambientAngleOffset = 0;
    let lastDraw = 0;
    let rafId = 0;

    // Smooth figure-8 (lemniscate) flight coordinate in the page background
    const getAmbientPoint = (tSec: number): Point => {
      const a = width * 0.36;
      const b = height * 0.27;
      const cx = width * 0.52;
      const cy = height * 0.46;
      const ang = tSec * 0.32 + ambientAngleOffset;
      return {
        x: cx + Math.sin(ang) * a,
        y: cy + Math.sin(ang * 2) * b * 0.55 + Math.cos(ang * 0.7) * 28,
      };
    };

    const spawnEmber = (x: number, y: number, boost: number) => {
      if (embers.length > 52) return;
      embers.push({
        x: x + (Math.random() - 0.5) * 8,
        y: y + (Math.random() - 0.5) * 8,
        vx: (Math.random() - 0.5) * 0.55 * boost,
        vy: -(0.18 + Math.random() * 0.45) * boost,
        life: 0,
        maxLife: 32 + Math.random() * 28,
        r: 1.1 + Math.random() * 2.1,
        gold: Math.random() > 0.25,
      });
    };

    const updateSpine = (headX: number, headY: number, segLen: number, waveAmp: number, tSec: number) => {
      spine[0].x = headX;
      spine[0].y = headY;
      for (let i = 1; i < SEGMENTS; i += 1) {
        const prev = spine[i - 1];
        const curr = spine[i];
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        let nx = prev.x + (dx / dist) * segLen;
        let ny = prev.y + (dy / dist) * segLen;

        // Organic Eastern dragon lateral undulation along the body normal
        const px = -dy / dist;
        const py = dx / dist;
        const wave = Math.sin(tSec * 7.2 - i * 0.48) * waveAmp * Math.min(1, i / 5);
        nx += px * wave * 0.16;
        ny += py * wave * 0.16;

        curr.x = nx;
        curr.y = ny;
      }
    };

    const drawDragon = (
      tSec: number,
      alphaScale: number,
      bodyScale: number,
      showPearl: boolean,
      isLight: boolean,
    ) => {
      const goldPrimary = isLight ? "156, 109, 51" : "228, 184, 114";
      const goldBright = isLight ? "188, 134, 62" : "252, 232, 186";
      const indigoAccent = isLight ? "74, 96, 146" : "136, 166, 224";

      // 1. Soft atmospheric cloud aura behind the dragon
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(spine[0].x, spine[0].y);
      for (let i = 1; i < SEGMENTS - 1; i += 1) {
        const xc = (spine[i].x + spine[i + 1].x) * 0.5;
        const yc = (spine[i].y + spine[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(spine[i].x, spine[i].y, xc, yc);
      }
      ctx.strokeStyle = `rgba(${goldPrimary}, ${(0.14 * alphaScale).toFixed(3)})`;
      ctx.lineWidth = 22 * bodyScale;
      ctx.stroke();

      ctx.strokeStyle = `rgba(${indigoAccent}, ${(0.09 * alphaScale).toFixed(3)})`;
      ctx.lineWidth = 34 * bodyScale;
      ctx.stroke();
      ctx.restore();

      // 2. Flowing dorsal crest fins (vây lưng rồng phương Đông)
      ctx.save();
      for (let i = 2; i < SEGMENTS - 3; i += 2) {
        const p = spine[i];
        const prev = spine[i - 1];
        const ang = Math.atan2(prev.y - p.y, prev.x - p.x);
        const taper = 1 - i / SEGMENTS;
        const finLen = (9 + 6 * Math.sin(i * 0.45)) * taper * bodyScale;
        const nx = Math.cos(ang - Math.PI * 0.5);
        const ny = Math.sin(ang - Math.PI * 0.5);
        const bx = p.x - Math.cos(ang) * 5 * bodyScale;
        const by = p.y - Math.sin(ang) * 5 * bodyScale;

        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.quadraticCurveTo(
          p.x + nx * finLen * 0.9,
          p.y + ny * finLen * 0.9,
          bx + nx * finLen * 0.65,
          by + ny * finLen * 0.65,
        );
        ctx.strokeStyle = `rgba(${goldBright}, ${(0.62 * taper * alphaScale).toFixed(3)})`;
        ctx.lineWidth = Math.max(1, 2.2 * taper * bodyScale);
        ctx.stroke();
      }
      ctx.restore();

      // 3. Tapered segmented serpentine body + scales shimmer
      for (let i = SEGMENTS - 1; i >= 1; i -= 1) {
        const p1 = spine[i];
        const p0 = spine[i - 1];
        const ratio = i / SEGMENTS;
        // Full near chest/neck, gracefully tapering to flame-brush tail
        const radius =
          (i < 4 ? 7.2 + i * 0.7 : 9.4 * Math.pow(1 - ratio, 0.72) + 1.1) * bodyScale;

        const segGrad = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
        segGrad.addColorStop(0, `rgba(${goldBright}, ${(0.92 * alphaScale).toFixed(3)})`);
        segGrad.addColorStop(0.55, `rgba(${goldPrimary}, ${(0.82 * alphaScale).toFixed(3)})`);
        segGrad.addColorStop(1, `rgba(${indigoAccent}, ${(0.45 * alphaScale).toFixed(3)})`);

        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.strokeStyle = segGrad;
        ctx.lineWidth = radius * 1.45;
        ctx.lineCap = "round";
        ctx.stroke();

        // Subtle golden scale ridge highlight every 2 segments
        if (i % 2 === 0 && i < SEGMENTS - 4) {
          ctx.beginPath();
          ctx.arc(p0.x, p0.y, radius * 0.42, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${goldBright}, ${(0.42 * (1 - ratio) * alphaScale).toFixed(3)})`;
          ctx.fill();
        }
      }

      // 4. Tail flame plume (đuôi mây lửa Á Đông)
      const tail = spine[SEGMENTS - 1];
      const preTail = spine[SEGMENTS - 2];
      const tailAng = Math.atan2(tail.y - preTail.y, tail.x - preTail.x);
      ctx.save();
      ctx.translate(tail.x, tail.y);
      ctx.rotate(tailAng);
      for (const spread of [-0.35, 0, 0.35]) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        const len = (spread === 0 ? 18 : 12) * bodyScale;
        ctx.quadraticCurveTo(
          len * 0.55,
          Math.sin(tSec * 9 + spread * 4) * 5 * bodyScale,
          len * Math.cos(spread),
          len * Math.sin(spread),
        );
        ctx.strokeStyle = `rgba(${goldBright}, ${(0.65 * alphaScale).toFixed(3)})`;
        ctx.lineWidth = (spread === 0 ? 2.4 : 1.5) * bodyScale;
        ctx.lineCap = "round";
        ctx.stroke();
      }
      ctx.restore();

      // 5. Sculpted Eastern Dragon Head (Antlers, Mane, Twin Whiskers, Luminous Eye)
      const head = spine[0];
      const neck = spine[1];
      const headAng = Math.atan2(head.y - neck.y, head.x - neck.x);

      ctx.save();
      ctx.translate(head.x, head.y);
      ctx.rotate(headAng);

      // Swept deer-like antlers (sừng rồng)
      ctx.strokeStyle = `rgba(${goldBright}, ${(0.92 * alphaScale).toFixed(3)})`;
      ctx.lineWidth = 2 * bodyScale;
      ctx.lineCap = "round";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-2 * bodyScale, side * 4 * bodyScale);
        ctx.quadraticCurveTo(
          -12 * bodyScale,
          side * 12 * bodyScale,
          -22 * bodyScale,
          side * 15 * bodyScale,
        );
        ctx.stroke();
        // Antler fork tine
        ctx.beginPath();
        ctx.moveTo(-11 * bodyScale, side * 10 * bodyScale);
        ctx.lineTo(-15 * bodyScale, side * 17 * bodyScale);
        ctx.stroke();
      }

      // Flowing golden-indigo mane tufts (bờm rồng)
      ctx.strokeStyle = `rgba(${indigoAccent}, ${(0.65 * alphaScale).toFixed(3)})`;
      ctx.lineWidth = 1.6 * bodyScale;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-4 * bodyScale, side * 5 * bodyScale);
        ctx.quadraticCurveTo(
          -14 * bodyScale,
          side * (9 + Math.sin(tSec * 8) * 2) * bodyScale,
          -20 * bodyScale,
          side * 6 * bodyScale,
        );
        ctx.stroke();
      }

      // Snout & head crest
      ctx.beginPath();
      ctx.moveTo(-8 * bodyScale, -6.5 * bodyScale);
      ctx.quadraticCurveTo(4 * bodyScale, -7.5 * bodyScale, 15 * bodyScale, -2.5 * bodyScale);
      ctx.quadraticCurveTo(18 * bodyScale, 0, 14 * bodyScale, 3.2 * bodyScale);
      ctx.quadraticCurveTo(4 * bodyScale, 6.8 * bodyScale, -8 * bodyScale, 6.2 * bodyScale);
      ctx.closePath();
      const headGrad = ctx.createLinearGradient(-8 * bodyScale, 0, 16 * bodyScale, 0);
      headGrad.addColorStop(0, `rgba(${goldPrimary}, ${(0.95 * alphaScale).toFixed(3)})`);
      headGrad.addColorStop(1, `rgba(${goldBright}, ${(0.98 * alphaScale).toFixed(3)})`);
      ctx.fillStyle = headGrad;
      ctx.fill();

      // Twin flowing Eastern dragon whiskers (râu rồng dài uốn lượn)
      ctx.strokeStyle = `rgba(${goldBright}, ${(0.88 * alphaScale).toFixed(3)})`;
      ctx.lineWidth = 1.35 * bodyScale;
      for (const side of [-1, 1]) {
        const flutter = Math.sin(tSec * 9.5 + side) * 4.5 * bodyScale;
        ctx.beginPath();
        ctx.moveTo(11 * bodyScale, side * 2.5 * bodyScale);
        ctx.bezierCurveTo(
          20 * bodyScale,
          side * 9 * bodyScale + flutter,
          8 * bodyScale,
          side * 18 * bodyScale - flutter,
          -6 * bodyScale,
          side * 22 * bodyScale + flutter * 0.7,
        );
        ctx.stroke();
      }

      // Glowing Imperial Eye
      ctx.beginPath();
      ctx.arc(3.5 * bodyScale, -2.2 * bodyScale, 2.1 * bodyScale, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 250, 232, ${(0.98 * alphaScale).toFixed(3)})`;
      ctx.fill();

      // 6. Luminous Flaming Pearl (Châu Ngọc) floating ahead of snout during loading & swoop
      if (showPearl) {
        const px = 28 * bodyScale;
        const py = Math.sin(tSec * 6) * 2.5 * bodyScale;
        const pearlGrad = ctx.createRadialGradient(px, py, 1, px, py, 14 * bodyScale);
        pearlGrad.addColorStop(0, `rgba(255, 252, 240, ${(0.96 * alphaScale).toFixed(3)})`);
        pearlGrad.addColorStop(0.35, `rgba(${goldBright}, ${(0.72 * alphaScale).toFixed(3)})`);
        pearlGrad.addColorStop(1, `rgba(${goldPrimary}, 0)`);
        ctx.fillStyle = pearlGrad;
        ctx.beginPath();
        ctx.arc(px, py, 14 * bodyScale, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    };

    const drawEmbers = (alphaScale: number, isLight: boolean) => {
      const goldRgb = isLight ? "156, 109, 51" : "236, 194, 124";
      const blueRgb = isLight ? "82, 106, 162" : "152, 182, 236";
      for (let i = embers.length - 1; i >= 0; i -= 1) {
        const e = embers[i];
        e.x += e.vx;
        e.y += e.vy;
        e.life += 1;
        if (e.life >= e.maxLife) {
          embers.splice(i, 1);
          continue;
        }
        const fade = 1 - e.life / e.maxLife;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * fade, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${e.gold ? goldRgb : blueRgb}, ${(fade * 0.65 * alphaScale).toFixed(3)})`;
        ctx.fill();
      }
    };

    let lastPct = -1;

    const tick = (now: number) => {
      rafId = 0;
      if (document.hidden) return;

      const curPhase = phaseRef.current;
      const frameBudget = curPhase === "ambient" ? 1000 / 30 : 1000 / 60;
      if (now - lastDraw < frameBudget) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      lastDraw = now;

      ctx.clearRect(0, 0, width, height);
      const tSec = now * 0.001;
      const isLight = themeRef.current === "light";

      if (curPhase === "loading") {
        const raw = Math.min(1, (now - startTime) / LOAD_DURATION);
        const eased = easeInOutCubic(raw);
        const pct = Math.round(eased * 100);
        if (pct !== lastPct) {
          lastPct = pct;
          setProgress(pct);
        }

        const { startX, endX, barY } = getBarGeometry();
        const headX = startX + (endX - startX) * eased;
        const headY = barY + Math.sin(tSec * 8.5) * 6;

        updateSpine(headX, headY, 8.2, 6.5, tSec);
        if (Math.random() < 0.72) spawnEmber(spine[6].x, spine[6].y, 1.15);
        if (Math.random() < 0.45) spawnEmber(spine[18].x, spine[18].y, 0.8);

        drawEmbers(1, false);
        drawDragon(tSec, 1, 1, true, false);

        if (raw >= 1) {
          phaseRef.current = "swooping";
          swoopStart = now;
          swoopP0 = { x: headX, y: headY };
          setPhase("swooping");
        }
      } else if (curPhase === "swooping") {
        const raw = Math.min(1, (now - swoopStart) / SWOOP_DURATION);
        const eased = easeOutQuart(raw);
        const target = getAmbientPoint(0);

        // Sweeping Eastern S-curve: lifts right & upward, loops across the upper sky, dives smoothly into background orbit
        const p1: Point = { x: Math.min(width - 40, swoopP0.x + width * 0.2), y: swoopP0.y - height * 0.28 };
        const p2: Point = { x: width * 0.16, y: height * 0.12 };
        const pos = cubicBezier(swoopP0, p1, p2, target, eased);

        const bodyScale = 1 + eased * 0.25;
        const alphaScale = 1 - eased * (isLight ? 0.8 : 0.72);
        updateSpine(pos.x, pos.y, 8.2 + eased * 3.8, 9.5, tSec);
        if (Math.random() < 0.6) spawnEmber(spine[5].x, spine[5].y, 1.3);

        drawEmbers(alphaScale, isLight);
        drawDragon(tSec, alphaScale, bodyScale, raw < 0.7, isLight);

        if (raw >= 1) {
          phaseRef.current = "ambient";
          ambientStart = now;
          ambientAngleOffset = 0;
          setPhase("ambient");
        }
      } else {
        // Ambient persistent background flight — serene figure-8 orbit behind page content
        const elapsedSec = (now - ambientStart) * 0.001;
        const pos = getAmbientPoint(elapsedSec);
        const alphaScale = isLight ? 0.18 : 0.27;
        const scale = width < 768 ? 0.88 : 1.24;

        updateSpine(pos.x, pos.y, width < 768 ? 9.5 : 12.2, 8.5, tSec);
        if (Math.random() < 0.2) spawnEmber(spine[10].x, spine[10].y, 0.55);

        drawEmbers(alphaScale, isLight);
        drawDragon(tSec, alphaScale, scale, false, isLight);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    window.addEventListener("resize", resize, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  if (reducedMotion) return null;

  return (
    <>
      {/* Continuous Eastern Dragon Canvas: foreground during loading/swooping → settles into background */}
      <canvas
        ref={canvasRef}
        className={`dragon-canvas is-${phase}`}
        aria-hidden="true"
      />

      {/* Obsidian Silk Loading Curtain (dissolves seamlessly when dragon swoops into background) */}
      {phase !== "ambient" && (
        <div
          className={`dragon-curtain ${phase === "swooping" ? "is-fading" : ""}`}
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Đang mở không gian lớp 11/10"
        >
          <div className="dragon-curtain-inner">
            <div className="dragon-curtain-brand">
              <ClassLogo size="md" alt="" interactive={false} />
              <div className="dragon-curtain-text">
                <strong>Lớp {classNameLabel}.</strong>
                <span>{schoolName}</span>
              </div>
            </div>

            <div className="dragon-progress-wrap">
              <div ref={trackRef} className="dragon-progress-track">
                <div
                  className="dragon-progress-fill"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="dragon-progress-meta">
                <span>Đang mở không gian ký ức…</span>
                <strong>{String(progress).padStart(2, "0")}%</strong>
              </div>
            </div>
          </div>

          <button type="button" className="dragon-skip-btn" onClick={skipToAmbient}>
            Bỏ qua
          </button>
        </div>
      )}
    </>
  );
}
