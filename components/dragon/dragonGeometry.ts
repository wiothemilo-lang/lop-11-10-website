/**
 * Arc-length spline mathematics and anatomical geometry builder for the
 * Imperial Vietnamese Eastern Dragon illustration.
 *
 * Pure functions — zero DOM access, zero React dependencies, fully unit-testable.
 * Pass 2 refinements:
 * - Pearl ALWAYS floats proudly ahead of the dragon's open jaws (zero overlap at 0%–50%).
 * - Legs are sculpted as continuous organic tapered limbs (no boxy trapezoid overlaps)
 *   with flowing elbow/knee flame tufts and 4 tapered curved talons.
 * - Tail plume upgraded to a multi-tongue Vietnamese imperial flame-leaf crest.
 * - Muddy background stripe replaced by delicate traditional Eastern scrolling cloud wisps.
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface SpineSample {
  x: number;
  y: number;
  /** Unit forward tangent (pointing from tail toward head). */
  tx: number;
  ty: number;
  /** Unit dorsal normal (pointing "up" out of the dragon's back). */
  nx: number;
  ny: number;
  /** Normalized station along spine: 0 = head/neck junction, 1 = tail tip. */
  u: number;
  /** Anatomical half-width at this station. */
  halfWidth: number;
}

export interface LegGeometry {
  id: "foreFar" | "foreNear" | "hindFar" | "hindNear";
  layer: "back" | "front";
  /** Shoulder/hip socket anchored smoothly inside the torso. */
  socket: Vec2;
  /** Continuous organic sculpted limb silhouette (thigh -> knee/elbow -> shin -> paw). */
  limbPath: string;
  /** Subtle knee/shin scale ridge accent lines. */
  accentPath: string;
  /** Flowing multi-strand flame-tuft hair sweeping from elbow/knee. */
  tuftPath: string;
  /** 4 tapered curved imperial talons/claws radiating from the paw. */
  clawsPath: string;
}

export interface DragonPose {
  viewBoxWidth: number;
  viewBoxHeight: number;
  /** Progress-synced rail coordinates inside the SVG coordinate space. */
  railStartX: number;
  railEndX: number;
  railY: number;
  /** Luminous guiding pearl coordinates (always proudly ahead of snout). */
  pearl: Vec2;
  /** Head anchor position & orientation (degrees). */
  head: {
    x: number;
    y: number;
    angleDeg: number;
    scale: number;
    /** Delayed secondary motion angle for the layered mane. */
    maneSwayDeg: number;
    /** Two long calligraphic whisker SVG paths in head-local space. */
    upperWhiskerPath: string;
    lowerWhiskerPath: string;
  };
  /** Continuous closed muscular body silhouette path. */
  bodyPath: string;
  /** Differentiated ventral belly silhouette path. */
  bellyPath: string;
  /** Transverse segmented belly plate striation lines. */
  bellyRibsPath: string;
  /** Staggered rows of structured overlapping crescent scales. */
  scalesPath: string;
  /** Carved flame-leaf dorsal crest spines along the ridge. */
  dorsalFinsPath: string;
  /** Four anatomically coherent sculpted legs with curved claws. */
  legs: LegGeometry[];
  /** Multi-tongue tapered ornamental flame-shaped tail crest at tail tip. */
  tailPlumePath: string;
  /** Inner luminous veins inside the flame tail crest. */
  tailInnerPath: string;
  /** Delicate Eastern scrolling cloud motifs positioned beneath the arches. */
  cloudsPath: string;
}

export interface StageConfig {
  isMobile: boolean;
  /** Progress in [0, 1]. */
  progress: number;
  /** Continuous elapsed time in seconds (delta-time accumulated). */
  timeSec: number;
  /** Ascension transition factor in [0, 1] (0 during loading, 0->1 during swoop-out). */
  ascension?: number;
}

const SPINE_SAMPLES = 38;

function fmt(n: number): string {
  return n.toFixed(1);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function catmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

/**
 * Anatomical half-width profile along the Eastern Dragon spine (u = 0 at neck, u = 1 at tail tip).
 */
export function dragonHalfWidth(u: number, scale: number): number {
  const neck = Math.exp(-Math.pow((u - 0.04) / 0.09, 2)) * 2.1;
  const chest = Math.exp(-Math.pow((u - 0.22) / 0.16, 2)) * 5.0;
  const haunch = Math.exp(-Math.pow((u - 0.58) / 0.17, 2)) * 3.6;
  const base = 10.0 * Math.pow(Math.max(0, 1 - u * 0.92), 0.78) + 1.3;
  return (base + chest + haunch - neck) * scale;
}

export function resampleArcLength(rawPoints: Vec2[], count: number, scale: number): SpineSample[] {
  const cumLen: number[] = [0];
  for (let i = 1; i < rawPoints.length; i += 1) {
    const d = Math.hypot(rawPoints[i].x - rawPoints[i - 1].x, rawPoints[i].y - rawPoints[i - 1].y);
    cumLen.push(cumLen[i - 1] + d);
  }
  const totalLen = Math.max(1, cumLen[cumLen.length - 1]);
  const pts: Vec2[] = [];

  let segIdx = 0;
  for (let i = 0; i < count; i += 1) {
    const target = (i / (count - 1)) * totalLen;
    while (segIdx < cumLen.length - 2 && cumLen[segIdx + 1] < target) {
      segIdx += 1;
    }
    const segLen = Math.max(0.0001, cumLen[segIdx + 1] - cumLen[segIdx]);
    const localT = (target - cumLen[segIdx]) / segLen;
    pts.push({
      x: lerp(rawPoints[segIdx].x, rawPoints[segIdx + 1].x, localT),
      y: lerp(rawPoints[segIdx].y, rawPoints[segIdx + 1].y, localT),
    });
  }

  return pts.map((p, i) => {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const fx = prev.x - next.x;
    const fy = prev.y - next.y;
    const len = Math.hypot(fx, fy) || 1;
    const tx = fx / len;
    const ty = fy / len;
    const nx = ty;
    const ny = -tx;
    const u = i / (count - 1);
    return {
      x: p.x,
      y: p.y,
      tx,
      ty,
      nx,
      ny,
      u,
      halfWidth: dragonHalfWidth(u, scale),
    };
  });
}

/**
 * Generates a continuous, organically sculpted Eastern dragon leg (zero boxy rectangles):
 * rounded muscular hip/shoulder -> curved elbow/knee with flame tuft -> tapered shin ->
 * sculpted dragon paw with 4 sharp curved talons.
 */
function buildLeg(
  id: LegGeometry["id"],
  layer: LegGeometry["layer"],
  sample: SpineSample,
  scale: number,
  stridePhase: number,
  isFore: boolean,
): LegGeometry {
  const depthShift = layer === "back" ? -6 * scale : 3 * scale;
  // Anchor slightly inside the lower muscular torso so shoulder blends naturally
  const socket: Vec2 = {
    x: sample.x - sample.nx * (sample.halfWidth * 0.25) + sample.tx * depthShift,
    y: sample.y - sample.ny * (sample.halfWidth * 0.25) + sample.ty * depthShift,
  };

  // Use world-downward bias blended with body ventral normal so legs always hang naturally
  const vx = lerp(-sample.nx, 0, 0.45);
  const vy = lerp(-sample.ny, 1, 0.45);
  const vLen = Math.hypot(vx, vy) || 1;
  const dnx = vx / vLen;
  const dny = vy / vLen;

  const tx = sample.tx;
  const ty = sample.ty;

  const swing = Math.sin(stridePhase) * 0.22;
  const lift = Math.cos(stridePhase) * 0.14;

  const upperLen = (isFore ? 23 : 25) * scale;
  const lowerLen = (isFore ? 21 : 22) * scale;

  const elbow: Vec2 = {
    x: socket.x + (dnx * (0.86 - lift * 0.22) + tx * (isFore ? -0.34 + swing : -0.62 + swing)) * upperLen,
    y: socket.y + (dny * (0.86 - lift * 0.22) + ty * (isFore ? -0.34 + swing : -0.62 + swing)) * upperLen,
  };

  const wrist: Vec2 = {
    x: elbow.x + (dnx * (0.64 + lift * 0.2) + tx * (isFore ? 0.78 + swing * 0.5 : 0.56 + swing * 0.5)) * lowerLen,
    y: elbow.y + (dny * (0.64 + lift * 0.2) + ty * (isFore ? 0.78 + swing * 0.5 : 0.56 + swing * 0.5)) * lowerLen,
  };

  // Perpendiculars for smooth continuous limb outline
  const udx = elbow.x - socket.x;
  const udy = elbow.y - socket.y;
  const uLen = Math.hypot(udx, udy) || 1;
  const unx = -udy / uLen;
  const uny = udx / uLen;

  const ldx = wrist.x - elbow.x;
  const ldy = wrist.y - elbow.y;
  const lLen = Math.hypot(ldx, ldy) || 1;
  const lnx = -ldy / lLen;
  const lny = ldx / lLen;

  const shoulderW = 7.4 * scale;
  const elbowW = 4.3 * scale;
  const wristW = 2.8 * scale;

  // One continuous closed organic Bezier contour from shoulder -> elbow -> wrist -> back to shoulder
  const sLead = { x: socket.x + unx * shoulderW, y: socket.y + uny * shoulderW };
  const sTrail = { x: socket.x - unx * (shoulderW * 0.78), y: socket.y - uny * (shoulderW * 0.78) };
  const eOut = { x: elbow.x + (unx + lnx) * 0.52 * elbowW, y: elbow.y + (uny + lny) * 0.52 * elbowW };
  const eIn = { x: elbow.x - (unx + lnx) * 0.52 * elbowW, y: elbow.y - (uny + lny) * 0.52 * elbowW };
  const wOut = { x: wrist.x + lnx * wristW, y: wrist.y + lny * wristW };
  const wIn = { x: wrist.x - lnx * wristW, y: wrist.y - lny * wristW };

  const limbPath = [
    `M ${fmt(sLead.x)} ${fmt(sLead.y)}`,
    `Q ${fmt(lerp(sLead.x, eOut.x, 0.55) + unx * 2.2 * scale)} ${fmt(lerp(sLead.y, eOut.y, 0.55) + uny * 2.2 * scale)}, ${fmt(eOut.x)} ${fmt(eOut.y)}`,
    `Q ${fmt(lerp(eOut.x, wOut.x, 0.5) + lnx * 1.1 * scale)} ${fmt(lerp(eOut.y, wOut.y, 0.5) + lny * 1.1 * scale)}, ${fmt(wOut.x)} ${fmt(wOut.y)}`,
    `Q ${fmt(wrist.x + (ldx / lLen) * 3.5 * scale)} ${fmt(wrist.y + (ldy / lLen) * 3.5 * scale)}, ${fmt(wIn.x)} ${fmt(wIn.y)}`,
    `Q ${fmt(lerp(wIn.x, eIn.x, 0.5) - lnx * 0.8 * scale)} ${fmt(lerp(wIn.y, eIn.y, 0.5) - lny * 0.8 * scale)}, ${fmt(eIn.x)} ${fmt(eIn.y)}`,
    `Q ${fmt(lerp(eIn.x, sTrail.x, 0.5) - unx * 1.4 * scale)} ${fmt(lerp(eIn.y, sTrail.y, 0.5) - uny * 1.4 * scale)}, ${fmt(sTrail.x)} ${fmt(sTrail.y)}`,
    `Q ${fmt(socket.x - dnx * 4 * scale)} ${fmt(socket.y - dny * 4 * scale)}, ${fmt(sLead.x)} ${fmt(sLead.y)}`,
    "Z",
  ].join(" ");

  // Subtle anatomical muscle & shin scale crease lines
  const accentPath = [
    `M ${fmt(lerp(socket.x, elbow.x, 0.35))} ${fmt(lerp(socket.y, elbow.y, 0.35))} Q ${fmt(lerp(socket.x, elbow.x, 0.7))} ${fmt(lerp(socket.y, elbow.y, 0.7))}, ${fmt(elbow.x)} ${fmt(elbow.y)}`,
    `M ${fmt(lerp(elbow.x, wrist.x, 0.4) + lnx * 1.5 * scale)} ${fmt(lerp(elbow.y, wrist.y, 0.4) + lny * 1.5 * scale)} L ${fmt(lerp(elbow.x, wrist.x, 0.4) - lnx * 1.5 * scale)} ${fmt(lerp(elbow.y, wrist.y, 0.4) - lny * 1.5 * scale)}`,
    `M ${fmt(lerp(elbow.x, wrist.x, 0.7) + lnx * 1.4 * scale)} ${fmt(lerp(elbow.y, wrist.y, 0.7) + lny * 1.4 * scale)} L ${fmt(lerp(elbow.x, wrist.x, 0.7) - lnx * 1.4 * scale)} ${fmt(lerp(elbow.y, wrist.y, 0.7) - lny * 1.4 * scale)}`,
  ].join(" ");

  // Flowing 2-strand imperial flame hair sweeping from the elbow/knee
  const backX = -tx * 15 * scale - dnx * 2 * scale;
  const backY = -ty * 15 * scale - dny * 2 * scale;
  const tuftPath = [
    `M ${fmt(elbow.x)} ${fmt(elbow.y)}`,
    `Q ${fmt(elbow.x + backX * 0.5 - dnx * 5 * scale)} ${fmt(elbow.y + backY * 0.5 - dny * 5 * scale)}, ${fmt(elbow.x + backX)} ${fmt(elbow.y + backY)}`,
    `Q ${fmt(elbow.x + backX * 0.55 + dnx * 1.5 * scale)} ${fmt(elbow.y + backY * 0.55 + dny * 1.5 * scale)}, ${fmt(elbow.x + backX * 0.72 + dnx * 6 * scale)} ${fmt(elbow.y + backY * 0.72 + dny * 6 * scale)}`,
    `Q ${fmt(elbow.x + backX * 0.3 + dnx * 4 * scale)} ${fmt(elbow.y + backY * 0.3 + dny * 4 * scale)}, ${fmt(elbow.x - tx * 2 * scale)} ${fmt(elbow.y - ty * 2 * scale)}`,
    "Z",
  ].join(" ");

  // 4 distinct tapered curved imperial talons radiating from the dragon paw
  const footAng = Math.atan2(ldy, ldx);
  const clawAngles = [-0.58, -0.16, 0.28, 0.88];
  const clawLengths = [9.5, 13.0, 11.8, 8.2];
  const clawsPath = clawAngles
    .map((offset, idx) => {
      const a = footAng + offset;
      const len = clawLengths[idx] * scale;
      const midX = wrist.x + Math.cos(a) * len * 0.58;
      const midY = wrist.y + Math.sin(a) * len * 0.58;
      const hookA = a + (idx === 3 ? -0.48 : 0.45);
      const tipX = midX + Math.cos(hookA) * len * 0.56;
      const tipY = midY + Math.sin(hookA) * len * 0.56;
      return `M ${fmt(wrist.x)} ${fmt(wrist.y)} Q ${fmt(midX)} ${fmt(midY)}, ${fmt(tipX)} ${fmt(tipY)}`;
    })
    .join(" ");

  return { id, layer, socket, limbPath, accentPath, tuftPath, clawsPath };
}

/**
 * Generates delicate Vietnamese scrolling cloud-wisp lines (`mây cuộn`) beneath the dragon's arches.
 */
function buildCloudWisp(cx: number, cy: number, scale: number): string {
  const s = scale;
  return [
    `M ${fmt(cx - 32 * s)} ${fmt(cy + 4 * s)}`,
    `C ${fmt(cx - 22 * s)} ${fmt(cy - 6 * s)}, ${fmt(cx - 8 * s)} ${fmt(cy - 7 * s)}, ${fmt(cx + 2 * s)} ${fmt(cy - 1 * s)}`,
    `C ${fmt(cx + 12 * s)} ${fmt(cy - 9 * s)}, ${fmt(cx + 28 * s)} ${fmt(cy - 6 * s)}, ${fmt(cx + 34 * s)} ${fmt(cy + 3 * s)}`,
    `C ${fmt(cx + 28 * s)} ${fmt(cy + 9 * s)}, ${fmt(cx + 18 * s)} ${fmt(cy + 8 * s)}, ${fmt(cx + 16 * s)} ${fmt(cy + 2 * s)}`,
    `M ${fmt(cx - 18 * s)} ${fmt(cy + 8 * s)}`,
    `Q ${fmt(cx)} ${fmt(cy + 4 * s)}, ${fmt(cx + 22 * s)} ${fmt(cy + 10 * s)}`,
  ].join(" ");
}

export function computeDragonPose(config: StageConfig): DragonPose {
  const { isMobile, timeSec } = config;
  const progress = Math.min(1, Math.max(0, config.progress));
  const ascension = Math.min(1, Math.max(0, config.ascension ?? 0));

  const viewBoxWidth = isMobile ? 460 : 920;
  const viewBoxHeight = isMobile ? 235 : 275;
  const scale = isMobile ? 0.84 : 1.05;

  const railStartX = isMobile ? 48 : 112;
  const railEndX = isMobile ? 412 : 808;
  const railY = isMobile ? 208 : 244;

  // Head advances smoothly from left coiled posture (0%) to full soaring right posture (100%)
  const minHeadX = isMobile ? 164 : 262;
  const maxHeadX = isMobile ? 356 : 756;
  const headBaseX = lerp(minHeadX, maxHeadX, progress);

  const swimBob = Math.sin(timeSec * 2.5) * (isMobile ? 4.2 : 5.8);
  const ascensionLiftY = -Math.pow(ascension, 1.35) * (isMobile ? 115 : 145);
  const ascensionShiftX = ascension * (isMobile ? 36 : 68);

  const headX = headBaseX + ascensionShiftX;
  const headY = (isMobile ? 106 : 116) + swimBob - progress * (isMobile ? 8 : 12) + ascensionLiftY;

  // PASS 2 FIX: Pearl ALWAYS floats proudly ahead of the dragon's open jaws (zero overlap at 0%–50%)
  const pearlLeadX = (isMobile ? 60 : 76) * (1 - ascension * 0.25);
  const pearl: Vec2 = {
    x: Math.min(viewBoxWidth - 24, headX + pearlLeadX),
    y: headY - (isMobile ? 6 : 8) + Math.sin(timeSec * 3.2) * 3.4 - ascension * 24,
  };

  const bodySpan = lerp(isMobile ? 132 : 212, isMobile ? 275 : 510, Math.pow(progress, 0.72));
  const waveAmp = lerp(isMobile ? 32 : 44, isMobile ? 25 : 35, progress);
  const travel = timeSec * 2.3;

  const ctrl: Vec2[] = [
    { x: headX - 8 * scale, y: headY + 4 * scale },
    {
      x: headX - bodySpan * 0.16,
      y: headY + (isMobile ? 22 : 28) + Math.sin(travel - 0.6) * waveAmp * 0.42,
    },
    {
      x: headX - bodySpan * 0.34,
      y: headY - waveAmp * 0.9 + Math.sin(travel - 1.55) * waveAmp * 0.48,
    },
    {
      x: headX - bodySpan * 0.53,
      y: headY + waveAmp * 0.7 + Math.sin(travel - 2.55) * waveAmp * 0.48,
    },
    {
      x: headX - bodySpan * 0.73,
      y: headY - waveAmp * 0.66 + Math.sin(travel - 3.5) * waveAmp * 0.52,
    },
    {
      x: headX - bodySpan * 0.9,
      y: headY + waveAmp * 0.46 + Math.sin(travel - 4.6) * waveAmp * 0.58,
    },
    {
      x: headX - bodySpan * 1.03,
      y: headY - waveAmp * 0.2 + Math.sin(travel - 5.5) * waveAmp * 0.64,
    },
  ];

  const minXBound = isMobile ? 28 : 48;
  for (let i = 1; i < ctrl.length; i += 1) {
    if (ctrl[i].x < minXBound) {
      const overflow = minXBound - ctrl[i].x;
      ctrl[i].x = minXBound + Math.min(26, overflow * 0.24);
      ctrl[i].y += (i % 2 === 0 ? -1 : 1) * Math.min(22, overflow * 0.26);
    }
  }

  const dense: Vec2[] = [];
  const padded = [ctrl[0], ...ctrl, ctrl[ctrl.length - 1]];
  const stepsPerSpan = 12;
  for (let s = 0; s < ctrl.length - 1; s += 1) {
    for (let k = 0; k < stepsPerSpan; k += 1) {
      dense.push(catmullRom(padded[s], padded[s + 1], padded[s + 2], padded[s + 3], k / stepsPerSpan));
    }
  }
  dense.push(ctrl[ctrl.length - 1]);

  const samples = resampleArcLength(dense, SPINE_SAMPLES, scale);

  // 1. Continuous muscular body silhouette
  const dorsalPts: Vec2[] = [];
  const ventralPts: Vec2[] = [];
  const bellyInnerPts: Vec2[] = [];

  for (const s of samples) {
    dorsalPts.push({ x: s.x + s.nx * s.halfWidth, y: s.y + s.ny * s.halfWidth });
    ventralPts.push({ x: s.x - s.nx * s.halfWidth, y: s.y - s.ny * s.halfWidth });
    bellyInnerPts.push({
      x: s.x - s.nx * (s.halfWidth * 0.24),
      y: s.y - s.ny * (s.halfWidth * 0.24),
    });
  }

  const bodyPathParts = [`M ${fmt(dorsalPts[0].x)} ${fmt(dorsalPts[0].y)}`];
  for (let i = 1; i < dorsalPts.length; i += 1) {
    bodyPathParts.push(`L ${fmt(dorsalPts[i].x)} ${fmt(dorsalPts[i].y)}`);
  }
  for (let i = ventralPts.length - 1; i >= 0; i -= 1) {
    bodyPathParts.push(`L ${fmt(ventralPts[i].x)} ${fmt(ventralPts[i].y)}`);
  }
  bodyPathParts.push("Z");
  const bodyPath = bodyPathParts.join(" ");

  // 2. Differentiated segmented belly silhouette & transverse striations
  const bellyEndIdx = Math.floor(samples.length * 0.88);
  const bellyParts = [`M ${fmt(bellyInnerPts[0].x)} ${fmt(bellyInnerPts[0].y)}`];
  for (let i = 1; i <= bellyEndIdx; i += 1) {
    bellyParts.push(`L ${fmt(bellyInnerPts[i].x)} ${fmt(bellyInnerPts[i].y)}`);
  }
  for (let i = bellyEndIdx; i >= 0; i -= 1) {
    bellyParts.push(`L ${fmt(ventralPts[i].x)} ${fmt(ventralPts[i].y)}`);
  }
  bellyParts.push("Z");
  const bellyPath = bellyParts.join(" ");

  const bellyRibs: string[] = [];
  for (let i = 2; i < bellyEndIdx - 1; i += 1) {
    const a = bellyInnerPts[i];
    const b = ventralPts[i];
    const s = samples[i];
    const midX = (a.x + b.x) * 0.5 + s.tx * 2.2 * scale;
    const midY = (a.y + b.y) * 0.5 + s.ty * 2.2 * scale;
    bellyRibs.push(`M ${fmt(a.x)} ${fmt(a.y)} Q ${fmt(midX)} ${fmt(midY)}, ${fmt(b.x)} ${fmt(b.y)}`);
  }
  const bellyRibsPath = bellyRibs.join(" ");

  // 3. Structured overlapping crescent scales
  const scaleArcs: string[] = [];
  for (let i = 2; i < samples.length - 5; i += 1) {
    const s = samples[i];
    const r = Math.max(2.2, s.halfWidth * 0.42);
    const rows = i % 2 === 0 ? [0.56, 0.14] : [0.36];
    for (const rowOffset of rows) {
      const cx = s.x + s.nx * (s.halfWidth * rowOffset);
      const cy = s.y + s.ny * (s.halfWidth * rowOffset);
      const p1x = cx + s.nx * r * 0.72 + s.tx * r * 0.18;
      const p1y = cy + s.ny * r * 0.72 + s.ty * r * 0.18;
      const tipX = cx - s.tx * r * 0.95;
      const tipY = cy - s.ty * r * 0.95;
      const p2x = cx - s.nx * r * 0.72 + s.tx * r * 0.18;
      const p2y = cy - s.ny * r * 0.72 + s.ty * r * 0.18;
      scaleArcs.push(
        `M ${fmt(p1x)} ${fmt(p1y)} Q ${fmt(tipX)} ${fmt(tipY)}, ${fmt(p2x)} ${fmt(p2y)}`,
      );
    }
  }
  const scalesPath = scaleArcs.join(" ");

  // 4. Carved flame-leaf dorsal crest spines
  const finParts: string[] = [];
  for (let i = 2; i < samples.length - 3; i += 1) {
    const s = samples[i];
    const prev = samples[i - 1];
    const taper = Math.pow(1 - s.u, 0.65);
    const finH = (11.5 * taper + 2.2) * scale;
    const base1 = dorsalPts[i - 1];
    const base2 = dorsalPts[i];
    const tipX = base2.x + s.nx * finH - s.tx * (finH * 0.85);
    const tipY = base2.y + s.ny * finH - s.ty * (finH * 0.85);
    const ctrlX = (base1.x + base2.x) * 0.5 + prev.nx * (finH * 0.72);
    const ctrlY = (base1.y + base2.y) * 0.5 + prev.ny * (finH * 0.72);
    finParts.push(
      `M ${fmt(base1.x)} ${fmt(base1.y)} Q ${fmt(ctrlX)} ${fmt(ctrlY)}, ${fmt(tipX)} ${fmt(tipY)} L ${fmt(base2.x)} ${fmt(base2.y)}`,
    );
  }
  const dorsalFinsPath = finParts.join(" ");

  // 5. Four sculpted continuous organic legs with curved talons
  const foreIdx = Math.round(samples.length * 0.22);
  const hindIdx = Math.round(samples.length * 0.58);
  const gait = timeSec * 2.4;
  const legs: LegGeometry[] = [
    buildLeg("foreFar", "back", samples[Math.max(3, foreIdx - 1)], scale * 0.93, gait + Math.PI, true),
    buildLeg("hindFar", "back", samples[Math.max(8, hindIdx - 1)], scale * 0.91, gait + 0.5, false),
    buildLeg("foreNear", "front", samples[foreIdx], scale, gait, true),
    buildLeg("hindNear", "front", samples[hindIdx], scale * 0.97, gait + Math.PI + 0.5, false),
  ];

  // 6. Multi-tongue Vietnamese Imperial Flame-Leaf Tail Crest (3 calligraphic flame plumes)
  const tailTip = samples[samples.length - 1];
  const tailWhip = Math.sin(timeSec * 3.0 - 4.8) * 0.2;
  const dX = -tailTip.tx * Math.cos(tailWhip) + tailTip.ty * Math.sin(tailWhip);
  const dY = -tailTip.ty * Math.cos(tailWhip) - tailTip.tx * Math.sin(tailWhip);
  const tnx = -dY;
  const tny = dX;
  const tLen = 40 * scale;

  const pt = (along: number, across: number) =>
    `${fmt(tailTip.x + dX * along * tLen + tnx * across * scale)} ${fmt(tailTip.y + dY * along * tLen + tny * across * scale)}`;

  const tailPlumePath = [
    `M ${fmt(tailTip.x)} ${fmt(tailTip.y)}`,
    // Upper flame curl
    `C ${pt(0.28, 12)}, ${pt(0.58, 18)}, ${pt(0.84, 12)}`,
    `Q ${pt(0.66, 8)}, ${pt(0.58, 4)}`,
    // Central elongated imperial flame tongue
    `C ${pt(0.82, 5)}, ${pt(1.04, 2)}, ${pt(1.22, -2)}`,
    `C ${pt(0.96, -7)}, ${pt(0.76, -6)}, ${pt(0.62, -5)}`,
    // Lower flame curl
    `C ${pt(0.76, -12)}, ${pt(0.56, -17)}, ${pt(0.32, -13)}`,
    `Q ${pt(0.16, -8)}, ${fmt(tailTip.x)} ${fmt(tailTip.y)}`,
    "Z",
  ].join(" ");

  const tailInnerPath = [
    `M ${fmt(tailTip.x)} ${fmt(tailTip.y)} Q ${pt(0.48, 3)}, ${pt(1.02, -1)}`,
    `M ${pt(0.2, 2)} Q ${pt(0.48, 10)}, ${pt(0.72, 11)}`,
    `M ${pt(0.2, -2)} Q ${pt(0.45, -9)}, ${pt(0.62, -11)}`,
  ].join(" ");

  // 7. Natural head orientation aimed smoothly toward the leading pearl
  const toPearlAng = Math.atan2(pearl.y - headY, pearl.x - headX);
  const rawAngleDeg = (toPearlAng * 180) / Math.PI;
  const clampedAngleDeg = Math.max(-20, Math.min(14, rawAngleDeg * 0.5 - ascension * 22));

  const maneSwayDeg = Math.sin(timeSec * 3.0 - 0.85) * 6.0;
  const wWaveA = Math.sin(timeSec * 3.7 - 0.6) * 4.8;
  const wWaveB = Math.cos(timeSec * 3.1 - 1.1) * 5.6;

  const upperWhiskerPath = `M 36 -5 C 50 ${fmt(-14 + wWaveA * 0.5)}, 40 ${fmt(-26 - wWaveA * 0.6)}, 16 ${fmt(-28 + wWaveB * 0.5)} C 2 ${fmt(-30 + wWaveA * 0.4)}, -14 ${fmt(-22 - wWaveB * 0.5)}, -26 ${fmt(-26 + wWaveA)}`;
  const lowerWhiskerPath = `M 33 5 C 46 ${fmt(16 + wWaveB * 0.5)}, 28 ${fmt(27 - wWaveA * 0.6)}, 6 ${fmt(26 + wWaveB * 0.5)} C -10 ${fmt(25 - wWaveA * 0.4)}, -24 ${fmt(32 + wWaveB * 0.5)}, -36 ${fmt(24 - wWaveA)}`;

  // 8. Delicate traditional Eastern scrolling cloud wisps positioned beneath the dragon's arches
  const cloud1 = samples[Math.round(samples.length * 0.28)];
  const cloud2 = samples[Math.round(samples.length * 0.72)];
  const cloudsPath = [
    buildCloudWisp(cloud1.x, cloud1.y + 34 * scale, 0.85 * scale),
    buildCloudWisp(cloud2.x, cloud2.y + 28 * scale, 0.72 * scale),
  ].join(" ");

  return {
    viewBoxWidth,
    viewBoxHeight,
    railStartX,
    railEndX,
    railY,
    pearl,
    head: {
      x: samples[0].x,
      y: samples[0].y,
      angleDeg: clampedAngleDeg,
      scale,
      maneSwayDeg,
      upperWhiskerPath,
      lowerWhiskerPath,
    },
    bodyPath,
    bellyPath,
    bellyRibsPath,
    scalesPath,
    dorsalFinsPath,
    legs,
    tailPlumePath,
    tailInnerPath,
    cloudsPath,
  };
}
