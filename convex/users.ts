import { v } from "convex/values";
import { vGoogleProfile } from "@convex-dev/auth/methods/google/server";
import type { GoogleProfile } from "@convex-dev/auth/methods/google/server";
import { components } from "./_generated/api";
import { internalMutation, env } from "./_generated/server";

const MAX_NAME_LENGTH = 100;
const MAX_PICTURE_URL_LENGTH = 1000;
const MAX_EMAIL_LENGTH = 320;
const DEFAULT_DISPLAY_NAME = "Thành viên";

// Strip ASCII/C1 control chars plus zero-width, bidi override/isolate, and invisible spoofing chars.
const CONTROL_AND_SPOOFING_CHARS_RE =
  /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const LINE_SEPARATOR_RE = /[\u2028\u2029]/g;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const UNSAFE_URL_CHARS_RE = /[\u0000-\u001F\u007F\s\\]/;
const STRICT_ASCII_EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const STRICT_ASCII_USERNAME_RE = /^[a-z0-9._-]{3,40}$/i;

function hasUnsafeAuthority(rawUrl: string): boolean {
  const schemeSep = rawUrl.indexOf("://");
  if (schemeSep === -1) return true;
  const afterScheme = rawUrl.slice(schemeSep + 3);
  const pathStart = afterScheme.search(/[/?#]/);
  const authority = pathStart === -1 ? afterScheme : afterScheme.slice(0, pathStart);
  if (!authority) return true;
  return authority.includes("@") || authority.includes("\\");
}

/**
 * Sanitizes an OAuth profile display name by removing ASCII/C1 control characters and
 * zero-width / bidirectional spoofing characters while preserving valid Vietnamese text.
 */
export function sanitizeDisplayName(raw?: string | null): string {
  if (typeof raw !== "string") return DEFAULT_DISPLAY_NAME;
  const cleaned = raw
    .normalize("NFC")
    .replace(CONTROL_AND_SPOOFING_CHARS_RE, "")
    .replace(LINE_SEPARATOR_RE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME_LENGTH)
    .trim();
  return cleaned || DEFAULT_DISPLAY_NAME;
}

/**
 * Strictly validates a Google OAuth profile picture URL before persistence:
 * - Must be `https:` (blocks `http:`, `javascript:`, `data:`, `vbscript:`, etc.)
 * - Max 1000 characters (raw and normalized)
 * - No control chars, whitespace, backslashes, embedded credentials, or custom ports
 */
export function sanitizeProfileImageUrl(raw?: string | null): string | undefined {
  if (typeof raw !== "string" || CONTROL_CHARS_RE.test(raw)) return undefined;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_PICTURE_URL_LENGTH ||
    UNSAFE_URL_CHARS_RE.test(trimmed) ||
    !/^https:\/\//i.test(trimmed) ||
    hasUnsafeAuthority(trimmed)
  ) {
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }

  if (parsed.protocol !== "https:") return undefined;
  if (parsed.username !== "" || parsed.password !== "") return undefined;
  if (parsed.port !== "" || !parsed.hostname) return undefined;

  const normalized = parsed.toString();
  if (normalized.length > MAX_PICTURE_URL_LENGTH) return undefined;
  return normalized;
}

function normalizeConfiguredAdminEmail(raw?: string | null): string | null {
  if (typeof raw !== "string" || CONTROL_CHARS_RE.test(raw)) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_EMAIL_LENGTH) return null;
  if (!STRICT_ASCII_EMAIL_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

/**
 * Strictly checks whether a Google OIDC profile matches the configured `ADMIN_EMAIL`.
 * Requires `emailVerified === true` and rejects whitespace padding, control/zero-width
 * characters, or non-ASCII case-folding/homograph tricks on `profile.email`.
 */
export function isVerifiedAdminEmail(
  profile: Pick<GoogleProfile, "email" | "emailVerified">,
  configuredAdminEmail?: string | null,
): boolean {
  if (profile.emailVerified !== true) return false;
  if (typeof profile.email !== "string") return false;
  if (profile.email.length === 0 || profile.email.length > MAX_EMAIL_LENGTH) return false;
  if (profile.email !== profile.email.trim()) return false;
  if (!STRICT_ASCII_EMAIL_RE.test(profile.email)) return false;

  const adminEmail = normalizeConfiguredAdminEmail(configuredAdminEmail);
  if (!adminEmail) return false;

  return profile.email.toLowerCase() === adminEmail;
}

export function isConfiguredAdminUsername(
  username?: string | null,
  configuredAdminUsername?: string | null,
): boolean {
  if (typeof username !== "string" || typeof configuredAdminUsername !== "string") return false;
  if (username !== username.trim() || !STRICT_ASCII_USERNAME_RE.test(username)) return false;
  const admin = configuredAdminUsername.trim();
  if (!admin || !STRICT_ASCII_USERNAME_RE.test(admin)) return false;
  return username.toLowerCase() === admin.toLowerCase();
}

export const createUser = internalMutation({
  args: { method: v.object({ name: v.literal("google"), profile: vGoogleProfile }) },
  returns: v.id("users"),
  handler: async (ctx, args) => {
    const profile = args.method.profile;
    // This profile is supplied server-side by Google's validated OIDC flow.
    const isAdmin = isVerifiedAdminEmail(profile, env.ADMIN_EMAIL);
    const name = sanitizeDisplayName(profile.name);
    const image = sanitizeProfileImageUrl(profile.picture);
    return await ctx.db.insert("users", {
      name,
      ...(image ? { image } : {}),
      role: isAdmin ? "admin" : "visitor",
      membershipStatus: isAdmin ? "approved" : "none",
    });
  },
});

export const onSignIn = internalMutation({
  args: {
    method: v.object({ name: v.literal("google"), profile: vGoogleProfile }),
    userId: v.id("users"),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const profile = args.method.profile;
    if (isVerifiedAdminEmail(profile, env.ADMIN_EMAIL)) {
      const existing = await ctx.db.get("users", args.userId);
      if (existing && (existing.role !== "admin" || existing.membershipStatus !== "approved")) {
        await ctx.db.patch("users", args.userId, { role: "admin", membershipStatus: "approved" });
      }
    }
    return null;
  },
});

export const createUserPassword = internalMutation({
  args: {
    method: v.object({
      name: v.literal("usernamePassword"),
      profile: v.object({}),
    }),
  },
  returns: v.id("users"),
  handler: async (ctx) => {
    return await ctx.db.insert("users", {
      name: DEFAULT_DISPLAY_NAME,
      role: "visitor",
      membershipStatus: "none",
    });
  },
});

export const onSignInPassword = internalMutation({
  args: {
    method: v.object({
      name: v.literal("usernamePassword"),
      profile: v.object({}),
    }),
    userId: v.id("users"),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const username = await ctx.runQuery(components.authUsername.public.getUsername, {
      userId: args.userId,
    });
    const existing = await ctx.db.get("users", args.userId);
    if (!existing || !username) return null;
    const patch: {
      name?: string;
      role?: "admin";
      membershipStatus?: "approved";
    } = {};
    if (existing.name === DEFAULT_DISPLAY_NAME) {
      patch.name = sanitizeDisplayName(username);
    }
    if (
      isConfiguredAdminUsername(username, env.ADMIN_USERNAME) &&
      (existing.role !== "admin" || existing.membershipStatus !== "approved")
    ) {
      patch.role = "admin";
      patch.membershipStatus = "approved";
    }
    if (Object.keys(patch).length > 0) {
      await ctx.db.patch("users", args.userId, patch);
    }
    return null;
  },
});
