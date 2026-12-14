"use client";

import { useState, useRef, useEffect, type FormEvent } from "react";
import { useQuery, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { GoogleAccount } from "@/components/GoogleAccount";
import { ClassLanding } from "@/components/ClassLanding";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  ALLOWED_MEDIA_MIME_TYPES,
  classifyAllowedUploadMime,
  isAllowedImageMime,
  safeMediaUrl,
  safeYouTubeUrl,
} from "@/lib/security";
import {
  BookOpen,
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
} from "lucide-react";

type Kind = "post" | "album" | "event";
type Tab = "all" | "album" | "event" | "mine" | "admin";
type ViewMode = "landing" | "forum";
type Post = FunctionReturnType<typeof api.forum.listPosts>[number];
type ClassSettings = FunctionReturnType<typeof api.forum.getSettings>;

const navItems = [
  { id: "all", label: "Bảng tin", icon: LayoutGrid },
  { id: "album", label: "Album lớp", icon: Images },
  { id: "event", label: "Sự kiện", icon: CalendarDays },
] as const;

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

export default function ClassForum() {
  const settings = useQuery(api.forum.getSettings, {});
  const me = useQuery(api.forum.me, {});
  const authStatus = useQuery(api.forum.getAuthStatus, {});
  const [view, setView] = useState<ViewMode>("landing");
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const [composer, setComposer] = useState(false);
  const [selectedId, setSelectedId] = useState<Id<"posts"> | null>(null);
  const [notice, setNotice] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [now] = useState(() => Date.now());

  const posts = useQuery(
    api.forum.listPosts,
    view === "forum" ? (tab === "album" || tab === "event" ? { kind: tab } : {}) : "skip"
  );
  const myPosts = useQuery(
    api.forum.myPosts,
    view === "forum" && me && tab === "mine" ? {} : "skip"
  );
  const events = useQuery(
    api.forum.listPosts,
    view === "forum" ? { kind: "event" } : "skip"
  );
  const requestMembership = useMutation(api.forum.requestMembership);

  const className = settings?.className ?? "11/10";
  const school = settings?.schoolName ?? "THPT Huỳnh Ngọc Huệ";
  const cohort = settings?.cohort ?? "2025–2028";
  const introText = settings?.introText ?? DEFAULT_INTRO;
  const featuredMedia = settings?.featuredMedia ?? [];
  const safeFeaturedMedia = featuredMedia.flatMap(item => {
    const safeUrl = safeMediaUrl(item.url);
    return safeUrl ? [{ ...item, url: safeUrl }] : [];
  });
  const coverPhotoUrl = safeFeaturedMedia[0]?.url ?? null;
  const safeUserImage = safeMediaUrl(me?.image) ?? undefined;

  const member = me?.role === "member" || me?.role === "admin";
  const title =
    tab === "mine"
      ? "Bài viết của mình"
      : tab === "album"
        ? "Album lớp"
        : tab === "event"
          ? "Lịch hẹn của lớp"
          : tab === "admin"
            ? "Quản trị lớp"
            : "Bảng tin lớp mình";

  const activeList = tab === "mine" ? myPosts : posts;
  const visible = activeList?.filter(p =>
    `${p.title} ${p.body} ${p.authorName}`
      .toLocaleLowerCase("vi")
      .includes(search.toLocaleLowerCase("vi"))
  );

  const selected =
    selectedId
      ? (activeList?.find(p => p._id === selectedId) ??
        events?.find(p => p._id === selectedId) ??
        null)
      : null;

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  function enterForum() {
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
          ? "Bạn cần được quản trị viên xác nhận là thành viên lớp để gửi bài."
          : "Đăng nhập Google, sau đó gửi yêu cầu tham gia lớp để viết bài nhé."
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

  if (view === "landing") {
    return (
      <ClassLanding
        className={className}
        schoolName={school}
        cohort={cohort}
        introText={introText}
        featuredMedia={safeFeaturedMedia}
        userName={me?.name}
        userImage={safeUserImage}
        onEnterForum={enterForum}
      />
    );
  }

  const upcomingEvents = (events ?? []).filter(e => (e.eventAt ?? 0) >= now);

  return (
    <div className="app-shell">
      <a href="#main" className="skip-link">
        Đến nội dung chính
      </a>
      <header className="topbar">
        <button type="button" className="brand" onClick={openLanding}>
          <span className="brand-symbol" aria-hidden="true">
            <BookOpen size={20} strokeWidth={1.75} />
          </span>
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
          <span className="school-year">Niên khóa {cohort}</span>
          <span className="top-divider" />
          <GoogleAccount name={me?.name} image={safeUserImage} />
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

        {!authStatus?.googleConfigured && authStatus && (
          <div className="setup-banner">
            <ShieldCheck size={17} />
            <span>
              Bản chạy thử đã kết nối dữ liệu. Đăng nhập Google sẽ mở sau khi quản trị viên hoàn tất cấu hình.
            </span>
          </div>
        )}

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
                    <img
                      src={coverPhotoUrl}
                      alt={`Ảnh đại diện lớp ${className}`}
                    />
                  </div>
                )}
              </section>
            )}

            <section className="feed-section">
              <div className="section-heading">
                <div>
                  <h2>{title}</h2>
                  <p>
                    {tab === "admin"
                      ? "Chăm chút cho ngôi nhà chung và trang giới thiệu của lớp."
                      : tab === "mine"
                        ? "Những câu chuyện bạn đã gửi và trạng thái duyệt."
                        : "Chuyện mới, kỷ niệm mới — từ những người bạn quen."}
                  </p>
                </div>
                {member && tab !== "admin" && (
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
              ) : (
                <>
                  <div className="feed-tools">
                    <div className="feed-tabs">
                      <button
                        type="button"
                        className={tab !== "mine" ? "selected" : ""}
                        onClick={() => {
                          if (tab === "mine") navigate("all");
                        }}
                      >
                        {tab === "mine" ? "Bài đã gửi" : "Mới nhất"}
                      </button>
                      {tab === "all" && (
                        <button type="button" onClick={() => navigate("event")}>
                          Sự kiện sắp tới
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
                          : tab === "event"
                            ? "Lịch hẹn đang chờ lớp mình"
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
                        />
                      ))}
                    </div>
                  )}
                </>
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
                    <small>{formatDate(event.eventAt!)}</small>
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
                <span>Xem lịch của lớp</span>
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

      {composer && <Composer close={() => setComposer(false)} notify={setNotice} />}
      {selected && (
        <PostDetail
          post={selected}
          me={!!me}
          admin={me?.role === "admin"}
          canEdit={tab === "mine" || me?.role === "admin"}
          close={() => setSelectedId(null)}
          notify={setNotice}
        />
      )}
    </div>
  );
}

function PostCard({ post, open }: { post: Post; open: () => void }) {
  const primaryMedia = post.media[0];
  const primaryMediaUrl = safeMediaUrl(primaryMedia?.url);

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
            {post.status === "pending" ? "Chờ duyệt" : "Cần chỉnh sửa"}
          </span>
        )}
      </header>
      <button type="button" className="post-content" onClick={open}>
        <h3>{post.title}</h3>
        <p>{post.body}</p>
      </button>
      {post.rejectionReason && (
        <p className="rejection">Góp ý từ admin: {post.rejectionReason}</p>
      )}
      {primaryMedia && primaryMediaUrl && (
        <button
          type="button"
          className="post-media"
          onClick={open}
          aria-label={`Xem tệp trong bài ${post.title}`}
        >
          {primaryMedia.type === "image" ? (
            <img src={primaryMediaUrl} alt={post.title} loading="lazy" />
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
          </span>
        </p>
      )}
      <footer>
        <button type="button" className="text-button" onClick={open}>
          <MessageCircle size={16} />
          <span>Xem và bình luận</span>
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

  function handleFileChange(fileList: FileList | null) {
    const selectedFiles = Array.from(fileList ?? []).slice(0, 10);
    const invalid = selectedFiles.find(file => !classifyAllowedUploadMime(file.type));
    if (invalid) {
      const mime = invalid.type.trim().toLowerCase();
      setError(
        mime === "image/svg+xml"
          ? "Không hỗ trợ tệp SVG. Chỉ chọn ảnh JPEG, PNG, WebP, AVIF, GIF hoặc video MP4, WebM, MOV."
          : "Định dạng tệp không được hỗ trợ. Chỉ chọn ảnh JPEG, PNG, WebP, AVIF, GIF hoặc video MP4, WebM, MOV."
      );
      setFiles([]);
      return;
    }
    setError("");
    setFiles(selectedFiles);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const trimmedYoutube = youtube.trim();
      const normalizedYoutube = trimmedYoutube ? safeYouTubeUrl(trimmedYoutube) : undefined;
      if (trimmedYoutube && !normalizedYoutube) {
        throw Error("Chỉ hỗ trợ đường dẫn HTTPS hợp lệ của YouTube.");
      }

      const mediaIds: Id<"media">[] = [];
      for (const file of files) {
        const mime = file.type.trim().toLowerCase();
        if (mime === "image/svg+xml") {
          throw Error(
            "Không hỗ trợ tệp SVG. Chỉ chọn ảnh JPEG, PNG, WebP, AVIF, GIF hoặc video MP4, WebM, MOV."
          );
        }
        const type = classifyAllowedUploadMime(mime);
        if (!type) {
          throw Error(
            "Định dạng tệp không được hỗ trợ. Chỉ chọn ảnh JPEG, PNG, WebP, AVIF, GIF hoặc video MP4, WebM, MOV."
          );
        }
        if (file.size <= 0) {
          throw Error("Tệp tải lên đang rỗng.");
        }
        if (file.size > (type === "image" ? 10 : 50) * 1024 * 1024) {
          throw Error(type === "image" ? "Ảnh tối đa 10 MB." : "Video tối đa 50 MB.");
        }
        const url = safeMediaUrl(await generate({}));
        if (!url) throw Error("Đường dẫn tải tệp không hợp lệ.");
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": mime },
          body: file,
        });
        if (!response.ok) throw Error("Tải tệp chưa thành công. Bạn thử lại nhé.");
        const { storageId } = (await response.json()) as { storageId?: Id<"_storage"> };
        if (!storageId) throw Error("Tải tệp chưa thành công. Bạn thử lại nhé.");
        try {
          mediaIds.push(await register({ storageId, type }));
        } catch (registerError) {
          await discardInvalidUpload({ storageId }).catch(() => {});
          throw registerError;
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
      notify("Đã gửi bài đến admin. Bài sẽ xuất hiện sau khi được duyệt.");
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
          Chia sẻ với lớp mình. Admin sẽ xem và duyệt trước khi bài được công khai.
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
            accept={ALLOWED_MEDIA_MIME_TYPES.join(",")}
            onChange={e => {
              handleFileChange(e.target.files);
              if (
                Array.from(e.target.files ?? []).some(
                  file => !classifyAllowedUploadMime(file.type)
                )
              ) {
                e.target.value = "";
              }
            }}
          />
        </label>
        {files.length > 0 && (
          <p className="muted">Đã chọn: {files.map(f => f.name).join(", ")}</p>
        )}
        <label>
          Link YouTube (không bắt buộc)
          <input
            type="url"
            maxLength={500}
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
          <span>{busy ? "Đang gửi…" : "Gửi admin duyệt"}</span>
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
}: {
  post: Post;
  me: boolean;
  admin: boolean;
  canEdit: boolean;
  close: () => void;
  notify: (s: string) => void;
}) {
  const comments = useQuery(api.forum.listComments, { postId: post._id });
  const comment = useMutation(api.forum.comment);
  const edit = useMutation(api.forum.editPost);
  const remove = useMutation(api.forum.deleteComment);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(post.title);
  const [editBody, setEditBody] = useState(post.body);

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
        {editing && (
          <form
            className="form-stack"
            onSubmit={async e => {
              e.preventDefault();
              setBusy(true);
              try {
                await edit({ postId: post._id, title: editTitle, body: editBody });
                notify("Đã gửi lại bài để admin duyệt.");
                close();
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
              Lưu và gửi duyệt lại
            </button>
          </form>
        )}
        {post.eventAt && (
          <p className="event-meta">
            <CalendarDays size={16} />
            <span>
              {formatDate(post.eventAt)} · {post.eventLocation}
            </span>
          </p>
        )}
        {post.media.map(m => {
          const mediaUrl = safeMediaUrl(m.url);
          if (!mediaUrl) return null;
          return (
            <div key={m._id} className="detail-media">
              {m.type === "image" ? (
                <img src={mediaUrl} alt={post.title} loading="lazy" />
              ) : (
                <video src={mediaUrl} controls preload="none" />
              )}
            </div>
          );
        })}
        {(() => {
          const youtubeHref = safeYouTubeUrl(post.youtubeUrl);
          if (!youtubeHref) return null;
          return (
            <a
              className="text-button"
              href={youtubeHref}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>Xem video trên YouTube</span>
              <ArrowUpRight size={15} />
            </a>
          );
        })()}
        <h3 className="comments-heading">Góc trò chuyện</h3>
        {post.status !== "approved" ? (
          <p className="muted">Bình luận sẽ mở sau khi bài được duyệt.</p>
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
              <p className="muted">Đăng nhập Google để tham gia trò chuyện.</p>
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
  const reviewPost = useMutation(api.forum.reviewPost);
  const reviewMember = useMutation(api.forum.reviewMembership);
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

  async function uploadFeatured(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const remaining = Math.max(0, 8 - featured.length);
    const chosen = Array.from(fileList).slice(0, remaining);
    if (chosen.length === 0) {
      notify("Trang giới thiệu hiển thị tối đa 8 ảnh đại diện.");
      return;
    }
    setBusy(true);
    try {
      const addedIds: Id<"media">[] = [];
      for (const file of chosen) {
        const mime = file.type.trim().toLowerCase();
        if (mime === "image/svg+xml") {
          throw Error("Không hỗ trợ tệp SVG cho ảnh đại diện.");
        }
        if (!isAllowedImageMime(mime)) {
          throw Error("Chỉ chọn ảnh JPEG, PNG, WebP, AVIF hoặc GIF cho trang giới thiệu.");
        }
        if (file.size <= 0) {
          throw Error("Tệp ảnh tải lên đang rỗng.");
        }
        if (file.size > 10 * 1024 * 1024) {
          throw Error("Mỗi ảnh đại diện tối đa 10 MB.");
        }
        const uploadUrl = safeMediaUrl(await generate({}));
        if (!uploadUrl) throw Error("Đường dẫn tải ảnh không hợp lệ.");
        const response = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": mime },
          body: file,
        });
        if (!response.ok) throw Error("Tải ảnh chưa thành công.");
        const { storageId } = (await response.json()) as { storageId?: Id<"_storage"> };
        if (!storageId) throw Error("Tải ảnh chưa thành công.");
        let mediaId: Id<"media">;
        try {
          mediaId = await register({ storageId, type: "image" });
        } catch (registerError) {
          await discardInvalidUpload({ storageId }).catch(() => {});
          throw registerError;
        }
        addedIds.push(mediaId);
      }
      const nextIds = [...featured.map(f => f._id), ...addedIds];
      await update({
        className: name,
        schoolName: school,
        cohort,
        introText,
        featuredMediaIds: nextIds,
      });
      notify("Đã thêm ảnh đại diện cho trang giới thiệu.");
    } catch (e) {
      notify(formatError(e));
    } finally {
      setBusy(false);
    }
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

      <h3>Bài viết chờ duyệt ({queue?.length ?? 0})</h3>
      {queue?.length === 0 && <p className="muted">Mọi câu chuyện đều đã được xem.</p>}
      {queue?.map(p => (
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
            })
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
          <strong>Ảnh đại diện lớp trên trang giới thiệu ({featured.length}/8)</strong>
          <p className="muted">
            Khi chưa chọn ảnh riêng, trang giới thiệu sẽ hiển thị bộ ảnh mặc định của lớp.
          </p>
          {featured.length > 0 && (
            <div className="featured-thumb-grid">
              {featured.map(item => {
                const safeUrl = safeMediaUrl(item.url);
                return (
                  <div key={item._id} className="featured-thumb">
                    {safeUrl && <img src={safeUrl} alt="" />}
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
          {featured.length < 8 && (
            <label className="upload-zone">
              <Upload size={19} />
              <span>Tải ảnh đại diện lớp</span>
              <small>JPEG, PNG, WebP, AVIF, GIF ≤ 10 MB · Tối đa 8 ảnh</small>
              <input
                type="file"
                multiple
                disabled={busy}
                accept={ALLOWED_IMAGE_MIME_TYPES.join(",")}
                onChange={e => {
                  void uploadFeatured(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
          )}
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
  const youtubeHref = safeYouTubeUrl(post.youtubeUrl);
  return (
    <article className="review-post">
      <small>
        {post.authorName} · {formatDate(post._creationTime)}
      </small>
      <h3>{post.title}</h3>
      <p className="preserve-lines">{post.body}</p>
      {post.media.map(m => {
        const mediaUrl = safeMediaUrl(m.url);
        if (!mediaUrl) return null;
        return m.type === "image" ? (
          <img
            className="review-media"
            key={m._id}
            src={mediaUrl}
            alt={post.title}
          />
        ) : (
          <video key={m._id} className="review-media" src={mediaUrl} controls preload="none" />
        );
      })}
      {youtubeHref && (
        <a href={youtubeHref} rel="noopener noreferrer" target="_blank">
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
