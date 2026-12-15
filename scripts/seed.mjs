#!/usr/bin/env node
// Tạo dữ liệu mẫu cho deployment Convex.
//
// Cách dùng:
//   NEXT_PUBLIC_CONVEX_URL=https://... npm run seed
//   SEED_SECRET=... npm run seed
//
// Deployment trống thì không cần SEED_SECRET.
// Deployment đã có dữ liệu thì cần SEED_SECRET, trùng với biến môi trường
// SEED_SECRET trong Convex dashboard. Lệnh này xoá sạch dữ liệu cũ rồi tạo mới.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    const key = match[1];
    if (process.env[key] !== undefined) continue;
    let value = match[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadEnvFile(resolve(process.cwd(), ".env.local"));

const convexUrl = (process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL || "")
  .trim()
  .replace(/\/+$/, "");
if (!convexUrl) {
  console.error("Thiếu NEXT_PUBLIC_CONVEX_URL. Hãy đặt URL deployment trong .env.local hoặc biến môi trường.");
  process.exit(1);
}

const secret = process.env.SEED_SECRET;
const args = secret ? { secret } : {};

const response = await fetch(`${convexUrl}/api/mutation`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ path: "seed:sampleDataPublic", args, format: "json" }),
});
const text = await response.text();
let payload = null;
try {
  payload = JSON.parse(text);
} catch {
  payload = null;
}

if (!response.ok || !payload || payload.status !== "success") {
  const message = payload?.errorMessage || payload?.error || text || `HTTP ${response.status}`;
  console.error(`Không tạo được dữ liệu mẫu: ${message}`);
  process.exit(1);
}

console.log(`Đã tạo dữ liệu mẫu. Mã album: ${payload.value}`);
