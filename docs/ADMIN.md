# Hướng dẫn quản trị web lớp 11/10

Tài liệu ngắn cho người quản trị web. Các lệnh chạy trong thư mục gốc của dự án.

## 1. Biến môi trường

### Next.js (đặt trong `.env.local` khi chạy máy, hoặc trong phần cài đặt của nơi đăng web)

- `NEXT_PUBLIC_CONVEX_URL`: địa chỉ deployment Convex, ví dụ `https://canny-oyster-307.convex.cloud`.
- `SITE_URL`: địa chỉ website, dùng để đăng nhập Google quay về đúng trang.
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY`: khóa công khai của Cloudflare Turnstile cho biểu mẫu tạo tài khoản.
- `CONVEX_DEPLOY_KEY`: khoá deploy Convex. Chỉ đặt trong phần bí mật của nơi chạy lệnh, không ghi vào file trong repo.

### Convex (đặt trong Convex dashboard → deployment → Settings → Environment Variables)

- `AUTH_GOOGLE_CLIENT_ID`, `AUTH_GOOGLE_CLIENT_SECRET`: để đăng nhập bằng Google.
- `SITE_URL`: giống giá trị của Next.js.
- `ADMIN_EMAIL` (không bắt buộc): email Google được làm quản trị viên khi đăng nhập lần đầu.
- `TURNSTILE_SECRET_KEY` (không bắt buộc): khóa riêng của cùng widget. Đặt khóa ở Convex để bắt buộc xác minh khi đăng ký bằng mật khẩu.

## 2. Đưa code lên

1. Tạo nhánh mới và sửa code.
2. Chạy kiểm tra: `npm run typecheck && npm run lint && npm test && npm run build`.
3. Mở pull request. Kiểm tra **Typecheck, lint, test** phải xanh.
4. Gộp pull request vào `main`.
5. Đưa phần máy chủ Convex lên: `npx convex deploy --yes`.

Không chạy `npx convex login` hay `npx convex dev` trên máy chủ dùng chung.

## 3. Tạo dữ liệu mẫu

Chỉ chạy `npm run seed` trên deployment thử nghiệm. Lệnh yêu cầu phiên Convex CLI có quyền và sẽ thay thế dữ liệu diễn đàn cùng ảnh trên deployment đích. Kiểm tra deployment mà CLI đang trỏ tới trước khi chạy.

## 4. Xem log và tìm lỗi

- Lỗi máy chủ Convex: vào Convex dashboard → deployment → **Logs**. Lọc theo hàm, ví dụ `forum:createPost`.
- Lỗi trang web: xem log của nơi đăng web. Trên máy, chạy `npm run build && npm start` rồi xem cửa sổ lệnh.
- Lỗi trên trình duyệt: mở công cụ nhà phát triển (F12) → tab **Console**.
- Khi web báo "Chưa mở được bảng tin": thường do `NEXT_PUBLIC_CONVEX_URL` sai hoặc Convex tạm ngắt kết nối. Kiểm tra địa chỉ rồi tải lại trang.

## 5. Dữ liệu và kho ảnh

- Hạn mức kho ảnh/video nằm trong `convex/forum.ts`: ảnh tối đa 10 MB mỗi tệp, video tối đa 50 MB mỗi tệp, tổng kho tối đa 800 MB.
- Khi xoá bài viết, ảnh đi kèm cũng bị xoá khỏi kho. Ảnh đang dùng làm ảnh đại diện lớp thì được giữ lại.
- Tệp tải lên mà không gắn vào bài nào sẽ bị tự xoá sau 24 giờ. Việc dọn chạy mỗi ngày một lần.
- Xoá bài và thu hồi quyền thành viên có hỏi lại trước khi làm. Hãy đọc kỹ câu hỏi trước khi bấm đồng ý.

## 6. Quyền quản trị viên

- Đặt `ADMIN_EMAIL` trong Convex dashboard. Quyền admin tự động chỉ cấp khi Google xác minh email đã cấu hình.
- Bài mới và bản sửa được đưa vào hàng chờ. Trong Quản trị, bạn có thể lọc theo trạng thái, duyệt, trả bài kèm lý do, ẩn bài đã công khai và xem lịch sử quyết định.
- Quản trị viên duyệt bài, xem yêu cầu vào lớp, ẩn bài, xoá bình luận, thu hồi quyền thành viên và sửa thông tin lớp.
