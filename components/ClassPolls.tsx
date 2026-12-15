"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { BarChart3, Check, Clock, Lock, Plus, Trash2, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

interface ClassPollsProps {
  canContribute: boolean;
  isAdmin: boolean;
  isLoggedIn: boolean;
  onNotify: (msg: string) => void;
}

export function ClassPolls({
  canContribute,
  isAdmin,
  isLoggedIn,
  onNotify,
}: ClassPollsProps) {
  const polls = useQuery(api.engagement.listPolls);
  const createPoll = useMutation(api.engagement.createPoll);
  const castVote = useMutation(api.engagement.castVote);
  const closePoll = useMutation(api.engagement.closePoll);
  const deletePoll = useMutation(api.engagement.deletePoll);

  const [showCreate, setShowCreate] = useState(false);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [closesDate, setClosesDate] = useState("");
  const [creating, setCreating] = useState(false);

  const handleAddOption = () => {
    if (options.length < 8) setOptions(prev => [...prev, ""]);
  };

  const handleRemoveOption = (idx: number) => {
    if (options.length <= 2) return;
    setOptions(prev => prev.filter((_, i) => i !== idx));
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const validOptions = options.map(o => o.trim()).filter(Boolean);
    if (validOptions.length < 2) {
      onNotify("Vui lòng nhập ít nhất 2 phương án bình chọn.");
      return;
    }
    let closesAt: number | undefined = undefined;
    if (closesDate) {
      closesAt = new Date(`${closesDate}T23:59:59+07:00`).getTime();
    }
    setCreating(true);
    try {
      await createPoll({
        question: question.trim(),
        options: validOptions,
        allowMultiple,
        closesAt,
      });
      setQuestion("");
      setOptions(["", ""]);
      setAllowMultiple(false);
      setClosesDate("");
      setShowCreate(false);
      onNotify("Đã tạo cuộc bình chọn mới!");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không tạo được bình chọn.");
    } finally {
      setCreating(false);
    }
  };

  const handleVote = async (
    pollId: Id<"polls">,
    optionIdx: number,
    allowMulti: boolean,
    currentMine: number[],
  ) => {
    if (!canContribute) {
      onNotify("Chỉ thành viên lớp 11/10 đã duyệt mới có thể bình chọn.");
      return;
    }
    let nextIndexes: number[];
    if (allowMulti) {
      if (currentMine.includes(optionIdx)) {
        nextIndexes = currentMine.filter(i => i !== optionIdx);
        if (nextIndexes.length === 0) {
          onNotify("Cần giữ ít nhất 1 phương án đã chọn.");
          return;
        }
      } else {
        nextIndexes = [...currentMine, optionIdx];
      }
    } else {
      nextIndexes = [optionIdx];
    }
    try {
      await castVote({ pollId, optionIndexes: nextIndexes });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không gửi được bình chọn.");
    }
  };

  const handleClose = async (pollId: Id<"polls">) => {
    if (!window.confirm("Đóng cuộc bình chọn này? Mọi người sẽ không thể vote thêm.")) return;
    try {
      await closePoll({ pollId });
      onNotify("Đã đóng cuộc bình chọn.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không đóng được bình chọn.");
    }
  };

  const handleDelete = async (pollId: Id<"polls">) => {
    if (!window.confirm("Xoá vĩnh viễn cuộc bình chọn này?")) return;
    try {
      await deletePoll({ pollId });
      onNotify("Đã xoá cuộc bình chọn.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không xoá được bình chọn.");
    }
  };

  return (
    <div className="polls-page">
      <div className="polls-top-bar">
        <div>
          <h2 className="study-section-title">
            <BarChart3 size={18} strokeWidth={1.85} />
            <span>Bình chọn nhanh của lớp</span>
          </h2>
          <p className="study-section-sub">
            Lấy ý kiến cả lớp real-time (chọn áo lớp, địa điểm đi chơi, lịch chụp kỷ yếu…). Kết quả ẩn danh người vote.
          </p>
        </div>

        {canContribute ? (
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={() => setShowCreate(v => !v)}
          >
            {showCreate ? <X size={14} /> : <Plus size={14} />}
            <span>{showCreate ? "Đóng khung tạo" : "Tạo bình chọn"}</span>
          </button>
        ) : (
          <span className="polls-gate-hint">
            {isLoggedIn
              ? "Chờ duyệt thành viên để tạo & vote"
              : "Đăng nhập để tham gia bình chọn"}
          </span>
        )}
      </div>

      {showCreate && canContribute && (
        <form className="poll-creator-card" onSubmit={handleCreate}>
          <label className="poll-field">
            <span>Câu hỏi bình chọn</span>
            <input
              type="text"
              placeholder="Ví dụ: Lớp mình chọn màu áo nào cho năm học này?"
              value={question}
              onChange={e => setQuestion(e.target.value)}
              maxLength={200}
              required
            />
          </label>

          <div className="poll-options-editor">
            <span>Các phương án (2–8 lựa chọn)</span>
            {options.map((opt, idx) => (
              <div key={idx} className="poll-option-input-row">
                <input
                  type="text"
                  placeholder={`Phương án ${idx + 1}`}
                  value={opt}
                  onChange={e => {
                    const next = [...options];
                    next[idx] = e.target.value;
                    setOptions(next);
                  }}
                  maxLength={100}
                  required={idx < 2}
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    className="icon-danger-btn"
                    onClick={() => handleRemoveOption(idx)}
                    aria-label="Xoá phương án"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
            {options.length < 8 && (
              <button type="button" className="btn-ghost btn-sm" onClick={handleAddOption}>
                <Plus size={14} />
                <span>Thêm phương án</span>
              </button>
            )}
          </div>

          <div className="poll-creator-settings">
            <label className="poll-checkbox">
              <input
                type="checkbox"
                checked={allowMultiple}
                onChange={e => setAllowMultiple(e.target.checked)}
              />
              <span>Cho phép chọn nhiều phương án</span>
            </label>

            <label className="poll-date-field">
              <span>Hạn kết thúc (tuỳ chọn)</span>
              <input
                type="date"
                value={closesDate}
                onChange={e => setClosesDate(e.target.value)}
              />
            </label>
          </div>

          <div className="study-editor-actions">
            <button type="submit" className="btn-primary btn-sm" disabled={creating}>
              <Check size={14} />
              <span>{creating ? "Đang tạo…" : "Đăng bình chọn"}</span>
            </button>
          </div>
        </form>
      )}

      {!polls ? (
        <div className="empty-card">
          <p>Đang tải danh sách bình chọn…</p>
        </div>
      ) : polls.length === 0 ? (
        <div className="empty-card">
          <p>Chưa có cuộc bình chọn nào. Hãy tạo câu hỏi đầu tiên để lấy ý kiến cả lớp!</p>
        </div>
      ) : (
        <div className="polls-grid">
          {polls.map(poll => {
            const totalSelections = poll.optionCounts.reduce((a, b) => a + b, 0);
            return (
              <article key={poll._id} className={`poll-card ${poll.isClosed ? "is-closed" : ""}`}>
                <header className="poll-card-head">
                  <div>
                    <div className="poll-meta-row">
                      <span className={`status-chip ${poll.isClosed ? "status-rejected" : "status-approved"}`}>
                        {poll.isClosed ? "Đã kết thúc" : "Đang mở"}
                      </span>
                      {poll.allowMultiple && (
                        <span className="poll-mode-chip">Chọn nhiều</span>
                      )}
                      {poll.closesAt && (
                        <span className="poll-deadline">
                          <Clock size={12} />
                          <span>
                            Hạn{" "}
                            {new Date(poll.closesAt).toLocaleDateString("vi-VN", {
                              day: "2-digit",
                              month: "2-digit",
                            })}
                          </span>
                        </span>
                      )}
                    </div>
                    <h3 className="poll-question">{poll.question}</h3>
                  </div>

                  {(isAdmin || poll.isMine) && (
                    <div className="poll-owner-actions">
                      {!poll.isClosed && (
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          title="Đóng bình chọn"
                          onClick={() => handleClose(poll._id)}
                        >
                          <Lock size={13} />
                          <span>Đóng</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-danger-btn"
                        title="Xoá bình chọn"
                        aria-label="Xoá bình chọn"
                        onClick={() => handleDelete(poll._id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </header>

                <div className="poll-options-list">
                  {poll.options.map((label, idx) => {
                    const count = poll.optionCounts[idx] ?? 0;
                    const pct =
                      totalSelections > 0 ? Math.round((count / totalSelections) * 100) : 0;
                    const selected = poll.myOptionIndexes.includes(idx);

                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`poll-option-btn ${selected ? "is-selected" : ""}`}
                        disabled={poll.isClosed || !canContribute}
                        onClick={() =>
                          handleVote(poll._id, idx, poll.allowMultiple, poll.myOptionIndexes)
                        }
                      >
                        <span
                          className="poll-option-fill"
                          style={{ width: `${pct}%` }}
                          aria-hidden="true"
                        />
                        <span className="poll-option-content">
                          <span className="poll-option-label">
                            {selected && <Check size={14} strokeWidth={2.4} />}
                            <span>{label}</span>
                          </span>
                          <span className="poll-option-stats">
                            <strong>{pct}%</strong>
                            <small>({count})</small>
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                <footer className="poll-card-foot">
                  <span>Tạo bởi {poll.authorName}</span>
                  <span>·</span>
                  <span>{poll.voterCount} thành viên đã bình chọn</span>
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
