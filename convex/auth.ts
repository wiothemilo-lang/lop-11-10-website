import { RateLimiter, MINUTE } from "@convex-dev/rate-limiter";
import { ConvexError, v } from "convex/values";
import { validateLoginUsername } from "../lib/security";
import { verifyTurnstileToken } from "../lib/turnstile";
import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupGoogle } from "@convex-dev/auth/methods/google/server";
import { setupUsernamePassword, type SignUpResult } from "@convex-dev/auth/methods/username-password/server";
import { components, internal } from "./_generated/api";
import { action, env, mutation, internalMutation, type MutationCtx } from "./_generated/server";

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

const passwordAuth = setupUsernamePassword(auth, {
  component: components.authPassword,
  usernameComponent: components.authUsername,
}).attachUserCallbacks({
  createUser: internal.users.createUserPassword,
  onSignIn: internal.users.onSignInPassword,
});

export const { signInWithUsernamePassword, changePassword } = passwordAuth;

const signupLimiter = new RateLimiter(components.rateLimiter, {
  verification: { kind: "token bucket", rate: 60, period: MINUTE },
  unverifiedSignup: { kind: "token bucket", rate: 12, period: MINUTE },
});

export const limitSignupVerification = internalMutation({
  args: {},
  returns: v.null(),
  handler: async ctx => {
    await signupLimiter.limit(ctx, "verification", { throws: true });
    return null;
  },
});

export const saveSignupCheck = internalMutation({
  args: { token: v.string(), username: v.string(), challengeDigest: v.string() },
  returns: v.null(),
  handler: async (ctx, { token, username, challengeDigest }) => {
    const previous = await ctx.db.query("signupChecks")
      .withIndex("by_challengeDigest", q => q.eq("challengeDigest", challengeDigest)).unique();
    if (previous) throw new ConvexError("Xác minh này đã được sử dụng.");
    await ctx.db.insert("signupChecks", { token, username, challengeDigest, expiresAt: Date.now() + 120_000, purgeAt: Date.now() + 360_000 });
    return null;
  },
});

export const verifySignupChallenge = action({
  args: { username: v.string(), challenge: v.string() },
  returns: v.string(),
  handler: async (ctx, { username, challenge }) => {
    const result = validateLoginUsername(username);
    if (!result.ok) throw new ConvexError(result.error);
    const secret = env.TURNSTILE_SECRET_KEY?.trim();
    if (!secret) throw new ConvexError("Xác minh đăng ký chưa được cấu hình.");
    await ctx.runMutation(internal.auth.limitSignupVerification, {});
    const verification = await verifyTurnstileToken(challenge, undefined, secret);
    if (!verification.success) {
      throw new ConvexError("Không thể xác minh. Hãy thử lại.");
    }
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(challenge.trim()));
    const challengeDigest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    const token = crypto.randomUUID();
    await ctx.runMutation(internal.auth.saveSignupCheck, { token, username: result.username, challengeDigest });
    return token;
  },
});

const signupError = v.union(
  v.object({ error: v.literal("USERNAME_TOO_SHORT"), minimumLength: v.number() }),
  v.object({ error: v.literal("USERNAME_TOO_LONG"), maximumLength: v.number() }),
  v.object({ error: v.literal("USERNAME_HAS_SURROUNDING_WHITESPACE") }),
  v.object({ error: v.literal("USERNAME_HAS_INVALID_CHARACTERS") }),
  v.object({ error: v.literal("USERNAME_TAKEN") }),
  v.object({ error: v.literal("PASSWORD_TOO_SHORT"), minimumLength: v.number() }),
  v.object({ error: v.literal("PASSWORD_TOO_LONG"), maximumLength: v.number() }),
  v.object({ error: v.literal("PASSWORD_HAS_SURROUNDING_WHITESPACE") }),
  v.object({ error: v.literal("PASSWORD_TOO_COMMON") }),
);

export const signUpWithUsernamePassword = mutation({
  args: { username: v.string(), password: v.string(), signupToken: v.optional(v.string()) },
  returns: v.union(
    v.object({
      status: v.literal("complete"),
      tokens: v.object({
        accessToken: v.string(), refreshToken: v.string(),
        refreshTokenExpiresAt: v.number(), userId: v.string(),
      }),
    }),
    v.object({ status: v.literal("error"), userError: signupError }),
  ),
  handler: async (ctx, { username, password, signupToken }) => {
    const result = validateLoginUsername(username);
    if (!result.ok) {
      return { status: "error" as const, userError: { error: "USERNAME_HAS_INVALID_CHARACTERS" as const } };
    }
    if (env.TURNSTILE_SECRET_KEY?.trim()) {
      if (!signupToken || signupToken.length !== 36) {
        throw new ConvexError("Bạn cần hoàn tất xác minh đăng ký.");
      }
      const check = await ctx.db.query("signupChecks")
        .withIndex("by_token", q => q.eq("token", signupToken)).unique();
      if (!check || check.expiresAt <= Date.now() || check.username !== username) {
        throw new ConvexError("Xác minh đăng ký đã hết hạn hoặc không hợp lệ.");
      }
      await ctx.db.patch("signupChecks", check._id, { expiresAt: 0 });
    } else {
      await signupLimiter.limit(ctx, "unverifiedSignup", { throws: true });
    }

    // Keep the library's account writes and ticket consumption in one transaction.
    // Only this guarded wrapper is exported as a Convex function.
    const { _handler } = passwordAuth.signUpWithUsernamePassword as unknown as {
      _handler: (context: MutationCtx, credentials: { username: string; password: string }) => Promise<SignUpResult>;
    };
    return await _handler(ctx, { username, password });
  },
});

export const clearExpiredSignupChecks = internalMutation({
  args: {},
  returns: v.null(),
  handler: async ctx => {
    const checks = await ctx.db.query("signupChecks")
      .withIndex("by_purgeAt", q => q.lte("purgeAt", Date.now())).take(200);
    await Promise.all(checks.map(check => ctx.db.delete("signupChecks", check._id)));
    if (checks.length === 200) {
      await ctx.scheduler.runAfter(0, internal.auth.clearExpiredSignupChecks, {});
    }
    return null;
  },
});
