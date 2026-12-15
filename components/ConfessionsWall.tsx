"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { EyeOff, Heart, HeartHandshake, Send, ShieldCheck, Trash2, User } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

type ConfessionTag = "thanks" | "crush" | "memory" | "confide" | "feedback";

const TAG_META: Record<ConfessionTag, { label: string; emoji: string }> = {
  thanks: { label: "Cảm ơn", emoji: "💛" },
  memory: { label: "Kỷ niệm", emoji: "🎞️" },
  crush: { label: "Tỏ tình", emoji: "💌" },
  confide: { label: "Tâm sự", emoji: "🌙" },
  feedback: { label: "Góp ý", emoji: "✨" },
};

const TAG_LIST: ConfessionTag[] = ["thanks", "memory", "crush", "confide", "feedback"];

interface ConfessionsWallProps {
  canContribute: boolean;
  isAdmin: boolean;
  isLoggedIn: boolean;
  onNotify: (msg: string) => void;
}

export function ConfessionsWall({
  canContribute,
  isAdmin,
  isLoggedIn,
  onNotify,
}: ConfessionsWallProps) {
  const [filterTag, setFilterTag] = useState<ConfessionTag | "all">("all");
  const confessions = useQuery(api.engagement.listApprovedConfessions, {
    tag: filterTag === "all" ? undefined : filterTag,
  });
  const myConfessions = useQuery(api.engagement.listMyConfessions);

  const submitConfession = useMutation(api.engagement.submitConfession);
  const toggleHeart = useMutation(api.engagement.toggleConfessionHeart);
  const deleteConfession = useMutation(api.engagement.deleteConfession);

  const [content, setContent] = useState("");
  const [toLabel, setToLabel] = useState("");
  const [tag, setTag] = useState<ConfessionTag>("thanks");
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setSubmitting(true);
    try {
      await submitConfession({
        content: content.trim(),
        toLabel: toLabel.trim() || undefined,
        tag,
        isAnonymous,
      });
      setContent("");
      setToLabel("");
      onNotify("Đã gửi lưu bút! Quản trị viên sẽ duyệt trước khi hiện lên tường.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không gửi được lưu bút.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleHeart = async (confessionId: Id<"confessions">) => {
    if (!canContribute) {
      onNotify("Chỉ thành viên lớp đã duyệt mới có thể thả tim lưu bút.");
      return;
    }
    try {
      await toggleHeart({ confessionId });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không thả tim được.");
    }
  };

  const handleDelete = async (confessionId: Id<"confessions">) => {
    if (!window.confirm("Xoá lưu bút này vĩnh viễn?")) return;
    try {
      await deleteConfession({ confessionId });
      onNotify("Đã xoá lưu bút.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không xoá được lưu bút.");
    }
  };

  return (
    <div className="confessions-page">
      {/* Composer */}
      {canContribute ? (
        <form className="confession-composer" onSubmit={handleSubmit}>
          <div className="confession-composer-head">
            <div className="confession-composer-title">
              <HeartHandshake size={18} strokeWidth={1.85} />
              <strong>Gửi một dòng lưu bút cho 11/10</strong>
            </div>
            <label className="anon-toggle">
              <input
                type="checkbox"
                checked={isAnonymous}
                onChange={e => setIsAnonymous(e.target.checked)}
              />
              <span className="anon-toggle-pill">
                {isAnonymous ? <EyeOff size={13} /> : <User size={13} />}
                <span>{isAnonymous ? "Gửi ẩn danh" : "Hiện tên của mình"}</span>
              </span>
            </label>
          </div>

          <div className="confession-form-row">
            <input
              type="text"
              placeholder="Gửi tới ai? (tuỳ chọn, vd: Cả lớp, Tổ 2, Bạn bàn trên...)"
              value={toLabel}
              onChange={e => setToLabel(e.target.value)}
              maxLength={60}
            />
            <div className="confession-tag-picker" role="radiogroup" aria-label="Chủ đề">
              {TAG_LIST.map(t => (
                <button
                  key={t}
                  type="button"
                  className={`tag-pill ${tag === t ? "is-active" : ""}`}
                  onClick={() => setTag(t)}
                >
                  <span>{TAG_META[t].emoji}</span>
                  <span>{TAG_META[t].label}</span>
                </button>
              ))}
            </div>
          </div>

          <textarea
            rows={3}
            placeholder="Viết điều bạn muốn nhắn nhủ, cảm ơn, hoặc giữ lại cùng 11/10…"
            value={content}
            onChange={e => setContent(e.target.value)}
            maxLength={1200}
            required
          />

          <div className="confession-composer-foot">
            <span className="confession-mod-note">
              <ShieldCheck size={14} />
              <span>
                {isAnonymous
                  ? "Tên của bạn được ẩn hoàn toàn trên tường lớp. Admin duyệt trước khi hiển thị."
                  : "Lưu bút sẽ được Quản trị viên duyệt trước khi hiển thị."}
              </span>
            </span>
            <button
              type="submit"
              className="btn-primary btn-sm"
              disabled={submitting || content.trim().length < 6}
            >
              <Send size={14} />
              <span>{submitting ? "Đang gửi…" : "Gửi lưu bút"}</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="confession-gate-note">
          <HeartHandshake size={18} />
          <p>
            {isLoggedIn
              ? "Tài khoản của bạn đang chờ duyệt thành viên lớp để có thể gửi lưu bút & thả tim."
              : "Đăng nhập và được duyệt thành viên lớp 11/10 để gửi lưu bút ẩn danh."}
          </p>
        </div>
      )}

      {/* Filter pills */}
      <div className="confession-filters">
        <button
          type="button"
          className={`tag-pill ${filterTag === "all" ? "is-active" : ""}`}
          onClick={() => setFilterTag("all")}
        >
          Tất cả
        </button>
        {TAG_LIST.map(t => (
          <button
            key={t}
            type="button"
            className={`tag-pill ${filterTag === t ? "is-active" : ""}`}
            onClick={() => setFilterTag(t)}
          >
            <span>{TAG_META[t].emoji}</span>
            <span>{TAG_META[t].label}</span>
          </button>
        ))}
      </div>

      {/* Approved wall */}
      {!confessions ? (
        <div className="empty-card">
          <p>Đang tải bức tường lưu bút…</p>
        </div>
      ) : confessions.length === 0 ? (
        <div className="empty-card">
          <p>Chưa có lưu bút nào ở mục này. Hãy là người đầu tiên nhắn gửi điều dễ thương cho lớp!</p>
        </div>
      ) : (
        <div className="confession-grid">
          {confessions.map(item => (
            <article key={item._id} className="confession-card">
              <header className="confession-card-head">
                <span className="confession-tag-badge">
                  {TAG_META[item.tag].emoji} {TAG_META[item.tag].label}
                </span>
                {item.toLabel && <span className="confession-to">Gửi: {item.toLabel}</span>}
              </header>

              <p className="confession-body">{item.content}</p>

              <footer className="confession-card-foot">
                <div className="confession-author">
                  {item.isAnonymous ? <EyeOff size={13} /> : <User size={13} />}
                  <span>{item.authorName}</span>
                  <span>·</span>
                  <time>
                    {new Date(item._creationTime).toLocaleDateString("vi-VN", {
                      day: "2-digit",
                      month: "2-digit",
                    })}
                  </time>
                </div>

                <div className="confession-actions">
                  <button
                    type="button"
                    className={`confession-heart-btn ${item.myHeart ? "is-hearted" : ""}`}
                    onClick={() => handleHeart(item._id)}
                    aria-pressed={item.myHeart}
                  >
                    <Heart size={14} fill={item.myHeart ? "currentColor" : "none"} />
                    <span>{item.heartCount}</span>
                  </button>
                  {(isAdmin || item.isMine) && (
                    <button
                      type="button"
                      className="icon-danger-btn"
                      title="Xoá lưu bút"
                      aria-label="Xoá lưu bút"
                      onClick={() => handleDelete(item._id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </footer>
            </article>
          ))}
        </div>
      )}

      {/* My submitted confessions status */}
      {myConfessions && myConfessions.length > 0 && (
        <section className="my-confessions-box">
          <h3>Lưu bút bạn đã gửi ({myConfessions.length})</h3>
          <div className="my-confessions-list">
            {myConfessions.map(m => (
              <div key={m._id} className="my-confession-row">
                <div className="my-confession-text">
                  <span className={`status-chip status-${m.status}`}>
                    {m.status === "pending"
                      ? "Chờ duyệt"
                      : m.status === "approved"
                        ? "Đã đăng"
                        : "Từ chối"}
                  </span>
                  <p>{m.content}</p>
                  {m.rejectionReason && (
                    <small className="rejection-note">Lý do: {m.rejectionReason}</small>
                  )}
                </div>
                <button
                  type="button"
                  className="icon-danger-btn"
                  title="Xoá"
                  aria-label="Xoá"
                  onClick={() => handleDelete(m._id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
