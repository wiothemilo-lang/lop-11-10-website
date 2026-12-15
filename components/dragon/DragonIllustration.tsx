"use client";

import { forwardRef, useId, useImperativeHandle, useRef } from "react";
import type { DragonPose, LegGeometry } from "./dragonGeometry";

export interface DragonIllustrationHandle {
  applyPose: (pose: DragonPose) => void;
}

interface DragonIllustrationProps {
  initialPose: DragonPose;
  className?: string;
}

interface LegRefs {
  limb: SVGPathElement | null;
  accent: SVGPathElement | null;
  tuft: SVGPathElement | null;
  claws: SVGPathElement | null;
}

/**
 * Handcrafted Imperial Vietnamese Eastern Dragon SVG Illustration.
 *
 * Designed with traditional Vietnamese Ly/Tran dynasty imperial aesthetics and
 * Eastern ink-wash craft: sculpted upper/lower jaws with fangs, nostril, fierce brow,
 * expressive eye, 3-tine branching antlers, 3-layer flowing mane, twin calligraphic whiskers,
 * continuous muscular serpentine body, differentiated segmented belly plates, structured
 * overlapping crescent scales, carved dorsal crest spines, 4 two-joint legs with 4 curved
 * talons each, and a tapered ornamental flame tail chasing a restrained luminous pearl.
 *
 * Updates directly via DOM refs (`applyPose`) for zero React re-renders per animation frame.
 */
export const DragonIllustration = forwardRef<DragonIllustrationHandle, DragonIllustrationProps>(
  function DragonIllustration({ initialPose, className = "" }, ref) {
    const uid = useId().replace(/:/g, "");
    const ids = {
      bodyGrad: `drg-body-${uid}`,
      bellyGrad: `drg-belly-${uid}`,
      goldGrad: `drg-gold-${uid}`,
      backLegGrad: `drg-backleg-${uid}`,
      pearlGrad: `drg-pearl-${uid}`,
      tailGrad: `drg-tail-${uid}`,
    };

    const svgRef = useRef<SVGSVGElement>(null);
    const cloudsRef = useRef<SVGPathElement>(null);
    const dorsalFinsRef = useRef<SVGPathElement>(null);
    const bodyRef = useRef<SVGPathElement>(null);
    const bellyRef = useRef<SVGPathElement>(null);
    const bellyRibsRef = useRef<SVGPathElement>(null);
    const scalesRef = useRef<SVGPathElement>(null);
    const tailPlumeRef = useRef<SVGPathElement>(null);
    const tailInnerRef = useRef<SVGPathElement>(null);
    const headGroupRef = useRef<SVGGElement>(null);
    const maneGroupRef = useRef<SVGGElement>(null);
    const upperWhiskerRef = useRef<SVGPathElement>(null);
    const lowerWhiskerRef = useRef<SVGPathElement>(null);
    const pearlGroupRef = useRef<SVGGElement>(null);

    const legRefs = useRef<Record<LegGeometry["id"], LegRefs>>({
      foreFar: { limb: null, accent: null, tuft: null, claws: null },
      hindFar: { limb: null, accent: null, tuft: null, claws: null },
      foreNear: { limb: null, accent: null, tuft: null, claws: null },
      hindNear: { limb: null, accent: null, tuft: null, claws: null },
    });

    useImperativeHandle(ref, () => ({
      applyPose(pose: DragonPose) {
        if (svgRef.current) {
          const vb = `0 0 ${pose.viewBoxWidth} ${pose.viewBoxHeight}`;
          if (svgRef.current.getAttribute("viewBox") !== vb) {
            svgRef.current.setAttribute("viewBox", vb);
          }
        }
        cloudsRef.current?.setAttribute("d", pose.cloudsPath);
        dorsalFinsRef.current?.setAttribute("d", pose.dorsalFinsPath);
        bodyRef.current?.setAttribute("d", pose.bodyPath);
        bellyRef.current?.setAttribute("d", pose.bellyPath);
        bellyRibsRef.current?.setAttribute("d", pose.bellyRibsPath);
        scalesRef.current?.setAttribute("d", pose.scalesPath);
        tailPlumeRef.current?.setAttribute("d", pose.tailPlumePath);
        tailInnerRef.current?.setAttribute("d", pose.tailInnerPath);

        for (const leg of pose.legs) {
          const entry = legRefs.current[leg.id];
          entry?.limb?.setAttribute("d", leg.limbPath);
          entry?.accent?.setAttribute("d", leg.accentPath);
          entry?.tuft?.setAttribute("d", leg.tuftPath);
          entry?.claws?.setAttribute("d", leg.clawsPath);
        }

        headGroupRef.current?.setAttribute(
          "transform",
          `translate(${pose.head.x.toFixed(1)} ${pose.head.y.toFixed(1)}) rotate(${pose.head.angleDeg.toFixed(2)}) scale(${pose.head.scale.toFixed(3)})`,
        );
        maneGroupRef.current?.setAttribute(
          "transform",
          `rotate(${pose.head.maneSwayDeg.toFixed(2)} -6 0)`,
        );
        upperWhiskerRef.current?.setAttribute("d", pose.head.upperWhiskerPath);
        lowerWhiskerRef.current?.setAttribute("d", pose.head.lowerWhiskerPath);

        pearlGroupRef.current?.setAttribute(
          "transform",
          `translate(${pose.pearl.x.toFixed(1)} ${pose.pearl.y.toFixed(1)})`,
        );
      },
    }));

    const backLegs = initialPose.legs.filter(l => l.layer === "back");
    const frontLegs = initialPose.legs.filter(l => l.layer === "front");

    const renderLegGroup = (leg: LegGeometry, isBack: boolean) => (
      <g key={leg.id} className={isBack ? "dragon-leg-back" : "dragon-leg-front"}>
        {/* Flowing multi-strand elbow/knee flame tuft */}
        <path
          ref={el => {
            legRefs.current[leg.id].tuft = el;
          }}
          d={leg.tuftPath}
          fill={isBack ? "#5a4221" : "#b88a45"}
          stroke="#0c0d11"
          strokeWidth="1.05"
          strokeLinejoin="round"
        />
        {/* Continuous organically sculpted limb */}
        <path
          ref={el => {
            legRefs.current[leg.id].limb = el;
          }}
          d={leg.limbPath}
          fill={isBack ? `url(#${ids.backLegGrad})` : `url(#${ids.bodyGrad})`}
          stroke="#0c0d11"
          strokeWidth="1.35"
          strokeLinejoin="round"
        />
        {/* Subtle knee & shin scale ridges */}
        <path
          ref={el => {
            legRefs.current[leg.id].accent = el;
          }}
          d={leg.accentPath}
          fill="none"
          stroke={isBack ? "#3d2c14" : "#f2daa4"}
          strokeWidth="1"
          strokeLinecap="round"
          opacity="0.58"
        />
        {/* 4 distinct curved imperial claws */}
        <path
          ref={el => {
            legRefs.current[leg.id].claws = el;
          }}
          d={leg.clawsPath}
          fill="none"
          stroke={isBack ? "#c2a575" : "#f6ecd6"}
          strokeWidth="2.0"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    );

    return (
      <svg
        ref={svgRef}
        className={`dragon-svg ${className}`.trim()}
        viewBox={`0 0 ${initialPose.viewBoxWidth} ${initialPose.viewBoxHeight}`}
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          {/* Restrained antique brushed-gold & deep obsidian ink gradients (cached once) */}
          <linearGradient id={ids.bodyGrad} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#d9b26f" />
            <stop offset="52%" stopColor="#a67c3e" />
            <stop offset="100%" stopColor="#654920" />
          </linearGradient>

          <linearGradient id={ids.bellyGrad} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#efe3c6" />
            <stop offset="100%" stopColor="#bda06e" />
          </linearGradient>

          <linearGradient id={ids.goldGrad} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#b08444" />
            <stop offset="55%" stopColor="#e7ca8d" />
            <stop offset="100%" stopColor="#c59954" />
          </linearGradient>

          <linearGradient id={ids.backLegGrad} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#755628" />
            <stop offset="100%" stopColor="#463318" />
          </linearGradient>

          <linearGradient id={ids.tailGrad} x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#c89b5b" />
            <stop offset="65%" stopColor="#e8c887" />
            <stop offset="100%" stopColor="#f5e6c4" />
          </linearGradient>

          <radialGradient id={ids.pearlGrad} cx="42%" cy="38%" r="58%">
            <stop offset="0%" stopColor="#fffdf6" />
            <stop offset="42%" stopColor="#f0d394" />
            <stop offset="76%" stopColor="#c89b5b" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#c89b5b" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Delicate Eastern scrolling cloud motifs beneath the dragon's arches */}
        <path
          ref={cloudsRef}
          d={initialPose.cloudsPath}
          fill="none"
          stroke="rgba(222, 186, 122, 0.24)"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Far-side legs (foreFar, hindFar) for authentic 3D depth */}
        <g className="dragon-legs-back">{backLegs.map(leg => renderLegGroup(leg, true))}</g>

        {/* Carved flame-leaf dorsal crest spines */}
        <path
          ref={dorsalFinsRef}
          d={initialPose.dorsalFinsPath}
          fill={`url(#${ids.goldGrad})`}
          stroke="#131210"
          strokeWidth="1.05"
          strokeLinejoin="round"
        />

        {/* Continuous muscular serpentine body silhouette */}
        <path
          ref={bodyRef}
          d={initialPose.bodyPath}
          fill={`url(#${ids.bodyGrad})`}
          stroke="#0c0d11"
          strokeWidth="1.65"
          strokeLinejoin="round"
        />

        {/* Differentiated segmented ventral belly */}
        <path
          ref={bellyRef}
          d={initialPose.bellyPath}
          fill={`url(#${ids.bellyGrad})`}
          stroke="#2d2316"
          strokeWidth="0.9"
          strokeLinejoin="round"
        />

        {/* Transverse belly plate striations */}
        <path
          ref={bellyRibsRef}
          d={initialPose.bellyRibsPath}
          fill="none"
          stroke="#594326"
          strokeWidth="1.05"
          strokeLinecap="round"
          opacity="0.72"
        />

        {/* Structured overlapping crescent dragon scales */}
        <path
          ref={scalesRef}
          d={initialPose.scalesPath}
          fill="none"
          stroke="#f4dfad"
          strokeWidth="1.15"
          strokeLinecap="round"
          opacity="0.66"
        />

        {/* Tapered ornamental flame-shaped tail plume */}
        <g className="dragon-tail">
          <path
            ref={tailPlumeRef}
            d={initialPose.tailPlumePath}
            fill={`url(#${ids.tailGrad})`}
            stroke="#0c0d11"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path
            ref={tailInnerRef}
            d={initialPose.tailInnerPath}
            fill="none"
            stroke="#fff4d6"
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity="0.75"
          />
        </g>

        {/* Near-side legs (foreNear, hindNear) */}
        <g className="dragon-legs-front">{frontLegs.map(leg => renderLegGroup(leg, false))}</g>

        {/* Sculpted Imperial Vietnamese Eastern Dragon Head */}
        <g
          ref={headGroupRef}
          className="dragon-head"
          transform={`translate(${initialPose.head.x.toFixed(1)} ${initialPose.head.y.toFixed(1)}) rotate(${initialPose.head.angleDeg.toFixed(2)}) scale(${initialPose.head.scale.toFixed(3)})`}
        >
          {/* Far antler (behind crown) */}
          <path
            d="M -6 -10 C -18 -24, -30 -32, -46 -33 M -22 -24 C -26 -34, -30 -40, -37 -43 M -32 -30 C -37 -37, -42 -40, -49 -40"
            fill="none"
            stroke="#9a743b"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Layered flowing 3-tier mane (delayed secondary motion group) */}
          <g
            ref={maneGroupRef}
            transform={`rotate(${initialPose.head.maneSwayDeg.toFixed(2)} -6 0)`}
          >
            {/* Outer flame-mane tier */}
            <path
              d="M -8 -13 C -20 -24, -34 -20, -44 -12 C -34 -12, -26 -9, -18 -5 C -30 -7, -42 -4, -50 4 C -36 5, -26 5, -16 7 C -28 11, -36 16, -42 23 C -26 20, -16 15, -6 12 Z"
              fill="#7a5725"
              stroke="#0c0d11"
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
            {/* Mid brushed-gold mane tier */}
            <path
              d="M -4 -11 C -15 -18, -26 -15, -34 -8 C -24 -8, -18 -5, -12 -2 C -22 -3, -32 0, -38 7 C -26 8, -18 7, -10 8 C -19 12, -25 16, -29 21 C -17 17, -10 13, -3 10 Z"
              fill={`url(#${ids.goldGrad})`}
              stroke="#12100d"
              strokeWidth="1.05"
              strokeLinejoin="round"
            />
            {/* Inner highlight strands */}
            <path
              d="M -8 -7 C -18 -11, -26 -9, -32 -5 M -8 1 C -18 1, -26 4, -33 7 M -7 9 C -15 12, -21 15, -26 19"
              fill="none"
              stroke="#f6e3b6"
              strokeWidth="1.15"
              strokeLinecap="round"
              opacity="0.78"
            />
          </g>

          {/* Near branching deer antler (3 sharp tines) */}
          <path
            d="M -2 -11 C -13 -25, -26 -35, -44 -39 M -17 -26 C -20 -36, -24 -43, -31 -48 M -29 -34 C -33 -42, -39 -46, -46 -47"
            fill="none"
            stroke="#ebd298"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M -2 -11 C -13 -25, -26 -35, -44 -39"
            fill="none"
            stroke="#fff4d4"
            strokeWidth="1.1"
            strokeLinecap="round"
            opacity="0.7"
          />

          {/* Sculpted ear behind brow */}
          <path
            d="M -5 -9 C -12 -16, -18 -19, -23 -17 C -18 -12, -13 -8, -7 -6 Z"
            fill={`url(#${ids.bodyGrad})`}
            stroke="#0c0d11"
            strokeWidth="1.2"
          />

          {/* Dark obsidian open mouth interior */}
          <path
            d="M 8 2 L 36 0 L 31 12 L 10 11 Z"
            fill="#120e10"
            stroke="#0c0d11"
            strokeWidth="1"
          />

          {/* Subtle warm imperial tongue inside parted jaws */}
          <path
            d="M 14 7 Q 23 5, 31 8 Q 24 10, 14 9 Z"
            fill="#8c3b2b"
            opacity="0.88"
          />

          {/* Distinct articulated lower jaw with chin beard tuft */}
          <path
            d="M -2 8 C 8 14, 21 15, 34 12 C 37 11, 38 9, 35 8 C 25 10, 14 9, 4 6 Z"
            fill={`url(#${ids.bellyGrad})`}
            stroke="#0c0d11"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          {/* Chin beard flame tuft */}
          <path
            d="M 16 14 C 10 21, 3 25, -5 25 C 2 20, 6 16, 10 13 M 24 13 C 20 19, 14 23, 8 24"
            fill="none"
            stroke="#dfc07d"
            strokeWidth="1.75"
            strokeLinecap="round"
          />

          {/* Visible ivory upper & lower fangs/teeth */}
          <path
            d="M 32 1 L 30 6.5 L 28 1 M 24 1.5 L 22.5 5.2 L 21 1.5 M 31 10 L 29.5 5.5 L 27.5 10.2 M 22 10.2 L 20.8 6.8 L 19 10.2"
            fill="#f7efdc"
            stroke="#2a2115"
            strokeWidth="0.7"
            strokeLinejoin="round"
          />

          {/* Sculpted upper jaw, proud crown, and upturned scrolled imperial snout */}
          <path
            d="M -10 -7 C -2 -16, 11 -16, 20 -10 C 26 -9, 34 -11, 41 -8 C 45 -6, 46 -2, 42 1 C 38 3, 33 2, 27 2 C 19 3, 10 3, 2 5 C -4 6, -10 2, -10 -7 Z"
            fill={`url(#${ids.goldGrad})`}
            stroke="#0c0d11"
            strokeWidth="1.55"
            strokeLinejoin="round"
          />

          {/* Upturned snout scroll & carved nostril */}
          <path
            d="M 34 -8 C 38 -11, 43 -9, 43 -5 C 43 -3, 40 -2, 38 -3"
            fill="none"
            stroke="#3a2912"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <ellipse cx="37.5" cy="-5.5" rx="2.1" ry="1.35" transform="rotate(-18 37.5 -5.5)" fill="#15110d" />

          {/* Cheek scale plates */}
          <path
            d="M 4 0 Q 8 2, 12 0 M 14 -1 Q 18 1, 22 -1 M 2 -5 Q 6 -3, 10 -5"
            fill="none"
            stroke="#5c421d"
            strokeWidth="1"
            strokeLinecap="round"
            opacity="0.7"
          />

          {/* Fierce sculpted brow ridge sweeping back into a flame curl */}
          <path
            d="M 4 -10 C 10 -15, 19 -14, 24 -9 C 19 -10, 12 -11, 6 -7 C 1 -9, -4 -12, -9 -14 C -4 -14, 1 -13, 4 -10 Z"
            fill="#f2d99d"
            stroke="#0c0d11"
            strokeWidth="1.15"
            strokeLinejoin="round"
          />

          {/* Expressive almond-shaped Imperial Eye */}
          <path
            d="M 10 -7.2 Q 15.5 -10.5, 20.5 -6.8 Q 15.5 -4.2, 10 -7.2 Z"
            fill="#120f0c"
            stroke="#0c0d11"
            strokeWidth="0.9"
          />
          <ellipse cx="15.8" cy="-7.1" rx="2.7" ry="1.95" fill="#d99a36" />
          <ellipse cx="16.4" cy="-7.1" rx="1.1" ry="1.65" fill="#120d08" />
          <circle cx="17.2" cy="-7.8" r="0.85" fill="#fffdf5" />

          {/* Two long calligraphic whiskers (delayed independent whip curves) */}
          <path
            ref={upperWhiskerRef}
            d={initialPose.head.upperWhiskerPath}
            fill="none"
            stroke="#f3dca4"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
          <path
            ref={lowerWhiskerRef}
            d={initialPose.head.lowerWhiskerPath}
            fill="none"
            stroke="#d8b068"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
        </g>

        {/* Restrained luminous Imperial Pearl (Châu Ngọc) guiding the dragon */}
        <g
          ref={pearlGroupRef}
          className="dragon-pearl"
          transform={`translate(${initialPose.pearl.x.toFixed(1)} ${initialPose.pearl.y.toFixed(1)})`}
        >
          {/* Subtle antique-gold aura (no garish neon bloom) */}
          <circle cx="0" cy="0" r="19" fill={`url(#${ids.pearlGrad})`} />
          {/* Delicate imperial halo ring */}
          <circle
            cx="0"
            cy="0"
            r="10.5"
            fill="none"
            stroke="rgba(232, 201, 138, 0.45)"
            strokeWidth="0.9"
            strokeDasharray="18 7 8 7"
          />
          {/* Core ivory-gold pearl */}
          <circle cx="0" cy="0" r="5.6" fill="#fcf7ea" stroke="#b98a42" strokeWidth="1.1" />
          <circle cx="-1.6" cy="-1.6" r="1.7" fill="#ffffff" />
        </g>
      </svg>
    );
  },
);
