export interface SecurityHeader {
  key: string;
  value: string;
}

export interface SecurityHeaderOptions {
  /** Override production mode (defaults to `process.env.NODE_ENV !== "development"`). */
  isProd?: boolean;
}

export interface SafeMediaUrlOptions {
  /** Allow `http://127.0.0.1` and `http://localhost` for local development (defaults to `process.env.NODE_ENV !== "production"`). */
  allowLocalHttp?: boolean;
}

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
] as const;

export const ALLOWED_VIDEO_MIME_TYPES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
] as const;

export const ALLOWED_MEDIA_MIME_TYPES = [
  ...ALLOWED_IMAGE_MIME_TYPES,
  ...ALLOWED_VIDEO_MIME_TYPES,
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];
export type AllowedVideoMimeType = (typeof ALLOWED_VIDEO_MIME_TYPES)[number];
export type AllowedMediaKind = "image" | "video";

const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "youtu.be",
  "m.youtube.com",
]);

const ALLOWED_LOCAL_DEV_HOSTS = new Set(["127.0.0.1", "localhost"]);

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const SAFE_LOCAL_LANDING_PATH_RE = /^\/landing\/[a-zA-Z0-9._/-]+$/;
const MAX_URL_LENGTH = 2048;
const MAX_YOUTUBE_URL_LENGTH = 500;

function hasUnsafeAuthority(rawUrl: string): boolean {
  const schemeSep = rawUrl.indexOf("://");
  if (schemeSep === -1) return true;
  const afterScheme = rawUrl.slice(schemeSep + 3);
  const pathStart = afterScheme.search(/[/?#]/);
  const authority = pathStart === -1 ? afterScheme : afterScheme.slice(0, pathStart);
  if (!authority) return true;
  // Reject userinfo (`@`) and backslashes (`\`) in the authority segment to prevent
  // parser-differential host spoofing and credential injection (including empty `https://@host`).
  return authority.includes("@") || authority.includes("\\");
}

/**
 * Normalizes and returns an `https://` URL string only if it is a valid HTTPS URL
 * with no embedded credentials or control characters. Returns `null` otherwise.
 */
export function safeExternalUrl(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH || CONTROL_CHARS_RE.test(trimmed)) {
    return null;
  }
  if (!/^https:\/\//i.test(trimmed) || hasUnsafeAuthority(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password || !parsed.hostname) return null;

  return parsed.toString();
}

/**
 * Validates and normalizes an HTTPS YouTube URL (`youtube.com`, `www.youtube.com`,
 * `youtu.be`, `m.youtube.com`) with no credentials and no custom port.
 */
export function safeYouTubeUrl(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_YOUTUBE_URL_LENGTH || CONTROL_CHARS_RE.test(trimmed)) {
    return null;
  }

  const normalized = safeExternalUrl(trimmed);
  if (!normalized) return null;

  const parsed = new URL(normalized);
  if (parsed.port !== "") return null;
  if (!ALLOWED_YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())) return null;

  return parsed.toString();
}

/**
 * Validates a media `src` URL for `<img>` / `<video>` elements:
 * - Allows safe relative `/landing/...` static assets (blocking path traversal and `.svg`)
 * - Allows valid `https://` URLs with no credentials
 * - Allows `http://127.0.0.1` / `http://localhost` only in non-production environments
 * - Blocks `javascript:`, `data:`, `vbscript:`, `blob:`, `file:`, and arbitrary `http:` URLs
 */
export function safeMediaUrl(
  raw?: string | null,
  options?: SafeMediaUrlOptions
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH || CONTROL_CHARS_RE.test(trimmed)) {
    return null;
  }

  if (trimmed.startsWith("/landing/")) {
    if (
      !SAFE_LOCAL_LANDING_PATH_RE.test(trimmed) ||
      trimmed.includes("..") ||
      trimmed.includes("//") ||
      /\.svg$/i.test(trimmed)
    ) {
      return null;
    }
    return trimmed;
  }

  if (/^https:\/\//i.test(trimmed)) {
    return safeExternalUrl(trimmed);
  }

  const allowLocalHttp = options?.allowLocalHttp ?? process.env.NODE_ENV !== "production";
  if (allowLocalHttp && /^http:\/\//i.test(trimmed) && !hasUnsafeAuthority(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return null;
    }
    if (
      parsed.protocol === "http:" &&
      !parsed.username &&
      !parsed.password &&
      ALLOWED_LOCAL_DEV_HOSTS.has(parsed.hostname.toLowerCase())
    ) {
      return parsed.toString();
    }
  }

  return null;
}

/**
 * Classifies an upload file's MIME type against the exact backend allowlist.
 * Explicitly rejects `image/svg+xml` and all non-allowlisted MIME types.
 */
export function classifyAllowedUploadMime(mimeType?: string | null): AllowedMediaKind | null {
  if (typeof mimeType !== "string") return null;
  const normalized = mimeType.trim().toLowerCase();
  if (!normalized || normalized === "image/svg+xml") return null;
  if ((ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(normalized)) {
    return "image";
  }
  if ((ALLOWED_VIDEO_MIME_TYPES as readonly string[]).includes(normalized)) {
    return "video";
  }
  return null;
}

/**
 * Returns true only for explicitly allowlisted raster image MIME types (never `image/svg+xml`).
 */
export function isAllowedImageMime(mimeType?: string | null): boolean {
  return classifyAllowedUploadMime(mimeType) === "image";
}

/**
 * Builds the Content-Security-Policy header value tailored for Next.js + Convex + Google OAuth.
 */
export function buildContentSecurityPolicy(isProd = process.env.NODE_ENV !== "development"): string {
  const scriptSrc = isProd
    ? "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com";

  const devLocalHttp = isProd ? "" : " http://127.0.0.1:* http://localhost:*";
  const devLocalWs = isProd ? "" : " ws://127.0.0.1:* ws://localhost:*";

  const directives = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://*.convex.cloud https://*.convex.site https://lh3.googleusercontent.com${devLocalHttp}`,
    `media-src 'self' blob: https://*.convex.cloud https://*.convex.site${devLocalHttp}`,
    "font-src 'self' data:",
    `connect-src 'self' https://*.convex.cloud wss://*.convex.cloud https://*.convex.site wss://*.convex.site https://accounts.google.com https://challenges.cloudflare.com${devLocalHttp}${devLocalWs}`,
    "frame-src https://challenges.cloudflare.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];

  if (isProd) {
    directives.push("upgrade-insecure-requests");
  }

  return directives.join("; ");
}

/**
 * Returns the HTTP security headers attached in `next.config.ts`.
 * Defaults to strict production headers unless `NODE_ENV === "development"` or `isProd: false`.
 */
export function getSecurityHeaders(options?: SecurityHeaderOptions): SecurityHeader[] {
  const isProd = options?.isProd ?? process.env.NODE_ENV !== "development";

  const headers: SecurityHeader[] = [
    {
      key: "Content-Security-Policy",
      value: buildContentSecurityPolicy(isProd),
    },
    {
      key: "X-Content-Type-Options",
      value: "nosniff",
    },
    {
      key: "X-Frame-Options",
      value: "DENY",
    },
    {
      key: "Referrer-Policy",
      value: "strict-origin-when-cross-origin",
    },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=()",
    },
  ];

  if (isProd) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
    });
  }

  return headers;
}


const LOGIN_USERNAME_RE = /^[a-zA-Z0-9._-]{3,40}$/;
const DANGEROUS_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Strictly validates a login/signup username against a safe ASCII allowlist.
 * Blocks SQL/NoSQL injection metacharacters (`'`, `"`, `;`, `--`, `$`, `{`, `}`),
 * HTML/XSS chars (`<`, `>`), whitespace, and control characters.
 */
export function validateLoginUsername(
  raw: unknown,
): { ok: true; username: string } | { ok: false; error: string } {
  if (typeof raw !== "string") {
    return { ok: false, error: "Tên đăng nhập không hợp lệ." };
  }
  if (raw !== raw.trim()) {
    return { ok: false, error: "Tên đăng nhập không được có khoảng trắng ở đầu hoặc cuối." };
  }
  if (raw.length < 3) {
    return { ok: false, error: "Tên đăng nhập cần tối thiểu 3 ký tự." };
  }
  if (raw.length > 40) {
    return { ok: false, error: "Tên đăng nhập tối đa 40 ký tự." };
  }
  if (!LOGIN_USERNAME_RE.test(raw)) {
    return {
      ok: false,
      error: "Tên đăng nhập chỉ được dùng chữ cái không dấu (a–z), số (0–9), dấu chấm (.), gạch dưới (_) hoặc gạch ngang (-).",
    };
  }
  if (raw.includes("..")) {
    return { ok: false, error: "Tên đăng nhập không được chứa hai dấu chấm liên tiếp." };
  }
  return { ok: true, username: raw };
}

/**
 * Recursively checks a parsed JSON payload for prototype-pollution keys
 * or MongoDB-style operator keys (keys starting with `$`).
 */
export function hasDangerousJsonKeys(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) {
    return value.some(item => hasDangerousJsonKeys(item, depth + 1));
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (DANGEROUS_OBJECT_KEYS.has(key) || key.startsWith("$")) {
      return true;
    }
    if (hasDangerousJsonKeys(nested, depth + 1)) {
      return true;
    }
  }
  return false;
}
