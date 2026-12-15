/**
 * Authored creature poses & C1-continuous pose-to-pose animation choreography
 * for "CELESTIAL DRAGON — The Guardian of Memories".
 *
 * Notice:
 * - Zero body stretching: all poses operate strictly on fixed-length bone joint rotations
 *   and world flight translation/banking.
 * - Loading progress NEVER stretches or distorts the dragon's anatomy.
 * - When loading stalls, the dragon seamlessly loops between `forwardGlide` and
 *   `gentleBanking` with natural breathing and blinking until readiness arrives.
 */

export type CelestialPoseName =
  | "restingCoil"
  | "alertHeadRaise"
  | "gatheringEnergy"
  | "forwardGlide"
  | "extendedFlight"
  | "gentleBanking"
  | "ascensionAnticipation"
  | "upwardFlight";

export const CELESTIAL_POSE_LIST: Array<{ id: CelestialPoseName; label: string }> = [
  { id: "restingCoil", label: "Resting Coil" },
  { id: "alertHeadRaise", label: "Alert Head Raise" },
  { id: "gatheringEnergy", label: "Gathering Energy" },
  { id: "forwardGlide", label: "Forward Glide" },
  { id: "extendedFlight", label: "Extended Flight" },
  { id: "gentleBanking", label: "Gentle Banking" },
  { id: "ascensionAnticipation", label: "Ascension Anticipation" },
  { id: "upwardFlight", label: "Upward Flight" },
];

/**
 * 11 fixed-length bone delta rotations (radians relative to painted rest pose):
 * [0]  B0_Chest      (root orientation / aerodynamic pitch & banking)
 * [1]  B1_NeckLow    (lower neck arch)
 * [2]  B2_NeckHigh   (upper neck lift / turn)
 * [3]  B3_Head       (sculpted skull orientation — anticipates direction)
 * [4]  B4_TorsoFront (front muscular torso)
 * [5]  B5_MidArch    (mid serpentine arch)
 * [6]  B6_HindHip    (hindquarters)
 * [7]  B7_TailBase   (upper tail)
 * [8]  B8_TailCurve  (mid tail)
 * [9]  B9_TailNeck   (slender lower tail)
 * [10] B10_TailPlume (ornamental flame plume follow-through)
 */
export interface CelestialPose {
  /** Root translation offset in normalized stage units (fraction of character frame). */
  offsetX: number;
  offsetY: number;
  /** Subtle uniform scale (kept near 1.0 to preserve consistent character proportions). */
  scale: number;
  /** 11 fixed-length bone local rotation deltas in radians. */
  rotations: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  /** Chest breathing expansion factor [-1, 1]. */
  breath: number;
  /** Whisker & mane secondary trailing sway [-1, 1]. */
  maneDrag: number;
  /** Natural eyelid closure [0 = open, 1 = closed]. */
  blink: number;
  /** Opacity for atmospheric ink-mist dissolution during final upward flight [0, 1]. */
  opacity: number;
}

/**
 * 8 carefully authored creature key poses.
 * Kept restrained and anatomically grounded so every paused frame preserves
 * the painted dragon's sculptural silhouette without rubbery over-bending.
 */
export const AUTHORED_POSES: Record<CelestialPoseName, CelestialPose> = {
  restingCoil: {
    offsetX: -0.045,
    offsetY: 0.022,
    scale: 0.98,
    rotations: [0.025, 0.045, 0.035, 0.045, -0.045, 0.065, -0.055, 0.075, -0.065, 0.075, -0.05],
    breath: -0.35,
    maneDrag: -0.25,
    blink: 0,
    opacity: 1,
  },
  alertHeadRaise: {
    offsetX: -0.03,
    offsetY: 0.008,
    scale: 0.99,
    rotations: [-0.015, -0.05, -0.045, -0.065, -0.02, 0.04, -0.035, 0.045, -0.04, 0.055, -0.03],
    breath: 0.25,
    maneDrag: 0.15,
    blink: 0,
    opacity: 1,
  },
  gatheringEnergy: {
    offsetX: -0.04,
    offsetY: 0.026,
    scale: 0.995,
    rotations: [0.035, 0.03, -0.03, -0.04, -0.06, 0.075, -0.065, 0.085, -0.075, 0.085, -0.06],
    breath: 0.85,
    maneDrag: -0.45,
    blink: 0,
    opacity: 1,
  },
  forwardGlide: {
    offsetX: 0.005,
    offsetY: -0.006,
    scale: 1.0,
    rotations: [-0.01, -0.015, 0.01, -0.015, 0.025, -0.035, 0.04, -0.045, 0.055, -0.065, 0.07],
    breath: 0.15,
    maneDrag: 0.45,
    blink: 0,
    opacity: 1,
  },
  extendedFlight: {
    offsetX: 0.03,
    offsetY: -0.018,
    scale: 1.005,
    rotations: [-0.028, -0.03, -0.015, -0.025, 0.045, -0.055, 0.05, -0.06, 0.065, -0.075, 0.085],
    breath: -0.2,
    maneDrag: 0.72,
    blink: 0,
    opacity: 1,
  },
  gentleBanking: {
    offsetX: 0.018,
    offsetY: 0.01,
    scale: 1.0,
    rotations: [0.024, -0.022, 0.028, 0.018, -0.032, 0.048, -0.042, 0.058, -0.062, 0.072, -0.068],
    breath: 0.45,
    maneDrag: 0.25,
    blink: 0,
    opacity: 1,
  },
  ascensionAnticipation: {
    offsetX: 0.012,
    offsetY: 0.03,
    scale: 1.0,
    rotations: [-0.035, -0.065, -0.055, -0.085, -0.055, 0.075, -0.065, 0.085, -0.075, 0.095, -0.075],
    breath: 1.0,
    maneDrag: -0.55,
    blink: 0,
    opacity: 1,
  },
  upwardFlight: {
    offsetX: 0.085,
    offsetY: -0.24,
    scale: 1.01,
    rotations: [-0.145, -0.055, -0.04, -0.06, 0.055, -0.05, 0.06, -0.07, 0.085, -0.1, 0.115],
    breath: 0.1,
    maneDrag: 1.0,
    blink: 0,
    opacity: 0.0,
  },
};

/** Quintic C2-continuous smootherstep for silk-smooth acceleration & deceleration. */
export function smootherstep(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * c * (c * (c * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function blendPoses(a: CelestialPose, b: CelestialPose, rawT: number): CelestialPose {
  const t = smootherstep(rawT);
  const rotations = a.rotations.map((val, idx) =>
    lerp(val, b.rotations[idx], t),
  ) as unknown as CelestialPose["rotations"];

  return {
    offsetX: lerp(a.offsetX, b.offsetX, t),
    offsetY: lerp(a.offsetY, b.offsetY, t),
    scale: lerp(a.scale, b.scale, t),
    rotations,
    breath: lerp(a.breath, b.breath, t),
    maneDrag: lerp(a.maneDrag, b.maneDrag, t),
    blink: lerp(a.blink, b.blink, t),
    opacity: lerp(a.opacity, b.opacity, t),
  };
}

/**
 * Natural creature eyelid blink pulse (~150ms blink every ~4.1 seconds).
 */
export function evaluateBlink(timeSec: number): number {
  const cycle = 4.15;
  const phase = (timeSec + 1.1) % cycle;
  if (phase > 0.16) return 0;
  // Crisp asymmetric close (60ms) -> gentle reopen (100ms)
  if (phase < 0.06) return smootherstep(phase / 0.06);
  return 1 - smootherstep((phase - 0.06) / 0.1);
}

/**
 * Adds restrained, delayed organic micro-motion (chest breathing, subtle spine follow-through,
 * natural blink) on top of an authored pose without replacing the authored choreography.
 */
export function applyOrganicLife(pose: CelestialPose, timeSec: number): CelestialPose {
  const breathCycle = Math.sin(timeSec * 1.9);
  const microWave = (delay: number, amp: number) => Math.sin(timeSec * 2.15 - delay) * amp;

  const rotations = [
    pose.rotations[0] + breathCycle * 0.008,
    pose.rotations[1] + microWave(0.15, 0.01),
    pose.rotations[2] + microWave(0.32, 0.012),
    pose.rotations[3] + microWave(0.0, 0.012), // head anticipates slightly ahead of neck
    pose.rotations[4] + microWave(0.45, 0.016),
    pose.rotations[5] + microWave(0.85, 0.022),
    pose.rotations[6] + microWave(1.25, 0.024),
    pose.rotations[7] + microWave(1.65, 0.03),
    pose.rotations[8] + microWave(2.05, 0.036),
    pose.rotations[9] + microWave(2.45, 0.042),
    pose.rotations[10] + microWave(2.85, 0.052),
  ] as CelestialPose["rotations"];

  return {
    ...pose,
    offsetY: pose.offsetY + breathCycle * 0.006,
    rotations,
    breath: Math.max(-1, Math.min(1, pose.breath + breathCycle * 0.35)),
    maneDrag: Math.max(-1, Math.min(1, pose.maneDrag + microWave(0.6, 0.22))),
    blink: Math.max(pose.blink, evaluateBlink(timeSec)),
  };
}

export interface ChoreographyInput {
  /** Continuous elapsed time in seconds (delta-time accumulated). */
  timeSec: number;
  /** Current loading state (`loading` | `completing` | `transitioning` | `settled`). */
  mode: "intro" | "ascension" | "pose";
  /** Normalized ascension progression [0..1] when `mode === "ascension"`. */
  ascensionT: number;
  /** Optional explicit pose override (used in Development Laboratory). */
  forcedPose?: CelestialPoseName;
  /** Optional subtle horizontal flight drift influenced by progress [0..1] (never stretches!). */
  flightDrift?: number;
}

/**
 * Evaluates the living creature pose from authored key poses with C1/C2 continuous blending.
 *
 * Intro choreography (decoupled from progress so stalling gracefully loops hover flight):
 *   0.00s – 0.40s: restingCoil -> alertHeadRaise  (Awakening)
 *   0.40s – 0.80s: alertHeadRaise -> gatheringEnergy
 *   0.80s – 1.35s: gatheringEnergy -> forwardGlide
 *   1.35s+:        seamless hover loop: forwardGlide -> extendedFlight -> gentleBanking -> forwardGlide
 *
 * Ascension exit choreography (triggered on readiness completion):
 *   0.00 – 0.34: current hover -> ascensionAnticipation (head raises, gathers posture)
 *   0.34 – 1.00: ascensionAnticipation -> upwardFlight  (graceful upward flight & ink dissolution)
 */
export function evaluateChoreography(input: ChoreographyInput): {
  pose: CelestialPose;
  activePoseName: CelestialPoseName;
} {
  const { timeSec, mode, ascensionT, forcedPose, flightDrift = 0.5 } = input;

  if (mode === "pose" && forcedPose) {
    return {
      pose: applyOrganicLife(AUTHORED_POSES[forcedPose], timeSec),
      activePoseName: forcedPose,
    };
  }

  // Evaluate continuous intro/hover base pose
  let base: CelestialPose;
  let name: CelestialPoseName;

  if (timeSec < 0.4) {
    base = blendPoses(AUTHORED_POSES.restingCoil, AUTHORED_POSES.alertHeadRaise, timeSec / 0.4);
    name = timeSec < 0.2 ? "restingCoil" : "alertHeadRaise";
  } else if (timeSec < 0.82) {
    base = blendPoses(
      AUTHORED_POSES.alertHeadRaise,
      AUTHORED_POSES.gatheringEnergy,
      (timeSec - 0.4) / 0.42,
    );
    name = timeSec < 0.62 ? "alertHeadRaise" : "gatheringEnergy";
  } else if (timeSec < 1.35) {
    base = blendPoses(
      AUTHORED_POSES.gatheringEnergy,
      AUTHORED_POSES.forwardGlide,
      (timeSec - 0.82) / 0.53,
    );
    name = "forwardGlide";
  } else {
    // Seamless, non-repeating hover loop if loading is still running
    const loopDur = 3.6;
    const lt = (timeSec - 1.35) % loopDur;
    if (lt < 1.2) {
      base = blendPoses(AUTHORED_POSES.forwardGlide, AUTHORED_POSES.extendedFlight, lt / 1.2);
      name = lt < 0.6 ? "forwardGlide" : "extendedFlight";
    } else if (lt < 2.4) {
      base = blendPoses(
        AUTHORED_POSES.extendedFlight,
        AUTHORED_POSES.gentleBanking,
        (lt - 1.2) / 1.2,
      );
      name = "gentleBanking";
    } else {
      base = blendPoses(
        AUTHORED_POSES.gentleBanking,
        AUTHORED_POSES.forwardGlide,
        (lt - 2.4) / 1.2,
      );
      name = "forwardGlide";
    }
  }

  // Subtle horizontal composition drift across the stage (strictly rigid translation — ZERO stretching!)
  const driftX = (Math.min(1, Math.max(0, flightDrift)) - 0.5) * 0.055;
  base = { ...base, offsetX: base.offsetX + driftX };

  if (mode === "ascension") {
    const a = Math.min(1, Math.max(0, ascensionT));
    if (a < 0.34) {
      const blended = blendPoses(base, AUTHORED_POSES.ascensionAnticipation, a / 0.34);
      return {
        pose: applyOrganicLife(blended, timeSec),
        activePoseName: "ascensionAnticipation",
      };
    }
    const ascendT = (a - 0.34) / 0.66;
    const blended = blendPoses(
      AUTHORED_POSES.ascensionAnticipation,
      AUTHORED_POSES.upwardFlight,
      ascendT,
    );
    return {
      pose: applyOrganicLife(blended, timeSec),
      activePoseName: "upwardFlight",
    };
  }

  return {
    pose: applyOrganicLife(base, timeSec),
    activePoseName: name,
  };
}
