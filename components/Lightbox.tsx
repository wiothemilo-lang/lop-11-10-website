"use client";

import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { safeMediaUrl } from "@/lib/security";

export interface LightboxItem {
  id: string;
  url: string;
  alt: string;
  title?: string;
}

interface LightboxProps {
  items: LightboxItem[];
  index: number;
  onChangeIndex: (next: number) => void;
  onClose: () => void;
}

export function Lightbox({ items, index, onChangeIndex, onClose }: LightboxProps) {
  const count = items.length;
  const safeIndex = Math.min(Math.max(0, index), Math.max(0, count - 1));
  const current = items[safeIndex];
  const src = safeMediaUrl(current?.url);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" && count > 1) onChangeIndex((safeIndex + 1) % count);
      if (e.key === "ArrowLeft" && count > 1) onChangeIndex((safeIndex - 1 + count) % count);
    };
    window.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [count, safeIndex, onChangeIndex]);

  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [current, src]);

  if (!current || !src) return null;

  return (
    <dialog
      ref={dialogRef}
      className="lightbox-backdrop"
      aria-label={current.title ?? current.alt}
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="lightbox-topbar">
        <span className="lightbox-counter">
          {String(safeIndex + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}
        </span>
        {current.title && <span className="lightbox-title">{current.title}</span>}
        <button type="button" className="lightbox-close" aria-label="Đóng xem ảnh" onClick={onClose}>
          <X size={20} />
        </button>
      </div>

      <div className="lightbox-stage">
        {count > 1 && (
          <button
            type="button"
            className="lightbox-nav is-prev"
            aria-label="Ảnh trước"
            onClick={() => onChangeIndex((safeIndex - 1 + count) % count)}
          >
            <ChevronLeft size={24} />
          </button>
        )}

        {/* Remote images come from Convex storage, so next/image cannot size them. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="lightbox-image" src={src} alt={current.alt} />

        {count > 1 && (
          <button
            type="button"
            className="lightbox-nav is-next"
            aria-label="Ảnh tiếp theo"
            onClick={() => onChangeIndex((safeIndex + 1) % count)}
          >
            <ChevronRight size={24} />
          </button>
        )}
      </div>
    </dialog>
  );
}
