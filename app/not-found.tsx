import Link from "next/link";

export const metadata = {
  title: "Không tìm thấy trang • Lớp 11/10",
};

export default function NotFound() {
  return (
    <main
      className="empty-state"
      style={{ maxWidth: 640, margin: "12vh auto", paddingLeft: 20, paddingRight: 20 }}
    >
      <h1>Không tìm thấy trang</h1>
      <p>Đường dẫn này không còn hoặc bị nhập sai. Bạn quay lại trang chủ của lớp nhé.</p>
      <Link className="button button-primary" href="/">
        Về trang chủ
      </Link>
    </main>
  );
}
