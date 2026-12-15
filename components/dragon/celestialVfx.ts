/**
 * CELESTIAL DESCENT — Lightweight Object-Pooled Canvas 2D VFX System (Refinement Pass 2–3).
 *
 * Art direction (Taste Skill + Impeccable):
 * - Deep midnight-blue celestial sky (#040711 -> #0a1428), obsidian shadows, warm imperial gold
 *   (#e4bc6e / #f9e6ba), and soft ivory highlights — strictly zero violet/lavender, zero rainbow
 *   lens flares, zero random background twinkling.
 * - True continuous tapered polygon ribbon trails (ZERO overlapping cap joints or segmented tubes!):
 *   * Acts I–II: silk-tapered golden shooting-star comet ribbon following historical star samples.
 *   * Acts IV–V: delicate luminous trail anchored to the dragon's actual tail plume (`tailHistory`).
 * - Monotonically decaying layered volumetric midnight clouds pre-baked into a cached offscreen canvas.
 * - Pre-allocated object pool for velocity-trailing sparks (zero per-frame heap churn).
 * - Authoritative Celestial Progress Rail + unified Leading Golden Pearl sandwiched between
 *   far-side and near-side dragon mesh triangles for authentic depth occlusion.
 */

import type { FlightHistorySample, FlightSnapshot, RailBounds } from "./celestialFlight";

interface SparkParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  maxAge: number;
  depth: number;
  hueMix: number;
}

interface TailSample {
  x: number;
  y: number;
  depth: number;
}

interface StaticStar {
  nx: number;
  ny: number;
  radius: number;
  alpha: number;
}

const DESKTOP_POOL_SIZE = 76;
const MOBILE_POOL_SIZE = 36;
const MAX_TAIL_HISTORY = 38;

const STATIC_STARS: readonly StaticStar[] = [
  { nx: 0.08, ny: 0.09, radius: 1.1, alpha: 0.34 },
  { nx: 0.16, ny: 0.21, radius: 0.85, alpha: 0.24 },
  { nx: 0.23, ny: 0.11, radius: 1.0, alpha: 0.28 },
  { nx: 0.31, ny: 0.18, radius: 0.8, alpha: 0.20 },
  { nx: 0.41, ny: 0.08, radius: 1.15, alpha: 0.30 },
  { nx: 0.56, ny: 0.13, radius: 0.9, alpha: 0.25 },
  { nx: 0.64, ny: 0.07, radius: 1.2, alpha: 0.36 },
  { nx: 0.73, ny: 0.19, radius: 0.85, alpha: 0.22 },
  { nx: 0.81, ny: 0.10, radius: 1.1, alpha: 0.32 },
  { nx: 0.89, ny: 0.16, radius: 1.25, alpha: 0.38 },
  { nx: 0.93, ny: 0.28, radius: 0.9, alpha: 0.24 },
  { nx: 0.14, ny: 0.36, radius: 0.75, alpha: 0.16 },
  { nx: 0.86, ny: 0.38, radius: 0.85, alpha: 0.18 },
  { nx: 0.77, ny: 0.29, radius: 0.75, alpha: 0.20 },
  { nx: 0.28, ny: 0.28, radius: 0.8, alpha: 0.18 },
  { nx: 0.49, ny: 0.24, radius: 0.75, alpha: 0.17 },
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Draws a single seamless tapered polygon ribbon (ZERO segmented cap artifacts!) along `pts`
 * from `pts[0]` (pointed tail, alpha = 0) to `pts[n-1]` (luminous leading head).
 */
function drawTaperedRibbon(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<{ x: number; y: number }>,
  maxHalfWidth: number,
  tailColor: string,
  midColor: string,
  headColor: string,
): void {
  const n = pts.length;
  if (n < 3) return;

  const leftX = new Float32Array(n);
  const leftY = new Float32Array(n);
  const rightX = new Float32Array(n);
  const rightY = new Float32Array(n);

  for (let i = 0; i < n; i += 1) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;

    // Perpendicular normal
    const nx = -dy;
    const ny = dx;

    const frac = i / (n - 1); // 0 = oldest tail, 1 = leading head
    // Smooth comet taper: razor-thin tail -> full body near head -> softly rounded tip
    const tipPinch = frac > 0.94 ? 1 - ((frac - 0.94) / 0.06) * 0.35 : 1;
    const hw = maxHalfWidth * Math.pow(frac, 1.55) * tipPinch;

    leftX[i] = pts[i].x + nx * hw;
    leftY[i] = pts[i].y + ny * hw;
    rightX[i] = pts[i].x - nx * hw;
    rightY[i] = pts[i].y - ny * hw;
  }

  const grad = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[n - 1].x, pts[n - 1].y);
  grad.addColorStop(0, tailColor);
  grad.addColorStop(0.55, midColor);
  grad.addColorStop(1, headColor);

  ctx.beginPath();
  ctx.moveTo(leftX[0], leftY[0]);
  for (let i = 1; i < n; i += 1) {
    ctx.lineTo(leftX[i], leftY[i]);
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    ctx.lineTo(rightX[i], rightY[i]);
  }
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
}

export class CelestialVfxEngine {
  private pool: SparkParticle[];
  private maxParticles: number;
  private emitCursor = 0;
  private emitAccumulator = 0;
  private seed = 1337;

  private tailHistory: TailSample[] = [];
  private cloudCanvas: HTMLCanvasElement | null = null;
  private cloudW = 0;
  private cloudH = 0;
  private activeCount = 0;

  constructor(isMobile: boolean) {
    this.maxParticles = isMobile ? MOBILE_POOL_SIZE : DESKTOP_POOL_SIZE;
    this.pool = this.createPool(this.maxParticles);
  }

  private createPool(size: number): SparkParticle[] {
    const arr: SparkParticle[] = new Array(size);
    for (let i = 0; i < size; i += 1) {
      arr[i] = {
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 1.5,
        age: 0,
        maxAge: 0.6,
        depth: 1,
        hueMix: 0.5,
      };
    }
    return arr;
  }

  private nextRand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  public setMobile(isMobile: boolean): void {
    const nextMax = isMobile ? MOBILE_POOL_SIZE : DESKTOP_POOL_SIZE;
    if (nextMax !== this.maxParticles) {
      this.maxParticles = nextMax;
      this.pool = this.createPool(nextMax);
      this.emitCursor = 0;
      this.activeCount = 0;
    }
  }

  public reset(): void {
    for (let i = 0; i < this.pool.length; i += 1) {
      this.pool[i].active = false;
    }
    this.tailHistory = [];
    this.emitCursor = 0;
    this.emitAccumulator = 0;
    this.activeCount = 0;
    this.seed = 1337;
  }

  public getActiveParticleCount(): number {
    return this.activeCount;
  }

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    maxAge: number,
    depth: number,
    hueMix: number,
  ): void {
    const p = this.pool[this.emitCursor];
    this.emitCursor = (this.emitCursor + 1) % this.maxParticles;
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.size = size;
    p.age = 0;
    p.maxAge = maxAge;
    p.depth = depth;
    p.hueMix = hueMix;
  }

  /**
   * Populates realistic velocity-trailing sparks & tail ribbon when scrubbing or capturing a
   * paused preview frame (so DragonLab & deterministic previews match live motion!).
   */
  public warmForScrub(
    flight: FlightSnapshot,
    tailPoint: { x: number; y: number } | null,
  ): void {
    this.reset();
    const hist = flight.history;
    if (hist.length < 2) return;

    // Seed tail history offset cleanly behind the dragon's tail plume for Acts IV–V
    if (tailPoint && flight.manifestReveal > 0.35) {
      const offX = tailPoint.x - flight.x;
      const offY = tailPoint.y - flight.y;
      const startIdx = Math.max(0, hist.length - 28);
      for (let i = startIdx; i < hist.length; i += 1) {
        this.tailHistory.push({
          x: hist[i].x + offX,
          y: hist[i].y + offY,
          depth: hist[i].depth,
        });
      }
    }

    // Seed velocity-trailing sparks along the recent historical path
    const count =
      flight.act === "starlight"
        ? 4
        : flight.act === "skyfall"
          ? 24
          : flight.act === "manifest"
            ? 28
            : flight.act === "ascend" || flight.act === "dissolve"
              ? 26
              : 14;
    const stepBack = Math.min(hist.length - 1, 22);
    const offX = tailPoint && flight.manifestReveal > 0.4 ? tailPoint.x - flight.x : 0;
    const offY = tailPoint && flight.manifestReveal > 0.4 ? tailPoint.y - flight.y : 0;

    for (let i = 0; i < count; i += 1) {
      const frac = i / Math.max(1, count - 1);
      const idx = Math.max(0, hist.length - 1 - Math.floor(frac * stepBack));
      const s = hist[idx];
      const r1 = this.nextRand();
      const r2 = this.nextRand();
      const r3 = this.nextRand();
      const spread = flight.act === "manifest" ? 44 : 18 + frac * 18;
      this.spawnParticle(
        s.x + offX + (r1 - 0.5) * spread,
        s.y + offY + (r2 - 0.5) * spread,
        -flight.vx * 0.12,
        -flight.vy * 0.12,
        1.1 + r3 * 2.0,
        0.55,
        s.depth >= 0 ? 1 : -1,
        0.35 + r1 * 0.6,
      );
      const p = this.pool[(this.emitCursor - 1 + this.maxParticles) % this.maxParticles];
      p.age = frac * 0.36;
    }
    this.activeCount = count;
  }

  public update(
    dt: number,
    flight: FlightSnapshot,
    tailPoint: { x: number; y: number } | null,
  ): void {
    const stepDt = clamp(dt, 0.001, 0.05);

    // Track dragon tail plume world path once dragon is manifested
    if (tailPoint && flight.manifestReveal > 0.35) {
      const last = this.tailHistory[this.tailHistory.length - 1];
      if (!last || Math.hypot(tailPoint.x - last.x, tailPoint.y - last.y) >= 3) {
        this.tailHistory.push({
          x: tailPoint.x,
          y: tailPoint.y,
          depth: flight.rootDepth,
        });
        if (this.tailHistory.length > MAX_TAIL_HISTORY) {
          this.tailHistory.shift();
        }
      }
    } else if (flight.act === "starlight") {
      this.tailHistory = [];
    }

    // 1. Advance existing pooled particles
    let alive = 0;
    for (let i = 0; i < this.pool.length; i += 1) {
      const p = this.pool[i];
      if (!p.active) continue;
      p.age += stepDt;
      if (p.age >= p.maxAge) {
        p.active = false;
        continue;
      }
      const drag = Math.exp(-2.2 * stepDt);
      p.vx *= drag;
      p.vy = p.vy * drag - 10 * stepDt;
      p.x += p.vx * stepDt;
      p.y += p.vy * stepDt;
      alive += 1;
    }

    // 2. Velocity-dependent emission tied strictly to star core, manifestation, or tail plume
    const speedFactor = clamp(flight.speed / 420, 0.3, 2.2);
    let rate = 0;
    if (flight.act === "skyfall") rate = 56 * speedFactor;
    else if (flight.act === "manifest") rate = 64;
    else if (flight.act === "approachRail" || flight.act === "weave") rate = 26 * speedFactor;
    else if (flight.act === "hover") rate = 14;
    else if (flight.act === "ascend") rate = 48 * speedFactor;
    else if (flight.act === "dissolve") rate = 30 * (1 - flight.ascendT * 0.55);

    this.emitAccumulator += rate * stepDt;
    const emitCount = Math.min(6, Math.floor(this.emitAccumulator));
    this.emitAccumulator -= emitCount;

    for (let k = 0; k < emitCount; k += 1) {
      const r1 = this.nextRand();
      const r2 = this.nextRand();
      const r3 = this.nextRand();

      if (flight.act === "skyfall") {
        const vx = -flight.vx * (0.14 + r3 * 0.14) + (r1 - 0.5) * 44;
        const vy = -flight.vy * (0.14 + r3 * 0.14) + (r2 - 0.5) * 44;
        this.spawnParticle(
          flight.x + (r1 - 0.5) * 12,
          flight.y + (r2 - 0.5) * 12,
          vx,
          vy,
          1.1 + r3 * 2.1,
          0.32 + r1 * 0.36,
          1,
          0.55 + r2 * 0.45,
        );
      } else if (flight.act === "manifest") {
        const theta = r1 * Math.PI * 2;
        const spd = 34 + r2 * 105;
        this.spawnParticle(
          flight.x + Math.cos(theta) * (8 + r3 * 24),
          flight.y + Math.sin(theta) * (8 + r3 * 18),
          Math.cos(theta) * spd - flight.vx * 0.08,
          Math.sin(theta) * spd - flight.vy * 0.08,
          1.2 + r3 * 2.0,
          0.42 + r2 * 0.38,
          r3 > 0.5 ? 1 : -1,
          0.35 + r1 * 0.6,
        );
      } else {
        const srcX = tailPoint ? tailPoint.x : flight.x;
        const srcY = tailPoint ? tailPoint.y : flight.y;
        const spread = flight.act === "ascend" || flight.act === "dissolve" ? 22 : 14;
        this.spawnParticle(
          srcX + (r1 - 0.5) * spread,
          srcY + (r2 - 0.5) * spread,
          -flight.vx * 0.1 + (r1 - 0.5) * 32,
          -flight.vy * 0.1 + (r2 - 0.5) * 26 - 8,
          1.0 + r3 * 1.8,
          0.45 + r2 * 0.42,
          flight.rootDepth >= 0 ? 1 : -1,
          0.25 + r1 * 0.65,
        );
      }
      alive = Math.min(this.maxParticles, alive + 1);
    }

    this.activeCount = alive;
  }

  /**
   * Pre-renders soft layered volumetric midnight-navy clouds with monotonically decaying
   * radial stops (Pass 3 fix: completely eliminates center oval ring artifact!).
   */
  private ensureCloudCache(w: number, h: number): void {
    if (typeof document === "undefined") return;
    const targetW = Math.max(320, Math.round(w * 0.55));
    const targetH = Math.max(200, Math.round(h * 0.55));
    if (
      this.cloudCanvas &&
      Math.abs(this.cloudW - targetW) < 24 &&
      Math.abs(this.cloudH - targetH) < 24
    ) {
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, targetW, targetH);

    const puffs: Array<{
      x: number;
      y: number;
      rx: number;
      ry: number;
      r: number;
      g: number;
      b: number;
      a: number;
    }> = [
      // Upper-left & upper-right midnight celestial cloud banks
      { x: 0.16, y: 0.24, rx: 0.36, ry: 0.16, r: 16, g: 30, b: 56, a: 0.42 },
      { x: 0.48, y: 0.18, rx: 0.40, ry: 0.14, r: 14, g: 26, b: 50, a: 0.34 },
      { x: 0.82, y: 0.28, rx: 0.38, ry: 0.17, r: 18, g: 33, b: 60, a: 0.38 },
      // Lower atmospheric ink clouds anchoring the progress horizon
      { x: 0.24, y: 0.78, rx: 0.44, ry: 0.19, r: 12, g: 22, b: 42, a: 0.44 },
      { x: 0.76, y: 0.82, rx: 0.46, ry: 0.18, r: 14, g: 25, b: 46, a: 0.40 },
      // Delicate off-center warm celestial horizon haze (strictly monotonic decay!)
      { x: 0.36, y: 0.48, rx: 0.34, ry: 0.16, r: 178, g: 136, b: 68, a: 0.045 },
      { x: 0.68, y: 0.42, rx: 0.32, ry: 0.15, r: 168, g: 128, b: 64, a: 0.038 },
    ];

    for (const p of puffs) {
      const cx = p.x * targetW;
      const cy = p.y * targetH;
      const rad = Math.max(p.rx * targetW, p.ry * targetH);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, (p.ry * targetH) / (p.rx * targetW));
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rad);
      grad.addColorStop(0, `rgba(${p.r}, ${p.g}, ${p.b}, ${p.a.toFixed(3)})`);
      grad.addColorStop(0.45, `rgba(${p.r}, ${p.g}, ${p.b}, ${(p.a * 0.45).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${p.r}, ${p.g}, ${p.b}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    this.cloudCanvas = canvas;
    this.cloudW = targetW;
    this.cloudH = targetH;
  }

  public drawBackdrop(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    flight: FlightSnapshot,
    enableVfx: boolean,
  ): void {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#040711");
    sky.addColorStop(0.45, "#081022");
    sky.addColorStop(0.82, "#070b15");
    sky.addColorStop(1, "#040509");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    if (!enableVfx) return;

    // Restrained atmospheric golden glow tracking the active celestial presence
    const glowStrength =
      flight.act === "skyfall" || flight.act === "manifest"
        ? 0.13
        : flight.act === "ascend"
          ? 0.11
          : 0.07;
    const auraR = Math.max(w, h) * 0.4;
    const aura = ctx.createRadialGradient(flight.x, flight.y, 4, flight.x, flight.y, auraR);
    aura.addColorStop(0, `rgba(222, 178, 96, ${glowStrength.toFixed(3)})`);
    aura.addColorStop(0.42, `rgba(148, 114, 58, ${(glowStrength * 0.32).toFixed(3)})`);
    aura.addColorStop(1, "rgba(8, 14, 28, 0)");
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    for (let i = 0; i < STATIC_STARS.length; i += 1) {
      const s = STATIC_STARS[i];
      ctx.fillStyle = `rgba(244, 236, 218, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(s.nx * w, s.ny * h, s.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    this.ensureCloudCache(w, h);
    if (this.cloudCanvas) {
      const drift1 = (flight.timeSec * 9) % (w * 0.14);
      const drift2 = (flight.timeSec * -6) % (w * 0.1);
      ctx.save();
      ctx.globalAlpha = 0.88;
      ctx.drawImage(this.cloudCanvas, -w * 0.08 + drift1, -h * 0.04, w * 1.18, h * 1.08);
      ctx.globalAlpha = 0.45;
      ctx.drawImage(this.cloudCanvas, -w * 0.06 + drift2, h * 0.03, w * 1.14, h * 1.02);
      ctx.restore();
    }
  }

  /**
   * Draws silky, continuous tapered celestial ribbons (ZERO segmented cap bands!):
   * - Acts I–II (`starlight`, `skyfall`): golden shooting-star comet + braided silk filament
   *   following the actual star trajectory `flight.history`.
   * - Acts III–V (`manifest`, `approachRail`, `weave`, `hover`, `ascend`, `dissolve`):
   *   refined silk golden mist flowing strictly from the dragon's fiery tail plume (`tailHistory`).
   */
  public drawHistoricalTrail(
    ctx: CanvasRenderingContext2D,
    history: readonly FlightHistorySample[],
    flight: FlightSnapshot,
    layer: "far" | "near",
  ): void {
    const isCometPhase = flight.act === "starlight" || flight.act === "skyfall";
    const isManifest = flight.act === "manifest";
    const isAscend = flight.act === "ascend" || flight.act === "dissolve";

    if (isCometPhase || isManifest) {
      // Comet trail renders in the near pass during Skyfall, fading softly as dragon manifests
      if (layer !== "near" || history.length < 3) return;
      const fade = isManifest ? clamp(1 - (flight.manifestReveal - 0.15) * 1.25, 0, 1) : 1;
      if (fade <= 0.02) return;

      const slice = history.slice(-34);
      ctx.save();
      ctx.globalAlpha *= fade;

      // Wide soft atmospheric golden wake
      drawTaperedRibbon(
        ctx,
        slice,
        15,
        "rgba(202, 152, 66, 0)",
        "rgba(222, 174, 86, 0.24)",
        "rgba(248, 222, 154, 0.56)",
      );
      // Mid imperial-gold energy body
      drawTaperedRibbon(
        ctx,
        slice,
        6.5,
        "rgba(226, 182, 96, 0)",
        "rgba(244, 210, 132, 0.55)",
        "rgba(255, 246, 214, 0.92)",
      );
      // Razor-sharp warm ivory-white shooting star core
      drawTaperedRibbon(
        ctx,
        slice,
        2.4,
        "rgba(255, 250, 232, 0)",
        "rgba(255, 250, 234, 0.72)",
        "rgba(255, 254, 248, 0.98)",
      );

      // Single continuous braided silk filament (one path, zero cap joints!)
      if (slice.length >= 4) {
        const g = ctx.createLinearGradient(
          slice[0].x,
          slice[0].y,
          slice[slice.length - 1].x,
          slice[slice.length - 1].y,
        );
        g.addColorStop(0, "rgba(244, 212, 138, 0)");
        g.addColorStop(0.55, "rgba(248, 222, 158, 0.35)");
        g.addColorStop(1, "rgba(255, 248, 224, 0.65)");
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        for (let i = 0; i < slice.length; i += 1) {
          const frac = i / (slice.length - 1);
          const perpX = -Math.sin(slice[i].angle);
          const perpY = Math.cos(slice[i].angle);
          const wave = Math.sin(frac * 9 - flight.timeSec * 14) * (1 - frac * 0.75) * 9;
          const px = slice[i].x + perpX * wave;
          const py = slice[i].y + perpY * wave;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    // Acts IV & V: Delicate luminous ribbon anchored strictly to the dragon's tail plume!
    if (this.tailHistory.length < 4) return;
    const latestDepth = this.tailHistory[this.tailHistory.length - 1].depth;
    if (flight.railOcclusionActive) {
      if (layer === "far" && latestDepth >= 0) return;
      if (layer === "near" && latestDepth < 0) return;
    } else if (layer !== "far") {
      return;
    }

    const tailFade = isAscend ? clamp(1 - flight.ascendT * 0.55, 0.15, 0.95) : 0.72;
    const maxW = isAscend ? 8.5 : 5.2;

    ctx.save();
    ctx.globalAlpha *= tailFade;
    drawTaperedRibbon(
      ctx,
      this.tailHistory,
      maxW,
      "rgba(206, 158, 72, 0)",
      "rgba(226, 180, 94, 0.22)",
      "rgba(248, 224, 158, 0.48)",
    );
    drawTaperedRibbon(
      ctx,
      this.tailHistory,
      maxW * 0.34,
      "rgba(255, 244, 212, 0)",
      "rgba(255, 244, 212, 0.34)",
      "rgba(255, 250, 232, 0.76)",
    );
    ctx.restore();
  }

  public drawStarlightCore(ctx: CanvasRenderingContext2D, flight: FlightSnapshot): void {
    if (flight.starIntensity <= 0.01) return;

    const inten = flight.starIntensity;
    const isSkyfall = flight.act === "skyfall";
    const coreR = isSkyfall ? 20 : 13 + inten * 11;
    const rayLen = (isSkyfall ? 66 : 46) * inten;

    ctx.save();
    ctx.translate(flight.x, flight.y);

    const halo = ctx.createRadialGradient(0, 0, 1, 0, 0, coreR * 3.0);
    halo.addColorStop(0, `rgba(255, 252, 240, ${(0.96 * inten).toFixed(3)})`);
    halo.addColorStop(0.22, `rgba(246, 214, 142, ${(0.66 * inten).toFixed(3)})`);
    halo.addColorStop(0.55, `rgba(202, 152, 68, ${(0.20 * inten).toFixed(3)})`);
    halo.addColorStop(1, "rgba(202, 152, 68, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, coreR * 3.0, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(flight.angle * 0.22);
    const drawSpike = (len: number, thickness: number, alpha: number) => {
      const grad = ctx.createLinearGradient(-len, 0, len, 0);
      grad.addColorStop(0, "rgba(255, 244, 210, 0)");
      grad.addColorStop(0.45, `rgba(255, 244, 210, ${(alpha * 0.72).toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(255, 253, 246, ${alpha.toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(255, 244, 210, ${(alpha * 0.72).toFixed(3)})`);
      grad.addColorStop(1, "rgba(255, 244, 210, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-len, 0);
      ctx.quadraticCurveTo(0, -thickness, len, 0);
      ctx.quadraticCurveTo(0, thickness, -len, 0);
      ctx.fill();
    };

    drawSpike(rayLen * 1.15, 2.0, 0.9 * inten);
    ctx.rotate(Math.PI * 0.5);
    drawSpike(rayLen * 0.75, 1.6, 0.78 * inten);

    ctx.fillStyle = `rgba(255, 254, 248, ${(0.98 * inten).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, isSkyfall ? 4.8 : 3.4 * inten + 1, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  public drawManifestationAura(ctx: CanvasRenderingContext2D, flight: FlightSnapshot): void {
    if (flight.manifestGlow <= 0.01 && flight.rippleProgress <= 0.01) return;

    ctx.save();
    if (flight.manifestGlow > 0.01) {
      const r = 125 * flight.perspectiveScale + 50;
      const g = ctx.createRadialGradient(flight.x, flight.y, 4, flight.x, flight.y, r);
      g.addColorStop(0, `rgba(250, 224, 158, ${(flight.manifestGlow * 0.30).toFixed(3)})`);
      g.addColorStop(0.5, `rgba(206, 156, 74, ${(flight.manifestGlow * 0.12).toFixed(3)})`);
      g.addColorStop(1, "rgba(206, 156, 74, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(flight.x, flight.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (flight.rippleProgress > 0.01 && flight.rippleProgress < 0.99) {
      const rp = flight.rippleProgress;
      const radius = 26 + rp * 180;
      const alpha = (1 - rp) * (1 - rp) * 0.52;
      ctx.strokeStyle = `rgba(246, 218, 150, ${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.8, (1 - rp) * 2.5);
      ctx.beginPath();
      ctx.arc(flight.x, flight.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      if (rp > 0.12) {
        const rp2 = (rp - 0.12) / 0.88;
        const alpha2 = (1 - rp2) * (1 - rp2) * 0.28;
        ctx.strokeStyle = `rgba(255, 244, 214, ${alpha2.toFixed(3)})`;
        ctx.lineWidth = Math.max(0.5, (1 - rp2) * 1.3);
        ctx.beginPath();
        ctx.arc(flight.x, flight.y, 16 + rp2 * 134, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  public drawCelestialRailAndPearl(
    ctx: CanvasRenderingContext2D,
    rail: RailBounds,
    flight: FlightSnapshot,
  ): void {
    const { x, y, width } = rail;
    if (width < 20) return;

    const progress = clamp(flight.progress, 0, 1);
    const fillW = width * progress;
    const pearlX = x + fillW;
    const pearlY = y;

    const railAlpha =
      flight.act === "dissolve" || flight.act === "ascend"
        ? clamp(1 - flight.ascendT * 0.85, 0, 1)
        : 1;
    if (railAlpha <= 0.01) return;

    ctx.save();
    ctx.globalAlpha *= railAlpha;

    // 1. Etched dark celestial rail track
    ctx.fillStyle = "rgba(232, 224, 206, 0.14)";
    ctx.fillRect(x, y - 1, width, 2);

    ctx.fillStyle = "rgba(232, 224, 206, 0.22)";
    for (const frac of [0.25, 0.5, 0.75]) {
      const tx = x + width * frac;
      ctx.fillRect(tx - 0.5, y - 3.5, 1, 7);
    }

    const drawDiamondCap = (cx: number, lit: boolean) => {
      ctx.save();
      ctx.translate(cx, y);
      ctx.rotate(Math.PI * 0.25);
      ctx.fillStyle = lit ? "#e8c57c" : "#070b15";
      ctx.strokeStyle = lit ? "#f8e8be" : "rgba(212, 170, 98, 0.55)";
      ctx.lineWidth = 1.1;
      ctx.fillRect(-3, -3, 6, 6);
      ctx.strokeRect(-3, -3, 6, 6);
      ctx.restore();
    };
    drawDiamondCap(x, progress > 0.01);
    drawDiamondCap(x + width, progress >= 0.99);

    // 2. Luminous Imperial-Gold energy fill line
    if (fillW > 1) {
      const sheenGrad = ctx.createLinearGradient(x, y, pearlX, y);
      sheenGrad.addColorStop(0, "rgba(176, 130, 58, 0.08)");
      sheenGrad.addColorStop(0.65, "rgba(222, 178, 96, 0.28)");
      sheenGrad.addColorStop(1, "rgba(255, 240, 198, 0.52)");
      ctx.fillStyle = sheenGrad;
      ctx.fillRect(x, y - 4, fillW, 8);

      const coreGrad = ctx.createLinearGradient(x, y, pearlX, y);
      coreGrad.addColorStop(0, "rgba(182, 138, 68, 0.62)");
      coreGrad.addColorStop(0.6, "#d7ab5e");
      coreGrad.addColorStop(1, "#fbf0d2");
      ctx.fillStyle = coreGrad;
      ctx.fillRect(x, y - 1.25, fillW, 2.5);
    }

    // 3. ONE Authoritative Leading Golden Pearl (Châu Ngọc)
    const distToDragon = Math.hypot(flight.x - pearlX, flight.y - pearlY);
    const proximityBoost = clamp(1 - distToDragon / 220, 0, 1);
    const ascendBoost = flight.act === "ascend" ? clamp(1 - flight.ascendT * 1.4, 0, 1) * 0.65 : 0;
    const pearlPulse = 1 + proximityBoost * 0.35 + ascendBoost;

    const outerR = 22 * pearlPulse;
    const pearlHalo = ctx.createRadialGradient(pearlX, pearlY, 1, pearlX, pearlY, outerR);
    pearlHalo.addColorStop(0, "rgba(255, 253, 244, 0.96)");
    pearlHalo.addColorStop(0.24, "rgba(244, 212, 140, 0.62)");
    pearlHalo.addColorStop(0.58, "rgba(196, 148, 68, 0.18)");
    pearlHalo.addColorStop(1, "rgba(196, 148, 68, 0)");
    ctx.fillStyle = pearlHalo;
    ctx.beginPath();
    ctx.arc(pearlX, pearlY, outerR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fffaf0";
    ctx.strokeStyle = "#d9ae62";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(pearlX, pearlY, 4.4 * (1 + ascendBoost * 0.25), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  public drawParticles(ctx: CanvasRenderingContext2D, layer: "far" | "near"): void {
    ctx.save();
    for (let i = 0; i < this.pool.length; i += 1) {
      const p = this.pool[i];
      if (!p.active) continue;
      if (layer === "far" && p.depth >= 0) continue;
      if (layer === "near" && p.depth < 0) continue;

      const life = 1 - p.age / p.maxAge;
      const alpha = life * life * 0.9;
      if (alpha < 0.02) continue;

      const r = p.size * (0.45 + life * 0.55);
      const red = Math.round(226 + p.hueMix * 29);
      const green = Math.round(182 + p.hueMix * 66);
      const blue = Math.round(104 + p.hueMix * 126);

      ctx.fillStyle = `rgba(${red}, ${green}, ${blue}, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
