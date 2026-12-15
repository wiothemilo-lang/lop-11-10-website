"use client";

import Link from "next/link";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main
      className="empty-state"
      style={{ maxWidth: 640, margin: "12vh auto", paddingLeft: 20, paddingRight: 20 }}
    >
      <h1>Chưa mở được bảng tin</h1>
      <p>Kết nối đang gặp trục trặc. Bạn thử tải lại sau một chút nhé.</p>
      <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
        <button type="button" className="button button-primary" onClick={reset}>
          Thử lại
        </button>
        <Link className="button button-outline" href="/">
          Về trang chủ
        </Link>
      </div>
    </main>
  );
}
