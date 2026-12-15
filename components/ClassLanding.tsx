"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpenCheck,
  CalendarDays,
  HeartHandshake,
  Images,
  Pause,
  Play,
  Sparkles,
} from "lucide-react";
import { ClassLogo } from "@/components/ClassLogo";
import { DynamicBackground } from "@/components/DynamicBackground";
import { GoogleAccount } from "@/components/GoogleAccount";
import { Lightbox } from "@/components/Lightbox";
import { SpotlightCard } from "@/components/SpotlightCard";
import { safeMediaUrl } from "@/lib/security";

export interface LandingPhoto {
  id: string;
  url: string;
  alt: string;
}

export interface ClassStatsSummary {
  memberCount: number;
  postCount: number;
  albumCount: number;
  eventCount: number;
  nextEvent: {
    _id: string;
    title: string;
    eventAt: number;
    eventLocation?: string;
  } | null;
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

const formatEventShort = (n: number) =>
  new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(n);

function NumberTicker({ value }: { value: number }) {
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    if (value <= 0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const duration = 900;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(value * eased));
      if (progress < 1) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [value]);
  return <>{value <= 0 ? 0 : display}</>;
}

interface ClassLandingProps {
  className: string;
  schoolName: string;
  cohort: string;
  introText: string;
  featuredMedia: Array<{ _id: string; url: string }>;
  settingsLoaded?: boolean;
  stats?: ClassStatsSummary;
  userName?: string;
  userImage?: string;
  pauseBackground?: boolean;
  onEnterForum: (
    initialTab?: "all" | "album" | "event" | "members" | "study" | "confessions" | "polls",
  ) => void;
  onNotify?: (msg: string) => void;
}

export function ClassLanding({
  className,
  schoolName,
  cohort,
  introText,
  featuredMedia,
  settingsLoaded = true,
  stats,
  userName,
  userImage,
  pauseBackground = false,
  onEnterForum,
  onNotify,
}: ClassLandingProps) {
  const safeFeatured = featuredMedia.flatMap((item, idx) => {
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
  const hasRealFeatured = safeFeatured.length > 0;
  // Never flash default placeholder photos while real class settings are still loading.
  const photos: LandingPhoto[] = hasRealFeatured
    ? safeFeatured
    : settingsLoaded
      ? DEFAULT_LANDING_PHOTOS
      : [];

  // Duplicate list for seamless infinite horizontal loop in the hero right-side reel
  const reelPhotos = photos.length > 1 ? [...photos, ...photos] : photos;
  const reelDurationSec = Math.max(18, photos.length * 6.5);

  const heroRef = useRef<HTMLElement>(null);
  const heroCopyRef = useRef<HTMLDivElement>(null);
  const trackSectionRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const frameRefs = useRef<Array<HTMLElement | null>>([]);

  const [scrolledHeader, setScrolledHeader] = useState(false);
  const [pageScrollPct, setPageScrollPct] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [progressPct, setProgressPct] = useState(0);
  const [reelPaused, setReelPaused] = useState(false);
  const [heroOffscreen, setHeroOffscreen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const bentoRef = useRef<HTMLElement>(null);
  const [bentoVisible, setBentoVisible] = useState(false);

  useEffect(() => {
    const bento = bentoRef.current;
    if (!bento || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setBentoVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.14 },
    );
    observer.observe(bento);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const hero = heroRef.current;
    if (!hero || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setHeroOffscreen(!entry.isIntersecting),
      { threshold: 0.05 },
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
      const docMax = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const nextPagePct = Math.min(100, Math.max(0, Math.round((scrollY / docMax) * 100)));
      setPageScrollPct(prev => (prev === nextPagePct ? prev : nextPagePct));

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      // Subtle kinetic parallax on hero copy during initial scroll
      const heroCopy = heroCopyRef.current;
      if (heroCopy) {
        if (reducedMotion || window.innerWidth <= 768) {
          heroCopy.style.transform = "";
          heroCopy.style.opacity = "";
        } else {
          const heroRatio = Math.min(1, Math.max(0, scrollY / (window.innerHeight * 0.9)));
          heroCopy.style.transform = `translate3d(0, ${(heroRatio * -28).toFixed(1)}px, 0)`;
          heroCopy.style.opacity = (1 - heroRatio * 0.45).toFixed(3);
        }
      }

      const section = trackSectionRef.current;
      const rail = railRef.current;
      if (!section || !rail) return;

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
        Math.max(0, Math.round(progress * (photos.length - 1))),
      );
      setActiveIndex(prev => (prev === nextIndex ? prev : nextIndex));

      const viewportCenter = window.innerWidth * 0.5;
      frameRefs.current.forEach((el, idx) => {
        if (!el) return;
        const box = el.getBoundingClientRect();
        const center = box.left + box.width * 0.5;
        const signed = (center - viewportCenter) / (window.innerWidth * 0.65);
        const dist = Math.min(1, Math.abs(signed));
        const scale = 1 - dist * 0.06;
        const opacity = 1 - dist * 0.4;
        const depthY = (idx % 2 === 0 ? -1 : 1) * signed * 14;
        el.style.transform = `translate3d(0, ${depthY.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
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
    <div className="landing-shell" data-theme="dark">
      <div className="landing-scroll-bar" aria-hidden="true">
        <span style={{ transform: `scaleX(${pageScrollPct / 100})` }} />
      </div>
      <DynamicBackground variant="landing" theme="dark" paused={pauseBackground} />
      <header className={`landing-header ${scrolledHeader ? "is-scrolled" : ""}`}>
        <div className="landing-header-inner">
          <button
            type="button"
            className="landing-brand"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          >
            <ClassLogo size="sm" alt={`Logo lớp ${className}`} />
            <span className="landing-brand-text">
              <strong>Lớp {className}.</strong>
              <small>{schoolName}</small>
            </span>
          </button>

          <nav className="landing-header-nav" aria-label="Lối tắt nhanh">
            <button type="button" className="landing-nav-link" onClick={() => onEnterForum("all")}>
              Bảng tin
            </button>
            <button type="button" className="landing-nav-link" onClick={() => onEnterForum("study")}>
              Học tập
            </button>
            <button type="button" className="landing-nav-link" onClick={() => onEnterForum("confessions")}>
              Lưu bút
            </button>
            <button type="button" className="landing-nav-link" onClick={() => onEnterForum("album")}>
              Album
            </button>
            <button type="button" className="landing-nav-link" onClick={() => onEnterForum("members")}>
              Thành viên
            </button>
          </nav>

          <div className="landing-header-actions">
            <div className="landing-account-wrap">
              <GoogleAccount name={userName} image={userImage} onNotify={onNotify} />
            </div>
          </div>
        </div>
      </header>

      <main>
        <section ref={heroRef} className="landing-hero">
          <div className="landing-hero-ambient" aria-hidden="true" />
          <div className="landing-wrap landing-hero-stack">
            <div className="landing-hero-grid">
              <div ref={heroCopyRef} className="landing-hero-copy">
                <div className="landing-hero-crest blur-reveal" style={{ ["--d" as string]: "0ms" }}>
                  <ClassLogo size="md" alt={`Biểu trưng lớp ${className}`} />
                  <div className="landing-hero-crest-meta">
                    <strong>Biểu trưng lớp {className}</strong>
                    <span>{schoolName} • {cohort}</span>
                  </div>
                </div>
                <h1 className="landing-title blur-reveal" style={{ ["--d" as string]: "90ms" }}>
                  Chuyện lớp {className},{" "}
                  <span className="landing-title-accent">kể ở đây.</span>
                </h1>
                <p className="landing-intro blur-reveal" style={{ ["--d" as string]: "180ms" }}>
                  {introText}
                </p>
                <p className="landing-meta blur-reveal" style={{ ["--d" as string]: "240ms" }}>
                  {schoolName} — Niên khóa {cohort}
                </p>
                <div className="landing-hero-actions blur-reveal" style={{ ["--d" as string]: "300ms" }}>
                  <button
                    type="button"
                    className="btn-noir-primary is-shimmer"
                    onClick={() => onEnterForum("all")}
                  >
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
                  {photos.length === 0 ? (
                    <div className="landing-reel-skeleton" aria-hidden="true">
                      <div className="landing-hero-reel-item is-skeleton" />
                      <div className="landing-hero-reel-item is-skeleton" />
                    </div>
                  ) : (
                    <div
                      className={`landing-hero-reel-track ${isReelStopped ? "is-paused" : ""}`}
                      style={{ ["--reel-duration" as string]: `${reelDurationSec}s` }}
                    >
                      {reelPhotos.map((photo, idx) => (
                        <button
                          type="button"
                          key={`${photo.id}-${idx}`}
                          className="landing-hero-reel-item"
                          aria-hidden={idx >= photos.length}
                          tabIndex={idx >= photos.length ? -1 : 0}
                          aria-label={`Phóng to ${photo.alt}`}
                          onClick={() => setLightboxIndex(idx % photos.length)}
                        >
                          {/* Remote images come from Convex storage, so next/image cannot size them. */}
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={photo.url}
                            alt={idx >= photos.length ? "" : photo.alt}
                            loading={idx < 2 ? "eager" : "lazy"}
                          />
                        </button>
                      ))}
                    </div>
                  )}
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

            {stats && (
              <div className="landing-pulse-strip blur-reveal" style={{ ["--d" as string]: "380ms" }}>
                <button type="button" className="pulse-item" onClick={() => onEnterForum("members")}>
                  <strong><NumberTicker value={stats.memberCount} /></strong>
                  <span>Thành viên lớp</span>
                </button>
                <button type="button" className="pulse-item" onClick={() => onEnterForum("all")}>
                  <strong><NumberTicker value={stats.postCount} /></strong>
                  <span>Câu chuyện</span>
                </button>
                <button type="button" className="pulse-item" onClick={() => onEnterForum("album")}>
                  <strong><NumberTicker value={stats.albumCount} /></strong>
                  <span>Album ảnh</span>
                </button>
                {stats.nextEvent ? (
                  <button
                    type="button"
                    className="pulse-item pulse-event"
                    onClick={() => onEnterForum("event")}
                  >
                    <CalendarDays size={16} />
                    <span>
                      Sắp tới: <strong>{stats.nextEvent.title}</strong> ({formatEventShort(stats.nextEvent.eventAt)})
                    </span>
                  </button>
                ) : (
                  <button type="button" className="pulse-item" onClick={() => onEnterForum("event")}>
                    <strong>{cohort}</strong>
                    <span>Dòng thời gian</span>
                  </button>
                )}
              </div>
            )}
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
                    <button
                      type="button"
                      className="landing-frame-media"
                      aria-label={`Xem lớn ${photo.alt}`}
                      onClick={() => setLightboxIndex(index)}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo.url} alt={photo.alt} loading={index === 0 ? "eager" : "lazy"} />
                    </button>
                  </figure>
                ))}
              </div>
            </div>

            <div className="landing-wrap landing-gallery-bottom">
              <div className="landing-progress-track" aria-hidden="true">
                <div className="landing-progress-fill" style={{ width: `${Math.max(8, progressPct)}%` }} />
              </div>
              <button type="button" className="landing-inline-cta" onClick={() => onEnterForum("album")}>
                <span>Mở toàn bộ album và bảng tin</span>
                <ArrowRight size={15} strokeWidth={1.8} />
              </button>
            </div>
          </div>
        </section>

        <section
          ref={bentoRef}
          className={`landing-bento-section ${bentoVisible ? "is-visible" : ""}`}
        >
          <div className="landing-wrap">
            <div className="landing-bento-head">
              <span className="landing-eyebrow">
                <Sparkles size={13} />
                <span>Không gian sống của {className}</span>
              </span>
              <h2>Mỗi ngày đến lớp đều có điều để mở ra xem.</h2>
            </div>

            <div className="landing-bento-grid">
              <SpotlightCard
                className="bento-wide"
                onClick={() => onEnterForum("study")}
              >
                <div className="bento-card-top">
                  <span className="bento-icon">
                    <BookOpenCheck size={19} strokeWidth={1.75} />
                  </span>
                  <ArrowUpRight size={17} className="bento-arrow" />
                </div>
                <h3>Học tập &amp; Lịch lớp hằng ngày</h3>
                <p>
                  Xem nhanh thời khóa biểu Thứ 2 – Thứ 7 tự highlight hôm nay, tổ trực nhật và đếm ngược ngày thi sắp tới.
                </p>
                <span className="bento-tag">Cập nhật theo giờ Việt Nam</span>
              </SpotlightCard>

              <SpotlightCard onClick={() => onEnterForum("confessions")}>
                <div className="bento-card-top">
                  <span className="bento-icon">
                    <HeartHandshake size={19} strokeWidth={1.75} />
                  </span>
                  <ArrowUpRight size={17} className="bento-arrow" />
                </div>
                <h3>Lưu bút ẩn danh</h3>
                <p>
                  Nhắn lời cảm ơn, kỷ niệm hay tâm sự khó nói — ẩn danh an toàn và có kiểm duyệt trước khi lên tường.
                </p>
                <span className="bento-tag">Cảm ơn · Kỷ niệm · Tỏ tình</span>
              </SpotlightCard>

              <SpotlightCard onClick={() => onEnterForum("polls")}>
                <div className="bento-card-top">
                  <span className="bento-icon">
                    <BarChart3 size={19} strokeWidth={1.75} />
                  </span>
                  <ArrowUpRight size={17} className="bento-arrow" />
                </div>
                <h3>Bình chọn nhanh real-time</h3>
                <p>
                  Chốt mẫu áo lớp, lịch chụp kỷ yếu hay địa điểm đi chơi với biểu đồ % nhảy tức thì.
                </p>
                <span className="bento-tag">Vote ẩn danh · 1 hoặc nhiều chọn</span>
              </SpotlightCard>

              <SpotlightCard
                className="bento-wide"
                onClick={() => onEnterForum("album")}
              >
                <div className="bento-card-top">
                  <span className="bento-icon">
                    <Images size={19} strokeWidth={1.75} />
                  </span>
                  <ArrowUpRight size={17} className="bento-arrow" />
                </div>
                <h3>Album ảnh &amp; Dòng thời gian {cohort}</h3>
                <p>
                  Lưu giữ từng khung hình, buổi ngoại khóa, cột mốc đáng nhớ và hồ sơ sổ mặt của từng thành viên {className}.
                </p>
                <span className="bento-tag">Lightbox độ phân giải cao</span>
              </SpotlightCard>
            </div>
          </div>
        </section>

        <section className="landing-closing">
          <div className="landing-wrap landing-closing-inner">
            <h2>Dù hôm nay hay nhiều năm sau, chúng mình vẫn có một nơi để trở về.</h2>
            <p>
              Đọc bài viết, xem album ảnh, theo dõi dòng thời gian 2025–2028 và kết nối cùng thành viên lớp {className}.
            </p>
            <div className="landing-closing-actions">
              <button type="button" className="btn-noir-primary" onClick={() => onEnterForum("all")}>
                <span>Mở bảng tin lớp {className}</span>
                <ArrowRight size={17} strokeWidth={1.8} />
              </button>
              <button type="button" className="btn-noir-ghost" onClick={() => onEnterForum("members")}>
                <span>Xem sổ mặt thành viên</span>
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

      {lightboxIndex !== null && (
        <Lightbox
          items={photos}
          index={lightboxIndex}
          onChangeIndex={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  );
}
