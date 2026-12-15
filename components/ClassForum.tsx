"use client";

import { useState, useRef, useEffect, type FormEvent } from "react";
import { useQuery, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { GoogleAccount } from "@/components/GoogleAccount";
import { ClassLanding } from "@/components/ClassLanding";
import { ClassLogo } from "@/components/ClassLogo";
import { DragonLoader } from "@/components/DragonLoader";
import { DynamicBackground } from "@/components/DynamicBackground";
import { Lightbox, type LightboxItem } from "@/components/Lightbox";
import { MembersDirectory } from "@/components/MembersDirectory";
import { SectionBoundary } from "@/components/SectionBoundary";
import { TimelineEvents } from "@/components/TimelineEvents";
import { TodayBanner } from "@/components/TodayBanner";
import { StudyHub } from "@/components/StudyHub";
import { ConfessionsWall } from "@/components/ConfessionsWall";
import { ClassPolls } from "@/components/ClassPolls";
import {
  classifyAllowedUploadMime,
  isAllowedImageMime,
  safeMediaUrl,
  safeYouTubeUrl,
} from "@/lib/security";
import {
  BarChart3,
  BookOpenCheck,
  HeartHandshake,
  LayoutGrid,
  Images,
  CalendarDays,
  PenLine,
  Search,
  ChevronRight,
  MessageCircle,
  X,
  Send,
  Upload,
  ShieldCheck,
  Check,
  Users,
  Sparkles,
  ArrowUpRight,
  LoaderCircle,
  Settings2,
  Camera,
  Menu,
  Film,
  Trash2,
  Feather,
  Sun,
  Moon,
  EyeOff,
} from "lucide-react";

type Kind = "post" | "album" | "event";
type Tab =
  | "all"
  | "album"
  | "event"
  | "study"
  | "confessions"
  | "polls"
  | "members"
  | "mine"
  | "admin";
type ViewMode = "landing" | "forum";
type ThemeMode = "dark" | "light";
type ReactionKind = "heart" | "haha" | "fire" | "memory";
type Post = FunctionReturnType<typeof api.forum.listPosts>[number];
type ClassSettings = FunctionReturnType<typeof api.forum.getSettings>;

const navItems = [
  { id: "all", label: "Bảng tin", icon: LayoutGrid },
  { id: "study", label: "Học tập", icon: BookOpenCheck },
  { id: "confessions", label: "Lưu bút", icon: HeartHandshake },
  { id: "polls", label: "Bình chọn", icon: BarChart3 },
  { id: "album", label: "Album lớp", icon: Images },
  { id: "event", label: "Sự kiện & Timeline", icon: CalendarDays },
  { id: "members", label: "Thành viên", icon: Users },
] as const;

const REACTIONS: Array<{ kind: ReactionKind; icon: string; label: string }> = [
  { kind: "heart", icon: "❤️", label: "Thích" },
  { kind: "haha", icon: "😂", label: "Haha" },
  { kind: "fire", icon: "🔥", label: "Cháy" },
  { kind: "memory", icon: "🥺", label: "Kỷ niệm" },
];

const DEFAULT_INTRO =
  "Một bài viết, một tấm ảnh, một kỷ niệm. Những ngày cùng nhau đều đáng được giữ lại.";

const formatDate = (n: number) =>
  new Intl.DateTimeFormat("vi-VN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(n);

const formatError = (e: unknown) =>
  e instanceof Error
    ? e.message.replace(/^[\s\S]*?Uncaught Error: /, "").split("\n")[0]
    : "Chưa thực hiện được. Bạn thử lại nhé.";

function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      onCancel={close}
      onClick={e => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <header className="modal-heading">
        <h2>{title}</h2>
        <button type="button" className="icon-button" aria-label="Đóng" onClick={close}>
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

type ClassStats = FunctionReturnType<typeof api.forum.getClassStats>;

export default function ClassForum({
  initialSettings,
  initialStats,
}: {
  initialSettings?: ClassSettings;
  initialStats?: ClassStats;
} = {}) {
  const liveSettings = useQuery(api.forum.getSettings, {});
  const liveStats = useQuery(api.forum.getClassStats, {});
  const settings = liveSettings ?? initialSettings;
  const stats = liveStats ?? initialStats;
  const me = useQuery(api.forum.me, {});
  const [view, setView] = useState<ViewMode>("landing");
  const [curtainActive, setCurtainActive] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window === "undefined") return "dark";
    try {
      const saved = window.localStorage.getItem("lop1110-theme");
      return saved === "light" || saved === "dark" ? saved : "dark";
    } catch {
      return "dark";
    }
  });
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const [composer, setComposer] = useState(false);
  const [selectedId, setSelectedId] = useState<Id<"posts"> | null>(null);
  const [lightboxState, setLightboxState] = useState<{ items: LightboxItem[]; index: number } | null>(null);
  const [notice, setNotice] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [now] = useState(() => Date.now());

  function toggleTheme() {
    setTheme(prev => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem("lop1110-theme", next);
      } catch {
        // Ignore
      }
      return next;
    });
  }

  const allPosts = useQuery(api.forum.listPosts, view === "forum" ? {} : "skip");
  const albumPosts = useQuery(
    api.forum.listPosts,
    view === "forum" && tab === "album" ? { kind: "album" } : "skip",
  );
  const myPosts = useQuery(
    api.forum.myPosts,
    view === "forum" && me && tab === "mine" ? {} : "skip",
  );
  const requestMembership = useMutation(api.forum.requestMembership);
  const toggleReaction = useMutation(api.forum.toggleReaction);

  const className = settings?.className ?? "11/10";
  const school = settings?.schoolName ?? "THPT Huỳnh Ngọc Huệ";
  const cohort = settings?.cohort ?? "2025–2028";
  const introText = settings?.introText ?? DEFAULT_INTRO;
  const featuredMedia = settings?.featuredMedia ?? [];

  const member = me?.role === "member" || me?.role === "admin";
  const title =
    tab === "mine"
      ? "Bài viết của mình"
      : tab === "album"
        ? "Album lớp"
        : tab === "event"
          ? "Sự kiện & Dòng thời gian"
          : tab === "members"
            ? "Thành viên lớp"
            : tab === "study"
              ? "Học tập & Lịch lớp"
              : tab === "confessions"
                ? "Lưu bút lớp 11/10"
                : tab === "polls"
                  ? "Bình chọn nhanh"
                  : tab === "admin"
                    ? "Quản trị lớp"
                    : "Bảng tin lớp mình";

  const activeList = tab === "mine" ? myPosts : tab === "album" ? albumPosts : allPosts;
  const visible = activeList?.filter(p =>
    `${p.title} ${p.body} ${p.authorName}`
      .toLocaleLowerCase("vi")
      .includes(search.toLocaleLowerCase("vi")),
  );

  const selected = selectedId
    ? (activeList?.find(p => p._id === selectedId) ??
      allPosts?.find(p => p._id === selectedId) ??
      myPosts?.find(p => p._id === selectedId) ??
      null)
    : null;

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  function enterForum(
    initialTab?: "all" | "album" | "event" | "members" | "study" | "confessions" | "polls",
  ) {
    if (initialTab) setTab(initialTab);
    setView("forum");
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }

  function openLanding() {
    setView("landing");
    setMobileMenu(false);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }

  function navigate(t: Tab) {
    setTab(t);
    setSearch("");
    setMobileMenu(false);
  }

  function write() {
    if (member) {
      setComposer(true);
    } else {
      setNotice(
        me
          ? "Bạn cần được quản trị viên xác nhận là thành viên lớp để đăng bài."
          : "Đăng nhập, sau đó gửi yêu cầu tham gia lớp để đăng bài nhé.",
      );
    }
  }

  async function join() {
    try {
      await requestMembership({});
      setNotice("Đã gửi yêu cầu. Quản trị viên sẽ xác nhận bạn là thành viên lớp.");
    } catch (e) {
      setNotice(formatError(e));
    }
  }

  async function handleReact(postId: Id<"posts">, kind: ReactionKind) {
    if (!me) {
      setNotice("Hãy đăng nhập để thả cảm xúc cho bài viết nhé.");
      return;
    }
    try {
      await toggleReaction({ postId, kind });
    } catch (e) {
      setNotice(formatError(e));
    }
  }

  const upcomingEvents = (allPosts ?? [])
    .filter(e => e.kind === "event" && (e.eventAt ?? 0) >= now)
    .sort((a, b) => (a.eventAt ?? 0) - (b.eventAt ?? 0));
  const coverPhotoUrl = safeMediaUrl(featuredMedia[0]?.url);

  // Masonry gallery items collected from album posts
  const albumGalleryItems: LightboxItem[] =
    tab === "album" && visible
      ? visible.flatMap(post =>
          post.media.flatMap(m => {
            if (m.type !== "image") return [];
            const url = safeMediaUrl(m.url);
            if (!url) return [];
            return [{ id: m._id, url, alt: post.title, title: `${post.title} — ${post.authorName}` }];
          }),
        )
      : [];

  const activeTheme: ThemeMode = view === "landing" ? "dark" : theme;
  const isAppReady = Boolean(initialSettings || settings !== undefined);

  return (
    <div className="site-root" data-theme={activeTheme}>
      <DragonLoader
        classNameLabel={className}
        schoolName={school}
        cohort={cohort}
        theme={activeTheme}
        isAppReady={isAppReady}
        onCurtainActiveChange={setCurtainActive}
      />
      <div className="site-content" inert={curtainActive || undefined}>
        {view === "landing" ? (
          <ClassLanding
            className={className}
            schoolName={school}
            cohort={cohort}
            introText={introText}
            featuredMedia={featuredMedia}
            settingsLoaded={settings !== undefined}
            stats={stats}
            userName={me?.name}
            userImage={me?.image}
            pauseBackground={curtainActive}
            onEnterForum={enterForum}
            onNotify={setNotice}
          />
        ) : (
          <div className="app-shell" data-theme={theme}>
            <DynamicBackground variant="forum" theme={theme} paused={curtainActive} />
      <a href="#main" className="skip-link">
        Đến nội dung chính
      </a>
      <header className="topbar">
        <button type="button" className="brand" onClick={openLanding}>
          <ClassLogo size="sm" alt={`Logo lớp ${className}`} />
          <span>
            <strong>
              Lớp {className}
              <span className="brand-dot">.</span>
            </strong>
            <small>{school}</small>
          </span>
        </button>

        <div className="top-actions" id="class-login">
          <button
            type="button"
            className="topbar-landing-link"
            aria-label="Trang giới thiệu"
            title="Trang giới thiệu"
            onClick={openLanding}
          >
            <Film size={15} strokeWidth={1.75} />
            <span>Trang giới thiệu</span>
          </button>
          <button
            type="button"
            className="icon-button theme-toggle-btn"
            aria-label={theme === "dark" ? "Chuyển sang chế độ sáng" : "Chuyển sang chế độ tối"}
            title={theme === "dark" ? "Chế độ sáng" : "Chế độ tối"}
            onClick={toggleTheme}
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <span className="school-year">Niên khóa {cohort}</span>
          <span className="top-divider" />
          <GoogleAccount name={me?.name} image={me?.image} onNotify={setNotice} />
          <button
            type="button"
            className="icon-button menu-toggle"
            aria-label="Mở menu"
            aria-expanded={mobileMenu}
            onClick={() => setMobileMenu(!mobileMenu)}
          >
            <Menu />
          </button>
        </div>
      </header>

      <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
        <div className="class-switch">
          <span className="class-avatar">{className}</span>
          <div>
            <strong>Nhà của {className}</strong>
            <small>Ở đây, mình là một lớp.</small>
          </div>
        </div>

        <nav aria-label="Điều hướng chính">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              type="button"
              key={id}
              className={`nav-item ${tab === id ? "active" : ""}`}
              onClick={() => navigate(id)}
            >
              <Icon size={19} strokeWidth={1.75} />
              <span>{label}</span>
              {tab === id && <span className="nav-marker" />}
            </button>
          ))}
          {me && (
            <button
              type="button"
              className={`nav-item ${tab === "mine" ? "active" : ""}`}
              onClick={() => navigate("mine")}
            >
              <PenLine size={19} strokeWidth={1.75} />
              <span>Bài viết của mình</span>
              {tab === "mine" && <span className="nav-marker" />}
            </button>
          )}
          {me?.role === "admin" && (
            <button
              type="button"
              className={`nav-item ${tab === "admin" ? "active" : ""}`}
              onClick={() => navigate("admin")}
            >
              <ShieldCheck size={19} strokeWidth={1.75} />
              <span>Quản trị lớp</span>
              {tab === "admin" && <span className="nav-marker" />}
            </button>
          )}
        </nav>

        <div className="sidebar-note">
          <Feather size={18} strokeWidth={1.75} className="note-icon" />
          <p>Ba năm thanh xuân. Một nơi để giữ lại.</p>
          <small>
            {school} · {cohort}
          </small>
        </div>

        <footer className="sidebar-footer">
          <span className="tiny-dot" />
          <span>Không gian chung của chúng mình</span>
        </footer>
      </aside>

      <main id="main" className="main-area">
        <div className="page-top">
          <div className="breadcrumb">
            Không gian chung
            <ChevronRight size={14} />
            <span>{title}</span>
          </div>
          <span className="today">Cùng nhau viết tiếp câu chuyện</span>
        </div>

        <div className="content-columns">
          <div className="main-column">
            {tab === "all" && (
              <section className={`class-cover ${coverPhotoUrl ? "has-photo" : ""}`}>
                <div className="cover-copy">
                  <h1>Chuyện lớp {className}, kể ở đây.</h1>
                  <p>{introText}</p>
                  <div className="cover-actions">
                    <button type="button" className="button button-primary" onClick={write}>
                      <PenLine size={16} />
                      <span>Viết một câu chuyện</span>
                    </button>
                    <button type="button" className="button button-outline" onClick={openLanding}>
                      <Film size={16} />
                      <span>Xem trang giới thiệu</span>
                    </button>
                  </div>
                </div>
                {coverPhotoUrl && (
                  <div className="cover-photo">
                    {/* Remote images come from Convex storage, so next/image cannot size them. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={coverPhotoUrl} alt={`Ảnh đại diện lớp ${className}`} />
                  </div>
                )}
              </section>
            )}

            {tab === "all" && (
              <SectionBoundary name="Hôm nay ở 11/10">
                <TodayBanner onOpenStudy={() => navigate("study")} />
              </SectionBoundary>
            )}

            <section className="feed-section">
              <div className="section-heading">
                <div>
                  <h2>{title}</h2>
                  <p>
                    {tab === "admin"
                      ? "Quản lý thành viên, kiểm duyệt và trang giới thiệu của lớp."
                      : tab === "study"
                        ? "Thời khóa biểu Thứ 2 – Thứ 7, lịch trực nhật theo tổ và đếm ngược ngày thi."
                        : tab === "confessions"
                          ? "Gửi lời cảm ơn, kỷ niệm hoặc tâm sự ẩn danh (được Admin duyệt trước khi hiện)."
                          : tab === "polls"
                            ? "Lấy ý kiến nhanh của cả lớp với kết quả real-time ẩn danh."
                            : tab === "members"
                              ? "Sổ mặt thành viên lớp 11/10 — nơi mỗi người có một góc giới thiệu riêng."
                              : tab === "event"
                                ? "Đếm ngược lịch hẹn sắp tới và trục dòng thời gian 2025–2028."
                                : tab === "mine"
                                  ? "Những câu chuyện bạn đã đăng trong lớp."
                                  : "Chuyện mới, kỷ niệm mới — từ những người bạn quen."}
                  </p>
                </div>
                {member &&
                  tab !== "admin" &&
                  tab !== "members" &&
                  tab !== "study" &&
                  tab !== "confessions" &&
                  tab !== "polls" && (
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => setComposer(true)}
                  >
                    <PenLine size={16} />
                    <span>Tạo bài viết</span>
                  </button>
                )}
              </div>

              {tab === "admin" && me?.role === "admin" ? (
                <SectionBoundary name="Quản trị lớp">
                  <Admin
                    settings={
                      settings ?? {
                        className,
                        schoolName: school,
                        cohort,
                        introText,
                        featuredMedia,
                      }
                    }
                    notify={setNotice}
                  />
                </SectionBoundary>
              ) : tab === "study" ? (
                <SectionBoundary name="Học tập & Lịch lớp">
                  <StudyHub isAdmin={me?.role === "admin"} onNotify={setNotice} />
                </SectionBoundary>
              ) : tab === "confessions" ? (
                <SectionBoundary name="Lưu bút lớp">
                  <ConfessionsWall
                    canContribute={Boolean(member)}
                    isAdmin={me?.role === "admin"}
                    isLoggedIn={Boolean(me)}
                    onNotify={setNotice}
                  />
                </SectionBoundary>
              ) : tab === "polls" ? (
                <SectionBoundary name="Bình chọn nhanh">
                  <ClassPolls
                    canContribute={Boolean(member)}
                    isAdmin={me?.role === "admin"}
                    isLoggedIn={Boolean(me)}
                    onNotify={setNotice}
                  />
                </SectionBoundary>
              ) : tab === "members" ? (
                <SectionBoundary name="Thành viên lớp">
                  <MembersDirectory me={me ?? null} notify={setNotice} />
                </SectionBoundary>
              ) : tab === "event" ? (
                <SectionBoundary name="Sự kiện & Timeline">
                  <TimelineEvents
                    allPosts={allPosts}
                    meSignedIn={!!me}
                    onOpenPost={id => setSelectedId(id)}
                    notify={setNotice}
                  />
                </SectionBoundary>
              ) : (
                <SectionBoundary key={tab} name={tab === "album" ? "Album lớp" : "Bảng tin"}>
                  <div className="feed-tools">
                    <div className="feed-tabs">
                      <button
                        type="button"
                        className={tab !== "mine" ? "selected" : ""}
                        onClick={() => {
                          if (tab === "mine") navigate("all");
                        }}
                      >
                        {tab === "mine" ? "Bài đã đăng" : "Mới nhất"}
                      </button>
                      {tab === "all" && (
                        <button type="button" onClick={() => navigate("event")}>
                          Sự kiện & Timeline
                        </button>
                      )}
                    </div>
                    <label className="search-box">
                      <Search size={16} />
                      <input
                        aria-label="Tìm bài viết"
                        placeholder="Tìm câu chuyện…"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                      />
                    </label>
                  </div>

                  {tab === "all" && (
                    <button type="button" className="composer-prompt" onClick={write}>
                      <span className="avatar">
                        {me?.name ? me.name.slice(0, 1) : <Feather size={16} />}
                      </span>
                      <span>Hôm nay lớp mình có gì vui?</span>
                      <span className="prompt-camera">
                        <Camera size={19} />
                      </span>
                    </button>
                  )}

                  {tab === "album" && albumGalleryItems.length > 0 && (
                    <div className="masonry-gallery">
                      {albumGalleryItems.map((item, idx) => (
                        <button
                          type="button"
                          key={item.id}
                          className="masonry-tile"
                          aria-label={`Phóng to ${item.alt}`}
                          onClick={() => setLightboxState({ items: albumGalleryItems, index: idx })}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={item.url} alt={item.alt} loading="lazy" />
                        </button>
                      ))}
                    </div>
                  )}

                  {!visible ? (
                    <div className="loading-state">
                      <LoaderCircle className="spin" size={22} />
                      <span>Đang mở bảng tin…</span>
                    </div>
                  ) : visible.length === 0 ? (
                    <div className="empty-state">
                      <div className="empty-illustration" aria-hidden="true">
                        <MessageCircle size={30} strokeWidth={1.6} />
                      </div>
                      <h3>
                        {search
                          ? "Chưa tìm thấy câu chuyện này"
                          : tab === "album"
                            ? "Album đầu tiên đang chờ được mở"
                            : tab === "mine"
                              ? "Câu chuyện đầu tiên bắt đầu từ bạn"
                              : "Chỗ này dành cho câu chuyện đầu tiên"}
                      </h3>
                      <p>
                        {search
                          ? "Thử một từ khóa khác nhé."
                          : "Một lời chào, tấm ảnh chung hay khoảnh khắc đáng nhớ. Cùng làm ngôi nhà này đầy lên nhé."}
                      </p>
                      <button type="button" className="text-button" onClick={write}>
                        <span>Chia sẻ với lớp</span>
                        <ArrowUpRight size={15} />
                      </button>
                    </div>
                  ) : (
                    <div className={tab === "album" ? "album-grid" : "post-list"}>
                      {visible.map(post => (
                        <PostCard
                          key={post._id}
                          post={post}
                          open={() => setSelectedId(post._id)}
                          onReact={kind => handleReact(post._id, kind)}
                          onOpenLightbox={(items, idx) => setLightboxState({ items, index: idx })}
                        />
                      ))}
                    </div>
                  )}
                </SectionBoundary>
              )}
            </section>
          </div>

          <aside className="right-column">
            <section className="about-card">
              <span className="small-icon" aria-hidden="true">
                <Users size={19} strokeWidth={1.75} />
              </span>
              <h3>Một lớp. Nhiều câu chuyện.</h3>
              <p>
                {school}
                <br />
                Lớp {className} · {cohort}
              </p>
              {stats && (
                <div className="about-stats">
                  <span>
                    <strong>{stats.memberCount}</strong> thành viên
                  </span>
                  <span>
                    <strong>{stats.postCount}</strong> bài viết
                  </span>
                </div>
              )}
              <div className="about-line" />
              <p className="about-description">
                Dù hôm nay hay nhiều năm sau, chúng mình vẫn có một nơi để trở về.
              </p>
              <span className="public-badge">
                <span />
                Ai cũng có thể ghé thăm
              </span>
            </section>

            <section className="event-widget">
              <div className="widget-heading">
                <h3>Sắp tới có gì?</h3>
                <CalendarDays size={18} strokeWidth={1.75} />
              </div>
              {upcomingEvents.slice(0, 3).map(event => (
                <button
                  type="button"
                  key={event._id}
                  className="mini-event"
                  onClick={() => setSelectedId(event._id)}
                >
                  <span>
                    {new Intl.DateTimeFormat("vi-VN", {
                      day: "2-digit",
                      timeZone: "Asia/Ho_Chi_Minh",
                    }).format(event.eventAt!)}
                  </span>
                  <div>
                    <strong>{event.title}</strong>
                    <small>
                      {formatDate(event.eventAt!)}
                      {event.rsvpCount > 0 ? ` · ${event.rsvpCount} tham gia` : ""}
                    </small>
                  </div>
                </button>
              ))}
              {upcomingEvents.length === 0 && (
                <div className="event-empty">
                  <div className="calendar-art" aria-hidden="true">
                    <CalendarDays size={26} strokeWidth={1.6} />
                  </div>
                  <p>
                    Chưa có lịch hẹn mới.
                    <br />
                    Có dịp gì, nhớ rủ cả lớp nhé!
                  </p>
                </div>
              )}
              <button type="button" className="text-button" onClick={() => navigate("event")}>
                <span>Xem sự kiện & dòng thời gian</span>
                <ChevronRight size={15} />
              </button>
            </section>

            <section className="join-card">
              <Sparkles size={20} strokeWidth={1.75} />
              <h3>Bạn là người nhà?</h3>
              <p>
                Đăng nhập và để admin xác nhận bạn thuộc lớp. Sau đó, cứ tự nhiên kể chuyện nhé.
              </p>
              {!me ? (
                <a className="button button-outline" href="#class-login">
                  Đăng nhập để tham gia
                </a>
              ) : member ? (
                <span className="member-badge">
                  <Check size={16} />
                  <span>Bạn đã là thành viên lớp</span>
                </span>
              ) : (
                <button
                  type="button"
                  className="button button-outline"
                  disabled={me.membershipStatus === "pending"}
                  onClick={join}
                >
                  {me.membershipStatus === "pending"
                    ? "Đang chờ admin xác nhận"
                    : "Mình là thành viên lớp"}
                </button>
              )}
            </section>

            <p className="right-footer">
              Một góc nhỏ, dành cho lớp mình.
              <br />
              {school} · {cohort}
            </p>
          </aside>
        </div>
      </main>

      {notice && (
        <div className="toast" role="status">
          <span>{notice}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Đóng thông báo"
            onClick={() => setNotice("")}
          >
            <X size={17} />
          </button>
        </div>
      )}

      {composer && (
        <SectionBoundary name="Soạn bài">
          <Composer close={() => setComposer(false)} notify={setNotice} />
        </SectionBoundary>
      )}
      {selected && (
        <PostDetail
          post={selected}
          me={!!me}
          admin={me?.role === "admin"}
          canEdit={selected.isMine || me?.role === "admin"}
          close={() => setSelectedId(null)}
          notify={setNotice}
          onReact={kind => handleReact(selected._id, kind)}
          onOpenLightbox={(items, idx) => setLightboxState({ items, index: idx })}
        />
      )}
      {lightboxState && (
        <Lightbox
          items={lightboxState.items}
          index={lightboxState.index}
          onChangeIndex={next =>
            setLightboxState(prev => (prev ? { ...prev, index: next } : null))
          }
          onClose={() => setLightboxState(null)}
        />
      )}
          </div>
        )}
      </div>
    </div>
  );
}

function PostCard({
  post,
  open,
  onReact,
  onOpenLightbox,
}: {
  post: Post;
  open: () => void;
  onReact: (kind: ReactionKind) => void;
  onOpenLightbox: (items: LightboxItem[], index: number) => void;
}) {
  const firstMediaUrl = post.media.length > 0 ? safeMediaUrl(post.media[0].url) : null;
  const imageItems: LightboxItem[] = post.media.flatMap(m => {
    if (m.type !== "image") return [];
    const url = safeMediaUrl(m.url);
    return url ? [{ id: m._id, url, alt: post.title, title: post.title }] : [];
  });

  return (
    <article className="post-card">
      <header>
        <span className="avatar">{post.authorName.slice(0, 1)}</span>
        <div>
          <strong>{post.authorName}</strong>
          <small>
            {formatDate(post._creationTime)}
            {post.kind === "event" ? " · Sự kiện" : post.kind === "album" ? " · Album lớp" : ""}
          </small>
        </div>
        {post.status !== "approved" && (
          <span className={`status-tag ${post.status}`}>
            {post.status === "pending" ? "Chờ duyệt" : "Đã ẩn"}
          </span>
        )}
      </header>
      <button type="button" className="post-content" onClick={open}>
        <h3>{post.title}</h3>
        <p>{post.body}</p>
      </button>
      {post.rejectionReason && (
        <p className="rejection">Ghi chú từ admin: {post.rejectionReason}</p>
      )}
      {firstMediaUrl && (
        <button
          type="button"
          className="post-media"
          onClick={() => {
            if (post.media[0].type === "image" && imageItems.length > 0) {
              onOpenLightbox(imageItems, 0);
            } else {
              open();
            }
          }}
          aria-label={`Xem tệp trong bài ${post.title}`}
        >
          {post.media[0].type === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={firstMediaUrl} alt={post.title} loading="lazy" />
          ) : (
            <div className="video-cover">
              <Images size={26} />
              <span>Xem video</span>
            </div>
          )}
        </button>
      )}
      {post.kind === "event" && post.eventAt && (
        <p className="event-meta">
          <CalendarDays size={15} />
          <span>
            {formatDate(post.eventAt)}
            {post.eventLocation && ` · ${post.eventLocation}`}
            {post.rsvpCount > 0 ? ` · ${post.rsvpCount} sẽ tham gia` : ""}
          </span>
        </p>
      )}
      <footer className="post-card-footer">
        {post.status === "approved" && (
          <div className="reaction-bar" role="group" aria-label="Cảm xúc bài viết">
            {REACTIONS.map(r => {
              const count = post.reactionCounts[r.kind];
              const active = post.myReaction === r.kind;
              return (
                <button
                  type="button"
                  key={r.kind}
                  className={`reaction-pill ${active ? "is-active" : ""}`}
                  aria-pressed={active}
                  title={r.label}
                  onClick={() => onReact(r.kind)}
                >
                  <span>{r.icon}</span>
                  {count > 0 && <span className="reaction-count">{count}</span>}
                </button>
              );
            })}
          </div>
        )}
        <button type="button" className="text-button" onClick={open}>
          <MessageCircle size={16} />
          <span>Bình luận</span>
        </button>
      </footer>
    </article>
  );
}

function Composer({ close, notify }: { close: () => void; notify: (s: string) => void }) {
  const create = useMutation(api.forum.createPost);
  const generate = useMutation(api.forum.generateUploadUrl);
  const register = useMutation(api.forum.registerUpload);
  const discardInvalidUpload = useMutation(api.forum.discardInvalidUpload);
  const [kind, setKind] = useState<Kind>("post");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [youtube, setYoutube] = useState("");
  const [eventAt, setEventAt] = useState("");
  const [location, setLocation] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const normalizedYoutube = youtube.trim() ? safeYouTubeUrl(youtube) : null;
      if (youtube.trim() && !normalizedYoutube) {
        throw Error("Chỉ hỗ trợ đường dẫn HTTPS của YouTube.");
      }

      const mediaIds: Id<"media">[] = [];
      for (const file of files) {
        const type = classifyAllowedUploadMime(file.type);
        if (!type) {
          throw Error(
            "Chỉ chọn ảnh (JPEG, PNG, WebP, AVIF, GIF) hoặc video (MP4, WebM, MOV) hợp lệ; không hỗ trợ SVG.",
          );
        }
        if (file.size <= 0) {
          throw Error("Tệp tải lên đang bị rỗng.");
        }
        if (file.size > (type === "image" ? 10 : 50) * 1024 * 1024) {
          throw Error(type === "image" ? "Ảnh tối đa 10 MB." : "Video tối đa 50 MB.");
        }
        const url = await generate({});
        const safeUploadUrl = safeMediaUrl(url);
        if (!safeUploadUrl) throw Error("Đường dẫn tải lên không hợp lệ.");
        const response = await fetch(safeUploadUrl, {
          method: "POST",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!response.ok) throw Error("Tải tệp chưa thành công. Bạn thử lại nhé.");
        const { storageId } = (await response.json()) as { storageId?: Id<"_storage"> };
        if (!storageId) throw Error("Tải tệp chưa thành công. Bạn thử lại nhé.");
        try {
          mediaIds.push(await register({ storageId, type }));
        } catch (registerErr) {
          await discardInvalidUpload({ storageId }).catch(() => {});
          throw registerErr;
        }
      }
      await create({
        title,
        body,
        kind,
        mediaIds,
        youtubeUrl: normalizedYoutube ?? undefined,
        eventAt: kind === "event" ? new Date(`${eventAt}+07:00`).getTime() : undefined,
        eventLocation: kind === "event" ? location : undefined,
      });
      notify("Đã đăng bài lên bảng tin lớp!");
      close();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Kể một câu chuyện" close={busy ? () => {} : close}>
      <form onSubmit={submit} className="form-stack">
        <p className="muted">
          Chia sẻ trực tiếp với cả lớp 11/10. Bài viết sẽ hiển thị ngay trên bảng tin.
        </p>
        <label>
          Loại bài
          <select value={kind} onChange={e => setKind(e.target.value as Kind)}>
            <option value="post">Bài viết</option>
            <option value="album">Album ảnh / video</option>
            <option value="event">Sự kiện</option>
          </select>
        </label>
        <label>
          Tiêu đề
          <input
            required
            maxLength={160}
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Đặt tên cho khoảnh khắc này…"
          />
        </label>
        <label>
          Nội dung
          <textarea
            required
            rows={5}
            maxLength={10000}
            value={body}
            onChange={e => setBody(e.target.value)}
            placeholder="Có chuyện gì muốn kể với lớp?"
          />
        </label>
        {kind === "event" && (
          <div className="form-stack">
            <label>
              Thời gian (giờ Việt Nam)
              <input
                required
                type="datetime-local"
                value={eventAt}
                onChange={e => setEventAt(e.target.value)}
              />
            </label>
            <label>
              Địa điểm
              <input
                required
                maxLength={300}
                value={location}
                onChange={e => setLocation(e.target.value)}
                placeholder="Mình hẹn nhau ở đâu?"
              />
            </label>
          </div>
        )}
        <label className="upload-zone">
          <Upload size={20} />
          <span>Thêm ảnh hoặc video</span>
          <small>Ảnh ≤ 10 MB · Video ≤ 50 MB · Tối đa 10 tệp</small>
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm,video/quicktime"
            onChange={e => setFiles(Array.from(e.target.files ?? []).slice(0, 10))}
          />
        </label>
        {files.length > 0 && (
          <p className="muted">Đã chọn: {files.map(f => f.name).join(", ")}</p>
        )}
        <label>
          Link YouTube (không bắt buộc)
          <input
            type="url"
            value={youtube}
            onChange={e => setYoutube(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=…"
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="button button-primary" disabled={busy} type="submit">
          {busy ? <LoaderCircle size={17} className="spin" /> : <Send size={17} />}
          <span>{busy ? "Đang đăng…" : "Đăng bài ngay"}</span>
        </button>
      </form>
    </Dialog>
  );
}

function PostDetail({
  post,
  me,
  admin,
  canEdit,
  close,
  notify,
  onReact,
  onOpenLightbox,
}: {
  post: Post;
  me: boolean;
  admin: boolean;
  canEdit: boolean;
  close: () => void;
  notify: (s: string) => void;
  onReact: (kind: ReactionKind) => void;
  onOpenLightbox: (items: LightboxItem[], index: number) => void;
}) {
  const comments = useQuery(api.forum.listComments, { postId: post._id });
  const comment = useMutation(api.forum.comment);
  const edit = useMutation(api.forum.editPost);
  const deletePost = useMutation(api.forum.deletePost);
  const hidePost = useMutation(api.forum.hidePost);
  const toggleRsvp = useMutation(api.forum.toggleEventRsvp);
  const remove = useMutation(api.forum.deleteComment);

  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [hiding, setHiding] = useState(false);
  const [hideReason, setHideReason] = useState("");
  const [editTitle, setEditTitle] = useState(post.title);
  const [editBody, setEditBody] = useState(post.body);
  const safeYoutubeHref = safeYouTubeUrl(post.youtubeUrl);

  const imageItems: LightboxItem[] = post.media.flatMap(m => {
    if (m.type !== "image") return [];
    const url = safeMediaUrl(m.url);
    return url ? [{ id: m._id, url, alt: post.title, title: post.title }] : [];
  });

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await comment({ postId: post._id, body });
      setBody("");
    } catch (e) {
      notify(formatError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={post.title} close={close}>
      <div className="detail-body">
        <div className="detail-author">
          {post.authorName} · {formatDate(post._creationTime)}
        </div>
        <p className="preserve-lines">{post.body}</p>

        <div className="detail-actions-row">
          {canEdit && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                if (!editing) {
                  setEditTitle(post.title);
                  setEditBody(post.body);
                }
                setEditing(!editing);
              }}
            >
              Chỉnh sửa bài viết
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              className="text-button is-danger"
              disabled={busy}
              onClick={async () => {
                if (
                  !window.confirm(
                    "Xóa bài viết này? Bình luận, cảm xúc và ảnh đi kèm sẽ bị xóa và không lấy lại được.",
                  )
                ) {
                  return;
                }
                setBusy(true);
                try {
                  await deletePost({ postId: post._id });
                  notify("Đã xóa bài viết.");
                  close();
                } catch (e) {
                  notify(formatError(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Trash2 size={14} />
              <span>Xóa bài</span>
            </button>
          )}
          {admin && post.status === "approved" && (
            <button
              type="button"
              className="text-button"
              onClick={() => setHiding(!hiding)}
            >
              <EyeOff size={14} />
              <span>Ẩn bài</span>
            </button>
          )}
        </div>

        {hiding && admin && (
          <form
            className="form-stack"
            onSubmit={async e => {
              e.preventDefault();
              setBusy(true);
              try {
                await hidePost({ postId: post._id, reason: hideReason });
                notify("Đã ẩn bài viết khỏi bảng tin công khai.");
                close();
              } catch (e) {
                notify(formatError(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Lý do ẩn bài
              <input
                required
                maxLength={500}
                value={hideReason}
                onChange={e => setHideReason(e.target.value)}
                placeholder="Nêu lý do để tác giả biết…"
              />
            </label>
            <button className="button button-outline" disabled={busy}>
              Xác nhận ẩn bài
            </button>
          </form>
        )}

        {editing && (
          <form
            className="form-stack"
            onSubmit={async e => {
              e.preventDefault();
              setBusy(true);
              try {
                await edit({ postId: post._id, title: editTitle, body: editBody });
                notify("Đã cập nhật bài viết.");
                setEditing(false);
              } catch (e) {
                notify(formatError(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Tiêu đề
              <input
                required
                value={editTitle}
                maxLength={160}
                onChange={e => setEditTitle(e.target.value)}
              />
            </label>
            <label>
              Nội dung
              <textarea
                required
                rows={5}
                maxLength={10000}
                value={editBody}
                onChange={e => setEditBody(e.target.value)}
              />
            </label>
            <button className="button button-primary" disabled={busy}>
              Lưu thay đổi
            </button>
          </form>
        )}

        {post.eventAt && (
          <div className="detail-event-box">
            <p className="event-meta">
              <CalendarDays size={16} />
              <span>
                {formatDate(post.eventAt)} · {post.eventLocation}
              </span>
            </p>
            {post.status === "approved" && (
              <div className="detail-rsvp-row">
                <button
                  type="button"
                  className={`button ${post.myRsvp ? "button-outline is-joined" : "button-primary"}`}
                  disabled={busy}
                  onClick={async () => {
                    if (!me) {
                      notify("Hãy đăng nhập để xác nhận tham gia sự kiện.");
                      return;
                    }
                    setBusy(true);
                    try {
                      const joined = await toggleRsvp({ postId: post._id });
                      notify(joined ? "Đã xác nhận bạn sẽ tham gia!" : "Đã hủy xác nhận.");
                    } catch (e) {
                      notify(formatError(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <Check size={15} />
                  <span>{post.myRsvp ? "Đã xác nhận tham gia" : "Sẽ tham gia"}</span>
                </button>
                {post.rsvpCount > 0 && (
                  <span className="muted">
                    {post.rsvpCount} người tham gia
                    {post.rsvpNames.length > 0 ? `: ${post.rsvpNames.join(", ")}` : ""}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {post.media.map(m => {
          const safeSrc = safeMediaUrl(m.url);
          if (!safeSrc) return null;
          const imgIdx = imageItems.findIndex(item => item.id === m._id);
          return (
            <div key={m._id} className="detail-media">
              {m.type === "image" ? (
                <button
                  type="button"
                  className="detail-media-btn"
                  aria-label={`Phóng to ảnh trong bài ${post.title}`}
                  onClick={() => onOpenLightbox(imageItems, Math.max(0, imgIdx))}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={safeSrc} alt={post.title} loading="lazy" />
                </button>
              ) : (
                <video src={safeSrc} controls preload="none" />
              )}
            </div>
          );
        })}

        {safeYoutubeHref && (
          <a
            className="text-button"
            href={safeYoutubeHref}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>Xem video trên YouTube</span>
            <ArrowUpRight size={15} />
          </a>
        )}

        {post.status === "approved" && (
          <div className="detail-reactions">
            {REACTIONS.map(r => {
              const count = post.reactionCounts[r.kind];
              const active = post.myReaction === r.kind;
              return (
                <button
                  type="button"
                  key={r.kind}
                  className={`reaction-pill ${active ? "is-active" : ""}`}
                  aria-pressed={active}
                  onClick={() => onReact(r.kind)}
                >
                  <span>{r.icon}</span>
                  <span>{r.label}</span>
                  {count > 0 && <span className="reaction-count">{count}</span>}
                </button>
              );
            })}
          </div>
        )}

        <h3 className="comments-heading">Góc trò chuyện</h3>
        {post.status !== "approved" ? (
          <p className="muted">Bình luận sẽ mở khi bài được công khai.</p>
        ) : (
          <>
            {comments?.length === 0 && (
              <p className="muted">Gửi lời nhắn đầu tiên cho câu chuyện này nhé.</p>
            )}
            {comments?.map(c => (
              <div key={c._id} className="comment">
                <span className="avatar">{c.authorName.slice(0, 1)}</span>
                <div>
                  <strong>{c.authorName}</strong>
                  <p>{c.body}</p>
                  {admin && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={async () => {
                        if (!window.confirm("Xóa bình luận này? Bình luận sẽ bị xóa và không lấy lại được.")) {
                          return;
                        }
                        try {
                          await remove({ commentId: c._id });
                          notify("Đã xóa bình luận.");
                        } catch (e) {
                          notify(formatError(e));
                        }
                      }}
                    >
                      Xóa bình luận
                    </button>
                  )}
                </div>
              </div>
            ))}
            {me ? (
              <form className="comment-form" onSubmit={send}>
                <input
                  required
                  maxLength={2000}
                  aria-label="Bình luận"
                  placeholder="Viết lời nhắn của bạn…"
                  value={body}
                  onChange={e => setBody(e.target.value)}
                />
                <button
                  className="button button-primary"
                  disabled={busy}
                  aria-label="Gửi bình luận"
                >
                  <Send size={17} />
                </button>
              </form>
            ) : (
              <p className="muted">Đăng nhập để tham gia trò chuyện.</p>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

function Admin({
  settings,
  notify,
}: {
  settings: ClassSettings;
  notify: (s: string) => void;
}) {
  const queue = useQuery(api.forum.adminQueue, {});
  const requests = useQuery(api.forum.listJoinRequests, {});
  const pendingConfessions = useQuery(api.engagement.listPendingConfessions, {});
  const reviewPost = useMutation(api.forum.reviewPost);
  const reviewMember = useMutation(api.forum.reviewMembership);
  const reviewConfession = useMutation(api.engagement.reviewConfession);
  const update = useMutation(api.forum.updateSettings);
  const generate = useMutation(api.forum.generateUploadUrl);
  const register = useMutation(api.forum.registerUpload);
  const discardInvalidUpload = useMutation(api.forum.discardInvalidUpload);

  const [name, setName] = useState(settings.className);
  const [school, setSchool] = useState(settings.schoolName);
  const [cohort, setCohort] = useState(settings.cohort);
  const [introText, setIntroText] = useState(settings.introText);
  const featured = settings.featuredMedia;
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      notify("Đã cập nhật.");
    } catch (e) {
      notify(formatError(e));
    } finally {
      setBusy(false);
    }
  }

  async function uploadFeatured(fileList: FileList | null, replaceAll: boolean) {
    if (!fileList || fileList.length === 0) return;
    const limit = replaceAll ? 8 : Math.max(0, 8 - featured.length);
    const chosen = Array.from(fileList).slice(0, limit);
    if (chosen.length === 0) {
      notify("Trang giới thiệu đã đủ 8 ảnh. Hãy dùng nút 'Thay thế toàn bộ ảnh' hoặc xóa bớt ảnh cũ.");
      return;
    }
    setBusy(true);
    try {
      const addedIds: Id<"media">[] = [];
      for (const file of chosen) {
        if (!isAllowedImageMime(file.type)) {
          throw Error("Chỉ chọn ảnh JPEG, PNG, WebP, AVIF hoặc GIF; không hỗ trợ SVG.");
        }
        if (file.size <= 0) {
          throw Error("Tệp ảnh tải lên đang bị rỗng.");
        }
        if (file.size > 10 * 1024 * 1024) {
          throw Error("Mỗi ảnh đại diện tối đa 10 MB.");
        }
        const uploadUrl = await generate({});
        const safeUploadUrl = safeMediaUrl(uploadUrl);
        if (!safeUploadUrl) throw Error("Đường dẫn tải ảnh không hợp lệ.");
        const response = await fetch(safeUploadUrl, {
          method: "POST",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!response.ok) throw Error("Tải ảnh chưa thành công.");
        const { storageId } = (await response.json()) as { storageId?: Id<"_storage"> };
        if (!storageId) throw Error("Tải ảnh chưa thành công.");
        let mediaId: Id<"media">;
        try {
          mediaId = await register({ storageId, type: "image" });
        } catch (registerErr) {
          await discardInvalidUpload({ storageId }).catch(() => {});
          throw registerErr;
        }
        addedIds.push(mediaId);
      }
      const nextIds = replaceAll ? addedIds : [...featured.map(f => f._id), ...addedIds];
      await update({
        className: name,
        schoolName: school,
        cohort,
        introText,
        featuredMediaIds: nextIds,
      });
      notify(
        replaceAll
          ? `Đã thay thế toàn bộ bằng ${addedIds.length} ảnh đại diện mới.`
          : "Đã thêm ảnh đại diện cho trang giới thiệu.",
      );
    } catch (e) {
      notify(formatError(e));
    } finally {
      setBusy(false);
    }
  }

  async function clearAllFeatured() {
    if (featured.length === 0) return;
    await run(async () => {
      await update({
        className: name,
        schoolName: school,
        cohort,
        introText,
        featuredMediaIds: [],
      });
    });
  }

  async function removeFeatured(id: Id<"media">) {
    const next = featured.filter(f => f._id !== id);
    await run(async () => {
      await update({
        className: name,
        schoolName: school,
        cohort,
        introText,
        featuredMediaIds: next.map(f => f._id),
      });
    });
  }

  return (
    <div className="admin-stack">
      <h3>Thành viên chờ xác nhận ({requests?.length ?? 0})</h3>
      {requests?.length === 0 && <p className="muted">Chưa có yêu cầu mới.</p>}
      {requests?.map(r => (
        <div className="review-row" key={r._id}>
          <div>
            <strong>{r.name}</strong>
            <p>{r.message ?? "Xin tham gia lớp"}</p>
          </div>
          <div className="review-actions">
            <button
              type="button"
              className="button button-primary"
              disabled={busy}
              onClick={() => run(() => reviewMember({ requestId: r._id, approve: true }))}
            >
              Xác nhận
            </button>
            <button
              type="button"
              className="button button-quiet"
              disabled={busy}
              onClick={() => run(() => reviewMember({ requestId: r._id, approve: false }))}
            >
              Từ chối
            </button>
          </div>
        </div>
      ))}

      {queue && queue.length > 0 && (
        <>
          <h3>Bài viết chờ duyệt lại ({queue.length})</h3>
          {queue.map(p => (
            <ReviewItem
              key={p._id}
              post={p}
              busy={busy}
              approve={() => run(() => reviewPost({ postId: p._id, approve: true }))}
              reject={reason =>
                run(() => reviewPost({ postId: p._id, approve: false, reason }))
              }
            />
          ))}
        </>
      )}

      {pendingConfessions && pendingConfessions.length > 0 && (
        <>
          <h3>Lưu bút chờ duyệt ({pendingConfessions.length})</h3>
          {pendingConfessions.map(c => (
            <div key={c._id} className="review-card">
              <div>
                <strong>
                  {c.submittedByLabel}
                  {c.toLabel ? ` → ${c.toLabel}` : ""}
                </strong>
                <p>{c.content}</p>
              </div>
              <div className="review-actions">
                <button
                  type="button"
                  className="button button-primary"
                  disabled={busy}
                  onClick={() =>
                    run(() => reviewConfession({ confessionId: c._id, decision: "approved" }))
                  }
                >
                  Duyệt đăng
                </button>
                <button
                  type="button"
                  className="button button-quiet"
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      reviewConfession({
                        confessionId: c._id,
                        decision: "rejected",
                        rejectionReason: "Nội dung chưa phù hợp với bảng lưu bút lớp.",
                      }),
                    )
                  }
                >
                  Từ chối
                </button>
              </div>
            </div>
          ))}
        </>
      )}

      <form
        className="form-stack settings-form"
        onSubmit={e => {
          e.preventDefault();
          run(() =>
            update({
              className: name,
              schoolName: school,
              cohort,
              introText,
              featuredMediaIds: featured.map(f => f._id),
            }),
          );
        }}
      >
        <h3>
          <Settings2 size={18} />
          <span>Thông tin lớp & Trang giới thiệu</span>
        </h3>
        <label>
          Tên lớp
          <input
            required
            value={name}
            maxLength={30}
            onChange={e => setName(e.target.value)}
          />
        </label>
        <label>
          Trường
          <input
            required
            value={school}
            maxLength={150}
            onChange={e => setSchool(e.target.value)}
          />
        </label>
        <label>
          Niên khóa
          <input
            required
            value={cohort}
            maxLength={30}
            onChange={e => setCohort(e.target.value)}
          />
        </label>
        <label>
          Lời giới thiệu lớp (hiển thị trên trang nền đen)
          <textarea
            required
            rows={3}
            maxLength={400}
            value={introText}
            onChange={e => setIntroText(e.target.value)}
          />
        </label>

        <div className="featured-manager">
          <div className="featured-header-row">
            <strong>Ảnh đại diện lớp trên trang giới thiệu ({featured.length}/8)</strong>
            {featured.length > 0 && (
              <button
                type="button"
                className="text-button is-danger"
                disabled={busy}
                onClick={clearAllFeatured}
              >
                <Trash2 size={14} />
                <span>Xóa tất cả</span>
              </button>
            )}
          </div>
          <p className="muted">
            Ảnh tải lên sẽ thay thế hoàn toàn ảnh mặc định ngay từ lần tải trang đầu tiên.
          </p>
          {featured.length > 0 && (
            <div className="featured-thumb-grid">
              {featured.map(item => {
                const safeThumbUrl = safeMediaUrl(item.url);
                if (!safeThumbUrl) return null;
                return (
                  <div key={item._id} className="featured-thumb">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={safeThumbUrl} alt="" />
                    <button
                      type="button"
                      className="featured-remove"
                      aria-label="Xóa ảnh đại diện"
                      disabled={busy}
                      onClick={() => removeFeatured(item._id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          <div className="featured-upload-grid">
            <label className="upload-zone">
              <Upload size={19} />
              <span>Thay thế toàn bộ ảnh đại diện</span>
              <small>Chọn tối đa 8 ảnh mới — tự động xóa bộ ảnh cũ</small>
              <input
                type="file"
                multiple
                disabled={busy}
                accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                onChange={e => {
                  void uploadFeatured(e.target.files, true);
                  e.target.value = "";
                }}
              />
            </label>
            {featured.length > 0 && featured.length < 8 && (
              <label className="upload-zone">
                <Upload size={19} />
                <span>Thêm ảnh vào bộ hiện tại ({8 - featured.length} chỗ trống)</span>
                <small>JPEG, PNG, WebP, AVIF ≤ 10 MB</small>
                <input
                  type="file"
                  multiple
                  disabled={busy}
                  accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                  onChange={e => {
                    void uploadFeatured(e.target.files, false);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
        </div>

        <button className="button button-primary" disabled={busy}>
          Lưu thông tin
        </button>
      </form>
    </div>
  );
}

function ReviewItem({
  post,
  busy,
  approve,
  reject,
}: {
  post: Post;
  busy: boolean;
  approve: () => void;
  reject: (r: string) => void;
}) {
  const [reason, setReason] = useState("");
  const safeYoutubeHref = safeYouTubeUrl(post.youtubeUrl);
  return (
    <article className="review-post">
      <small>
        {post.authorName} · {formatDate(post._creationTime)}
      </small>
      <h3>{post.title}</h3>
      <p className="preserve-lines">{post.body}</p>
      {post.media.map(m => {
        const safeSrc = safeMediaUrl(m.url);
        if (!safeSrc) return null;
        return m.type === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="review-media" key={m._id} src={safeSrc} alt={post.title} />
        ) : (
          <video key={m._id} className="review-media" src={safeSrc} controls preload="none" />
        );
      })}
      {safeYoutubeHref && (
        <a href={safeYoutubeHref} rel="noopener noreferrer" target="_blank">
          Xem link YouTube
        </a>
      )}
      <input
        aria-label="Lý do từ chối"
        placeholder="Góp ý nếu bài cần chỉnh sửa…"
        value={reason}
        onChange={e => setReason(e.target.value)}
      />
      <div className="review-actions">
        <button
          type="button"
          className="button button-primary"
          disabled={busy}
          onClick={approve}
        >
          <Check size={16} />
          <span>Duyệt bài</span>
        </button>
        <button
          type="button"
          className="button button-outline"
          disabled={busy || !reason.trim()}
          onClick={() => reject(reason)}
        >
          Yêu cầu chỉnh sửa
        </button>
      </div>
    </article>
  );
}
