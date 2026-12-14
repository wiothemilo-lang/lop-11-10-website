import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupGoogle } from "@convex-dev/auth/methods/google/server";
import { setupUsernamePassword } from "@convex-dev/auth/methods/username-password/server";
import { components, internal } from "./_generated/api";
import { env } from "./_generated/server";

const DEFAULT_DEV_ORIGIN = "http://localhost:3000";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const UNSAFE_URL_CHARS_RE = /[\u0000-\u001F\u007F\s\\]/;
const MAX_ORIGIN_LENGTH = 500;

function hasUnsafeAuthority(rawUrl: string): boolean {
  const schemeSep = rawUrl.indexOf("://");
  if (schemeSep === -1) return true;
  const afterScheme = rawUrl.slice(schemeSep + 3);
  const pathStart = afterScheme.search(/[/?#]/);
  const authority = pathStart === -1 ? afterScheme : afterScheme.slice(0, pathStart);
  if (!authority) return true;
  // Reject userinfo (`@`) and backslashes (`\`) in the authority segment to prevent
  // parser-differential open redirects and credential smuggling (including `https://@host`).
  return authority.includes("@") || authority.includes("\\");
}

/**
 * Validates and normalizes a single origin string into a bare `http(s)` origin.
 * Permits `https:` for any valid host and `http:` only for loopback development hosts.
 * Returns `null` on malformed URLs, unsafe schemes, embedded credentials, or control chars.
 */
export function normalizeAllowedOrigin(raw?: string | null): string | null {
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
  const isLoopbackHttp =
    parsed.protocol === "http:" && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());

  if (!isHttps && !isLoopbackHttp) return null;

  return parsed.origin;
}

/**
 * Safely resolves `SITE_URL` (single origin or comma-separated list) into validated bare
 * origins for OAuth `allowedRedirectOrigins`. Falls back to `http://localhost:3000` when
 * unset or malformed so deploy-time initialization cannot crash and open redirects are blocked.
 */
export function resolveAllowedRedirectOrigins(siteUrl?: string | null): string[] {
  const origins = new Set<string>();
  if (typeof siteUrl === "string") {
    for (const part of siteUrl.split(",")) {
      const normalized = normalizeAllowedOrigin(part);
      if (normalized) origins.add(normalized);
    }
  }
  if (origins.size === 0) {
    origins.add(DEFAULT_DEV_ORIGIN);
  }
  return Array.from(origins);
}

const auth = setupConvexAuth({
  component: components.auth,
  refreshInactivityTimeoutSeconds: 14 * 24 * 60 * 60,
  sessionMaxLifetimeSeconds: 30 * 24 * 60 * 60,
});

export const { signOut, refreshSession, isAuthenticated } = auth;

export const { startSignInWithGoogle, completeSignInWithGoogle } = setupGoogle(auth, {
  component: components.authGoogle,
  allowedRedirectOrigins: resolveAllowedRedirectOrigins(env.SITE_URL),
}).attachUserCallbacks({
  createUser: internal.users.createUser,
  onSignIn: internal.users.onSignIn,
});

export const {
  signUpWithUsernamePassword,
  signInWithUsernamePassword,
  changePassword,
} = setupUsernamePassword(auth, {
  component: components.authPassword,
  usernameComponent: components.authUsername,
}).attachUserCallbacks({
  createUser: internal.users.createUserPassword,
  onSignIn: internal.users.onSignInPassword,
});
