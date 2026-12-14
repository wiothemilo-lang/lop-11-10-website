"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, BookOpen, Pause, Play } from "lucide-react";
import { GoogleAccount } from "@/components/GoogleAccount";
import { safeMediaUrl } from "@/lib/security";

export interface LandingPhoto {
  id: string;
  url: string;
  alt: string;
}

const DEFAULT_LANDING_PHOTOS: LandingPhoto[] = [
  {
    id: "default-1",
    url: "/landing/classroom-light.jpg",
    alt: "Ảnh minh họa không gian lớp học buổi chiều",
  },
  {
    id: "default-2",
    url: "/landing/corridor-phoenix.jpg",
    alt: "Ảnh minh họa hành lang trường học",
  },
  {
    id: "default-3",
    url: "/landing/desk-notebook.jpg",
    alt: "Ảnh minh họa bàn học và trang vở bên cửa sổ",
  },
  {
    id: "default-4",
    url: "/landing/yard-bicycles.jpg",
    alt: "Ảnh minh họa hàng xe đạp trên sân trường",
  },
];

interface ClassLandingProps {
  className: string;
  schoolName: string;
  cohort: string;
  introText: string;
  featuredMedia: Array<{ _id: string; url: string }>;
  userName?: string;
  userImage?: string;
  onEnterForum: () => void;
}

export function ClassLanding({
  className,
  schoolName,
  cohort,
  introText,
  featuredMedia,
  userName,
  userImage,
  onEnterForum,
}: ClassLandingProps) {
  const safeFeaturedPhotos: LandingPhoto[] = featuredMedia.flatMap((item, idx) => {
    const safeUrl = safeMediaUrl(item.url);
    if (!safeUrl) return [];
    return [
      {
        id: item._id,
        url: safeUrl,
        alt: `Ảnh đại diện lớp ${className} — khung hình ${idx + 1}`,
      },
    ];
  });
  const hasRealFeatured = safeFeaturedPhotos.length > 0;
  const photos: LandingPhoto[] = hasRealFeatured
    ? safeFeaturedPhotos
    : DEFAULT_LANDING_PHOTOS.filter(photo => safeMediaUrl(photo.url) !== null);
  const safeUserImage = safeMediaUrl(userImage) ?? undefined;

  // Duplicate list for seamless infinite horizontal loop in the hero right-side reel
  const reelPhotos = photos.length > 1 ? [...photos, ...photos] : photos;
  const reelDurationSec = Math.max(18, photos.length * 6.5);

  const heroRef = useRef<HTMLElement>(null);
  const trackSectionRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const frameRefs = useRef<Array<HTMLElement | null>>([]);
  const [scrolledHeader, setScrolledHeader] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [progressPct, setProgressPct] = useState(0);
  const [reelPaused, setReelPaused] = useState(false);
  const [heroOffscreen, setHeroOffscreen] = useState(false);

  // Stop nonessential auto-scroll loop when hero is offscreen
  useEffect(() => {
    const hero = heroRef.current;
    if (!hero || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setHeroOffscreen(!entry.isIntersecting),
      { threshold: 0.05 }
    );
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let rafId = 0;

    const updateScroll = () => {
      rafId = 0;
      const scrollY = window.scrollY;
      setScrolledHeader(scrollY > 40);

      const section = trackSectionRef.current;
      const rail = railRef.current;
      if (!section || !rail) return;

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reducedMotion || window.innerWidth <= 768) {
        rail.style.transform = "";
        return;
      }

      const rect = section.getBoundingClientRect();
      const scrollable = Math.max(1, section.offsetHeight - window.innerHeight);
      const raw = -rect.top / scrollable;
      const progress = Math.min(1, Math.max(0, raw));

      const maxShift = Math.max(0, rail.scrollWidth - window.innerWidth);
      const shiftX = progress * maxShift;
      rail.style.transform = `translate3d(${-shiftX}px, 0, 0)`;

      const nextPct = Math.round(progress * 100);
      setProgressPct(prev => (prev === nextPct ? prev : nextPct));

      const nextIndex = Math.min(
        photos.length - 1,
        Math.max(0, Math.round(progress * (photos.length - 1)))
      );
      setActiveIndex(prev => (prev === nextIndex ? prev : nextIndex));

      const viewportCenter = window.innerWidth * 0.5;
      frameRefs.current.forEach(el => {
        if (!el) return;
        const box = el.getBoundingClientRect();
        const center = box.left + box.width * 0.5;
        const dist = Math.min(1, Math.abs(center - viewportCenter) / (window.innerWidth * 0.65));
        const scale = 1 - dist * 0.055;
        const opacity = 1 - dist * 0.38;
        el.style.transform = `scale(${scale.toFixed(4)})`;
        el.style.opacity = opacity.toFixed(3);
      });
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateScroll);
    };

    updateScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [photos.length]);

  const scrollToGallery = () => {
    trackSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const trackHeightVh = Math.max(180, 100 + photos.length * 52);
  const isReelStopped = reelPaused || heroOffscreen || photos.length <= 1;

  return (
    <div className="landing-shell">
      <header className={`landing-header ${scrolledHeader ? "is-scrolled" : ""}`}>
        <div className="landing-header-inner">
          <button
            type="button"
            className="landing-brand"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          >
            <span className="landing-brand-mark" aria-hidden="true">
              <BookOpen size={18} strokeWidth={1.75} />
            </span>
            <span className="landing-brand-text">
              <strong>Lớp {className}.</strong>
              <small>{schoolName}</small>
            </span>
          </button>

          <div className="landing-header-actions">
            <button type="button" className="landing-nav-link" onClick={onEnterForum}>
              Bảng tin lớp
            </button>
            <div className="landing-account-wrap">
              <GoogleAccount name={userName} image={safeUserImage} />
            </div>
          </div>
        </div>
      </header>

      <main>
        <section ref={heroRef} className="landing-hero">
          <div className="landing-hero-ambient" aria-hidden="true" />
          <div className="landing-wrap landing-hero-grid">
            <div className="landing-hero-copy">
              <h1 className="landing-title">
                Chuyện lớp {className}, kể ở đây.
              </h1>
              <p className="landing-intro">{introText}</p>
              <p className="landing-meta">
                {schoolName} — Niên khóa {cohort}
              </p>
              <div className="landing-hero-actions">
                <button type="button" className="btn-noir-primary" onClick={onEnterForum}>
                  <span>Vào không gian lớp</span>
                  <ArrowRight size={17} strokeWidth={1.8} />
                </button>
                <button type="button" className="btn-noir-ghost" onClick={scrollToGallery}>
                  <span>Xem khung hình</span>
                  <ArrowDown size={16} strokeWidth={1.8} />
                </button>
              </div>
            </div>

            <div className="landing-hero-preview">
              <div className="landing-hero-reel">
                <div
                  className={`landing-hero-reel-track ${isReelStopped ? "is-paused" : ""}`}
                  style={{ ["--reel-duration" as string]: `${reelDurationSec}s` }}
                >
                  {reelPhotos.map((photo, idx) => (
                    <div
                      key={`${photo.id}-${idx}`}
                      className="landing-hero-reel-item"
                      aria-hidden={idx >= photos.length}
                    >
                      <img
                        src={photo.url}
                        alt={idx >= photos.length ? "" : photo.alt}
                        loading={idx < 2 ? "eager" : "lazy"}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {photos.length > 1 && (
                <button
                  type="button"
                  className="landing-reel-toggle"
                  aria-label={reelPaused ? "Tiếp tục cuộn ảnh" : "Tạm dừng cuộn ảnh"}
                  aria-pressed={reelPaused}
                  title={reelPaused ? "Tiếp tục cuộn ảnh" : "Tạm dừng cuộn ảnh"}
                  onClick={() => setReelPaused(prev => !prev)}
                >
                  {reelPaused ? <Play size={14} /> : <Pause size={14} />}
                </button>
              )}
            </div>
          </div>
        </section>

        <section
          id="khung-hinh"
          ref={trackSectionRef}
          className="landing-gallery-section"
          style={{ ["--track-height" as string]: `${trackHeightVh}vh` }}
        >
          <div className="landing-gallery-sticky">
            <div className="landing-wrap landing-gallery-top">
              <h2>
                {hasRealFeatured
                  ? `Những khung hình của ${className}`
                  : "Không gian ảnh đại diện"}
              </h2>
              <div className="landing-gallery-counter" aria-live="polite">
                <span>{String(activeIndex + 1).padStart(2, "0")}</span>
                <span className="counter-slash">/</span>
                <span>{String(photos.length).padStart(2, "0")}</span>
              </div>
            </div>

            <div className="landing-rail-viewport">
              <div ref={railRef} className="landing-rail">
                {photos.map((photo, index) => (
                  <figure
                    key={photo.id}
                    ref={el => {
                      frameRefs.current[index] = el;
                    }}
                    className={`landing-frame ${index % 2 === 1 ? "is-portrait" : "is-landscape"}`}
                  >
                    <div className="landing-frame-media">
                      <img src={photo.url} alt={photo.alt} loading={index === 0 ? "eager" : "lazy"} />
                    </div>
                  </figure>
                ))}
              </div>
            </div>

            <div className="landing-wrap landing-gallery-bottom">
              <div className="landing-progress-track" aria-hidden="true">
                <div className="landing-progress-fill" style={{ width: `${Math.max(8, progressPct)}%` }} />
              </div>
              <button type="button" className="landing-inline-cta" onClick={onEnterForum}>
                <span>Xem toàn bộ bảng tin và album</span>
                <ArrowRight size={15} strokeWidth={1.8} />
              </button>
            </div>
          </div>
        </section>

        <section className="landing-closing">
          <div className="landing-wrap landing-closing-inner">
            <h2>Dù hôm nay hay nhiều năm sau, chúng mình vẫn có một nơi để trở về.</h2>
            <p>
              Đọc bài viết, xem album ảnh và theo dõi các sự kiện chung của lớp {className}.
            </p>
            <div className="landing-closing-actions">
              <button type="button" className="btn-noir-primary" onClick={onEnterForum}>
                <span>Mở bảng tin lớp {className}</span>
                <ArrowRight size={17} strokeWidth={1.8} />
              </button>
            </div>
          </div>
          <footer className="landing-footer">
            <div className="landing-wrap landing-footer-inner">
              <span>Lớp {className} — {schoolName}</span>
              <span>Niên khóa {cohort}</span>
            </div>
          </footer>
        </section>
      </main>
    </div>
  );
}
