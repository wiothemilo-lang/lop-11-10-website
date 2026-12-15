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
 * - Constant anatomical bone lengths across ALL poses (eliminates body stretching forever).
 */

import type { CelestialPose } from "./celestialPoses";

export interface BoneDef {
  id: string;
  parentIndex: number; // -1 for root (B0_Chest)
  /** Normalized rest joint position in source texture space [0..1] x [0..1]. */
  x: number;
  y: number;
  /** Influence radius in normalized aspect-corrected space for Gaussian LBS weighting. */
  radius: number;
}

export interface SolvedBone {
  id: string;
  parentIndex: number;
  /** Rest joint position in aspect-corrected space (x in [0..16/9], y in [0..1]). */
  restX: number;
  restY: number;
  /** Deformed joint position in aspect-corrected space. */
  x: number;
  y: number;
  /** World cumulative rotation delta (radians). */
  worldAngle: number;
  /** Precomputed cos/sin of worldAngle for fast LBS vertex skinning. */
  cos: number;
  sin: number;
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
}

export interface DragonMesh {
  cols: number;
  rows: number;
  vertices: SkinnedVertex[];
  /** Triangle vertex index triplets [i0, i1, i2, ...]. */
  indices: Uint16Array;
}

export const DRAGON_ASPECT = 16 / 9;

/**
 * Exact normalized anatomical eye center in the painted master artwork (for natural blinking).
 */
export const DRAGON_EYE_UV = { u: 0.836, v: 0.32 };

/**
 * Exact snout/pearl reference anchor in the painted master artwork.
 */
export const DRAGON_SNOUT_UV = { u: 0.902, v: 0.365 };

/**
 * 11-Bone Fixed-Length Anatomical Skeleton calibrated directly to
 * `public/dragon/celestial-dragon-desktop.webp` (1344×756 / 1280×720).
 *
 * Hierarchy:
 *   B0_Chest (root)
 *    ├── B1_NeckLow -> B2_NeckHigh -> B3_Head
 *    └── B4_TorsoFront -> B5_MidArch -> B6_HindHip -> B7_TailBase
 *          -> B8_TailCurve -> B9_TailNeck -> B10_TailPlume
 */
export const DRAGON_BONES: readonly BoneDef[] = [
  { id: "B0_Chest", parentIndex: -1, x: 0.725, y: 0.615, radius: 0.24 },
  { id: "B1_NeckLow", parentIndex: 0, x: 0.715, y: 0.445, radius: 0.19 },
  { id: "B2_NeckHigh", parentIndex: 1, x: 0.755, y: 0.315, radius: 0.18 },
  { id: "B3_Head", parentIndex: 2, x: 0.835, y: 0.325, radius: 0.23 },
  { id: "B4_TorsoFront", parentIndex: 0, x: 0.615, y: 0.575, radius: 0.22 },
  { id: "B5_MidArch", parentIndex: 4, x: 0.515, y: 0.445, radius: 0.22 },
  { id: "B6_HindHip", parentIndex: 5, x: 0.395, y: 0.525, radius: 0.24 },
  { id: "B7_TailBase", parentIndex: 6, x: 0.305, y: 0.585, radius: 0.21 },
  { id: "B8_TailCurve", parentIndex: 7, x: 0.24, y: 0.475, radius: 0.19 },
  { id: "B9_TailNeck", parentIndex: 8, x: 0.185, y: 0.385, radius: 0.18 },
  { id: "B10_TailPlume", parentIndex: 9, x: 0.105, y: 0.335, radius: 0.22 },
];

/**
 * Forward-kinematics solver preserving 100% FIXED bone segment lengths across every pose.
 */
export function solveSkeleton(pose: CelestialPose): SolvedBone[] {
  const solved: SolvedBone[] = new Array(DRAGON_BONES.length);

  for (let i = 0; i < DRAGON_BONES.length; i += 1) {
    const def = DRAGON_BONES[i];
    const restX = def.x * DRAGON_ASPECT;
    const restY = def.y;
    const localRot = pose.rotations[i] ?? 0;

    if (def.parentIndex < 0) {
      // Root bone translates smoothly without stretching any segment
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
      };
    } else {
      const parent = solved[def.parentIndex];
      // Exact fixed rest vector from parent joint to this joint
      const dx = restX - parent.restX;
      const dy = restY - parent.restY;
      // Rotate rest vector by parent's worldAngle -> guaranteed constant bone length!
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
      };
    }
  }

  return solved;
}

/**
 * Builds the smooth weighted triangle mesh fitted tightly around the painted character's
 * non-empty bounding box (`u in [0.04..0.95]`, `v in [0.08..0.93]`).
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

      // Rigid skull protection: keep the sculpted head, jaw, eyes, and snout razor-sharp
      const headDist = Math.hypot((u - 0.845) * DRAGON_ASPECT, v - 0.345);
      const isRigidSkull = headDist < 0.14 && u > 0.775 && v > 0.21 && v < 0.46;

      let b0 = 3;
      let w0 = 1;
      let b1 = 2;
      let w1 = 0;
      let b2 = 1;
      let w2 = 0;

      if (!isRigidSkull) {
        // Compute Gaussian influence from all 11 bones and select top 3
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

      // Whisker & outer flowing mane soft-sway envelope (never warps the skull core!)
      const isWhiskerZone = (u > 0.87 && v < 0.34) || (u > 0.73 && u < 0.85 && v > 0.41 && v < 0.49);
      const isManeTips = u > 0.65 && u < 0.78 && v > 0.17 && v < 0.34;
      const maneWeight = isWhiskerZone ? 0.9 : isManeTips ? 0.65 : 0;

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
      });
    }
  }

  // Alternate quad diagonal direction for symmetric curvature deformation
  const stride = cols + 1;
  const indices = new Uint16Array(cols * rows * 6);
  let ptr = 0;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i00 = r * stride + c;
      const i10 = i00 + 1;
      const i01 = i00 + stride;
      const i11 = i01 + 1;
      if ((r + c) % 2 === 0) {
        indices[ptr++] = i00;
        indices[ptr++] = i10;
        indices[ptr++] = i11;
        indices[ptr++] = i00;
        indices[ptr++] = i11;
        indices[ptr++] = i01;
      } else {
        indices[ptr++] = i00;
        indices[ptr++] = i10;
        indices[ptr++] = i01;
        indices[ptr++] = i10;
        indices[ptr++] = i11;
        indices[ptr++] = i01;
      }
    }
  }

  return { cols, rows, vertices, indices };
}

/**
 * Evaluates deformed screen positions `(outXY[2*i], outXY[2*i + 1])` for all mesh vertices
 * into a pre-allocated Float32Array (zero per-frame heap allocations!).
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

    // Linear Blend Skinning across up to 3 influencing bones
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

    // Subtle chest inhale/exhale expansion
    if (v.breathWeight > 0.02) {
      py += v.breathWeight * pose.breath * 0.007;
      px += v.breathWeight * pose.breath * 0.004;
    }

    // Secondary delayed whisker & mane tip momentum
    if (v.maneWeight > 0.02) {
      px -= v.maneWeight * pose.maneDrag * 0.011;
      py += v.maneWeight * pose.maneDrag * 0.008;
    }

    outXY[i * 2] = stageX + px * scaleX;
    outXY[i * 2 + 1] = stageY + py * scaleY;
  }
}

/**
 * Transforms an anatomical UV coordinate anchored to a specific bone (e.g. Eye on B3_Head)
 * into screen pixel coordinates.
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
