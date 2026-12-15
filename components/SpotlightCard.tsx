"use client";

import { useRef, type MouseEvent, type ReactNode } from "react";

interface SpotlightCardProps {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}

/**
 * Open-source inspired Spotlight Bento Card (Aceternity UI / Magic UI style).
 * Tracks pointer position purely via CSS variables (zero React re-renders).
 */
export function SpotlightCard({ children, className = "", onClick }: SpotlightCardProps) {
  const cardRef = useRef<HTMLButtonElement>(null);

  const handleMouseMove = (e: MouseEvent<HTMLButtonElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${(e.clientX - rect.left).toFixed(1)}px`);
    el.style.setProperty("--my", `${(e.clientY - rect.top).toFixed(1)}px`);
  };

  return (
    <button
      ref={cardRef}
      type="button"
      onClick={onClick}
      onMouseMove={handleMouseMove}
      className={`spotlight-card ${className}`.trim()}
    >
      <span className="spotlight-card-glow" aria-hidden="true" />
      <span className="spotlight-card-inner">{children}</span>
    </button>
  );
}
