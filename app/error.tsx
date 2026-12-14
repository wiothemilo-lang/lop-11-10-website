"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="empty-state" style={{maxWidth:600,margin:"12vh auto"}}><h1>Chưa mở được bảng tin</h1><p>Kết nối đang gặp trục trặc. Bạn thử tải lại sau một chút nhé.</p><button className="button button-primary" onClick={reset}>Thử lại</button></main>;
}
