/**
 * Fails fast with a clear message when a required env variable is missing.
 * Next.js reads `.env.local`, but a plain Node script does not, so load it first.
 */
import nextEnv from "@next/env";

// `@next/env` is CommonJS, so read the loader from the default export.
nextEnv.loadEnvConfig(process.cwd());

const value = process.env.NEXT_PUBLIC_CONVEX_URL;
if (typeof value !== "string" || value.trim() === "") {
  console.error(
    [
      "",
      "LỖI: Thiếu biến môi trường NEXT_PUBLIC_CONVEX_URL.",
      "",
      "Cách sửa:",
      "  1. Copy file mẫu:  cp .env.example .env.local",
      "  2. Mở .env.local, điền NEXT_PUBLIC_CONVEX_URL bằng URL deployment Convex của bạn.",
      "     Ví dụ: https://your-project-123.convex.cloud",
      "  3. Chạy lại: npm run build",
      "",
      "Nếu bạn chạy `npx convex dev`, Convex sẽ tự ghi biến này vào .env.local.",
      "",
    ].join("\n"),
  );
  process.exit(1);
}

console.log("Env OK: NEXT_PUBLIC_CONVEX_URL đã được đặt.");
