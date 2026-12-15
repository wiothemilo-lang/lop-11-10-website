/**
 * 2.5D Weighted-Mesh Skeletal Character Rig Engine (Spine2D / Live2D-style).
 *
 * Pure TypeScript math — zero DOM access, zero React dependencies, fully unit-testable.
 *
 * Key architectural properties:
 * - Fixed-length 11-bone skeleton calibrated directly to the painted Celestial Dragon's
 *   exact anatomical spine in `public/dragon/celestial-dragon-*.webp` (16:9 normalized space).
 * - Smooth Linear Blend Skinning (LBS) over a triangulated adaptive mesh:
 *   * Rigid skull weight mask keeps the sculpted dragon head, eyes, jaws, and antlers
 *     completely distortion-free during motion.
 *   * Soft breathing normal displacement expands the chest/ventral region subtly.
 *   * Velocity/momentum-driven secondary sway on the whisker & mane periphery.
 * - Strict separation between local bone lengths (100% invariant!) and world-space camera
 *   perspective scale, root world position, and aerodynamic flight heading.
 * - Per-bone helical depth & per-triangle head-to-tail reveal coordinates for:
 *   * Act III directional light-mask manifestation (head -> neck -> torso -> tail).
 *   * Act IV true segment-level occlusion around the progress rail (far segments behind rail,
 *     near segments in front — never flipping the whole dragon z-index!).
 */

import type { FlightSnapshot } from "./celestialFlight";
import type { CelestialPose } from "./celestialPoses";

export interface BoneDef {
  id: string;
  parentIndex: number; // -1 for root (B0_Chest)
  /** Normalized rest joint position in source texture space [0..1] x [0..1]. */
  x: number;
  y: number;
  /** Influence radius in normalized aspect-corrected space for Gaussian LBS weighting. */
  radius: number;
  /** Phase lag (radians) along the spine for helical depth & wave follow-through (head leads, tail trails). */
  spinePhaseLag: number;
}

export interface SolvedBone {
  id: string;
  parentIndex: number;
  /** Rest joint position in aspect-corrected space (x in [0..16/9], y in [0..1]). */
  restX: number;
  restY: number;
  /** Deformed joint position in local aspect-corrected space (unit scale). */
  x: number;
  y: number;
  /** World cumulative rotation delta (radians). */
  worldAngle: number;
  /** Precomputed cos/sin of worldAngle for fast LBS vertex skinning. */
  cos: number;
  sin: number;
  /** Continuous helical depth scalar [-1 behind rail .. +1 in front of rail]. */
  depth: number;
}

export interface SkinnedVertex {
  /** Normalized texture UV in [0..1] x [0..1]. */
  u: number;
  v: number;
  /** Rest position in aspect-corrected space. */
  restX: number;
  restY: number;
  /** Up to 3 influencing bone indices and normalized weights (sum === 1). */
  b0: number;
  w0: number;
  b1: number;
  w1: number;
  b2: number;
  w2: number;
  /** Chest breathing influence [0..1] along ventral normal. */
  breathWeight: number;
  /** Secondary whisker/mane soft-sway influence [0..1]. */
  maneWeight: number;
  /** Head-to-tail progression [0 = snout/antlers .. 1 = tail flame tip] for Act III reveal. */
  headToTailT: number;
}

export interface DragonMesh {
  cols: number;
  rows: number;
  vertices: SkinnedVertex[];
  /** Triangle vertex index triplets [i0, i1, i2, ...]. */
  indices: Uint16Array;
  /** Precomputed head-to-tail reveal value [0..1] per triangle centroid. */
  triangleRevealT: Float32Array;
}

export interface WorldPlacement {
  /** World screen pixel position of the root bone (B0_Chest) in CSS px. */
  rootScreenX: number;
  rootScreenY: number;
  /** Base dragon frame height in CSS px (at perspectiveScale = 1.0). */
  baseFrameHeight: number;
  /** Apparent camera perspective scale (uniformly scales rendered character without altering bone ratios). */
  perspectiveScale: number;
}

export const DRAGON_ASPECT = 16 / 9;

/** Exact normalized anatomical eye center in the painted master artwork (for natural blinking). */
export const DRAGON_EYE_UV = { u: 0.836, v: 0.32 };

/** Exact snout/pearl reference anchor in the painted master artwork. */
export const DRAGON_SNOUT_UV = { u: 0.902, v: 0.365 };

/** Tail plume emitter anchor in the painted master artwork (for flight trails & sparks). */
export const DRAGON_TAIL_UV = { u: 0.095, v: 0.33 };

/**
 * 11-Bone Fixed-Length Anatomical Skeleton calibrated directly to
 * `public/dragon/celestial-dragon-desktop.webp` (1280×720).
 *
 * Hierarchy:
 *   B0_Chest (root)
 *    ├── B1_NeckLow -> B2_NeckHigh -> B3_Head
 *    └── B4_TorsoFront -> B5_MidArch -> B6_HindHip -> B7_TailBase
 *          -> B8_TailCurve -> B9_TailNeck -> B10_TailPlume
 */
export const DRAGON_BONES: readonly BoneDef[] = [
  { id: "B0_Chest", parentIndex: -1, x: 0.725, y: 0.615, radius: 0.24, spinePhaseLag: 0.65 },
  { id: "B1_NeckLow", parentIndex: 0, x: 0.715, y: 0.445, radius: 0.19, spinePhaseLag: 0.42 },
  { id: "B2_NeckHigh", parentIndex: 1, x: 0.755, y: 0.315, radius: 0.18, spinePhaseLag: 0.20 },
  { id: "B3_Head", parentIndex: 2, x: 0.835, y: 0.325, radius: 0.23, spinePhaseLag: 0.0 },
  { id: "B4_TorsoFront", parentIndex: 0, x: 0.615, y: 0.575, radius: 0.22, spinePhaseLag: 1.05 },
  { id: "B5_MidArch", parentIndex: 4, x: 0.515, y: 0.445, radius: 0.22, spinePhaseLag: 1.52 },
  { id: "B6_HindHip", parentIndex: 5, x: 0.395, y: 0.525, radius: 0.24, spinePhaseLag: 2.02 },
  { id: "B7_TailBase", parentIndex: 6, x: 0.305, y: 0.585, radius: 0.21, spinePhaseLag: 2.50 },
  { id: "B8_TailCurve", parentIndex: 7, x: 0.24, y: 0.475, radius: 0.19, spinePhaseLag: 2.95 },
  { id: "B9_TailNeck", parentIndex: 8, x: 0.185, y: 0.385, radius: 0.18, spinePhaseLag: 3.38 },
  { id: "B10_TailPlume", parentIndex: 9, x: 0.105, y: 0.335, radius: 0.22, spinePhaseLag: 3.85 },
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Combines an authored base pose with real-time aerodynamic flight kinematics:
 * - Root heading orientation (`flight.angle`)
 * - Head anticipation ahead of banking turns (`flight.turnRate`)
 * - Torso & tail follow-through sampled from the historical flight trajectory (`flight.spineCurvature`)
 * - Velocity-dependent whisker/mane trailing drag
 *
 * All bone deltas remain tightly clamped so painted scales never stretch and skull stays intact.
 */
export function composeFlightPose(basePose: CelestialPose, flight: FlightSnapshot): CelestialPose {
  const speedNorm = clamp(flight.speed / 650, 0, 1.3);
  const turnAnticipation = clamp(flight.turnRate * 0.055, -0.14, 0.14);
  const sc = flight.spineCurvature;

  // Helical vertical undulation wave subtly rippling down the spine during rail weave
  const waveAmp = flight.railOcclusionActive ? 0.055 : 0.025;
  const hWave = (lag: number) => Math.sin(flight.helixPhase - lag) * waveAmp;

  const rotations = [
    // B0_Chest carries the true aerodynamic flight heading (zero double-offset!)
    clamp(flight.angle + basePose.rotations[0] * 0.65, -0.82, 0.72),
    // B1 & B2: neck curves smoothly into the flight turn
    clamp(basePose.rotations[1] + turnAnticipation * 0.55 + hWave(0.45) * 0.4, -0.24, 0.24),
    clamp(basePose.rotations[2] + turnAnticipation * 0.72 + hWave(0.22) * 0.35, -0.24, 0.24),
    // B3_Head: anticipates the turn slightly ahead of neck; counter-levels gently when diving
    clamp(basePose.rotations[3] + turnAnticipation * 0.85 - flight.angle * 0.18, -0.26, 0.26),
    // B4..B10: progressive trajectory-following serpentine spine curvature
    clamp(basePose.rotations[4] + sc[0] + hWave(1.05) * 0.7, -0.26, 0.26),
    clamp(basePose.rotations[5] + sc[1] + hWave(1.52) * 0.85, -0.28, 0.28),
    clamp(basePose.rotations[6] + sc[2] + hWave(2.02) * 0.9, -0.28, 0.28),
    clamp(basePose.rotations[7] + sc[3] + hWave(2.5) * 0.95, -0.30, 0.30),
    clamp(basePose.rotations[8] + sc[4] + hWave(2.95) * 1.0, -0.30, 0.30),
    clamp(basePose.rotations[9] + sc[5] + hWave(3.38) * 1.05, -0.32, 0.32),
    clamp(basePose.rotations[10] + sc[6] + hWave(3.85) * 1.1, -0.34, 0.34),
  ] as CelestialPose["rotations"];

  return {
    ...basePose,
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    rotations,
    maneDrag: clamp(basePose.maneDrag + speedNorm * 0.45 - turnAnticipation * 1.4, -1, 1),
    opacity: flight.dragonOpacity,
  };
}

/**
 * Forward-kinematics solver preserving 100% FIXED bone segment lengths across every pose.
 *
 * When `helixPhase` and `railOcclusionActive` are provided, computes continuous per-bone
 * depth values (`[-1..+1]`) so near-side segments render in front of the progress rail and
 * far-side segments render behind it seamlessly.
 */
export function solveSkeleton(
  pose: CelestialPose,
  options?: { helixPhase?: number; railOcclusionActive?: boolean },
): SolvedBone[] {
  const solved: SolvedBone[] = new Array(DRAGON_BONES.length);
  const useHelixDepth = Boolean(options?.railOcclusionActive);
  const helixPhase = options?.helixPhase ?? 0;

  for (let i = 0; i < DRAGON_BONES.length; i += 1) {
    const def = DRAGON_BONES[i];
    const restX = def.x * DRAGON_ASPECT;
    const restY = def.y;
    const localRot = pose.rotations[i] ?? 0;
    const depth = useHelixDepth ? Math.cos(helixPhase - def.spinePhaseLag) : 1;

    if (def.parentIndex < 0) {
      const x = restX + pose.offsetX * DRAGON_ASPECT;
      const y = restY + pose.offsetY;
      solved[i] = {
        id: def.id,
        parentIndex: -1,
        restX,
        restY,
        x,
        y,
        worldAngle: localRot,
        cos: Math.cos(localRot),
        sin: Math.sin(localRot),
        depth,
      };
    } else {
      const parent = solved[def.parentIndex];
      const dx = restX - parent.restX;
      const dy = restY - parent.restY;
      // Rotate fixed rest vector by parent's worldAngle -> mathematically constant bone length!
      const x = parent.x + (dx * parent.cos - dy * parent.sin) * pose.scale;
      const y = parent.y + (dx * parent.sin + dy * parent.cos) * pose.scale;
      const worldAngle = parent.worldAngle + localRot;
      solved[i] = {
        id: def.id,
        parentIndex: def.parentIndex,
        restX,
        restY,
        x,
        y,
        worldAngle,
        cos: Math.cos(worldAngle),
        sin: Math.sin(worldAngle),
        depth,
      };
    }
  }

  return solved;
}

/**
 * Builds the smooth weighted triangle mesh fitted tightly around the painted character's
 * non-empty bounding box (`u in [0.04..0.955]`, `v in [0.085..0.935]`).
 */
export function buildDragonMesh(cols: number, rows: number): DragonMesh {
  const uMin = 0.04;
  const uMax = 0.955;
  const vMin = 0.085;
  const vMax = 0.935;

  const vertices: SkinnedVertex[] = [];

  for (let r = 0; r <= rows; r += 1) {
    const v = vMin + (r / rows) * (vMax - vMin);
    for (let c = 0; c <= cols; c += 1) {
      const u = uMin + (c / cols) * (uMax - uMin);
      const restX = u * DRAGON_ASPECT;
      const restY = v;

      // Rigid skull protection: keep sculpted head, jaw, eyes, horns, and snout distortion-free
      const headDist = Math.hypot((u - 0.845) * DRAGON_ASPECT, v - 0.345);
      const isRigidSkull = headDist < 0.145 && u > 0.77 && v > 0.2 && v < 0.465;

      let b0 = 3;
      let w0 = 1;
      let b1 = 2;
      let w1 = 0;
      let b2 = 1;
      let w2 = 0;

      if (!isRigidSkull) {
        const scored = DRAGON_BONES.map((bone, idx) => {
          const bx = bone.x * DRAGON_ASPECT;
          const by = bone.y;
          const dist = Math.hypot(restX - bx, restY - by);
          const weight = Math.exp(-(dist * dist) / (2 * bone.radius * bone.radius));
          return { idx, weight };
        });
        scored.sort((a, b) => b.weight - a.weight);

        const s0 = scored[0];
        const s1 = scored[1];
        const s2 = scored[2];
        const sum = s0.weight + s1.weight + s2.weight || 1;
        b0 = s0.idx;
        w0 = s0.weight / sum;
        b1 = s1.idx;
        w1 = s1.weight / sum;
        b2 = s2.idx;
        w2 = s2.weight / sum;
      }

      // Chest/ventral breathing envelope centered on muscular ribcage
      const chestDist = Math.hypot((u - 0.71) * DRAGON_ASPECT, v - 0.58);
      const breathWeight = Math.exp(-(chestDist * chestDist) / (2 * 0.13 * 0.13));

      // Whisker & outer flowing mane soft-sway envelope (never warps skull core!)
      const isWhiskerZone = (u > 0.87 && v < 0.34) || (u > 0.73 && u < 0.85 && v > 0.41 && v < 0.49);
      const isManeTips = u > 0.65 && u < 0.78 && v > 0.17 && v < 0.34;
      const maneWeight = isWhiskerZone ? 0.9 : isManeTips ? 0.65 : 0;

      // Head-to-tail progression [0 at snout/horns -> 1 at tail plume] for Act III reveal
      const headToTailT = clamp(1 - (u - uMin) / (uMax - uMin), 0, 1);

      vertices.push({
        u,
        v,
        restX,
        restY,
        b0,
        w0,
        b1,
        w1,
        b2,
        w2,
        breathWeight,
        maneWeight,
        headToTailT,
      });
    }
  }

  const stride = cols + 1;
  const triCount = cols * rows * 2;
  const indices = new Uint16Array(triCount * 3);
  const triangleRevealT = new Float32Array(triCount);
  let ptr = 0;
  let triIdx = 0;

  const pushTri = (a: number, b: number, c: number) => {
    indices[ptr++] = a;
    indices[ptr++] = b;
    indices[ptr++] = c;
    triangleRevealT[triIdx++] =
      (vertices[a].headToTailT + vertices[b].headToTailT + vertices[c].headToTailT) / 3;
  };

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i00 = r * stride + c;
      const i10 = i00 + 1;
      const i01 = i00 + stride;
      const i11 = i01 + 1;
      if ((r + c) % 2 === 0) {
        pushTri(i00, i10, i11);
        pushTri(i00, i11, i01);
      } else {
        pushTri(i00, i10, i01);
        pushTri(i10, i11, i01);
      }
    }
  }

  return { cols, rows, vertices, indices, triangleRevealT };
}

/**
 * Evaluates deformed screen positions `(outXY[2*i], outXY[2*i + 1])` in a local stage box
 * (preserved for direct stage usage and unit tests).
 */
export function deformMeshVertices(
  mesh: DragonMesh,
  bones: readonly SolvedBone[],
  pose: CelestialPose,
  stageX: number,
  stageY: number,
  stageW: number,
  stageH: number,
  outXY: Float32Array,
): void {
  const scaleX = stageW / DRAGON_ASPECT;
  const scaleY = stageH;
  const scale = pose.scale;

  for (let i = 0; i < mesh.vertices.length; i += 1) {
    const v = mesh.vertices[i];

    const bone0 = bones[v.b0];
    const dx0 = v.restX - bone0.restX;
    const dy0 = v.restY - bone0.restY;
    let px = (bone0.x + (dx0 * bone0.cos - dy0 * bone0.sin) * scale) * v.w0;
    let py = (bone0.y + (dx0 * bone0.sin + dy0 * bone0.cos) * scale) * v.w0;

    if (v.w1 > 0.0001) {
      const bone1 = bones[v.b1];
      const dx1 = v.restX - bone1.restX;
      const dy1 = v.restY - bone1.restY;
      px += (bone1.x + (dx1 * bone1.cos - dy1 * bone1.sin) * scale) * v.w1;
      py += (bone1.y + (dx1 * bone1.sin + dy1 * bone1.cos) * scale) * v.w1;
    }

    if (v.w2 > 0.0001) {
      const bone2 = bones[v.b2];
      const dx2 = v.restX - bone2.restX;
      const dy2 = v.restY - bone2.restY;
      px += (bone2.x + (dx2 * bone2.cos - dy2 * bone2.sin) * scale) * v.w2;
      py += (bone2.y + (dx2 * bone2.sin + dy2 * bone2.cos) * scale) * v.w2;
    }

    if (v.breathWeight > 0.02) {
      py += v.breathWeight * pose.breath * 0.007;
      px += v.breathWeight * pose.breath * 0.004;
    }

    if (v.maneWeight > 0.02) {
      px -= v.maneWeight * pose.maneDrag * 0.011;
      py += v.maneWeight * pose.maneDrag * 0.008;
    }

    outXY[i * 2] = stageX + px * scaleX;
    outXY[i * 2 + 1] = stageY + py * scaleY;
  }
}

/**
 * Evaluates deformed FULL-SCREEN world positions anchored around the root chest bone
 * `(placement.rootScreenX, placement.rootScreenY)` AND computes continuous per-vertex depth
 * into `outDepth` (`[-1 behind rail .. +1 in front of rail]`) — zero heap allocations per frame!
 *
 * Notice: `placement.perspectiveScale` uniformly scales screen projection AFTER fixed-length
 * local skeletal skinning, so camera perspective NEVER stretches or distorts bone proportions!
 */
export function deformMeshWorld(
  mesh: DragonMesh,
  bones: readonly SolvedBone[],
  pose: CelestialPose,
  placement: WorldPlacement,
  outXY: Float32Array,
  outDepth: Float32Array,
): void {
  const root = bones[0];
  const worldPixelsPerUnit = placement.baseFrameHeight * placement.perspectiveScale;
  const scale = pose.scale;

  for (let i = 0; i < mesh.vertices.length; i += 1) {
    const v = mesh.vertices[i];

    const bone0 = bones[v.b0];
    const dx0 = v.restX - bone0.restX;
    const dy0 = v.restY - bone0.restY;
    let px = (bone0.x + (dx0 * bone0.cos - dy0 * bone0.sin) * scale) * v.w0;
    let py = (bone0.y + (dx0 * bone0.sin + dy0 * bone0.cos) * scale) * v.w0;
    let depth = bone0.depth * v.w0;

    if (v.w1 > 0.0001) {
      const bone1 = bones[v.b1];
      const dx1 = v.restX - bone1.restX;
      const dy1 = v.restY - bone1.restY;
      px += (bone1.x + (dx1 * bone1.cos - dy1 * bone1.sin) * scale) * v.w1;
      py += (bone1.y + (dx1 * bone1.sin + dy1 * bone1.cos) * scale) * v.w1;
      depth += bone1.depth * v.w1;
    }

    if (v.w2 > 0.0001) {
      const bone2 = bones[v.b2];
      const dx2 = v.restX - bone2.restX;
      const dy2 = v.restY - bone2.restY;
      px += (bone2.x + (dx2 * bone2.cos - dy2 * bone2.sin) * scale) * v.w2;
      py += (bone2.y + (dx2 * bone2.sin + dy2 * bone2.cos) * scale) * v.w2;
      depth += bone2.depth * v.w2;
    }

    if (v.breathWeight > 0.02) {
      py += v.breathWeight * pose.breath * 0.007;
      px += v.breathWeight * pose.breath * 0.004;
    }

    if (v.maneWeight > 0.02) {
      // Secondary whisker/mane drag rotated into root heading space
      const localDragX = -v.maneWeight * pose.maneDrag * 0.013;
      const localDragY = v.maneWeight * pose.maneDrag * 0.009;
      px += localDragX * root.cos - localDragY * root.sin;
      py += localDragX * root.sin + localDragY * root.cos;
    }

    outXY[i * 2] = placement.rootScreenX + (px - root.x) * worldPixelsPerUnit;
    outXY[i * 2 + 1] = placement.rootScreenY + (py - root.y) * worldPixelsPerUnit;
    outDepth[i] = depth;
  }
}

/**
 * Transforms an anatomical UV coordinate anchored to a specific bone (e.g. Eye on B3_Head
 * or Tail Plume on B10_TailPlume) into full-screen viewport CSS pixel coordinates.
 */
export function transformBonePointWorld(
  uv: { u: number; v: number },
  bone: SolvedBone,
  root: SolvedBone,
  poseScale: number,
  placement: WorldPlacement,
): { x: number; y: number } {
  const rx = uv.u * DRAGON_ASPECT;
  const ry = uv.v;
  const dx = rx - bone.restX;
  const dy = ry - bone.restY;
  const px = bone.x + (dx * bone.cos - dy * bone.sin) * poseScale;
  const py = bone.y + (dx * bone.sin + dy * bone.cos) * poseScale;
  const worldPixelsPerUnit = placement.baseFrameHeight * placement.perspectiveScale;
  return {
    x: placement.rootScreenX + (px - root.x) * worldPixelsPerUnit,
    y: placement.rootScreenY + (py - root.y) * worldPixelsPerUnit,
  };
}

/**
 * Backwards-compatible stage-local point helper.
 */
export function transformBonePoint(
  uv: { u: number; v: number },
  bone: SolvedBone,
  scale: number,
  stageX: number,
  stageY: number,
  stageW: number,
  stageH: number,
): { x: number; y: number } {
  const rx = uv.u * DRAGON_ASPECT;
  const ry = uv.v;
  const dx = rx - bone.restX;
  const dy = ry - bone.restY;
  const px = bone.x + (dx * bone.cos - dy * bone.sin) * scale;
  const py = bone.y + (dx * bone.sin + dy * bone.cos) * scale;
  return {
    x: stageX + (px / DRAGON_ASPECT) * stageW,
    y: stageY + py * stageH,
  };
}
