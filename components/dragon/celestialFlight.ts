/**
 * CELESTIAL DESCENT — Dedicated Cinematic Flight Controller (Refinement Pass 1–2).
 *
 * Pure TypeScript math & stateful simulation (zero DOM access, zero React dependencies).
 *
 * Five-Act cinematic summoning choreography:
 *   Act I   (starlight)    : Distant star ignites high in the upper-left celestial sky.
 *   Act II  (skyfall)      : Accelerating golden shooting star dives diagonally across the sky
 *                            (dramatic ~42° diagonal sweep on Desktop, Tablet, and Mobile).
 *   Act III (manifest)     : Sculpted bronze-gold dragon emerges head-first out of the meteor
 *                            along the exact same velocity vector.
 *   Act IV  (approachRail -> weave -> hover) : Dragon banks gracefully into the measured DOM
 *                            progress rail, weaves above & below with per-segment front/behind
 *                            depth occlusion around the unified leading pearl, keeping claws
 *                            clear of the readable status copy below, and hovers if stalled.
 *   Act V   (ascend -> dissolve) : Captures exact live flight state (zero snap!), gathers posture,
 *                            climbs heroically skyward inside the viewport frame, and dissolves
 *                            smoothly into golden mist.
 */

export type CinematicAct =
  | "starlight"
  | "skyfall"
  | "manifest"
  | "approachRail"
  | "weave"
  | "hover"
  | "ascend"
  | "dissolve";

export const CINEMATIC_ACT_LIST: ReadonlyArray<{ id: CinematicAct; label: string; sampleTimeSec: number }> = [
  { id: "starlight", label: "Act I · Starlight", sampleTimeSec: 0.14 },
  { id: "skyfall", label: "Act II · Skyfall", sampleTimeSec: 0.50 },
  { id: "manifest", label: "Act III · Manifest", sampleTimeSec: 0.82 },
  { id: "approachRail", label: "Act IV-a · Bank to Rail", sampleTimeSec: 1.12 },
  { id: "weave", label: "Act IV-b · Rail Weave", sampleTimeSec: 1.85 },
  { id: "hover", label: "Act IV-c · Stall Hover", sampleTimeSec: 2.55 },
  { id: "ascend", label: "Act V-a · Ascension", sampleTimeSec: 3.12 },
  { id: "dissolve", label: "Act V-b · Dissolve", sampleTimeSec: 3.68 },
];

export interface ViewportMetrics {
  width: number;
  height: number;
  isMobile: boolean;
}

export interface RailBounds {
  /** Left X coordinate of the progress rail track in viewport/canvas CSS pixels. */
  x: number;
  /** Vertical center Y coordinate of the progress rail track in viewport/canvas CSS pixels. */
  y: number;
  /** Width of the progress rail track in CSS pixels. */
  width: number;
  /** Height of the progress rail hit box in CSS pixels. */
  height: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface FlightHistorySample {
  x: number;
  y: number;
  angle: number;
  speed: number;
  depth: number;
  timeSec: number;
}

export interface FlightSnapshot {
  act: CinematicAct;
  timeSec: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  angle: number;
  turnRate: number;
  perspectiveScale: number;
  pearlX: number;
  pearlY: number;
  progress: number;
  starIntensity: number;
  manifestReveal: number;
  manifestGlow: number;
  rippleProgress: number;
  dragonOpacity: number;
  curtainOpacity: number;
  helixPhase: number;
  rootDepth: number;
  railOcclusionActive: boolean;
  ascendT: number;
  spineCurvature: readonly [number, number, number, number, number, number, number];
  history: readonly FlightHistorySample[];
  debugPathPoints: readonly Point2D[];
}

interface CubicBezier {
  p0: Point2D;
  p1: Point2D;
  p2: Point2D;
  p3: Point2D;
  lut: Float32Array;
  totalLength: number;
}

const LUT_STEPS = 48;
const MAX_HISTORY = 64;

export const ACT_STARLIGHT_END = 0.24;
export const ACT_SKYFALL_END = 0.64;
export const ACT_MANIFEST_END = 0.96;
export const ACT_APPROACH_END = 1.28;
export const ACT_ASCEND_DURATION = 0.92;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  const inv = 1 - c;
  return 1 - inv * inv * inv;
}

function easeInQuad(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c;
}

function easeInOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function evalCubicRaw(b: CubicBezier, t: number): Point2D {
  const u = 1 - t;
  const uu = u * u;
  const tt = t * t;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * b.p0.x + 3 * uu * t * b.p1.x + 3 * u * tt * b.p2.x + ttt * b.p3.x,
    y: uuu * b.p0.y + 3 * uu * t * b.p1.y + 3 * u * tt * b.p2.y + ttt * b.p3.y,
  };
}

function evalCubicTangentRaw(b: CubicBezier, t: number): Point2D {
  const u = 1 - t;
  return {
    x:
      3 * u * u * (b.p1.x - b.p0.x) +
      6 * u * t * (b.p2.x - b.p1.x) +
      3 * t * t * (b.p3.x - b.p2.x),
    y:
      3 * u * u * (b.p1.y - b.p0.y) +
      6 * u * t * (b.p2.y - b.p1.y) +
      3 * t * t * (b.p3.y - b.p2.y),
  };
}

function buildCubicBezier(p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D): CubicBezier {
  const lut = new Float32Array(LUT_STEPS + 1);
  const curve: CubicBezier = { p0, p1, p2, p3, lut, totalLength: 0 };
  let prev = p0;
  let accum = 0;
  lut[0] = 0;
  for (let i = 1; i <= LUT_STEPS; i += 1) {
    const pt = evalCubicRaw(curve, i / LUT_STEPS);
    accum += Math.hypot(pt.x - prev.x, pt.y - prev.y);
    lut[i] = accum;
    prev = pt;
  }
  curve.totalLength = accum || 1;
  return curve;
}

function sampleCubicArcLength(curve: CubicBezier, s: number): {
  x: number;
  y: number;
  tx: number;
  ty: number;
} {
  const targetDist = clamp(s, 0, 1) * curve.totalLength;
  let lo = 0;
  let hi = LUT_STEPS;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (curve.lut[mid] < targetDist) lo = mid;
    else hi = mid;
  }
  const segStart = curve.lut[lo];
  const segLen = curve.lut[hi] - segStart || 1;
  const frac = clamp((targetDist - segStart) / segLen, 0, 1);
  const t = (lo + frac) / LUT_STEPS;
  const pos = evalCubicRaw(curve, t);
  const tan = evalCubicTangentRaw(curve, t);
  const tanLen = Math.hypot(tan.x, tan.y) || 1;
  return {
    x: pos.x,
    y: pos.y,
    tx: tan.x / tanLen,
    ty: tan.y / tanLen,
  };
}

export function computeFallbackRailBounds(vp: ViewportMetrics): RailBounds {
  const width = Math.min(vp.isMobile ? vp.width * 0.88 : 680, vp.width * 0.88);
  const x = (vp.width - width) * 0.5;
  const y = vp.height * (vp.isMobile ? 0.72 : 0.7);
  return { x, y, width: Math.max(180, width), height: 16 };
}

export function mapProgressToRailPoint(rail: RailBounds, progress: number): Point2D {
  const clamped = clamp(progress, 0, 1);
  return {
    x: rail.x + rail.width * clamped,
    y: rail.y,
  };
}

interface CapturedAscentOrigin {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  scale: number;
  helixPhase: number;
  curve: CubicBezier;
}

export class CelestialFlightController {
  private viewport: ViewportMetrics;
  private rail: RailBounds;
  private skyfallCurve!: CubicBezier;
  private manifestCurve!: CubicBezier;
  private approachCurve!: CubicBezier;
  private debugPoints: Point2D[] = [];

  private timeSec = 0;
  private ascendElapsedSec = 0;
  private isAscending = false;
  private ascentOrigin: CapturedAscentOrigin | null = null;

  private curX = 0;
  private curY = 0;
  private curVx = 0;
  private curVy = 0;
  private curAngle = 0.48;
  private curTurnRate = 0;
  private curScale = 0.16;
  private curHelixPhase = 0.25;
  private curProgress = 0;
  private initialized = false;

  private history: FlightHistorySample[] = [];

  constructor(viewport: ViewportMetrics, rail?: RailBounds) {
    this.viewport = viewport;
    this.rail = rail ?? computeFallbackRailBounds(viewport);
    this.rebuildCurves();
    this.reset();
  }

  public setLayout(viewport: ViewportMetrics, rail?: RailBounds): void {
    const prevW = this.viewport.width || 1;
    const prevH = this.viewport.height || 1;
    this.viewport = viewport;
    this.rail = rail ?? computeFallbackRailBounds(viewport);
    this.rebuildCurves();

    if (this.initialized) {
      const rx = viewport.width / prevW;
      const ry = viewport.height / prevH;
      this.curX *= rx;
      this.curY *= ry;
      for (let i = 0; i < this.history.length; i += 1) {
        this.history[i].x *= rx;
        this.history[i].y *= ry;
      }
      if (this.ascentOrigin) {
        this.ascentOrigin.x *= rx;
        this.ascentOrigin.y *= ry;
        this.ascentOrigin.curve = this.buildAscentCurve(
          this.ascentOrigin.x,
          this.ascentOrigin.y,
          this.ascentOrigin.vx,
          this.ascentOrigin.vy,
        );
      }
    }
  }

  public reset(): void {
    this.timeSec = 0;
    this.ascendElapsedSec = 0;
    this.isAscending = false;
    this.ascentOrigin = null;
    this.curProgress = 0;
    this.curX = this.skyfallCurve.p0.x;
    this.curY = this.skyfallCurve.p0.y;
    this.curVx = 0;
    this.curVy = 0;
    this.curAngle = 0.48;
    this.curTurnRate = 0;
    this.curScale = 0.14;
    this.curHelixPhase = 0.35;
    this.history = [];
    this.initialized = true;
  }

  public beginAscension(): void {
    if (this.isAscending) return;
    this.isAscending = true;
    this.ascendElapsedSec = 0;
    this.ascentOrigin = {
      x: this.curX,
      y: this.curY,
      vx: this.curVx,
      vy: this.curVy,
      angle: this.curAngle,
      scale: this.curScale,
      helixPhase: this.curHelixPhase,
      curve: this.buildAscentCurve(this.curX, this.curY, this.curVx, this.curVy),
    };
  }

  public getIsAscending(): boolean {
    return this.isAscending;
  }

  public getAscendProgress(): number {
    return clamp(this.ascendElapsedSec / ACT_ASCEND_DURATION, 0, 1);
  }

  private rebuildCurves(): void {
    const { width: W, height: H, isMobile } = this.viewport;
    const { x: rx, y: ry, width: rw } = this.rail;

    // Pass 1 Refinement: Sweeping diagonal celestial skyfall across the upper heavens
    // (clearly angled ~38-45° on Desktop, Tablet, AND Mobile — never a vertical left-edge drop!)
    const starStart: Point2D = {
      x: isMobile ? W * 0.08 : W * 0.07,
      y: isMobile ? H * 0.15 : H * 0.11,
    };

    const manifestStart: Point2D = {
      x: isMobile ? W * 0.36 : Math.max(W * 0.25, rx + rw * 0.06),
      y: Math.max(H * 0.32, ry - H * (isMobile ? 0.26 : 0.28)),
    };

    const manifestEnd: Point2D = {
      x: isMobile ? W * 0.46 : rx + rw * 0.24,
      y: ry - H * (isMobile ? 0.12 : 0.13),
    };

    // Weave corridor centers slightly above rail.y so claws stay cleanly above status copy while
    // the serpentine body still crosses gracefully both above and below the illuminated rail!
    const weaveCenterY = ry - (isMobile ? 14 : 18);
    const weaveEntry: Point2D = {
      x: isMobile ? rx + rw * 0.36 : rx + rw * 0.34,
      y: weaveCenterY - (isMobile ? 14 : 20),
    };

    // Sweeping C1-continuous cubic Bézier descent
    this.skyfallCurve = buildCubicBezier(
      starStart,
      {
        x: lerp(starStart.x, manifestStart.x, 0.56) + W * (isMobile ? 0.06 : 0.05),
        y: starStart.y + H * 0.05,
      },
      {
        x: manifestStart.x - W * (isMobile ? 0.08 : 0.07),
        y: manifestStart.y - H * 0.06,
      },
      manifestStart,
    );

    const skyOutDx = manifestStart.x - this.skyfallCurve.p2.x;
    const skyOutDy = manifestStart.y - this.skyfallCurve.p2.y;
    this.manifestCurve = buildCubicBezier(
      manifestStart,
      { x: manifestStart.x + skyOutDx * 0.72, y: manifestStart.y + skyOutDy * 0.72 },
      { x: manifestEnd.x - W * 0.08, y: manifestEnd.y - H * 0.03 },
      manifestEnd,
    );

    const manOutDx = manifestEnd.x - this.manifestCurve.p2.x;
    const manOutDy = manifestEnd.y - this.manifestCurve.p2.y;
    this.approachCurve = buildCubicBezier(
      manifestEnd,
      { x: manifestEnd.x + manOutDx * 0.62, y: manifestEnd.y + manOutDy * 0.62 },
      { x: weaveEntry.x - rw * 0.08, y: weaveEntry.y + 8 },
      weaveEntry,
    );

    // Pre-sample debug trajectory polyline for Director's Lab
    const pts: Point2D[] = [];
    for (let i = 0; i <= 14; i += 1) {
      const p = sampleCubicArcLength(this.skyfallCurve, i / 14);
      pts.push({ x: p.x, y: p.y });
    }
    for (let i = 1; i <= 12; i += 1) {
      const p = sampleCubicArcLength(this.manifestCurve, i / 12);
      pts.push({ x: p.x, y: p.y });
    }
    for (let i = 1; i <= 10; i += 1) {
      const p = sampleCubicArcLength(this.approachCurve, i / 10);
      pts.push({ x: p.x, y: p.y });
    }
    const maxWeaveX = isMobile ? rx + rw * 0.7 : rx + rw * 0.9;
    const waveAmp = isMobile ? Math.min(22, H * 0.032) : Math.min(34, H * 0.048);
    for (let i = 1; i <= 22; i += 1) {
      const f = i / 22;
      const wx = lerp(weaveEntry.x, maxWeaveX, f);
      const wy = weaveCenterY + Math.sin(f * Math.PI * 2.5 - Math.PI * 0.5) * waveAmp;
      pts.push({ x: wx, y: wy });
    }
    this.debugPoints = pts;
  }

  private buildAscentCurve(startX: number, startY: number, vx: number, vy: number): CubicBezier {
    const { width: W, height: H, isMobile } = this.viewport;
    const speed = Math.hypot(vx, vy);
    const dirX = speed > 20 ? vx / speed : 0.9;
    const dirY = speed > 20 ? vy / speed : -0.22;
    const lead = Math.min(W * 0.14, Math.max(42, speed * 0.15));

    // Pass 1 Refinement: On mobile & narrow screens, climb heroically UPWARD within the viewport
    // rather than exiting sideways through the right border (prevents snout/head clipping!)
    const p0 = { x: startX, y: startY };
    const p1 = {
      x: Math.min(W * (isMobile ? 0.72 : 0.86), startX + Math.max(24, dirX * lead)),
      y: startY + clamp(dirY * lead, -H * 0.09, H * 0.04),
    };
    const p2 = {
      x: isMobile ? Math.min(W * 0.74, startX + W * 0.12) : Math.min(W * 0.94, startX + W * 0.18),
      y: Math.max(H * 0.12, startY - H * 0.42),
    };
    const p3 = {
      x: isMobile ? W * 0.78 : W * 1.02,
      y: -H * 0.15,
    };
    return buildCubicBezier(p0, p1, p2, p3);
  }

  public step(params: {
    dt: number;
    progress: number;
    isAppReady: boolean;
  }): FlightSnapshot {
    const dt = clamp(params.dt, 0.001, 0.05);
    this.timeSec += dt;
    this.curProgress = clamp(params.progress, 0, 1);

    const prevX = this.curX;
    const prevY = this.curY;
    const prevAngle = this.curAngle;

    let act: CinematicAct = "starlight";
    let targetX = this.curX;
    let targetY = this.curY;
    let targetAngle = this.curAngle;
    let targetScale = this.curScale;
    let starIntensity = 0;
    let manifestReveal = 0;
    let manifestGlow = 0;
    let rippleProgress = 0;
    let dragonOpacity = 0;
    let curtainOpacity = 1;
    let railOcclusionActive = false;
    let ascendT = 0;

    const { isMobile, height: H } = this.viewport;
    const rail = this.rail;
    const pearl = mapProgressToRailPoint(rail, this.curProgress);

    if (this.isAscending && this.ascentOrigin) {
      this.ascendElapsedSec += dt;
      ascendT = clamp(this.ascendElapsedSec / ACT_ASCEND_DURATION, 0, 1);
      act = ascendT < 0.72 ? "ascend" : "dissolve";
      const origin = this.ascentOrigin;

      if (ascendT < 0.2) {
        const g = easeInOutCubic(ascendT / 0.2);
        targetX = origin.x + g * (isMobile ? 6 : 12);
        targetY = origin.y + Math.sin(g * Math.PI) * 8 - g * 14;
        targetAngle = lerp(origin.angle, -0.36, g);
        targetScale = lerp(origin.scale, origin.scale * 1.03, g);
        dragonOpacity = 1;
        curtainOpacity = 1;
        starIntensity = g * 0.32;
      } else {
        const u = clamp((ascendT - 0.2) / 0.8, 0, 1);
        const arcS = easeInQuad(u) * 0.72 + u * 0.28;
        const pt = sampleCubicArcLength(origin.curve, arcS);
        targetX = pt.x;
        targetY = pt.y;
        const rawAngle = Math.atan2(pt.ty, Math.max(0.28, pt.tx));
        targetAngle = clamp(rawAngle, -0.76, 0.22);
        targetScale = lerp(origin.scale * 1.03, origin.scale * 0.74, easeInQuad(u));
        dragonOpacity = 1 - easeInQuad(clamp((u - 0.42) / 0.58, 0, 1));
        curtainOpacity = 1 - easeInOutCubic(clamp((u - 0.34) / 0.66, 0, 1));
        starIntensity = clamp(0.32 * (1 - u * 0.85), 0, 0.35);
      }

      manifestReveal = 1;
      manifestGlow = clamp(0.38 * (1 - ascendT * 0.6), 0, 0.45);
      this.curHelixPhase += dt * 2.4;
      railOcclusionActive = false;

      this.curX = targetX;
      this.curY = targetY;
      this.curAngle = targetAngle;
      this.curScale = targetScale;
    } else if (this.timeSec < ACT_STARLIGHT_END) {
      act = "starlight";
      const t = this.timeSec / ACT_STARLIGHT_END;
      starIntensity = easeOutCubic(t);
      targetX = this.skyfallCurve.p0.x + t * 10;
      targetY = this.skyfallCurve.p0.y + t * 6;
      targetAngle = 0.48;
      targetScale = 0.14;
      dragonOpacity = 0;
      manifestReveal = 0;
      this.curX = targetX;
      this.curY = targetY;
      this.curAngle = targetAngle;
      this.curScale = targetScale;
    } else if (this.timeSec < ACT_SKYFALL_END) {
      act = "skyfall";
      const t = (this.timeSec - ACT_STARLIGHT_END) / (ACT_SKYFALL_END - ACT_STARLIGHT_END);
      const s = 0.22 * t + 0.78 * t * t;
      const pt = sampleCubicArcLength(this.skyfallCurve, s);
      targetX = pt.x;
      targetY = pt.y;
      targetAngle = clamp(Math.atan2(pt.ty, Math.max(0.25, pt.tx)), -0.4, 0.68);
      targetScale = lerp(0.16, 0.56, easeInQuad(t));
      starIntensity = 1;
      manifestReveal = t > 0.86 ? ((t - 0.86) / 0.14) * 0.16 : 0;
      dragonOpacity = manifestReveal > 0 ? manifestReveal * 1.4 : 0;
      manifestGlow = t > 0.8 ? ((t - 0.8) / 0.2) * 0.85 : 0;
      this.curX = targetX;
      this.curY = targetY;
      this.curAngle = targetAngle;
      this.curScale = targetScale;
    } else if (this.timeSec < ACT_MANIFEST_END) {
      act = "manifest";
      const t = (this.timeSec - ACT_SKYFALL_END) / (ACT_MANIFEST_END - ACT_SKYFALL_END);
      const pt = sampleCubicArcLength(this.manifestCurve, t);
      targetX = pt.x;
      targetY = pt.y;
      targetAngle = clamp(Math.atan2(pt.ty, Math.max(0.28, pt.tx)), -0.32, 0.52);
      targetScale = lerp(0.56, isMobile ? 0.86 : 0.96, easeOutCubic(t));
      starIntensity = Math.max(0, 1 - easeOutCubic(t) * 0.94);
      manifestReveal = lerp(0.16, 1.0, easeOutCubic(t));
      dragonOpacity = clamp(0.22 + easeOutCubic(t) * 0.78, 0, 1);
      manifestGlow = Math.sin(t * Math.PI) * 0.92;
      rippleProgress = clamp(t * 1.12, 0, 1);
      this.curX = targetX;
      this.curY = targetY;
      this.curAngle = targetAngle;
      this.curScale = targetScale;
    } else if (this.timeSec < ACT_APPROACH_END) {
      act = "approachRail";
      const t = (this.timeSec - ACT_MANIFEST_END) / (ACT_APPROACH_END - ACT_MANIFEST_END);
      const pt = sampleCubicArcLength(this.approachCurve, t);
      targetX = pt.x;
      targetY = pt.y;
      targetAngle = clamp(Math.atan2(pt.ty, Math.max(0.3, pt.tx)), -0.3, 0.36);
      targetScale = lerp(isMobile ? 0.86 : 0.96, isMobile ? 0.92 : 1.0, easeOutCubic(t));
      starIntensity = Math.max(0, 0.06 * (1 - t));
      manifestReveal = 1;
      dragonOpacity = 1;
      manifestGlow = Math.max(0, 0.22 * (1 - t));
      rippleProgress = 0;
      railOcclusionActive = t > 0.35;
      this.curHelixPhase += dt * 3.1;
      this.curX = targetX;
      this.curY = targetY;
      this.curAngle = targetAngle;
      this.curScale = targetScale;
    } else {
      const isStalled = !params.isAppReady && this.curProgress >= 0.84;
      act = isStalled ? "hover" : "weave";

      const weaveElapsed = this.timeSec - ACT_APPROACH_END;
      const baseScale = isMobile ? 0.92 : 1.0;

      // Keep the entire dragon silhouette framed cleanly inside mobile AND desktop viewports
      // while guiding its sculpted snout directly toward/around the glowing pearl!
      const headLeadOffset = (isMobile ? 42 : 68) * baseScale;
      const minX = rail.x + rail.width * (isMobile ? 0.28 : 0.2);
      const maxX = rail.x + rail.width * (isMobile ? 0.66 : 0.88);
      const desiredX = clamp(
        pearl.x - headLeadOffset * (isStalled ? 0.85 : 0.65),
        minX,
        maxX,
      );

      const phaseSpeed = isStalled ? 2.25 : 3.25;
      this.curHelixPhase += dt * phaseSpeed;

      // Center weave slightly above rail.y so bottom claws stay above status copy while
      // spine & torso still weave dynamically above & below the glowing rail!
      const weaveCenterY = rail.y - (isMobile ? 14 : 18);
      const waveAmp = isMobile
        ? Math.min(22, H * 0.032)
        : Math.min(34, H * 0.048);
      const hoverDriftX = isStalled ? Math.sin(weaveElapsed * 1.45) * (isMobile ? 14 : 24) : 0;
      const weaveY =
        weaveCenterY +
        Math.sin(this.curHelixPhase) * waveAmp +
        Math.sin(this.curHelixPhase * 0.5 + 0.8) * (waveAmp * 0.22);

      const stiffness = isStalled ? 5.2 : 6.8;
      const blend = 1 - Math.exp(-stiffness * dt);
      this.curX = lerp(this.curX, desiredX + hoverDriftX, blend);
      this.curY = lerp(this.curY, weaveY, blend);

      const estVx = Math.max(95, (this.curX - prevX) / dt + (isStalled ? 135 : 215));
      const estVy = (this.curY - prevY) / dt;
      const desiredAngle = clamp(Math.atan2(estVy, estVx) * 0.72, -0.34, 0.34);
      this.curAngle = lerp(this.curAngle, desiredAngle, 1 - Math.exp(-9 * dt));

      const depthPerspective = Math.cos(this.curHelixPhase) * 0.032;
      this.curScale = lerp(this.curScale, baseScale + depthPerspective, blend);

      manifestReveal = 1;
      dragonOpacity = 1;
      starIntensity = 0;
      manifestGlow = 0.06 + Math.max(0, Math.cos(this.curHelixPhase)) * 0.1;
      railOcclusionActive = true;
    }

    const rawVx = (this.curX - prevX) / dt;
    const rawVy = (this.curY - prevY) / dt;
    this.curVx = lerp(this.curVx, rawVx, 0.45);
    this.curVy = lerp(this.curVy, rawVy, 0.45);
    const speed = Math.hypot(this.curVx, this.curVy);

    const rawTurnRate = clamp((this.curAngle - prevAngle) / dt, -5, 5);
    this.curTurnRate = lerp(this.curTurnRate, rawTurnRate, 0.35);

    const rootDepth = railOcclusionActive ? Math.cos(this.curHelixPhase) : 1;

    const lastSample = this.history[this.history.length - 1];
    const distFromLast = lastSample
      ? Math.hypot(this.curX - lastSample.x, this.curY - lastSample.y)
      : 999;
    if (!lastSample || distFromLast >= 3.0 || this.timeSec - lastSample.timeSec >= 0.015) {
      this.history.push({
        x: this.curX,
        y: this.curY,
        angle: this.curAngle,
        speed,
        depth: rootDepth,
        timeSec: this.timeSec,
      });
      if (this.history.length > MAX_HISTORY) {
        this.history.shift();
      }
    }

    const spineCurvature = this.computeHistoricalSpineCurvature();

    return {
      act,
      timeSec: this.timeSec,
      x: this.curX,
      y: this.curY,
      vx: this.curVx,
      vy: this.curVy,
      speed,
      angle: this.curAngle,
      turnRate: this.curTurnRate,
      perspectiveScale: this.curScale,
      pearlX: pearl.x,
      pearlY: pearl.y,
      progress: this.curProgress,
      starIntensity,
      manifestReveal,
      manifestGlow,
      rippleProgress,
      dragonOpacity,
      curtainOpacity,
      helixPhase: this.curHelixPhase,
      rootDepth,
      railOcclusionActive,
      ascendT,
      spineCurvature,
      history: this.history,
      debugPathPoints: this.debugPoints,
    };
  }

  public scrubTo(params: {
    targetTimeSec: number;
    progress: number;
    isAppReady: boolean;
    triggerAscensionAtSec?: number;
  }): FlightSnapshot {
    this.reset();
    const stepDt = 1 / 60;
    const total = Math.max(0.016, params.targetTimeSec);
    const steps = Math.min(480, Math.max(1, Math.ceil(total / stepDt)));
    const actualDt = total / steps;

    let snap!: FlightSnapshot;
    for (let i = 1; i <= steps; i += 1) {
      const simT = i * actualDt;
      if (
        params.triggerAscensionAtSec !== undefined &&
        simT >= params.triggerAscensionAtSec &&
        !this.isAscending
      ) {
        this.beginAscension();
      }
      const rampedProgress =
        simT < ACT_MANIFEST_END
          ? (simT / ACT_MANIFEST_END) * Math.min(0.24, params.progress)
          : lerp(
              Math.min(0.24, params.progress),
              params.progress,
              clamp((simT - ACT_MANIFEST_END) / 1.4, 0, 1),
            );
      snap = this.step({
        dt: actualDt,
        progress: rampedProgress,
        isAppReady: params.isAppReady,
      });
    }
    return snap;
  }

  private computeHistoricalSpineCurvature(): readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ] {
    const out: [number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0];
    const len = this.history.length;
    if (len < 3) return out;

    const offsets = [2, 5, 8, 12, 16, 21, 27];
    const gains = [0.24, 0.30, 0.32, 0.36, 0.40, 0.44, 0.48];
    let prevAngle = this.curAngle;

    for (let i = 0; i < 7; i += 1) {
      const idx = Math.max(0, len - 1 - offsets[i]);
      const sampleAngle = this.history[idx].angle;
      const delta = clamp((sampleAngle - prevAngle) * gains[i], -0.22, 0.22);
      out[i] = delta;
      prevAngle = sampleAngle;
    }

    return out;
  }
}
