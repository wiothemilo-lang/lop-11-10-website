"use client";

import { useState, type ReactNode } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Check, ClipboardList, EyeOff, History, Settings2, Users } from "lucide-react";
import { api } from "../convex/_generated/api";
import { safeMediaUrl, safeYouTubeUrl } from "../lib/security";

type Post = FunctionReturnType<typeof api.forum.listModerationPosts>["page"][number];
type Section = "posts" | "people" | "guestbook" | "history" | "settings";

const sections = [
  { id: "posts", label: "Bài viết", icon: ClipboardList },
  { id: "people", label: "Thành viên", icon: Users },
  { id: "guestbook", label: "Lưu bút", icon: ClipboardList },
  { id: "history", label: "Lịch sử", icon: History },
  { id: "settings", label: "Cài đặt lớp", icon: Settings2 },
] as const;

const kindLabels = { post: "Bài viết", event: "Sự kiện", album: "Album" };
const statusLabels = { pending: "Chờ duyệt", approved: "Đã công khai", rejected: "Đã trả lại hoặc ẩn" };
const decisionLabels = { approved: "Đã duyệt", rejected: "Đã trả lại", hidden: "Đã ẩn" };
const dateFormat = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});

function moderationError(error: unknown) {
  if (error && typeof error === "object" && "data" in error && typeof error.data === "string") {
    return error.data;
  }
  return "Chưa thể cập nhật. Hãy thử lại.";
}

export function AdminModeration({ notify, settings }: {
  notify: (message: string) => void;
  settings: ReactNode;
}) {
  const [section, setSection] = useState<Section>("posts");
  const [hasOpenedSettings, setHasOpenedSettings] = useState(false);

  return (
    <div className="moderation-workspace">
      <nav className="moderation-nav" aria-label="Khu vực quản trị">
        {sections.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={section === id} onClick={() => {
            if (id === "settings") setHasOpenedSettings(true);
            setSection(id);
          }}>
            <Icon size={17} aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>
      {section === "posts" && <ModerationPosts />}
      {(section === "people" || section === "guestbook") && (
        <OtherQueue key={section} kind={section} notify={notify} />
      )}
      {section === "history" && <ModerationHistory />}
      {hasOpenedSettings && <div hidden={section !== "settings"}>{settings}</div>}
    </div>
  );
}

function ModerationPosts() {
  const [status, setStatus] = useState<Post["status"]>("pending");
  const [kind, setKind] = useState<Post["kind"] | "all">("all");
  const [notice, setNotice] = useState("");
  const { results, status: loadStatus, loadMore } = usePaginatedQuery(
    api.forum.listModerationPosts,
    { status, kind: kind === "all" ? undefined : kind },
    { initialNumItems: 12 },
  );
  const review = useMutation(api.forum.reviewPost);
  const hide = useMutation(api.forum.hidePost);

  return (
    <section aria-label="Duyệt bài viết" className="admin-stack">
      <div className="moderation-filters">
        <label>Trạng thái
          <select value={status} onChange={e => {
            setStatus(e.target.value as Post["status"]);
            setNotice("");
          }}>
            {Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label>Loại bài
          <select value={kind} onChange={e => {
            setKind(e.target.value as Post["kind"] | "all");
            setNotice("");
          }}>
            <option value="all">Tất cả loại bài</option>
            {Object.entries(kindLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
      <p className="moderation-notice" role="status">{notice}</p>
      {loadStatus === "LoadingFirstPage" && <p className="muted" role="status">Đang tải bài viết…</p>}
      {loadStatus !== "LoadingFirstPage" && results.length === 0 && (
        <p className="moderation-empty">Không có bài ở trạng thái và loại đã chọn.</p>
      )}
      {results.map(post => (
        <ModerationPost key={`${post._id}:${post.revision}`} post={post} onDecide={async (decision, reason) => {
          if (decision === "hide") {
            await hide({ postId: post._id, reason, expectedRevision: post.revision });
            setNotice("Đã ẩn bài khỏi bảng tin.");
            return;
          }
          await review({
            postId: post._id, approve: decision === "approve", reason, expectedRevision: post.revision,
          });
          setNotice(decision === "approve" ? "Đã duyệt và công khai bài viết." : "Đã trả bài để tác giả chỉnh sửa.");
        }} />
      ))}
      {(loadStatus === "CanLoadMore" || loadStatus === "LoadingMore") && (
        <button className="button button-outline" type="button" disabled={loadStatus === "LoadingMore"} onClick={() => loadMore(12)}>
          {loadStatus === "LoadingMore" ? "Đang tải…" : "Tải thêm bài"}
        </button>
      )}
    </section>
  );
}

type Decision = "approve" | "reject" | "hide";

function ModerationPost({ post, onDecide }: {
  post: Post;
  onDecide: (decision: Decision, reason: string) => Promise<void>;
}) {
  const [writingReason, setWritingReason] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const youtube = safeYouTubeUrl(post.youtubeUrl);

  async function decide(decision: Decision) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onDecide(decision, reason.trim());
    } catch (error) {
      setError(moderationError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="review-post moderation-post">
      <div className="moderation-meta">
        <span>{kindLabels[post.kind]}</span>
        <small>{post.authorName} · {dateFormat.format(post._creationTime)}</small>
      </div>
      <h3>{post.title}</h3>
      <details open={post.status === "pending" || undefined}>
        <summary>Xem nội dung{post.media.length > 0 ? ` và ${post.media.length} tệp` : ""}</summary>
        <p className="preserve-lines">{post.body}</p>
        {post.eventAt !== undefined && <p>{dateFormat.format(post.eventAt)} · {post.eventLocation}</p>}
        {post.media.map(media => {
          const source = safeMediaUrl(media.url);
          if (!source) return null;
          return media.type === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="review-media" key={media._id} src={source} alt="Ảnh đính kèm" loading="lazy" />
          ) : (
            <video key={media._id} className="review-media" src={source} controls preload="none" />
          );
        })}
        {youtube && <a href={youtube} rel="noopener noreferrer" target="_blank">Xem video trên YouTube</a>}
      </details>
      {post.rejectionReason && <p className="muted">Lý do: {post.rejectionReason}</p>}
      {writingReason && (
        <form className="moderation-reason" onSubmit={e => {
          e.preventDefault();
          if (reason.trim()) void decide(post.status === "pending" ? "reject" : "hide");
        }}>
          <label>{post.status === "pending" ? "Góp ý cho tác giả" : "Lý do ẩn bài"}
            <textarea autoFocus required rows={3} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
          </label>
          <div className="review-actions">
            <button type="submit" className="button button-primary" disabled={busy || !reason.trim()}>
              {post.status === "pending" ? "Gửi góp ý và trả bài" : "Xác nhận ẩn bài"}
            </button>
            <button type="button" className="button button-quiet" disabled={busy} onClick={() => setWritingReason(false)}>Hủy</button>
          </div>
        </form>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!writingReason && post.status === "pending" && (
        <div className="review-actions">
          <button type="button" className="button button-primary" disabled={busy} onClick={() => void decide("approve")}>
            <Check size={16} aria-hidden="true" /> Duyệt và công khai
          </button>
          <button type="button" className="button button-outline" disabled={busy} onClick={() => setWritingReason(true)}>Trả bài để sửa</button>
        </div>
      )}
      {!writingReason && post.status === "approved" && (
        <button type="button" className="text-button" disabled={busy} onClick={() => setWritingReason(true)}>
          <EyeOff size={16} aria-hidden="true" /> Ẩn khỏi bảng tin
        </button>
      )}
    </article>
  );
}

function ModerationHistory() {
  const actions = useQuery(api.forum.listPostModeration, {});

  return (
    <section className="admin-stack" aria-label="Lịch sử duyệt bài">
      <h3>Quyết định gần đây</h3>
      {actions === undefined && <p className="muted" role="status">Đang tải lịch sử…</p>}
      {actions?.length === 0 && <p className="moderation-empty">Chưa có quyết định nào được ghi lại.</p>}
      {actions?.map(action => (
        <article key={action._id} className="review-post">
          <div className="moderation-meta">
            <span>{decisionLabels[action.decision]}</span>
            <small>{dateFormat.format(action._creationTime)}</small>
          </div>
          <h3>{action.title}</h3>
          <p className="muted">{action.reviewer}{action.reason ? ` · ${action.reason}` : ""}</p>
        </article>
      ))}
    </section>
  );
}

function OtherQueue({ kind, notify }: { kind: "people" | "guestbook"; notify: (message: string) => void }) {
  const requests = useQuery(api.forum.listJoinRequests, kind === "people" ? {} : "skip");
  const notes = useQuery(api.engagement.listPendingConfessions, kind === "guestbook" ? {} : "skip");
  const reviewMember = useMutation(api.forum.reviewMembership);
  const reviewNote = useMutation(api.engagement.reviewConfession);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const rows = kind === "people" ? requests : notes;

  async function run(id: string, operation: () => Promise<unknown>) {
    if (busy) return;
    setBusy(id);
    setError("");
    try {
      await operation();
      notify("Đã lưu quyết định.");
    } catch (error) {
      setError(moderationError(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="admin-stack" aria-label={kind === "people" ? "Yêu cầu tham gia lớp" : "Duyệt lưu bút"}>
      {rows === undefined && <p className="muted" role="status">Đang tải danh sách…</p>}
      {rows?.length === 0 && <p className="moderation-empty">{kind === "people" ? "Chưa có yêu cầu tham gia lớp." : "Chưa có lưu bút chờ duyệt."}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {requests?.map(request => (
        <article className="review-row" key={request._id}>
          <div><strong>{request.name}</strong><p>{request.message ?? "Xin tham gia lớp"}</p></div>
          <QueueActions busy={busy !== null} approveLabel="Xác nhận" onDecide={approve => (
            run(request._id, () => reviewMember({ requestId: request._id, approve }))
          )} />
        </article>
      ))}
      {notes?.map(note => (
        <article className="review-post" key={note._id}>
          <strong>{note.submittedByLabel}{note.toLabel ? ` gửi ${note.toLabel}` : ""}</strong>
          <p className="preserve-lines">{note.content}</p>
          <QueueActions busy={busy !== null} approveLabel="Duyệt đăng" onDecide={approve => (
            run(note._id, () => reviewNote({
              confessionId: note._id,
              decision: approve ? "approved" : "rejected",
              rejectionReason: approve ? undefined : "Nội dung chưa phù hợp với bảng lưu bút lớp.",
            }))
          )} />
        </article>
      ))}
    </section>
  );
}

function QueueActions({ busy, approveLabel, onDecide }: {
  busy: boolean;
  approveLabel: string;
  onDecide: (approve: boolean) => void;
}) {
  return (
    <div className="review-actions">
      <button type="button" className="button button-primary" disabled={busy} onClick={() => onDecide(true)}>{approveLabel}</button>
      <button type="button" className="button button-quiet" disabled={busy} onClick={() => onDecide(false)}>Từ chối</button>
    </div>
  );
}
