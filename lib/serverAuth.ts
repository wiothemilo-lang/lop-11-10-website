import { setupConvexAuthServer } from "@convex-dev/auth/ssr";
import type { AuthCookieOptions, RequestHandler } from "@convex-dev/auth/ssr";
import { api } from "../convex/_generated/api";
import { hasDangerousJsonKeys, validateLoginUsername } from "./security";
import { checkRateLimit, getClientIp, type RateLimitConfig } from "./rateLimit";

const MAX_AUTH_BODY_BYTES = 16 * 1024;

export interface AuthSecurityOptions extends AuthOriginCheckOptions {
  rateLimitNamespace?: string;
  rateLimit?: RateLimitConfig;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const UNSAFE_URL_CHARS_RE = /[\u0000-\u001F\u007F\s\\]/;
const VALID_HOST_HEADER_RE = /^(?:\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(?::\d{1,5})?$/;
const MAX_ORIGIN_LENGTH = 500;

export interface AuthOriginCheckOptions {
  /** Extra trusted origins (defaults to normalized `process.env.SITE_URL`). */
  allowedOrigins?: string[];
  /** Override production mode (defaults to `process.env.NODE_ENV === "production"`). */
  isProduction?: boolean;
}

function hasUnsafeAuthority(rawUrl: string): boolean {
  const schemeSep = rawUrl.indexOf("://");
  if (schemeSep === -1) return true;
  const afterScheme = rawUrl.slice(schemeSep + 3);
  const pathStart = afterScheme.search(/[/?#]/);
  const authority = pathStart === -1 ? afterScheme : afterScheme.slice(0, pathStart);
  if (!authority) return true;
  return authority.includes("@") || authority.includes("\\");
}

function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

function isLoopbackHostWithOptionalPort(host: string): boolean {
  const lower = host.toLowerCase();
  if (lower.startsWith("[::1]")) {
    return lower === "[::1]" || /^\[::1\]:\d{1,5}$/.test(lower);
  }
  const colonIdx = lower.lastIndexOf(":");
  const hostname = colonIdx === -1 ? lower : lower.slice(0, colonIdx);
  return isLoopbackHostname(hostname);
}

/**
 * Normalizes a configured origin string (`SITE_URL` entry) into a bare lowercase origin.
 * Allows `https:` for any host and `http:` only for loopback hosts.
 */
export function normalizeServerOrigin(raw?: string | null): string | null {
  if (typeof raw !== "string" || CONTROL_CHARS_RE.test(raw)) return null;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_ORIGIN_LENGTH ||
    UNSAFE_URL_CHARS_RE.test(trimmed) ||
    hasUnsafeAuthority(trimmed)
  ) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.username !== "" || parsed.password !== "") return null;
  if (!parsed.origin || parsed.origin === "null" || !parsed.hostname) return null;

  const isHttps = parsed.protocol === "https:";
  const isLoopbackHttp = parsed.protocol === "http:" && isLoopbackHostname(parsed.hostname);
  if (!isHttps && !isLoopbackHttp) return null;

  return parsed.origin.toLowerCase();
}

/**
 * Parses `SITE_URL` (single origin or comma-separated list) into validated bare origins.
 */
export function resolveServerAllowedOrigins(
  siteUrl: string | undefined = process.env.SITE_URL,
): string[] {
  const origins = new Set<string>();
  if (typeof siteUrl === "string") {
    for (const part of siteUrl.split(",")) {
      const normalized = normalizeServerOrigin(part);
      if (normalized) origins.add(normalized);
    }
  }
  return Array.from(origins);
}

/**
 * Returns auth cookie options. `@convex-dev/auth` enforces `httpOnly: true` and
 * `sameSite: "lax"` as invariants; `secure` is explicitly enabled in production.
 */
export function getAuthCookieOptions(
  isProduction: boolean = process.env.NODE_ENV === "production",
): AuthCookieOptions {
  return {
    path: "/",
    secure: isProduction,
  };
}

function parseStrictOriginHeader(rawOrigin: string): URL | null {
  if (CONTROL_CHARS_RE.test(rawOrigin)) return null;
  const trimmed = rawOrigin.trim();
  if (
    !trimmed ||
    trimmed === "null" ||
    trimmed.length > MAX_ORIGIN_LENGTH ||
    UNSAFE_URL_CHARS_RE.test(trimmed) ||
    hasUnsafeAuthority(trimmed)
  ) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username !== "" || parsed.password !== "") return null;
  if (!parsed.origin || parsed.origin === "null" || !parsed.hostname) return null;
  if (parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") return null;
  if (trimmed.toLowerCase() !== parsed.origin.toLowerCase()) return null;

  return parsed;
}

/**
 * Enforces strict CSRF / Origin verification for state-changing POST auth endpoints:
 * 1. If `Sec-Fetch-Site` is present, it MUST equal `"same-origin"` (blocks `cross-site`,
 *    `same-site` subdomain attacks, and `none`).
 * 2. `Origin` MUST be present and a valid bare `http(s)` origin (rejects missing or `null`).
 * 3. In production (non-loopback) or behind HTTPS, `Origin` MUST use `https:` (blocks
 *    HTTP-to-HTTPS scheme downgrade).
 * 4. `Origin` MUST match the request's own origin (`Host` / `request.url`) or an explicitly
 *    configured `SITE_URL` origin.
 */
export function isSameOriginAuthRequest(
  request: Request,
  options?: AuthOriginCheckOptions,
): boolean {
  const isProd = options?.isProduction ?? process.env.NODE_ENV === "production";

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite.trim().toLowerCase() !== "same-origin") {
    return false;
  }

  const rawOrigin = request.headers.get("origin");
  if (!rawOrigin) return false;

  const originUrl = parseStrictOriginHeader(rawOrigin);
  if (!originUrl) return false;

  const originLower = originUrl.origin.toLowerCase();
  const originIsLoopback = isLoopbackHostname(originUrl.hostname);

  if (isProd && !originIsLoopback && originUrl.protocol !== "https:") {
    return false;
  }

  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return false;
  }

  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();

  if (
    (forwardedProto === "https" || requestUrl.protocol === "https:") &&
    originUrl.protocol !== "https:"
  ) {
    return false;
  }

  const rawHost = request.headers.get("host");
  if (rawHost !== null) {
    const trimmedHost = rawHost.trim().toLowerCase();
    if (!VALID_HOST_HEADER_RE.test(trimmedHost)) {
      return false;
    }
    const hostIsLoopback = isLoopbackHostWithOptionalPort(trimmedHost);
    const expectedProto =
      forwardedProto === "https" ||
      requestUrl.protocol === "https:" ||
      (isProd && !hostIsLoopback)
        ? "https:"
        : "http:";
    if (originUrl.protocol === expectedProto && originUrl.host.toLowerCase() === trimmedHost) {
      return true;
    }
  } else if (originLower === requestUrl.origin.toLowerCase()) {
    return true;
  }

  const configuredOrigins = (options?.allowedOrigins ?? resolveServerAllowedOrigins())
    .map((entry) => normalizeServerOrigin(entry))
    .filter((entry): entry is string => entry !== null);

  return configuredOrigins.includes(originLower);
}

function applyNoStoreHeaders(response: Response): Response {
  try {
    response.headers.set("cache-control", "no-store, private");
    response.headers.set("pragma", "no-cache");
    response.headers.set("x-content-type-options", "nosniff");
    return response;
  } catch {
    const headers = new Headers(response.headers);
    headers.set("cache-control", "no-store, private");
    headers.set("pragma", "no-cache");
    headers.set("x-content-type-options", "nosniff");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}

/**
 * Wraps a state-changing auth POST handler with CSRF (`Origin` + `Sec-Fetch-Site`),
 * `Content-Type` (rejecting non-JSON form submissions), and `Cache-Control: no-store` headers.
 */
export function withAuthSecurity(
  handler: RequestHandler,
  options?: AuthSecurityOptions,
): RequestHandler {
  return async (request: Request): Promise<Response> => {
    if (!isSameOriginAuthRequest(request, options)) {
      return applyNoStoreHeaders(Response.json({ tokens: null }, { status: 403 }));
    }

    if (options?.rateLimit) {
      const ip = getClientIp(request);
      const rl = checkRateLimit(
        options.rateLimitNamespace ?? "auth",
        ip,
        options.rateLimit,
      );
      if (!rl.allowed) {
        const res = Response.json(
          { tokens: null, error: "Quá nhiều yêu cầu. Vui lòng thử lại sau." },
          {
            status: 429,
            headers: {
              "Retry-After": String(rl.retryAfterSeconds),
              "X-RateLimit-Limit": String(rl.limit),
              "X-RateLimit-Remaining": "0",
            },
          },
        );
        return applyNoStoreHeaders(res);
      }
    }

    const contentType = request.headers.get("content-type");
    if (contentType !== null) {
      const mediaType = contentType.split(";")[0]?.trim().toLowerCase();
      if (mediaType !== "application/json") {
        return applyNoStoreHeaders(Response.json({ tokens: null }, { status: 415 }));
      }
      const rawBody = await request.clone().text();
      if (rawBody.length > MAX_AUTH_BODY_BYTES) {
        return applyNoStoreHeaders(Response.json({ tokens: null }, { status: 413 }));
      }
      if (rawBody.trim().length > 0) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawBody);
        } catch {
          return applyNoStoreHeaders(Response.json({ tokens: null }, { status: 400 }));
        }
        if (hasDangerousJsonKeys(parsed)) {
          return applyNoStoreHeaders(Response.json({ tokens: null }, { status: 400 }));
        }
        const rawArgs =
          parsed && typeof parsed === "object" && "args" in parsed
            ? (parsed as { args?: unknown }).args
            : null;
        const maybeArgs = Array.isArray(rawArgs) && rawArgs.length === 1 ? rawArgs[0] : rawArgs;
        if (maybeArgs && typeof maybeArgs === "object" && "username" in maybeArgs) {
          const check = validateLoginUsername((maybeArgs as { username?: unknown }).username);
          if (!check.ok) {
            return applyNoStoreHeaders(
              Response.json({ tokens: null, error: check.error }, { status: 400 }),
            );
          }
        }
      }
    }

    const response = await handler(request);
    return applyNoStoreHeaders(response);
  };
}

type ConvexAuthServer = ReturnType<typeof setupConvexAuthServer>;

let cachedServer: {
  convexUrl: string;
  siteUrl: string | undefined;
  isProduction: boolean;
  server: ConvexAuthServer;
} | null = null;

function getConvexAuthServer(): ConvexAuthServer {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!convexUrl) {
    throw new Error("NEXT_PUBLIC_CONVEX_URL is not configured.");
  }
  const siteUrl = process.env.SITE_URL;
  const isProduction = process.env.NODE_ENV === "production";
  if (
    cachedServer &&
    cachedServer.convexUrl === convexUrl &&
    cachedServer.siteUrl === siteUrl &&
    cachedServer.isProduction === isProduction
  ) {
    return cachedServer.server;
  }
  const server = setupConvexAuthServer({
    convexUrl,
    refreshSession: api.auth.refreshSession,
    signOut: api.auth.signOut,
    signIn: [
      api.auth.completeSignInWithGoogle,
      api.auth.signInWithUsernamePassword,
      api.auth.signUpWithUsernamePassword,
    ],
    cookieOptions: getAuthCookieOptions(isProduction),
    allowedOrigins: resolveServerAllowedOrigins(siteUrl),
  });
  cachedServer = { convexUrl, siteUrl, isProduction, server };
  return server;
}

export const auth = {
  convexProxyHandler: withAuthSecurity(
    (request) => getConvexAuthServer().convexProxyHandler(request),
    { rateLimitNamespace: "auth-signin", rateLimit: { limit: 15, windowMs: 60_000 } },
  ),
  signOutHandler: withAuthSecurity(
    (request) => getConvexAuthServer().signOutHandler(request),
    { rateLimitNamespace: "auth-signout", rateLimit: { limit: 30, windowMs: 60_000 } },
  ),
  refreshHandler: withAuthSecurity(
    (request) => getConvexAuthServer().refreshHandler(request),
    { rateLimitNamespace: "auth-refresh", rateLimit: { limit: 30, windowMs: 60_000 } },
  ),
};
