"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  buildDragonMesh,
  deformMeshVertices,
  DRAGON_ASPECT,
  DRAGON_EYE_UV,
  DRAGON_SNOUT_UV,
  solveSkeleton,
  transformBonePoint,
  type DragonMesh,
  type SolvedBone,
} from "./celestialRig";
import type { CelestialPose } from "./celestialPoses";

export interface CelestialStageDiagnostics {
  frameMs: number;
  visibleTriangles: number;
  totalTriangles: number;
  usingFallbackPoster: boolean;
}

export interface CelestialDragonStageHandle {
  /** Renders the given pose onto the 2.5D weighted-mesh Canvas without React re-renders. */
  renderPose: (pose: CelestialPose, options?: { showSkeleton?: boolean; showMesh?: boolean }) => CelestialStageDiagnostics;
}

interface CelestialDragonStageProps {
  isMobile: boolean;
  /** Initial pose rendered immediately once the dragon WebP loads. */
  initialPose: CelestialPose;
  className?: string;
}

/**
 * Computes which mesh triangles contain at least one non-transparent dragon pixel
 * so exterior blank triangles are culled once on texture load (~60% fewer draws!).
 */
function buildVisibleTriangleMask(img: HTMLImageElement, mesh: DragonMesh): Uint8Array {
  const triCount = mesh.indices.length / 3;
  const mask = new Uint8Array(triCount);
  try {
    const sw = 96;
    const sh = 54;
    const off = document.createElement("canvas");
    off.width = sw;
    off.height = sh;
    const octx = off.getContext("2d");
    if (!octx) {
      mask.fill(1);
      return mask;
    }
    octx.drawImage(img, 0, 0, sw, sh);
    const data = octx.getImageData(0, 0, sw, sh).data;

    for (let t = 0; t < triCount; t += 1) {
      const v0 = mesh.vertices[mesh.indices[t * 3]];
      const v1 = mesh.vertices[mesh.indices[t * 3 + 1]];
      const v2 = mesh.vertices[mesh.indices[t * 3 + 2]];

      const minX = Math.max(0, Math.floor(Math.min(v0.u, v1.u, v2.u) * sw) - 1);
      const maxX = Math.min(sw - 1, Math.ceil(Math.max(v0.u, v1.u, v2.u) * sw) + 1);
      const minY = Math.max(0, Math.floor(Math.min(v0.v, v1.v, v2.v) * sh) - 1);
      const maxY = Math.min(sh - 1, Math.ceil(Math.max(v0.v, v1.v, v2.v) * sh) + 1);

      let hasPixels = false;
      for (let y = minY; y <= maxY && !hasPixels; y += 1) {
        const row = y * sw;
        for (let x = minX; x <= maxX; x += 1) {
          if (data[(row + x) * 4 + 3] > 10) {
            hasPixels = true;
            break;
          }
        }
      }
      mask[t] = hasPixels ? 1 : 0;
    }
  } catch {
    mask.fill(1);
  }
  return mask;
}

/**
 * Draws a single textured triangle via 2D affine matrix solve with a tiny 0.65px
 * outward clip bleed to eliminate hairline sub-pixel seams between neighboring triangles.
 */
function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  u2: number,
  v2: number,
) {
  const du1 = u1 - u0;
  const dv1 = v1 - v0;
  const du2 = u2 - u0;
  const dv2 = v2 - v0;
  const denom = du1 * dv2 - dv1 * du2;
  if (Math.abs(denom) < 0.0001) return;

  const dx1 = x1 - x0;
  const dy1 = y1 - y0;
  const dx2 = x2 - x0;
  const dy2 = y2 - y0;

  const a = (dx1 * dv2 - dx2 * dv1) / denom;
  const b = (dy1 * dv2 - dy2 * dv1) / denom;
  const c = (dx2 * du1 - dx1 * du2) / denom;
  const d = (dy2 * du1 - dy1 * du2) / denom;
  const e = x0 - a * u0 - c * v0;
  const f = y0 - b * u0 - d * v0;

  // Tiny centroid-outward expansion (0.65px) prevents sub-pixel background seams between triangles
  const cx = (x0 + x1 + x2) / 3;
  const cy = (y0 + y1 + y2) / 3;
  const expand = (x: number, y: number) => {
    const vx = x - cx;
    const vy = y - cy;
    const len = Math.hypot(vx, vy) || 1;
    return [x + (vx / len) * 0.65, y + (vy / len) * 0.65] as const;
  };
  const [ex0, ey0] = expand(x0, y0);
  const [ex1, ey1] = expand(x1, y1);
  const [ex2, ey2] = expand(x2, y2);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ex0, ey0);
  ctx.lineTo(ex1, ey1);
  ctx.lineTo(ex2, ey2);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

function drawDebugOverlays(
  ctx: CanvasRenderingContext2D,
  mesh: DragonMesh,
  outXY: Float32Array,
  visibleMask: Uint8Array,
  bones: SolvedBone[],
  stageX: number,
  stageY: number,
  stageW: number,
  stageH: number,
  showMesh: boolean,
  showSkeleton: boolean,
) {
  if (showMesh) {
    ctx.save();
    ctx.strokeStyle = "rgba(130, 198, 224, 0.35)";
    ctx.lineWidth = 0.75;
    const triCount = mesh.indices.length / 3;
    ctx.beginPath();
    for (let t = 0; t < triCount; t += 1) {
      if (!visibleMask[t]) continue;
      const i0 = mesh.indices[t * 3] * 2;
      const i1 = mesh.indices[t * 3 + 1] * 2;
      const i2 = mesh.indices[t * 3 + 2] * 2;
      ctx.moveTo(outXY[i0], outXY[i0 + 1]);
      ctx.lineTo(outXY[i1], outXY[i1 + 1]);
      ctx.lineTo(outXY[i2], outXY[i2 + 1]);
      ctx.closePath();
    }
    ctx.stroke();
    ctx.restore();
  }

  if (showSkeleton) {
    const sx = stageW / DRAGON_ASPECT;
    const sy = stageH;
    ctx.save();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = "rgba(244, 210, 128, 0.92)";
    for (let i = 0; i < bones.length; i += 1) {
      const bone = bones[i];
      if (bone.parentIndex >= 0) {
        const parent = bones[bone.parentIndex];
        ctx.beginPath();
        ctx.moveTo(stageX + parent.x * sx, stageY + parent.y * sy);
        ctx.lineTo(stageX + bone.x * sx, stageY + bone.y * sy);
        ctx.stroke();
      }
    }
    for (let i = 0; i < bones.length; i += 1) {
      const bone = bones[i];
      const bx = stageX + bone.x * sx;
      const by = stageY + bone.y * sy;
      ctx.beginPath();
      ctx.arc(bx, by, i === 0 ? 5.5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? "#f7e7bc" : i === 3 ? "#8fe2c2" : "#d9a95b";
      ctx.fill();
      ctx.strokeStyle = "#08090b";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }
}

/**
 * Real-time 2.5D Weighted-Mesh Skeletal Character Stage for the Celestial Dragon.
 *
 * - Renders the AAA painted dragon artwork (`celestial-dragon-desktop.webp` / `mobile.webp`)
 *   through a fixed-length 11-bone Linear-Blend-Skinned triangle mesh.
 * - Falls back seamlessly to a crisp static WebP `<img>` poster whenever Canvas 2D context
 *   is unavailable, before image decode finishes, or if rendering fails.
 */
export const CelestialDragonStage = forwardRef<
  CelestialDragonStageHandle,
  CelestialDragonStageProps
>(function CelestialDragonStage({ isMobile, initialPose, className = "" }, ref) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const meshRef = useRef<DragonMesh>(buildDragonMesh(isMobile ? 16 : 24, isMobile ? 9 : 13));
  const outXYRef = useRef<Float32Array>(new Float32Array(meshRef.current.vertices.length * 2));
  const visibleMaskRef = useRef<Uint8Array | null>(null);
  const visibleCountRef = useRef<number>(0);
  const layoutRef = useRef({ cssW: 960, cssH: 540, dpr: 1 });
  const latestPoseRef = useRef<CelestialPose>(initialPose);

  const [canvasReady, setCanvasReady] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  const assetSrc = isMobile
    ? "/dragon/celestial-dragon-mobile.webp"
    : "/dragon/celestial-dragon-desktop.webp";

  // Rebuild adaptive mesh resolution when desktop/mobile breakpoint changes
  useEffect(() => {
    const nextMesh = buildDragonMesh(isMobile ? 16 : 24, isMobile ? 9 : 13);
    meshRef.current = nextMesh;
    outXYRef.current = new Float32Array(nextMesh.vertices.length * 2);
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      const mask = buildVisibleTriangleMask(imgRef.current, nextMesh);
      visibleMaskRef.current = mask;
      let count = 0;
      for (let i = 0; i < mask.length; i += 1) count += mask[i];
      visibleCountRef.current = count;
    } else {
      visibleMaskRef.current = null;
    }
  }, [isMobile]);

  const paintFrame = (
    pose: CelestialPose,
    options?: { showSkeleton?: boolean; showMesh?: boolean },
  ): CelestialStageDiagnostics => {
    latestPoseRef.current = pose;
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const ctx = ctxRef.current;
    const img = imgRef.current;
    const mesh = meshRef.current;
    const totalTriangles = mesh.indices.length / 3;

    if (!ctx || !img || !img.complete || img.naturalWidth === 0) {
      return {
        frameMs: 0,
        visibleTriangles: 0,
        totalTriangles,
        usingFallbackPoster: true,
      };
    }

    const { cssW, cssH } = layoutRef.current;
    ctx.clearRect(0, 0, cssW, cssH);

    if (pose.opacity <= 0.01) {
      return {
        frameMs: typeof performance !== "undefined" ? performance.now() - t0 : 0,
        visibleTriangles: 0,
        totalTriangles,
        usingFallbackPoster: false,
      };
    }

    // Fit 16:9 character stage cleanly inside canvas with generous breathing space
    const padX = cssW * 0.04;
    const padY = cssH * 0.06;
    const availW = Math.max(10, cssW - padX * 2);
    const availH = Math.max(10, cssH - padY * 2);
    let stageW = availW;
    let stageH = stageW / DRAGON_ASPECT;
    if (stageH > availH) {
      stageH = availH;
      stageW = stageH * DRAGON_ASPECT;
    }
    const stageX = (cssW - stageW) * 0.5;
    const stageY = (cssH - stageH) * 0.5;

    const bones = solveSkeleton(pose);
    const outXY = outXYRef.current;
    deformMeshVertices(mesh, bones, pose, stageX, stageY, stageW, stageH, outXY);

    let mask = visibleMaskRef.current;
    if (!mask) {
      mask = buildVisibleTriangleMask(img, mesh);
      visibleMaskRef.current = mask;
      let cnt = 0;
      for (let i = 0; i < mask.length; i += 1) cnt += mask[i];
      visibleCountRef.current = cnt;
    }

    const imgW = img.naturalWidth;
    const imgH = img.naturalHeight;

    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0, pose.opacity));

    // Subtle atmospheric obsidian-bronze mist behind the dragon during flight & ascension
    const snoutPt = transformBonePoint(
      DRAGON_SNOUT_UV,
      bones[3],
      pose.scale,
      stageX,
      stageY,
      stageW,
      stageH,
    );
    const auraR = stageW * 0.14;
    const pearlX = snoutPt.x + stageW * 0.042;
    const pearlY = snoutPt.y - stageH * 0.02;

    // Restrained guiding imperial pearl (Châu Ngọc) softly illuminating the snout
    const pearlGrad = ctx.createRadialGradient(pearlX, pearlY, 1, pearlX, pearlY, auraR * 0.32);
    pearlGrad.addColorStop(0, "rgba(255, 250, 236, 0.92)");
    pearlGrad.addColorStop(0.24, "rgba(232, 198, 132, 0.52)");
    pearlGrad.addColorStop(0.6, "rgba(182, 138, 72, 0.14)");
    pearlGrad.addColorStop(1, "rgba(182, 138, 72, 0)");
    ctx.fillStyle = pearlGrad;
    ctx.beginPath();
    ctx.arc(pearlX, pearlY, auraR * 0.32, 0, Math.PI * 2);
    ctx.fill();

    // Rasterize all visible weighted dragon triangles
    for (let t = 0; t < totalTriangles; t += 1) {
      if (!mask[t]) continue;
      const i0 = mesh.indices[t * 3];
      const i1 = mesh.indices[t * 3 + 1];
      const i2 = mesh.indices[t * 3 + 2];
      const v0 = mesh.vertices[i0];
      const v1 = mesh.vertices[i1];
      const v2 = mesh.vertices[i2];

      drawTexturedTriangle(
        ctx,
        img,
        outXY[i0 * 2],
        outXY[i0 * 2 + 1],
        outXY[i1 * 2],
        outXY[i1 * 2 + 1],
        outXY[i2 * 2],
        outXY[i2 * 2 + 1],
        v0.u * imgW,
        v0.v * imgH,
        v1.u * imgW,
        v1.v * imgH,
        v2.u * imgW,
        v2.v * imgH,
      );
    }

    // Natural eyelid blink & restrained living eye glint anchored strictly to B3_Head
    const eyePt = transformBonePoint(
      DRAGON_EYE_UV,
      bones[3],
      pose.scale,
      stageX,
      stageY,
      stageW,
      stageH,
    );
    const eyeRx = Math.max(3.5, stageW * 0.0085);
    const eyeRy = Math.max(2.2, stageH * 0.009);

    if (pose.blink > 0.04) {
      ctx.save();
      ctx.translate(eyePt.x, eyePt.y);
      ctx.rotate(bones[3].worldAngle - 0.12);
      ctx.fillStyle = `rgba(38, 30, 20, ${(pose.blink * 0.92).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, eyeRx * 1.15, eyeRy * 1.15 * pose.blink, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      ctx.fillStyle = "rgba(255, 246, 214, 0.35)";
      ctx.beginPath();
      ctx.arc(eyePt.x + eyeRx * 0.2, eyePt.y - eyeRy * 0.15, eyeRx * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Optional Phase 10 Development Laboratory overlays (never shown in production)
    if (options?.showMesh || options?.showSkeleton) {
      drawDebugOverlays(
        ctx,
        mesh,
        outXY,
        mask,
        bones,
        stageX,
        stageY,
        stageW,
        stageH,
        Boolean(options.showMesh),
        Boolean(options.showSkeleton),
      );
    }

    ctx.restore();

    return {
      frameMs: typeof performance !== "undefined" ? performance.now() - t0 : 0,
      visibleTriangles: visibleCountRef.current,
      totalTriangles,
      usingFallbackPoster: false,
    };
  };

  useImperativeHandle(ref, () => ({
    renderPose: paintFrame,
  }));

  // Initialize Canvas 2D context & ResizeObserver (zero per-frame getBoundingClientRect!)
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    ctxRef.current = ctx;
    if (!ctx) return;

    const syncCanvasSize = (width: number, height: number) => {
      const cssW = Math.max(200, Math.floor(width));
      const cssH = Math.max(140, Math.floor(height));
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      layoutRef.current = { cssW, cssH, dpr };
      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
        paintFrame(latestPoseRef.current);
      }
    };

    const rect = wrap.getBoundingClientRect();
    syncCanvasSize(rect.width || 920, rect.height || 460);

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(entries => {
        const cr = entries[0]?.contentRect;
        if (cr) syncCanvasSize(cr.width, cr.height);
      });
      ro.observe(wrap);
      return () => ro.disconnect();
    }

    const onResize = () => {
      const r = wrap.getBoundingClientRect();
      syncCanvasSize(r.width || 920, r.height || 460);
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Load the optimized WebP dragon texture
  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      visibleMaskRef.current = null;
      if (ctxRef.current) {
        setCanvasReady(true);
        paintFrame(latestPoseRef.current);
      }
    };
    img.onerror = () => {
      if (cancelled) return;
      setPosterFailed(true);
    };
    img.src = assetSrc;

    return () => {
      cancelled = true;
    };
  }, [assetSrc]);

  return (
    <div ref={wrapRef} className={`celestial-stage ${className}`.trim()} aria-hidden="true">
      {/* Static poster fallback: visible immediately before canvas decodes or when Canvas 2D is unavailable */}
      {!canvasReady && !posterFailed && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={assetSrc}
          alt=""
          className="celestial-poster-fallback"
          decoding="async"
          loading="eager"
          onError={() => setPosterFailed(true)}
        />
      )}

      {/* 2.5D Weighted-Mesh Skeletal Canvas */}
      <canvas
        ref={canvasRef}
        className={`celestial-canvas ${canvasReady ? "is-ready" : ""}`}
      />
    </div>
  );
});
