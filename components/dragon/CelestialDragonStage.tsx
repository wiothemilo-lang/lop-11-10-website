"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  computeFallbackRailBounds,
  type FlightSnapshot,
  type RailBounds,
  type ViewportMetrics,
} from "./celestialFlight";
import type { CelestialPose } from "./celestialPoses";
import {
  buildDragonMesh,
  composeFlightPose,
  deformMeshWorld,
  DRAGON_EYE_UV,
  DRAGON_TAIL_UV,
  solveSkeleton,
  transformBonePointWorld,
  type DragonMesh,
  type SolvedBone,
  type WorldPlacement,
} from "./celestialRig";
import { CelestialVfxEngine } from "./celestialVfx";

export interface CelestialDebugOptions {
  showSkeleton?: boolean;
  showMesh?: boolean;
  showTrajectory?: boolean;
  showVelocity?: boolean;
  showRailAnchor?: boolean;
  showDepthLayers?: boolean;
  enableVfx?: boolean;
}

export interface CelestialStageDiagnostics {
  frameMs: number;
  visibleTriangles: number;
  farTriangles: number;
  nearTriangles: number;
  totalTriangles: number;
  activeParticles: number;
  usingFallbackPoster: boolean;
}

export interface CelestialStageLayout {
  viewport: ViewportMetrics;
  rail: RailBounds;
}

export interface CelestialDragonStageHandle {
  /** Returns latest cached viewport & DOM progress rail bounds (zero per-frame layout reads). */
  getLayout: () => CelestialStageLayout;
  /** Resets pooled VFX particles (e.g. when replaying or scrubbing from start in DragonLab). */
  resetVfx: () => void;
  /** Renders one full cinematic frame (sky -> far dragon -> rail & pearl -> near dragon -> VFX). */
  renderFrame: (params: {
    flight: FlightSnapshot;
    basePose: CelestialPose;
    dt: number;
    debug?: CelestialDebugOptions;
    /** When true (paused scrub/preview), seeds velocity-trailing sparks & tail ribbon deterministically. */
    warmVfx?: boolean;
  }) => CelestialStageDiagnostics;
}

interface CelestialDragonStageProps {
  isMobile: boolean;
  /** Ref to the real DOM progress rail element (`role="progressbar"`) for exact pixel alignment. */
  railElementRef?: RefObject<HTMLElement | null>;
  /** Fires whenever cached viewport or DOM rail bounds change via ResizeObserver. */
  onLayoutChange?: (layout: CelestialStageLayout) => void;
  /** Fires once Canvas 2D availability is confirmed (so DOM rail avoids duplicate visuals). */
  onCanvasActiveChange?: (active: boolean) => void;
  /** Fires if the WebP texture fails to decode so the loader can yield immediately to page content. */
  onAssetError?: () => void;
  className?: string;
}

/**
 * Computes which mesh triangles contain at least one non-transparent dragon pixel
 * so exterior blank triangles are culled once on texture load (~35-45% fewer draws).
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

function drawDragonEye(
  ctx: CanvasRenderingContext2D,
  bones: readonly SolvedBone[],
  pose: CelestialPose,
  placement: WorldPlacement,
  alpha: number,
) {
  if (alpha <= 0.05) return;
  const eyePt = transformBonePointWorld(DRAGON_EYE_UV, bones[3], bones[0], pose.scale, placement);
  const frameH = placement.baseFrameHeight * placement.perspectiveScale;
  const eyeRx = Math.max(2.6, frameH * 0.0145);
  const eyeRy = Math.max(1.8, frameH * 0.0092);

  ctx.save();
  ctx.globalAlpha *= alpha;
  if (pose.blink > 0.04) {
    ctx.translate(eyePt.x, eyePt.y);
    ctx.rotate(bones[3].worldAngle - 0.12);
    ctx.fillStyle = `rgba(34, 28, 20, ${(pose.blink * 0.92).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, eyeRx * 1.15, eyeRy * 1.15 * pose.blink, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = "rgba(255, 246, 214, 0.42)";
    ctx.beginPath();
    ctx.arc(eyePt.x + eyeRx * 0.18, eyePt.y - eyeRy * 0.14, eyeRx * 0.34, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawDirectorDebugOverlays(
  ctx: CanvasRenderingContext2D,
  mesh: DragonMesh,
  outXY: Float32Array,
  outDepth: Float32Array,
  visibleMask: Uint8Array,
  bones: readonly SolvedBone[],
  placement: WorldPlacement,
  flight: FlightSnapshot,
  rail: RailBounds,
  debug: CelestialDebugOptions,
) {
  const worldPixelsPerUnit = placement.baseFrameHeight * placement.perspectiveScale;
  const root = bones[0];

  // 1. Flight trajectory & historical trail overlay
  if (debug.showTrajectory) {
    ctx.save();
    if (flight.debugPathPoints.length > 1) {
      ctx.strokeStyle = "rgba(232, 194, 116, 0.42)";
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(flight.debugPathPoints[0].x, flight.debugPathPoints[0].y);
      for (let i = 1; i < flight.debugPathPoints.length; i += 1) {
        ctx.lineTo(flight.debugPathPoints[i].x, flight.debugPathPoints[i].y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (flight.history.length > 1) {
      ctx.strokeStyle = "rgba(126, 224, 198, 0.85)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(flight.history[0].x, flight.history[0].y);
      for (let i = 1; i < flight.history.length; i += 1) {
        ctx.lineTo(flight.history[i].x, flight.history[i].y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Progress rail anchor bounds & authoritative pearl reticle
  if (debug.showRailAnchor) {
    ctx.save();
    ctx.strokeStyle = "rgba(116, 214, 244, 0.85)";
    ctx.lineWidth = 1.25;
    ctx.strokeRect(rail.x, rail.y - rail.height * 0.5, rail.width, rail.height);
    ctx.beginPath();
    ctx.moveTo(flight.pearlX - 12, flight.pearlY);
    ctx.lineTo(flight.pearlX + 12, flight.pearlY);
    ctx.moveTo(flight.pearlX, flight.pearlY - 12);
    ctx.lineTo(flight.pearlX, flight.pearlY + 12);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Per-triangle Depth Layer classification (Cyan = Far/Behind Rail, Gold = Near/In Front)
  if (debug.showDepthLayers && flight.dragonOpacity > 0.02) {
    const triCount = mesh.indices.length / 3;
    ctx.save();
    for (let t = 0; t < triCount; t += 1) {
      if (!visibleMask[t]) continue;
      const i0 = mesh.indices[t * 3];
      const i1 = mesh.indices[t * 3 + 1];
      const i2 = mesh.indices[t * 3 + 2];
      const d = (outDepth[i0] + outDepth[i1] + outDepth[i2]) / 3;
      ctx.fillStyle = d < 0 ? "rgba(74, 152, 232, 0.28)" : "rgba(242, 196, 98, 0.24)";
      ctx.beginPath();
      ctx.moveTo(outXY[i0 * 2], outXY[i0 * 2 + 1]);
      ctx.lineTo(outXY[i1 * 2], outXY[i1 * 2 + 1]);
      ctx.lineTo(outXY[i2 * 2], outXY[i2 * 2 + 1]);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 4. Weighted Mesh Wireframe
  if (debug.showMesh && flight.dragonOpacity > 0.02) {
    const triCount = mesh.indices.length / 3;
    ctx.save();
    ctx.strokeStyle = "rgba(130, 198, 224, 0.36)";
    ctx.lineWidth = 0.75;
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

  // 5. 11-Bone Fixed-Length Skeleton Hierarchy
  if (debug.showSkeleton && flight.dragonOpacity > 0.02) {
    ctx.save();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = "rgba(244, 210, 128, 0.94)";
    for (let i = 0; i < bones.length; i += 1) {
      const bone = bones[i];
      if (bone.parentIndex >= 0) {
        const parent = bones[bone.parentIndex];
        ctx.beginPath();
        ctx.moveTo(
          placement.rootScreenX + (parent.x - root.x) * worldPixelsPerUnit,
          placement.rootScreenY + (parent.y - root.y) * worldPixelsPerUnit,
        );
        ctx.lineTo(
          placement.rootScreenX + (bone.x - root.x) * worldPixelsPerUnit,
          placement.rootScreenY + (bone.y - root.y) * worldPixelsPerUnit,
        );
        ctx.stroke();
      }
    }
    for (let i = 0; i < bones.length; i += 1) {
      const bone = bones[i];
      const bx = placement.rootScreenX + (bone.x - root.x) * worldPixelsPerUnit;
      const by = placement.rootScreenY + (bone.y - root.y) * worldPixelsPerUnit;
      ctx.beginPath();
      ctx.arc(bx, by, i === 0 ? 5.5 : 3.8, 0, Math.PI * 2);
      ctx.fillStyle =
        i === 0 ? "#fbf2d8" : i === 3 ? "#8fe2c2" : bone.depth < 0 ? "#66aef0" : "#e2b25c";
      ctx.fill();
      ctx.strokeStyle = "#06080f";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 6. Root Velocity & Heading Tangent Vectors
  if (debug.showVelocity) {
    ctx.save();
    // Heading tangent vector (gold, fixed 54px length)
    const tx = flight.x + Math.cos(flight.angle) * 56;
    const ty = flight.y + Math.sin(flight.angle) * 56;
    ctx.strokeStyle = "#f7d788";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(flight.x, flight.y);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    // Actual velocity vector (mint green, scaled)
    const vx = flight.x + flight.vx * 0.14;
    const vy = flight.y + flight.vy * 0.14;
    ctx.strokeStyle = "#7de8c5";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(flight.x, flight.y);
    ctx.lineTo(vx, vy);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Full-Screen Shared Cinematic Coordinate Canvas Stage for CELESTIAL DESCENT.
 *
 * - Single authoritative Canvas covering the full viewport (no tight clipping box!).
 * - Caches viewport & real DOM progress-rail bounds via ResizeObserver (zero per-frame DOM reads).
 * - Renders authentic 3-layer depth occlusion:
 *     Far Sky & Clouds -> Far Dragon Segments (behind rail) -> Authoritative Rail & Pearl
 *     -> Near Dragon Segments (in front of rail) -> Foreground Sparks & Starlight.
 * - NEVER flashes a static dragon poster on the normal Canvas animation path; mounts static
 *   poster fallback ONLY if Canvas 2D context is unavailable (`getContext("2d") === null`).
 */
export const CelestialDragonStage = forwardRef<
  CelestialDragonStageHandle,
  CelestialDragonStageProps
>(function CelestialDragonStage(
  {
    isMobile,
    railElementRef,
    onLayoutChange,
    onCanvasActiveChange,
    onAssetError,
    className = "",
  },
  ref,
) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const meshRef = useRef<DragonMesh>(buildDragonMesh(isMobile ? 16 : 22, isMobile ? 9 : 12));
  const outXYRef = useRef<Float32Array>(new Float32Array(meshRef.current.vertices.length * 2));
  const outDepthRef = useRef<Float32Array>(new Float32Array(meshRef.current.vertices.length));
  const visibleMaskRef = useRef<Uint8Array | null>(null);
  const vfxRef = useRef<CelestialVfxEngine>(new CelestialVfxEngine(isMobile));

  const layoutRef = useRef<CelestialStageLayout>({
    viewport: { width: 1280, height: 720, isMobile },
    rail: computeFallbackRailBounds({ width: 1280, height: 720, isMobile }),
  });

  const onLayoutChangeRef = useRef(onLayoutChange);
  const onCanvasActiveRef = useRef(onCanvasActiveChange);
  const onAssetErrorRef = useRef(onAssetError);

  useEffect(() => {
    onLayoutChangeRef.current = onLayoutChange;
    onCanvasActiveRef.current = onCanvasActiveChange;
    onAssetErrorRef.current = onAssetError;
  }, [onLayoutChange, onCanvasActiveChange, onAssetError]);

  // Only show static poster fallback if Canvas 2D context is genuinely unavailable (never flash before Act I!)
  const [canvasUnavailable, setCanvasUnavailable] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  const assetSrc = isMobile
    ? "/dragon/celestial-dragon-mobile.webp"
    : "/dragon/celestial-dragon-desktop.webp";

  // Adapt mesh resolution & particle pool when desktop/mobile changes
  useEffect(() => {
    vfxRef.current.setMobile(isMobile);
    const nextMesh = buildDragonMesh(isMobile ? 16 : 22, isMobile ? 9 : 12);
    meshRef.current = nextMesh;
    outXYRef.current = new Float32Array(nextMesh.vertices.length * 2);
    outDepthRef.current = new Float32Array(nextMesh.vertices.length);
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      visibleMaskRef.current = buildVisibleTriangleMask(imgRef.current, nextMesh);
    } else {
      visibleMaskRef.current = null;
    }
  }, [isMobile]);

  const paintDragonLayer = (
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    mesh: DragonMesh,
    mask: Uint8Array,
    outXY: Float32Array,
    outDepth: Float32Array,
    flight: FlightSnapshot,
    layer: "far" | "near",
  ): number => {
    const imgW = img.naturalWidth;
    const imgH = img.naturalHeight;
    const totalTriangles = mesh.indices.length / 3;
    const reveal = flight.manifestReveal;
    const edgeBand = 0.22;
    let drawn = 0;

    for (let t = 0; t < totalTriangles; t += 1) {
      if (!mask[t]) continue;

      // Act III directional head-to-tail light-mask reveal (horns/head emerge first, tail last!)
      const triReveal = mesh.triangleRevealT[t];
      if (reveal < 0.999 && triReveal > reveal + edgeBand * 0.45) continue;

      const i0 = mesh.indices[t * 3];
      const i1 = mesh.indices[t * 3 + 1];
      const i2 = mesh.indices[t * 3 + 2];

      const triDepth = flight.railOcclusionActive
        ? (outDepth[i0] + outDepth[i1] + outDepth[i2]) / 3
        : 1;

      if (layer === "far" && triDepth >= 0) continue;
      if (layer === "near" && triDepth < 0) continue;

      // Compute smooth triangle reveal alpha during Act III manifestation
      let triAlpha = flight.dragonOpacity;
      if (reveal < 0.999) {
        const edgeFactor = Math.min(1, Math.max(0, (reveal + edgeBand * 0.45 - triReveal) / edgeBand));
        triAlpha *= edgeFactor;
      }
      if (triAlpha <= 0.015) continue;

      // Subtle atmospheric depth dimming for far-side segments passing behind the luminous rail
      if (layer === "far" && flight.railOcclusionActive) {
        triAlpha *= 0.86;
      }

      const v0 = mesh.vertices[i0];
      const v1 = mesh.vertices[i1];
      const v2 = mesh.vertices[i2];

      ctx.save();
      ctx.globalAlpha = triAlpha;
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
      ctx.restore();
      drawn += 1;
    }

    return drawn;
  };

  const renderFrame = ({
    flight,
    basePose,
    dt,
    debug,
    warmVfx = false,
  }: {
    flight: FlightSnapshot;
    basePose: CelestialPose;
    dt: number;
    debug?: CelestialDebugOptions;
    warmVfx?: boolean;
  }): CelestialStageDiagnostics => {
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const ctx = ctxRef.current;
    const mesh = meshRef.current;
    const totalTriangles = mesh.indices.length / 3;

    if (!ctx) {
      return {
        frameMs: 0,
        visibleTriangles: 0,
        farTriangles: 0,
        nearTriangles: 0,
        totalTriangles,
        activeParticles: 0,
        usingFallbackPoster: true,
      };
    }

    const { viewport, rail } = layoutRef.current;
    const { width: cssW, height: cssH } = viewport;
    const enableVfx = debug?.enableVfx ?? true;
    const vfx = vfxRef.current;

    ctx.clearRect(0, 0, cssW, cssH);

    // Base character frame height scaled harmoniously to viewport (full silhouette framed on mobile & desktop!)
    const baseFrameHeight = viewport.isMobile
      ? Math.min(cssW * 0.44, cssH * 0.28)
      : Math.min(cssW * 0.32, cssH * 0.42, 324);

    const placement: WorldPlacement = {
      rootScreenX: flight.x,
      rootScreenY: flight.y,
      baseFrameHeight,
      perspectiveScale: flight.perspectiveScale,
    };

    const composedPose = composeFlightPose(basePose, flight);
    const bones = solveSkeleton(composedPose, {
      helixPhase: flight.helixPhase,
      railOcclusionActive: flight.railOcclusionActive,
    });

    const outXY = outXYRef.current;
    const outDepth = outDepthRef.current;
    deformMeshWorld(mesh, bones, composedPose, placement, outXY, outDepth);

    const tailPt = transformBonePointWorld(
      DRAGON_TAIL_UV,
      bones[10],
      bones[0],
      composedPose.scale,
      placement,
    );

    if (enableVfx) {
      if (warmVfx) {
        vfx.warmForScrub(flight, flight.manifestReveal > 0.35 ? tailPt : null);
      } else {
        vfx.update(dt, flight, flight.manifestReveal > 0.35 ? tailPt : null);
      }
    }

    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0, flight.curtainOpacity));

    // PASS 1: Midnight Celestial Sky + Slow Volumetric Clouds
    vfx.drawBackdrop(ctx, cssW, cssH, flight, enableVfx);

    // PASS 2: Far Layer (Behind Progress Rail)
    if (enableVfx) {
      vfx.drawHistoricalTrail(ctx, flight.history, flight, "far");
      vfx.drawParticles(ctx, "far");
      vfx.drawManifestationAura(ctx, flight);
    }

    const img = imgRef.current;
    let farTris = 0;
    let nearTris = 0;
    const canDrawDragon = Boolean(
      img && img.complete && img.naturalWidth > 0 && flight.dragonOpacity > 0.015 && flight.manifestReveal > 0.02,
    );

    let mask = visibleMaskRef.current;
    if (canDrawDragon && img && !mask) {
      mask = buildVisibleTriangleMask(img, mesh);
      visibleMaskRef.current = mask;
    }

    if (canDrawDragon && img && mask) {
      farTris = paintDragonLayer(ctx, img, mesh, mask, outXY, outDepth, flight, "far");
      // If head is currently weaving BEHIND the rail, draw eye before rail so rail cleanly occludes it
      if (flight.railOcclusionActive && bones[3].depth < 0 && flight.manifestReveal > 0.25) {
        drawDragonEye(ctx, bones, composedPose, placement, flight.dragonOpacity * 0.86);
      }
    }

    // PASS 3: Middle Layer — Authoritative Celestial Progress Rail + Unified Leading Golden Pearl
    vfx.drawCelestialRailAndPearl(ctx, rail, flight);

    // PASS 4: Near Layer (In Front of Progress Rail)
    if (canDrawDragon && img && mask) {
      nearTris = paintDragonLayer(ctx, img, mesh, mask, outXY, outDepth, flight, "near");
      if ((!flight.railOcclusionActive || bones[3].depth >= 0) && flight.manifestReveal > 0.25) {
        drawDragonEye(ctx, bones, composedPose, placement, flight.dragonOpacity);
      }
    }

    if (enableVfx) {
      vfx.drawStarlightCore(ctx, flight);
      vfx.drawHistoricalTrail(ctx, flight.history, flight, "near");
      vfx.drawParticles(ctx, "near");
    }

    // PASS 5: Dev-Only Director Overlays (strictly disabled in production)
    if (
      debug &&
      (debug.showSkeleton ||
        debug.showMesh ||
        debug.showTrajectory ||
        debug.showVelocity ||
        debug.showRailAnchor ||
        debug.showDepthLayers)
    ) {
      drawDirectorDebugOverlays(
        ctx,
        mesh,
        outXY,
        outDepth,
        mask ?? new Uint8Array(totalTriangles).fill(1),
        bones,
        placement,
        flight,
        rail,
        debug,
      );
    }

    ctx.restore();

    return {
      frameMs: typeof performance !== "undefined" ? performance.now() - t0 : 0,
      visibleTriangles: farTris + nearTris,
      farTriangles: farTris,
      nearTriangles: nearTris,
      totalTriangles,
      activeParticles: enableVfx ? vfx.getActiveParticleCount() : 0,
      usingFallbackPoster: false,
    };
  };

  useImperativeHandle(ref, () => ({
    getLayout: () => layoutRef.current,
    resetVfx: () => vfxRef.current.reset(),
    renderFrame,
  }));

  // Initialize Full-Screen Canvas 2D Context & ResizeObserver for both Stage + DOM Rail bounds
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    ctxRef.current = ctx;
    if (!ctx) {
      setCanvasUnavailable(true);
      onCanvasActiveRef.current?.(false);
      return;
    }

    onCanvasActiveRef.current?.(true);

    const measureAndSync = () => {
      const wrapRect = wrap.getBoundingClientRect();
      const cssW = Math.max(240, Math.floor(wrapRect.width || window.innerWidth || 1280));
      const cssH = Math.max(240, Math.floor(wrapRect.height || window.innerHeight || 720));
      const mobile = cssW < 640;
      const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 1.5);

      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const viewport: ViewportMetrics = { width: cssW, height: cssH, isMobile: mobile };
      let rail = computeFallbackRailBounds(viewport);

      const railEl = railElementRef?.current;
      if (railEl) {
        const rr = railEl.getBoundingClientRect();
        if (rr.width > 20) {
          rail = {
            x: rr.left - wrapRect.left,
            y: rr.top - wrapRect.top + rr.height * 0.5,
            width: rr.width,
            height: Math.max(12, rr.height),
          };
        }
      }

      layoutRef.current = { viewport, rail };
      onLayoutChangeRef.current?.(layoutRef.current);
    };

    measureAndSync();
    // Re-measure one frame later after fonts/header settle (still outside animation loop!)
    const settleRaf = window.requestAnimationFrame(measureAndSync);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => measureAndSync());
      ro.observe(wrap);
      if (railElementRef?.current) {
        ro.observe(railElementRef.current);
      }
    }

    window.addEventListener("resize", measureAndSync, { passive: true });
    return () => {
      window.cancelAnimationFrame(settleRaf);
      ro?.disconnect();
      window.removeEventListener("resize", measureAndSync);
    };
  }, [railElementRef]);

  // Preload optimized WebP dragon texture asynchronously without blocking Act I starlight
  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      visibleMaskRef.current = null;
    };
    img.onerror = () => {
      if (cancelled) return;
      setPosterFailed(true);
      onAssetErrorRef.current?.();
    };
    img.src = assetSrc;

    return () => {
      cancelled = true;
    };
  }, [assetSrc]);

  return (
    <div ref={wrapRef} className={`celestial-fullscreen-stage ${className}`.trim()} aria-hidden="true">
      {/* Static poster fallback: ONLY rendered when Canvas 2D is genuinely unavailable (never flashes before Act I!) */}
      {canvasUnavailable && !posterFailed && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={assetSrc}
          alt=""
          className="celestial-poster-fallback"
          decoding="async"
          loading="eager"
          onError={() => {
            setPosterFailed(true);
            onAssetErrorRef.current?.();
          }}
        />
      )}

      {/* Full-Screen Shared Cinematic Coordinate Canvas */}
      <canvas ref={canvasRef} className="celestial-canvas is-ready" />
    </div>
  );
});
