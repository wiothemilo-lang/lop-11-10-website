"use client";

import { useEffect, useState } from "react";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { safeMediaUrl } from "@/lib/security";
import { CalendarDays, Check, Clock, MapPin, Users } from "lucide-react";

type Post = FunctionReturnType<typeof api.forum.listPosts>[number];

interface TimelineEventsProps {
  allPosts: Post[] | undefined;
  meSignedIn: boolean;
  onOpenPost: (id: Id<"posts">) => void;
  notify: (msg: string) => void;
}

const formatFullDate = (n: number) =>
  new Intl.DateTimeFormat("vi-VN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(n);

const formatMonthGroup = (n: number) =>
  new Intl.DateTimeFormat("vi-VN", {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(n);

const formatShortDate = (n: number) =>
  new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(n);

function CountdownParts({ targetMs }: { targetMs: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const diff = Math.max(0, targetMs - now);
  const days = Math.floor(diff / (24 * 60 * 60 * 1000));
  const hours = Math.floor((diff / (60 * 60 * 1000)) % 24);
  const minutes = Math.floor((diff / (60 * 1000)) % 60);
  const seconds = Math.floor((diff / 1000) % 60);

  return (
    <div className="countdown-grid" aria-label="Đếm ngược đến sự kiện">
      <div>
        <strong>{String(days).padStart(2, "0")}</strong>
        <span>Ngày</span>
      </div>
      <div>
        <strong>{String(hours).padStart(2, "0")}</strong>
        <span>Giờ</span>
      </div>
      <div>
        <strong>{String(minutes).padStart(2, "0")}</strong>
        <span>Phút</span>
      </div>
      <div>
        <strong>{String(seconds).padStart(2, "0")}</strong>
        <span>Giây</span>
      </div>
    </div>
  );
}

export function TimelineEvents({
  allPosts,
  meSignedIn,
  onOpenPost,
  notify,
}: TimelineEventsProps) {
  const toggleRsvp = useMutation(api.forum.toggleEventRsvp);
  const [busyId, setBusyId] = useState<Id<"posts"> | null>(null);
  const [now] = useState(() => Date.now());

  const posts = allPosts ?? [];
  const upcomingEvents = posts
    .filter(p => p.kind === "event" && (p.eventAt ?? 0) >= now)
    .sort((a, b) => (a.eventAt ?? 0) - (b.eventAt ?? 0));

  const nextEvent = upcomingEvents[0] ?? null;

  // Group all approved posts chronologically by Month + Year for the 2025–2028 timeline
  const groups: Array<{ label: string; items: Post[] }> = [];
  for (const post of posts) {
    const ts = post.kind === "event" && post.eventAt ? post.eventAt : post._creationTime;
    const label = formatMonthGroup(ts);
    const last = groups.at(-1);
    if (last && last.label === label) {
      last.items.push(post);
    } else {
      groups.push({ label, items: [post] });
    }
  }

  async function handleRsvp(postId: Id<"posts">) {
    if (!meSignedIn) {
      notify("Hãy đăng nhập để xác nhận tham gia sự kiện nhé.");
      return;
    }
    setBusyId(postId);
    try {
      const joined = await toggleRsvp({ postId });
      notify(joined ? "Đã xác nhận bạn sẽ tham gia sự kiện!" : "Đã hủy xác nhận tham gia.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Chưa cập nhật được RSVP.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="timeline-events-stack">
      {nextEvent ? (
        <section className="countdown-hero">
          <div className="countdown-hero-copy">
            <div className="countdown-pill">
              <Clock size={14} />
              <span>Sự kiện sắp tới gần nhất</span>
            </div>
            <h3>{nextEvent.title}</h3>
            <p className="countdown-meta">
              <span>
                <CalendarDays size={15} /> {formatFullDate(nextEvent.eventAt!)}
              </span>
              {nextEvent.eventLocation && (
                <span>
                  <MapPin size={15} /> {nextEvent.eventLocation}
                </span>
              )}
            </p>
            <div className="countdown-actions">
              <button
                type="button"
                className={`button ${nextEvent.myRsvp ? "button-outline is-joined" : "button-primary"}`}
                disabled={busyId === nextEvent._id}
                onClick={() => handleRsvp(nextEvent._id)}
              >
                <Check size={16} />
                <span>{nextEvent.myRsvp ? "Đã xác nhận tham gia" : "Sẽ tham gia"}</span>
              </button>
              <button
                type="button"
                className="button button-quiet"
                onClick={() => onOpenPost(nextEvent._id)}
              >
                Xem chi tiết
              </button>
            </div>
            {nextEvent.rsvpCount > 0 && (
              <p className="rsvp-summary">
                <Users size={14} />
                <span>
                  {nextEvent.rsvpCount} người sẽ tham gia
                  {nextEvent.rsvpNames.length > 0 ? `: ${nextEvent.rsvpNames.join(", ")}` : ""}
                </span>
              </p>
            )}
          </div>
          <CountdownParts targetMs={nextEvent.eventAt!} />
        </section>
      ) : (
        <div className="countdown-empty">
          <CalendarDays size={24} />
          <div>
            <strong>Chưa có sự kiện sắp tới nào</strong>
            <p>Khi thành viên lớp tạo một sự kiện mới, đồng hồ đếm ngược và nút xác nhận tham gia sẽ tự động hiện tại đây.</p>
          </div>
        </div>
      )}

      {upcomingEvents.length > 1 && (
        <section className="upcoming-list">
          <h3>Lịch hẹn khác sắp diễn ra</h3>
          <div className="upcoming-cards">
            {upcomingEvents.slice(1).map(ev => (
              <article key={ev._id} className="upcoming-card">
                <div>
                  <strong>{ev.title}</strong>
                  <small>
                    {formatFullDate(ev.eventAt!)}
                    {ev.eventLocation ? ` · ${ev.eventLocation}` : ""}
                  </small>
                </div>
                <div className="upcoming-card-actions">
                  <button
                    type="button"
                    className={`button ${ev.myRsvp ? "button-outline is-joined" : "button-primary"}`}
                    disabled={busyId === ev._id}
                    onClick={() => handleRsvp(ev._id)}
                  >
                    <Check size={14} />
                    <span>{ev.myRsvp ? `Đã tham gia (${ev.rsvpCount})` : `Tham gia (${ev.rsvpCount})`}</span>
                  </button>
                  <button type="button" className="text-button" onClick={() => onOpenPost(ev._id)}>
                    Chi tiết
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="timeline-section">
        <h3>Dòng thời gian 2025–2028</h3>
        {groups.length === 0 ? (
          <p className="muted">Dòng thời gian sẽ tự động lưu lại các cột mốc khi lớp bắt đầu đăng bài, album và sự kiện.</p>
        ) : (
          <div className="timeline-rail">
            {groups.map(group => (
              <div key={group.label} className="timeline-month-group">
                <div className="timeline-month-marker">
                  <span className="timeline-dot" />
                  <h4>{group.label}</h4>
                </div>
                <div className="timeline-items">
                  {group.items.map(item => {
                    const thumb = item.media[0]?.type === "image" ? safeMediaUrl(item.media[0].url) : null;
                    return (
                      <button
                        type="button"
                        key={item._id}
                        className="timeline-item-card"
                        onClick={() => onOpenPost(item._id)}
                      >
                        <div className="timeline-item-body">
                          <span className="timeline-item-date">
                            {formatShortDate(item.kind === "event" && item.eventAt ? item.eventAt : item._creationTime)}
                            {" · "}
                            {item.kind === "event" ? "Sự kiện" : item.kind === "album" ? "Album" : "Bài viết"}
                          </span>
                          <strong>{item.title}</strong>
                          <p>{item.body}</p>
                        </div>
                        {thumb && (
                          <div className="timeline-item-thumb">
                            {/* Remote images come from Convex storage, so next/image cannot size them. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={thumb} alt={item.title} loading="lazy" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
