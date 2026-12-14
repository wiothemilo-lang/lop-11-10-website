"use client";

import React from "react";

interface ClassLogoProps {
  size?: "sm" | "md" | "lg";
  className?: string;
  alt?: string;
  interactive?: boolean;
}

/**
 * Class crest emblem with an open-source inspired animated luminous border beam
 * (Aceternity UI Moving Border / Magic UI Border Beam style via CSS @property conic-gradient).
 */
export function ClassLogo({
  size = "sm",
  className = "",
  alt = "Logo lớp",
  interactive = true,
}: ClassLogoProps) {
  return (
    <span
      className={`class-logo-frame class-logo-${size} ${interactive ? "is-interactive" : ""} ${className}`.trim()}
      aria-hidden={alt === ""}
    >
      <span className="class-logo-glow" aria-hidden="true" />
      <span className="class-logo-beam" aria-hidden="true" />
      <span className="class-logo-orbit" aria-hidden="true">
        <span className="class-logo-spark" />
      </span>
      <span className="class-logo-inner">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/class-logo.png"
          alt={alt}
          className="class-logo-img"
          decoding="async"
          loading="eager"
        />
        <span className="class-logo-sheen" aria-hidden="true" />
      </span>
    </span>
  );
}
