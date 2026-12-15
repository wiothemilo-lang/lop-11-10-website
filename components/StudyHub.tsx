"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  BookOpenCheck,
  CalendarClock,
  Check,
  ClipboardList,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getVietnamDayOfWeek } from "@/components/TodayBanner";

const DAY_NAMES: Record<number, string> = {
  1: "Thứ 2",
  2: "Thứ 3",
  3: "Thứ 4",
  4: "Thứ 5",
  5: "Thứ 6",
  6: "Thứ 7",
};

interface StudyHubProps {
  isAdmin: boolean;
  onNotify: (msg: string) => void;
}

export function StudyHub({ isAdmin, onNotify }: StudyHubProps) {
  const hub = useQuery(api.engagement.getStudyHub);
  const saveTimetable = useMutation(api.engagement.saveTimetable);
  const saveDutyRoster = useMutation(api.engagement.saveDutyRoster);
  const addExam = useMutation(api.engagement.addExam);
  const deleteExam = useMutation(api.engagement.deleteExam);

  const todayDow = useMemo(() => getVietnamDayOfWeek(), []);
  const [now] = useState(() => Date.now());

  // Admin timetable editor state
  const [editingTimetable, setEditingTimetable] = useState(false);
  const [draftTimetable, setDraftTimetable] = useState<
    Array<{ dayOfWeek: number; morningText: string; afternoonText: string }>
  >([]);
  const [savingTimetable, setSavingTimetable] = useState(false);

  // Admin duty roster editor state
  const [editingDuty, setEditingDuty] = useState(false);
  const [draftDuty, setDraftDuty] = useState<
    Array<{ dayOfWeek: number; groupName: string; note: string }>
  >([]);
  const [savingDuty, setSavingDuty] = useState(false);

  // Admin add exam state
  const [examTitle, setExamTitle] = useState("");
  const [examSubject, setExamSubject] = useState("");
  const [examDate, setExamDate] = useState("");
  const [examNote, setExamNote] = useState("");
  const [savingExam, setSavingExam] = useState(false);

  if (!hub) {
    return (
      <div className="empty-card">
        <p>Đang tải Thời khóa biểu & Lịch trực nhật…</p>
      </div>
    );
  }

  const startEditTimetable = () => {
    setDraftTimetable(
      [1, 2, 3, 4, 5, 6].map(day => {
        const found = hub.timetable.find(t => t.dayOfWeek === day);
        return {
          dayOfWeek: day,
          morningText: found ? found.morning.join(", ") : "",
          afternoonText: found ? found.afternoon.join(", ") : "",
        };
      }),
    );
    setEditingTimetable(true);
  };

  const handleSaveTimetable = async (e: FormEvent) => {
    e.preventDefault();
    setSavingTimetable(true);
    try {
      await saveTimetable({
        timetable: draftTimetable.map(d => ({
          dayOfWeek: d.dayOfWeek,
          morning: d.morningText
            .split(",")
            .map(s => s.trim())
            .filter(Boolean),
          afternoon: d.afternoonText
            .split(",")
            .map(s => s.trim())
            .filter(Boolean),
        })),
      });
      setEditingTimetable(false);
      onNotify("Đã cập nhật thời khóa biểu lớp.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không lưu được thời khóa biểu.");
    } finally {
      setSavingTimetable(false);
    }
  };

  const startEditDuty = () => {
    setDraftDuty(
      [1, 2, 3, 4, 5, 6].map(day => {
        const found = hub.dutyRoster.find(d => d.dayOfWeek === day);
        return {
          dayOfWeek: day,
          groupName: found?.groupName ?? `Tổ ${((day - 1) % 4) + 1}`,
          note: found?.note ?? "",
        };
      }),
    );
    setEditingDuty(true);
  };

  const handleSaveDuty = async (e: FormEvent) => {
    e.preventDefault();
    setSavingDuty(true);
    try {
      await saveDutyRoster({
        dutyRoster: draftDuty.map(d => ({
          dayOfWeek: d.dayOfWeek,
          groupName: d.groupName.trim() || "Tổ 1",
          note: d.note.trim() || undefined,
        })),
      });
      setEditingDuty(false);
      onNotify("Đã cập nhật lịch trực nhật.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không lưu được lịch trực nhật.");
    } finally {
      setSavingDuty(false);
    }
  };

  const handleAddExam = async (e: FormEvent) => {
    e.preventDefault();
    if (!examTitle.trim() || !examDate) {
      onNotify("Vui lòng nhập tên kỳ thi và ngày thi.");
      return;
    }
    const ts = new Date(`${examDate}T07:30:00+07:00`).getTime();
    if (!Number.isFinite(ts)) {
      onNotify("Ngày thi không hợp lệ.");
      return;
    }
    setSavingExam(true);
    try {
      await addExam({
        title: examTitle.trim(),
        subject: examSubject.trim() || undefined,
        examAt: ts,
        note: examNote.trim() || undefined,
      });
      setExamTitle("");
      setExamSubject("");
      setExamDate("");
      setExamNote("");
      onNotify("Đã thêm lịch thi mới.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không thêm được lịch thi.");
    } finally {
      setSavingExam(false);
    }
  };

  const handleDeleteExam = async (examId: Id<"exams">) => {
    if (!window.confirm("Xoá kỳ thi này khỏi danh sách đếm ngược?")) return;
    try {
      await deleteExam({ examId });
      onNotify("Đã xoá kỳ thi.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không xoá được kỳ thi.");
    }
  };

  return (
    <div className="study-hub">
      {/* 1. Timetable Section */}
      <section className="study-section">
        <div className="study-section-head">
          <div>
            <h2 className="study-section-title">
              <BookOpenCheck size={18} strokeWidth={1.85} />
              <span>Thời khóa biểu tuần</span>
            </h2>
            <p className="study-section-sub">
              {hub.isCustomSchedule
                ? "Lịch học chính thức do Quản trị viên lớp cập nhật."
                : "Đang hiển thị lịch mẫu — Quản trị viên có thể bấm Chỉnh sửa để nhập lịch thật của lớp."}
            </p>
          </div>
          {isAdmin && !editingTimetable && (
            <button type="button" className="btn-ghost btn-sm" onClick={startEditTimetable}>
              <Pencil size={14} />
              <span>Chỉnh sửa</span>
            </button>
          )}
        </div>

        {editingTimetable ? (
          <form className="study-editor-form" onSubmit={handleSaveTimetable}>
            <p className="study-editor-hint">
              Nhập các môn học cách nhau bằng dấu phẩy (<code>,</code>).
            </p>
            <div className="study-editor-grid">
              {draftTimetable.map((item, idx) => (
                <div key={item.dayOfWeek} className="study-editor-day">
                  <strong>{DAY_NAMES[item.dayOfWeek]}</strong>
                  <label>
                    <span>Buổi sáng</span>
                    <input
                      type="text"
                      value={item.morningText}
                      placeholder="Toán, Ngữ văn, Tiếng Anh..."
                      onChange={e => {
                        const next = [...draftTimetable];
                        next[idx] = { ...next[idx], morningText: e.target.value };
                        setDraftTimetable(next);
                      }}
                    />
                  </label>
                  <label>
                    <span>Buổi chiều (tuỳ chọn)</span>
                    <input
                      type="text"
                      value={item.afternoonText}
                      placeholder="Thể dục, Tự học..."
                      onChange={e => {
                        const next = [...draftTimetable];
                        next[idx] = { ...next[idx], afternoonText: e.target.value };
                        setDraftTimetable(next);
                      }}
                    />
                  </label>
                </div>
              ))}
            </div>
            <div className="study-editor-actions">
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setEditingTimetable(false)}
              >
                <X size={14} />
                <span>Huỷ</span>
              </button>
              <button type="submit" className="btn-primary btn-sm" disabled={savingTimetable}>
                <Check size={14} />
                <span>{savingTimetable ? "Đang lưu…" : "Lưu thời khóa biểu"}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="timetable-grid">
            {hub.timetable.map(day => {
              const isToday = day.dayOfWeek === todayDow;
              return (
                <article
                  key={day.dayOfWeek}
                  className={`timetable-card ${isToday ? "is-today" : ""}`}
                >
                  <header className="timetable-card-head">
                    <strong>{DAY_NAMES[day.dayOfWeek] ?? `Thứ ${day.dayOfWeek + 1}`}</strong>
                    {isToday && <span className="today-badge">Hôm nay</span>}
                  </header>
                  <div className="timetable-session">
                    <span className="timetable-session-label">Sáng</span>
                    {day.morning.length > 0 ? (
                      <ol className="timetable-list">
                        {day.morning.map((subj, i) => (
                          <li key={`${day.dayOfWeek}-m-${i}`}>
                            <span className="period-num">{i + 1}</span>
                            <span>{subj}</span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="timetable-empty">Nghỉ sáng</p>
                    )}
                  </div>
                  {day.afternoon.length > 0 && (
                    <div className="timetable-session is-afternoon">
                      <span className="timetable-session-label">Chiều</span>
                      <ul className="timetable-chips">
                        {day.afternoon.map((subj, i) => (
                          <li key={`${day.dayOfWeek}-a-${i}`}>{subj}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Duty Roster Section */}
      <section className="study-section">
        <div className="study-section-head">
          <div>
            <h2 className="study-section-title">
              <ClipboardList size={18} strokeWidth={1.85} />
              <span>Lịch trực nhật theo tổ</span>
            </h2>
            <p className="study-section-sub">
              Phân công vệ sinh lớp học từ Thứ 2 đến Thứ 7.
            </p>
          </div>
          {isAdmin && !editingDuty && (
            <button type="button" className="btn-ghost btn-sm" onClick={startEditDuty}>
              <Pencil size={14} />
              <span>Chỉnh sửa</span>
            </button>
          )}
        </div>

        {editingDuty ? (
          <form className="study-editor-form" onSubmit={handleSaveDuty}>
            <div className="study-editor-grid">
              {draftDuty.map((item, idx) => (
                <div key={item.dayOfWeek} className="study-editor-day">
                  <strong>{DAY_NAMES[item.dayOfWeek]}</strong>
                  <label>
                    <span>Tổ trực</span>
                    <input
                      type="text"
                      value={item.groupName}
                      onChange={e => {
                        const next = [...draftDuty];
                        next[idx] = { ...next[idx], groupName: e.target.value };
                        setDraftDuty(next);
                      }}
                    />
                  </label>
                  <label>
                    <span>Ghi chú nhiệm vụ</span>
                    <input
                      type="text"
                      value={item.note}
                      placeholder="Quét lớp, lau bảng..."
                      onChange={e => {
                        const next = [...draftDuty];
                        next[idx] = { ...next[idx], note: e.target.value };
                        setDraftDuty(next);
                      }}
                    />
                  </label>
                </div>
              ))}
            </div>
            <div className="study-editor-actions">
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setEditingDuty(false)}
              >
                <X size={14} />
                <span>Huỷ</span>
              </button>
              <button type="submit" className="btn-primary btn-sm" disabled={savingDuty}>
                <Check size={14} />
                <span>{savingDuty ? "Đang lưu…" : "Lưu lịch trực nhật"}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="duty-grid">
            {hub.dutyRoster.map(item => {
              const isToday = item.dayOfWeek === todayDow;
              return (
                <div key={item.dayOfWeek} className={`duty-card ${isToday ? "is-today" : ""}`}>
                  <div className="duty-card-top">
                    <span className="duty-day">{DAY_NAMES[item.dayOfWeek]}</span>
                    {isToday && <span className="today-badge">Hôm nay</span>}
                  </div>
                  <strong className="duty-group">{item.groupName}</strong>
                  {item.note && <p className="duty-note">{item.note}</p>}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Exam Countdown Section */}
      <section className="study-section">
        <div className="study-section-head">
          <div>
            <h2 className="study-section-title">
              <CalendarClock size={18} strokeWidth={1.85} />
              <span>Đếm ngược kỳ thi</span>
            </h2>
            <p className="study-section-sub">
              Theo dõi các cột mốc kiểm tra giữa kỳ, cuối kỳ và thi thử của lớp.
            </p>
          </div>
        </div>

        {isAdmin && (
          <form className="exam-add-form" onSubmit={handleAddExam}>
            <input
              type="text"
              placeholder="Tên kỳ thi (vd: Kiểm tra cuối học kỳ I)"
              value={examTitle}
              onChange={e => setExamTitle(e.target.value)}
              maxLength={100}
              required
            />
            <input
              type="text"
              placeholder="Môn học (tuỳ chọn)"
              value={examSubject}
              onChange={e => setExamSubject(e.target.value)}
              maxLength={60}
            />
            <input
              type="date"
              value={examDate}
              onChange={e => setExamDate(e.target.value)}
              required
            />
            <input
              type="text"
              placeholder="Ghi chú ôn tập (tuỳ chọn)"
              value={examNote}
              onChange={e => setExamNote(e.target.value)}
              maxLength={220}
            />
            <button type="submit" className="btn-primary btn-sm" disabled={savingExam}>
              <Plus size={14} />
              <span>{savingExam ? "Đang thêm…" : "Thêm ngày thi"}</span>
            </button>
          </form>
        )}

        {hub.exams.length === 0 ? (
          <div className="empty-card">
            <p>Chưa có kỳ thi nào được thêm. {isAdmin ? "Bạn có thể thêm ở khung trên." : ""}</p>
          </div>
        ) : (
          <div className="exam-grid">
            {hub.exams.map(exam => {
              const diffDays = Math.ceil((exam.examAt - now) / 86_400_000);
              const isPast = diffDays < 0;
              return (
                <article key={exam._id} className={`exam-card ${isPast ? "is-past" : ""}`}>
                  <div className="exam-countdown-box">
                    <strong>{isPast ? "Đã thi" : diffDays === 0 ? "Hôm nay" : diffDays}</strong>
                    {!isPast && diffDays > 0 && <span>ngày nữa</span>}
                  </div>
                  <div className="exam-info">
                    <div className="exam-info-top">
                      <h3>{exam.title}</h3>
                      {isAdmin && (
                        <button
                          type="button"
                          className="icon-danger-btn"
                          title="Xoá kỳ thi"
                          aria-label="Xoá kỳ thi"
                          onClick={() => handleDeleteExam(exam._id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                    <p className="exam-meta">
                      {exam.subject ? <span>{exam.subject} · </span> : null}
                      <span>
                        {new Date(exam.examAt).toLocaleDateString("vi-VN", {
                          weekday: "short",
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                        })}
                      </span>
                    </p>
                    {exam.note && <p className="exam-note">{exam.note}</p>}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
