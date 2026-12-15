"use client";

import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { BookOpenCheck, CalendarClock, ChevronRight, ClipboardList, Sparkles } from "lucide-react";
import { api } from "@/convex/_generated/api";

const DAY_LABELS: Record<number, string> = {
  1: "Thứ 2",
  2: "Thứ 3",
  3: "Thứ 4",
  4: "Thứ 5",
  5: "Thứ 6",
  6: "Thứ 7",
  7: "Chủ nhật",
};

/** Returns 1 (Mon) .. 7 (Sun) in Vietnam time (Asia/Ho_Chi_Minh). */
export function getVietnamDayOfWeek(now = new Date()): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    weekday: "short",
  });
  const short = formatter.format(now);
  const map: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };
  return map[short] ?? 1;
}

interface TodayBannerProps {
  onOpenStudy: () => void;
}

export function TodayBanner({ onOpenStudy }: TodayBannerProps) {
  const hub = useQuery(api.engagement.getStudyHub);
  const todayDow = useMemo(() => getVietnamDayOfWeek(), []);
  const [now] = useState(() => Date.now());

  if (!hub) return null;

  const isSunday = todayDow === 7;
  const targetDow = isSunday ? 1 : todayDow;
  const todayTimetable = hub.timetable.find(t => t.dayOfWeek === targetDow);
  const todayDuty = hub.dutyRoster.find(d => d.dayOfWeek === targetDow);
  const nextExam = hub.exams.find(e => e.examAt >= now - 86_400_000);
  const daysUntilExam = nextExam
    ? Math.max(0, Math.ceil((nextExam.examAt - now) / 86_400_000))
    : null;

  const subjectsPreview =
    todayTimetable && todayTimetable.morning.length > 0
      ? todayTimetable.morning.slice(0, 5).join(" · ")
      : "Chưa cập nhật môn học";

  return (
    <section className="today-banner" aria-label="Hôm nay ở 11/10">
      <div className="today-banner-head">
        <div className="today-banner-title">
          <Sparkles size={15} strokeWidth={1.85} />
          <span>
            {isSunday ? "Chuẩn bị cho Thứ 2" : `Hôm nay ở 11/10 · ${DAY_LABELS[todayDow]}`}
          </span>
        </div>
        <button type="button" className="today-banner-link" onClick={onOpenStudy}>
          <span>Xem lịch đầy đủ</span>
          <ChevronRight size={14} />
        </button>
      </div>

      <div className="today-banner-grid">
        <button type="button" className="today-card" onClick={onOpenStudy}>
          <span className="today-card-label">
            <BookOpenCheck size={14} strokeWidth={1.85} />
            <span>{isSunday ? "Môn sáng Thứ 2" : "Lịch học hôm nay"}</span>
          </span>
          <strong className="today-card-value">{subjectsPreview}</strong>
          {todayTimetable && todayTimetable.afternoon.length > 0 && (
            <small className="today-card-sub">
              Chiều: {todayTimetable.afternoon.join(" · ")}
            </small>
          )}
        </button>

        <button type="button" className="today-card" onClick={onOpenStudy}>
          <span className="today-card-label">
            <ClipboardList size={14} strokeWidth={1.85} />
            <span>{isSunday ? "Trực nhật Thứ 2" : "Trực nhật hôm nay"}</span>
          </span>
          <strong className="today-card-value">
            {todayDuty ? todayDuty.groupName : "Chưa phân công"}
          </strong>
          {todayDuty?.note && <small className="today-card-sub">{todayDuty.note}</small>}
        </button>

        <button type="button" className="today-card" onClick={onOpenStudy}>
          <span className="today-card-label">
            <CalendarClock size={14} strokeWidth={1.85} />
            <span>Kỳ thi gần nhất</span>
          </span>
          {nextExam ? (
            <>
              <strong className="today-card-value">
                {nextExam.title}
                {daysUntilExam !== null && (
                  <span className="today-exam-pill">
                    {daysUntilExam === 0 ? "Hôm nay" : `Còn ${daysUntilExam} ngày`}
                  </span>
                )}
              </strong>
              <small className="today-card-sub">
                {nextExam.subject ? `${nextExam.subject} · ` : ""}
                {new Date(nextExam.examAt).toLocaleDateString("vi-VN", {
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                })}
              </small>
            </>
          ) : (
            <>
              <strong className="today-card-value">Chưa có lịch thi</strong>
              <small className="today-card-sub">Quản trị viên có thể thêm trong mục Học tập</small>
            </>
          )}
        </button>
      </div>
    </section>
  );
}
