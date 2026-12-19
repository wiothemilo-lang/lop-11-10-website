import { getAuthUserId } from "@convex-dev/auth/server";
import { RateLimiter, MINUTE } from "@convex-dev/rate-limiter";
import { v, ConvexError } from "convex/values";
import { query, mutation, env } from "./_generated/server";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { components } from "./_generated/api";
import { mediaType, postKind, postStatus, role, membershipStatus, reactionKind } from "./schema";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";

const defaults = {
  className: "11/10",
  schoolName: "THPT Huỳnh Ngọc Huệ",
  cohort: "2025–2028",
  introText: "Một bài viết, một tấm ảnh, một kỷ niệm. Những ngày cùng nhau đều đáng được giữ lại.",
};
const MB = 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * MB;
const MAX_VIDEO_BYTES = 50 * MB;
const MAX_TOTAL_MEDIA_BYTES = 800 * MB;
const MAX_TOTAL_VIDEO_BYTES = 500 * MB;
const UPLOAD_REGISTRATION_WINDOW_MS = 60 * 60 * 1000;
const MAX_YOUTUBE_URL_LENGTH = 500;
const MAX_AVATAR_URL_LENGTH = 1000;
const MIN_EVENT_AT = Date.UTC(2020, 0, 1);
const MAX_EVENT_AT = Date.UTC(2100, 0, 1);

const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "youtu.be",
  "m.youtube.com",
]);
const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);
const ALLOWED_VIDEO_MIMES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);

const limiter = new RateLimiter(components.rateLimiter, {
  comments: { kind: "token bucket", rate: 5, period: MINUTE, capacity: 5 },
  posts: { kind: "token bucket", rate: 3, period: MINUTE, capacity: 3 },
  edits: { kind: "token bucket", rate: 5, period: MINUTE, capacity: 5 },
  uploads: { kind: "token bucket", rate: 10, period: MINUTE, capacity: 10 },
  registerUploads: { kind: "token bucket", rate: 10, period: MINUTE, capacity: 10 },
  discardUploads: { kind: "token bucket", rate: 20, period: MINUTE, capacity: 20 },
  membership: { kind: "token bucket", rate: 1, period: MINUTE, capacity: 1 },
  reactions: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 30 },
  rsvps: { kind: "token bucket", rate: 15, period: MINUTE, capacity: 15 },
  profile: { kind: "token bucket", rate: 10, period: MINUTE, capacity: 10 },
});
const reactionCountsView = v.object({
  heart: v.number(),
  haha: v.number(),
  fire: v.number(),
  memory: v.number(),
});
const userView = v.object({
  _id: v.id("users"),
  name: v.string(),
  image: v.optional(v.string()),
  nickname: v.optional(v.string()),
  bio: v.optional(v.string()),
  classRole: v.optional(v.string()),
  role,
  membershipStatus,
});
const memberView = v.object({
  _id: v.id("users"),
  name: v.string(),
  image: v.optional(v.string()),
  nickname: v.optional(v.string()),
  bio: v.optional(v.string()),
  classRole: v.optional(v.string()),
  role,
});
const mediaView = v.object({ _id: v.id("media"), storageId: v.id("_storage"), type: mediaType, size: v.number(), url: v.union(v.string(), v.null()) });
const postView = v.object({
  _id: v.id("posts"),
  _creationTime: v.number(),
  title: v.string(),
  body: v.string(),
  kind: postKind,
  status: postStatus,
  authorName: v.string(),
  authorImage: v.optional(v.string()),
  isMine: v.boolean(),
  revision: v.number(),
  media: v.array(mediaView),
  youtubeUrl: v.optional(v.string()),
  eventAt: v.optional(v.number()),
  eventLocation: v.optional(v.string()),
  rejectionReason: v.optional(v.string()),
  reactionCounts: reactionCountsView,
  myReaction: v.optional(reactionKind),
  rsvpCount: v.number(),
  myRsvp: v.boolean(),
  rsvpNames: v.array(v.string()),
});

function isDangerousControlCode(code: number, allowWhitespaceControls: boolean): boolean {
  if (allowWhitespaceControls && (code === 0x09 || code === 0x0a || code === 0x0d)) {
    return false;
  }
  return (
    (code >= 0x00 && code <= 0x1f) ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x00ad ||
    code === 0x180e ||
    code === 0x200b ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x2069) ||
    code === 0xfeff
  );
}

function stripDangerousChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (!isDangerousControlCode(code, true)) {
      out += value[i];
    }
  }
  return out;
}

function hasAnyControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    if (isDangerousControlCode(value.charCodeAt(i), false)) {
      return true;
    }
  }
  return false;
}

// Block obvious HTML markup and script links in text written by users.
// The app renders text as plain text, so this is an extra server-side guard.
const BLOCKED_MARKUP_RE =
  /<\s*\/?\s*(?:script|iframe|object|embed|svg|style|link|meta|img|form|input|video|audio|source|body|html|marquee)\b|javascript\s*:/i;

function assertNoBlockedMarkup(value: string): void {
  if (BLOCKED_MARKUP_RE.test(value)) {
    throw new ConvexError("Nội dung chứa mã không được phép.");
  }
}

interface CleanOptions {
  min?: number;
  multiline?: boolean;
}

function clean(value: string, max: number, label: string, options: CleanOptions = {}): string {
  const min = options.min ?? 1;
  const multiline = options.multiline ?? false;
  if (value.length > max * 4 + 1024) {
    throw new ConvexError(`${label} cần có nội dung và không quá ${max} ký tự.`);
  }
  let sanitized = stripDangerousChars(value).replace(/\r\n?/g, "\n");
  if (!multiline) {
    sanitized = sanitized.replace(/[\n\t]+/g, " ");
  }
  const result = sanitized.trim();
  assertNoBlockedMarkup(result);
  if (result.length < min || result.length > max) {
    throw new ConvexError(`${label} cần có nội dung và không quá ${max} ký tự.`);
  }
  return result;
}

function cleanOptional(
  value: string | undefined,
  max: number,
  label: string,
  options: Omit<CleanOptions, "min"> = {},
): string | undefined {
  if (value === undefined) return undefined;
  if (value.length > max * 4 + 1024) {
    throw new ConvexError(`${label} không quá ${max} ký tự.`);
  }
  let sanitized = stripDangerousChars(value).replace(/\r\n?/g, "\n");
  if (!(options.multiline ?? false)) {
    sanitized = sanitized.replace(/[\n\t]+/g, " ");
  }
  const result = sanitized.trim();
  if (!result) return undefined;
  assertNoBlockedMarkup(result);
  if (result.length > max) {
    throw new ConvexError(`${label} không quá ${max} ký tự.`);
  }
  return result;
}

function sanitizeDisplayName(name: string | undefined, fallback: string): string {
  if (!name) return fallback;
  const cleaned = stripDangerousChars(name).replace(/[\r\n\t]+/g, " ").trim().slice(0, 100);
  return cleaned || fallback;
}

function normalizeYouTubeUrl(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  if (raw.length > MAX_YOUTUBE_URL_LENGTH) {
    throw new ConvexError(`Đường dẫn video không quá ${MAX_YOUTUBE_URL_LENGTH} ký tự.`);
  }
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (hasAnyControlChar(trimmed) || trimmed.includes("\\")) {
    throw new ConvexError("Đường dẫn video không hợp lệ.");
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new ConvexError("Đường dẫn video không hợp lệ.");
  }
  if (url.protocol !== "https:") {
    throw new ConvexError("Chỉ hỗ trợ đường dẫn HTTPS của YouTube.");
  }
  const authority = trimmed.replace(/^https:\/+/i, "").split(/[/?#]/, 1)[0] ?? "";
  if (
    !ALLOWED_YOUTUBE_HOSTS.has(url.hostname) ||
    url.username !== "" ||
    url.password !== "" ||
    authority.includes("@") ||
    url.port !== ""
  ) {
    throw new ConvexError("Chỉ hỗ trợ đường dẫn HTTPS của YouTube.");
  }
  const normalized = url.toString();
  if (normalized.length > MAX_YOUTUBE_URL_LENGTH) {
    throw new ConvexError(`Đường dẫn video không quá ${MAX_YOUTUBE_URL_LENGTH} ký tự.`);
  }
  return normalized;
}

function safeStoredYouTubeUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    return normalizeYouTubeUrl(raw);
  } catch {
    return undefined;
  }
}

function safeAvatarUrl(raw: string | undefined): string | undefined {
  if (!raw || raw.length > MAX_AVATAR_URL_LENGTH) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || hasAnyControlChar(trimmed) || trimmed.includes("\\")) return undefined;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:") return undefined;
  const authority = trimmed.replace(/^https:\/+/i, "").split(/[/?#]/, 1)[0] ?? "";
  if (url.username !== "" || url.password !== "" || authority.includes("@") || url.port !== "") {
    return undefined;
  }
  return url.toString();
}

function validateEventAt(eventAt: number): number {
  if (!Number.isFinite(eventAt) || eventAt < MIN_EVENT_AT || eventAt > MAX_EVENT_AT) {
    throw new ConvexError("Thời gian sự kiện không hợp lệ.");
  }
  return Math.trunc(eventAt);
}

async function currentUser(ctx: QueryCtx | MutationCtx) {
  const id = await getAuthUserId(ctx);
  return id ? await ctx.db.get("users", id) : null;
}
async function requireUser(ctx: QueryCtx | MutationCtx) {
  const user = await currentUser(ctx);
  if (!user) throw new ConvexError("Bạn cần đăng nhập để thực hiện thao tác này.");
  return user;
}
async function requireMember(ctx: QueryCtx | MutationCtx) {
  const user = await requireUser(ctx);
  if (user.role !== "member" && user.role !== "admin") throw new ConvexError("Chỉ thành viên lớp đã được duyệt mới được gửi nội dung.");
  return user;
}
async function requireAdmin(ctx: QueryCtx | MutationCtx) {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new ConvexError("Thao tác này chỉ dành cho quản trị viên.");
  return user;
}
async function settingsDoc(ctx: QueryCtx | MutationCtx) {
  return await ctx.db.query("settings").withIndex("by_key", q => q.eq("key", "class")).unique();
}
async function ensureSettings(ctx: MutationCtx) {
  const existing = await settingsDoc(ctx);
  if (existing) return existing;
  const id = await ctx.db.insert("settings", { key: "class", ...defaults, mediaBytes: 0, videoBytes: 0 });
  return (await ctx.db.get("settings", id))!;
}
async function viewPost(
  ctx: QueryCtx | MutationCtx,
  post: Doc<"posts">,
  viewerId: Id<"users"> | null = null,
) {
  const author = await ctx.db.get("users", post.authorId);
  const authorImage = safeAvatarUrl(author?.image);
  const youtubeUrl = safeStoredYouTubeUrl(post.youtubeUrl);
  const media = [];
  for (const id of post.mediaIds) {
    const item = await ctx.db.get("media", id);
    if (item && item.postId === post._id) {
      media.push({
        _id: item._id,
        storageId: item.storageId,
        type: item.type,
        size: item.size,
        url: await ctx.storage.getUrl(item.storageId),
      });
    }
  }
  const reactionRows = await ctx.db
    .query("reactions")
    .withIndex("by_postId", q => q.eq("postId", post._id))
    .take(200);
  const reactionCounts = { heart: 0, haha: 0, fire: 0, memory: 0 };
  let myReaction: Doc<"reactions">["kind"] | undefined;
  for (const row of reactionRows) {
    reactionCounts[row.kind] += 1;
    if (viewerId && row.userId === viewerId) myReaction = row.kind;
  }

  let rsvpCount = 0;
  let myRsvp = false;
  const rsvpNames: string[] = [];
  if (post.kind === "event") {
    const rsvpRows = await ctx.db
      .query("eventRsvps")
      .withIndex("by_postId", q => q.eq("postId", post._id))
      .take(100);
    rsvpCount = rsvpRows.length;
    for (const row of rsvpRows) {
      if (viewerId && row.userId === viewerId) myRsvp = true;
      if (rsvpNames.length < 8) {
        const attendee = await ctx.db.get("users", row.userId);
        rsvpNames.push(sanitizeDisplayName(attendee?.name, "Thành viên"));
      }
    }
  }

  return {
    _id: post._id,
    _creationTime: post._creationTime,
    title: post.title,
    body: post.body,
    kind: post.kind,
    status: post.status,
    authorName: sanitizeDisplayName(author?.name, "Thành viên"),
    ...(authorImage ? { authorImage } : {}),
    isMine: Boolean(viewerId && viewerId === post.authorId),
    revision: post.revision ?? 0,
    media,
    ...(youtubeUrl ? { youtubeUrl } : {}),
    ...(post.eventAt !== undefined ? { eventAt: post.eventAt } : {}),
    ...(post.eventLocation ? { eventLocation: post.eventLocation } : {}),
    ...(post.status === "rejected" && post.rejectionReason ? { rejectionReason: post.rejectionReason } : {}),
    reactionCounts,
    ...(myReaction ? { myReaction } : {}),
    rsvpCount,
    myRsvp,
    rsvpNames,
  };
}
const featuredMediaView = v.object({ _id: v.id("media"), url: v.string() });
export const getSettings = query({
  args: {},
  returns: v.object({
    className: v.string(),
    schoolName: v.string(),
    cohort: v.string(),
    introText: v.string(),
    featuredMedia: v.array(featuredMediaView),
  }),
  handler: async ctx => {
    const doc = await settingsDoc(ctx);
    const featuredMedia: Array<{ _id: Doc<"media">["_id"]; url: string }> = [];
    for (const id of (doc?.featuredMediaIds ?? []).slice(0, 8)) {
      const item = await ctx.db.get("media", id);
      if (item && item.type === "image") {
        if (item.postId) {
          const post = await ctx.db.get("posts", item.postId);
          if (post?.status !== "approved") continue;
        }
        const file = await ctx.db.system.get("_storage", item.storageId);
        if (file && ALLOWED_IMAGE_MIMES.has((file.contentType ?? "").toLowerCase())) {
          const url = await ctx.storage.getUrl(item.storageId);
          if (url) featuredMedia.push({ _id: item._id, url });
        }
      }
    }
    return {
      className: doc?.className ?? defaults.className,
      schoolName: doc?.schoolName ?? defaults.schoolName,
      cohort: doc?.cohort ?? defaults.cohort,
      introText: doc?.introText ?? defaults.introText,
      featuredMedia,
    };
  },
});
export const getAuthStatus = query({
  args: {},
  returns: v.object({ googleConfigured: v.boolean(), passwordEnabled: v.boolean(), signupChallengeRequired: v.boolean() }),
  handler: async () => ({
    googleConfigured: Boolean(env.AUTH_GOOGLE_CLIENT_ID && env.AUTH_GOOGLE_CLIENT_SECRET),
    passwordEnabled: true,
    signupChallengeRequired: Boolean(env.TURNSTILE_SECRET_KEY?.trim()),
  }),
});
export const me = query({
  args: {},
  returns: v.union(v.null(), userView),
  handler: async ctx => {
    const user = await currentUser(ctx);
    if (!user) return null;
    const image = safeAvatarUrl(user.image);
    return {
      _id: user._id,
      name: sanitizeDisplayName(user.name, "Thành viên"),
      ...(image ? { image } : {}),
      ...(user.nickname ? { nickname: user.nickname } : {}),
      ...(user.bio ? { bio: user.bio } : {}),
      ...(user.classRole ? { classRole: user.classRole } : {}),
      role: user.role,
      membershipStatus: user.membershipStatus,
    };
  },
});
export const listPosts = query({
  args: { kind: v.optional(postKind) },
  returns: v.array(postView),
  handler: async (ctx, args) => {
    const viewer = await currentUser(ctx);
    const posts = args.kind
      ? await ctx.db.query("posts").withIndex("by_status_and_kind", q => q.eq("status", "approved").eq("kind", args.kind!)).order("desc").take(50)
      : await ctx.db.query("posts").withIndex("by_status", q => q.eq("status", "approved")).order("desc").take(50);
    return await Promise.all(posts.map(post => viewPost(ctx, post, viewer?._id ?? null)));
  },
});
export const myPosts = query({
  args: {},
  returns: v.array(postView),
  handler: async ctx => {
    const user = await requireUser(ctx);
    const posts = await ctx.db.query("posts").withIndex("by_authorId", q => q.eq("authorId", user._id)).order("desc").take(50);
    return await Promise.all(posts.map(post => viewPost(ctx, post, user._id)));
  },
});
export const requestMembership = mutation({
  args: { message: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (user.role === "member" || user.role === "admin" || user.membershipStatus === "pending") return null;
    const existingPending = await ctx.db
      .query("membershipRequests")
      .withIndex("by_userId", q => q.eq("userId", user._id))
      .filter(q => q.eq(q.field("status"), "pending"))
      .first();
    if (existingPending) {
      await ctx.db.patch("users", user._id, { membershipStatus: "pending" });
      return null;
    }
    await limiter.limit(ctx, "membership", { key: user._id, throws: true });
    const message = cleanOptional(args.message, 500, "Lời nhắn", { multiline: true });
    await ctx.db.insert("membershipRequests", {
      userId: user._id,
      ...(message ? { message } : {}),
      status: "pending",
    });
    await ctx.db.patch("users", user._id, { membershipStatus: "pending" });
    return null;
  },
});
export const createPost = mutation({
  args: {
    title: v.string(),
    body: v.string(),
    kind: postKind,
    mediaIds: v.optional(v.array(v.id("media"))),
    youtubeUrl: v.optional(v.string()),
    eventAt: v.optional(v.number()),
    eventLocation: v.optional(v.string()),
  },
  returns: v.id("posts"),
  handler: async (ctx, args) => {
    const user = await requireMember(ctx);
    await limiter.limit(ctx, "posts", { key: user._id, throws: true });
    const title = clean(args.title, 160, "Tiêu đề");
    const body = clean(args.body, 10000, "Nội dung", { multiline: true });
    const mediaIds = args.mediaIds ?? [];
    if (mediaIds.length > 10 || new Set(mediaIds).size !== mediaIds.length) {
      throw new ConvexError("Mỗi bài tối đa 10 tệp khác nhau.");
    }
    const youtubeUrl = normalizeYouTubeUrl(args.youtubeUrl);
    const eventAt = args.eventAt !== undefined ? validateEventAt(args.eventAt) : undefined;
    const eventLocation = cleanOptional(args.eventLocation, 300, "Địa điểm");
    if (args.kind === "event" && (eventAt === undefined || !eventLocation)) {
      throw new ConvexError("Sự kiện cần thời gian và địa điểm.");
    }
    const items: Array<Doc<"media">> = [];
    for (const id of mediaIds) {
      const item = await ctx.db.get("media", id);
      if (!item || item.ownerId !== user._id || item.postId) {
        throw new ConvexError("Tệp không thuộc bạn hoặc đã được gắn vào bài khác.");
      }
      const file = await ctx.db.system.get("_storage", item.storageId);
      if (!file) {
        throw new ConvexError("Tệp đính kèm không còn tồn tại.");
      }
      items.push(item);
    }
    const id = await ctx.db.insert("posts", {
      authorId: user._id,
      title,
      body,
      kind: args.kind,
      status: "pending",
      revision: 1,
      mediaIds,
      ...(youtubeUrl ? { youtubeUrl } : {}),
      ...(eventAt !== undefined ? { eventAt } : {}),
      ...(eventLocation ? { eventLocation } : {}),
    });
    for (const item of items) await ctx.db.patch("media", item._id, { postId: id });
    return id;
  },
});
export const listComments = query({
  args: { postId: v.id("posts") },
  returns: v.array(v.object({ _id: v.id("comments"), _creationTime: v.number(), body: v.string(), authorName: v.string(), authorImage: v.optional(v.string()) })),
  handler: async (ctx, args) => {
    const post = await ctx.db.get("posts", args.postId);
    if (!post || post.status !== "approved") return [];
    const comments = await ctx.db.query("comments").withIndex("by_postId", q => q.eq("postId", args.postId)).order("desc").take(50);
    return await Promise.all(
      comments.map(async item => {
        const author = await ctx.db.get("users", item.authorId);
        const authorImage = safeAvatarUrl(author?.image);
        return {
          _id: item._id,
          _creationTime: item._creationTime,
          body: item.body,
          authorName: sanitizeDisplayName(author?.name, "Thành viên"),
          ...(authorImage ? { authorImage } : {}),
        };
      }),
    );
  },
});
export const comment = mutation({
  args: { postId: v.id("posts"), body: v.string() },
  returns: v.id("comments"),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const post = await ctx.db.get("posts", args.postId);
    if (!post || post.status !== "approved") throw new ConvexError("Bài viết chưa được công khai.");
    await limiter.limit(ctx, "comments", { key: user._id, throws: true });
    return await ctx.db.insert("comments", {
      postId: args.postId,
      authorId: user._id,
      body: clean(args.body, 2000, "Bình luận", { multiline: true }),
    });
  },
});
export const adminQueue = query({
  args: {},
  returns: v.array(postView),
  handler: async ctx => {
    await requireAdmin(ctx);
    const posts = await ctx.db.query("posts").withIndex("by_status", q => q.eq("status", "pending")).order("desc").take(50);
    return await Promise.all(posts.map(post => viewPost(ctx, post)));
  },
});
export const listModerationPosts = query({
  args: { status: postStatus, kind: v.optional(postKind), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(postView),
  handler: async (ctx, { status, kind, paginationOpts }) => {
    await requireAdmin(ctx);
    if (!Number.isInteger(paginationOpts.numItems) || paginationOpts.numItems < 1 || paginationOpts.numItems > 20) {
      throw new ConvexError("Mỗi trang hiển thị tối đa 20 bài.");
    }
    const posts = kind
      ? ctx.db.query("posts").withIndex("by_status_and_kind", q => q.eq("status", status).eq("kind", kind))
      : ctx.db.query("posts").withIndex("by_status", q => q.eq("status", status));
    const result = await posts.order(status === "pending" ? "asc" : "desc").paginate(paginationOpts);
    return { ...result, page: await Promise.all(result.page.map(post => viewPost(ctx, post))) };
  },
});

export const reviewPost = mutation({
  args: {
    postId: v.id("posts"),
    approve: v.boolean(),
    reason: v.optional(v.string()),
    expectedRevision: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const reviewer = await requireAdmin(ctx);
    const post = await ctx.db.get("posts", args.postId);
    if (!post || post.status !== "pending") {
      throw new ConvexError("Bài viết không còn trong hàng chờ.");
    }
    if ((post.revision ?? 0) !== args.expectedRevision) {
      throw new ConvexError("Nội dung đã thay đổi. Hãy xem lại bài trước khi duyệt.");
    }
    const reason = args.approve ? undefined : cleanOptional(args.reason, 500, "Lý do", { multiline: true });
    if (!args.approve && !reason) {
      throw new ConvexError("Hãy nêu lý do để người viết có thể chỉnh sửa.");
    }
    const status = args.approve ? "approved" : "rejected";
    await ctx.db.patch("posts", post._id, { status, reviewedAt: Date.now(), rejectionReason: reason });
    await ctx.db.insert("postModeration", {
      postId: post._id, reviewerId: reviewer._id, title: post.title, decision: status, reason,
    });
    return null;
  },
});

export const listPostModeration = query({
  args: {},
  returns: v.array(v.object({
    _id: v.id("postModeration"), _creationTime: v.number(), title: v.string(),
    reviewer: v.string(), decision: v.union(v.literal("approved"), v.literal("rejected"), v.literal("hidden")),
    reason: v.optional(v.string()),
  })),
  handler: async ctx => {
    await requireAdmin(ctx);
    const actions = await ctx.db.query("postModeration").order("desc").take(30);
    return await Promise.all(actions.map(async action => {
      const reviewer = await ctx.db.get("users", action.reviewerId);
      return {
        _id: action._id, _creationTime: action._creationTime,
        title: action.title,
        reviewer: sanitizeDisplayName(reviewer?.name, "Quản trị viên"),
        decision: action.decision,
        ...(action.reason ? { reason: action.reason } : {}),
      };
    }));
  },
});
export const listJoinRequests = query({
  args: {},
  returns: v.array(v.object({ _id: v.id("membershipRequests"), _creationTime: v.number(), name: v.string(), image: v.optional(v.string()), message: v.optional(v.string()) })),
  handler: async ctx => {
    await requireAdmin(ctx);
    const requests = await ctx.db.query("membershipRequests").withIndex("by_status", q => q.eq("status", "pending")).order("desc").take(50);
    return await Promise.all(
      requests.map(async item => {
        const user = await ctx.db.get("users", item.userId);
        const image = safeAvatarUrl(user?.image);
        return {
          _id: item._id,
          _creationTime: item._creationTime,
          name: sanitizeDisplayName(user?.name, "Người dùng"),
          ...(image ? { image } : {}),
          ...(item.message ? { message: item.message } : {}),
        };
      }),
    );
  },
});
export const reviewMembership = mutation({
  args: { requestId: v.id("membershipRequests"), approve: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const request = await ctx.db.get("membershipRequests", args.requestId);
    if (!request || request.status !== "pending") throw new ConvexError("Yêu cầu không còn trong hàng chờ.");
    const user = await ctx.db.get("users", request.userId);
    if (!user || user.role !== "visitor") throw new ConvexError("Không thể thay đổi quyền của tài khoản này.");
    await ctx.db.patch("membershipRequests", request._id, { status: args.approve ? "approved" : "rejected" });
    await ctx.db.patch("users", request.userId, {
      role: args.approve ? "member" : "visitor",
      membershipStatus: args.approve ? "approved" : "rejected",
    });
    return null;
  },
});
export const updateSettings = mutation({
  args: {
    className: v.string(),
    schoolName: v.string(),
    cohort: v.string(),
    introText: v.optional(v.string()),
    featuredMediaIds: v.optional(v.array(v.id("media"))),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const settings = await ensureSettings(ctx);
    const patch: {
      className: string;
      schoolName: string;
      cohort: string;
      introText?: string;
      featuredMediaIds?: Array<Doc<"media">["_id"]>;
    } = {
      className: clean(args.className, 30, "Tên lớp"),
      schoolName: clean(args.schoolName, 150, "Tên trường"),
      cohort: clean(args.cohort, 30, "Niên khóa"),
    };
    if (args.introText !== undefined) {
      patch.introText = clean(args.introText, 400, "Lời giới thiệu lớp", { multiline: true });
    }
    if (args.featuredMediaIds !== undefined) {
      if (args.featuredMediaIds.length > 8 || new Set(args.featuredMediaIds).size !== args.featuredMediaIds.length) {
        throw new ConvexError("Trang giới thiệu hiển thị tối đa 8 ảnh đại diện khác nhau.");
      }
      for (const id of args.featuredMediaIds) {
        const item = await ctx.db.get("media", id);
        if (!item || item.type !== "image") {
          throw new ConvexError("Chỉ có thể chọn tệp ảnh hợp lệ làm ảnh đại diện lớp.");
        }
        if (item.postId) {
          const post = await ctx.db.get("posts", item.postId);
          if (post?.status !== "approved") {
            throw new ConvexError("Ảnh thuộc bài chưa công khai không thể đưa lên trang giới thiệu.");
          }
        }
        const file = await ctx.db.system.get("_storage", item.storageId);
        if (!file || !ALLOWED_IMAGE_MIMES.has((file.contentType ?? "").toLowerCase())) {
          throw new ConvexError("Chỉ có thể chọn tệp ảnh hợp lệ làm ảnh đại diện lớp.");
        }
      }
      patch.featuredMediaIds = args.featuredMediaIds;
    }
    const previousFeatured = settings.featuredMediaIds ?? [];
    await ctx.db.patch("settings", settings._id, patch);

    // Immediately clean up replaced/removed featured images that are not attached to any post.
    if (args.featuredMediaIds !== undefined && previousFeatured.length > 0) {
      const nextSet = new Set(args.featuredMediaIds);
      let freedBytes = 0;
      for (const oldId of previousFeatured) {
        if (nextSet.has(oldId)) continue;
        const oldItem = await ctx.db.get("media", oldId);
        if (oldItem && !oldItem.postId) {
          await ctx.storage.delete(oldItem.storageId);
          freedBytes += oldItem.size;
          await ctx.db.delete("media", oldItem._id);
        }
      }
      if (freedBytes > 0) {
        const latest = await settingsDoc(ctx);
        if (latest) {
          await ctx.db.patch("settings", latest._id, {
            mediaBytes: Math.max(0, latest.mediaBytes - freedBytes),
          });
        }
      }
    }
    return null;
  },
});
export const generateUploadUrl = mutation({
  args: {},
  returns: v.string(),
  handler: async ctx => {
    const user = await requireMember(ctx);
    await limiter.limit(ctx, "uploads", { key: user._id, throws: true });
    const settings = await settingsDoc(ctx);
    if ((settings?.mediaBytes ?? 0) >= MAX_TOTAL_MEDIA_BYTES) {
      throw new ConvexError("Kho ảnh/video đã đạt hạn mức của bản thử.");
    }
    return await ctx.storage.generateUploadUrl();
  },
});
export const registerUpload = mutation({
  args: { storageId: v.id("_storage"), type: mediaType },
  returns: v.id("media"),
  handler: async (ctx, args) => {
    const user = await requireMember(ctx);
    await limiter.limit(ctx, "registerUploads", { key: user._id, throws: true });
    const existing = await ctx.db
      .query("media")
      .withIndex("by_storageId", q => q.eq("storageId", args.storageId))
      .unique();
    if (existing) throw new ConvexError("Tệp đã được đăng ký.");
    const file = await ctx.db.system.get("_storage", args.storageId);
    if (!file) throw new ConvexError("Không tìm thấy tệp tải lên.");
    if (Date.now() - file._creationTime > UPLOAD_REGISTRATION_WINDOW_MS) {
      throw new ConvexError("Tệp tải lên đã hết hạn đăng ký. Vui lòng tải lại.");
    }
    const contentType = (file.contentType ?? "").toLowerCase();
    const allowed = args.type === "image" ? ALLOWED_IMAGE_MIMES : ALLOWED_VIDEO_MIMES;
    const maxSize = args.type === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
    if (
      contentType === "image/svg+xml" ||
      !allowed.has(contentType) ||
      file.size <= 0 ||
      file.size > maxSize
    ) {
      throw new ConvexError("Tệp sai định dạng hoặc vượt giới hạn dung lượng.");
    }
    const settings = await ensureSettings(ctx);
    const videoBytes = settings.videoBytes + (args.type === "video" ? file.size : 0);
    if (settings.mediaBytes + file.size > MAX_TOTAL_MEDIA_BYTES || videoBytes > MAX_TOTAL_VIDEO_BYTES) {
      throw new ConvexError("Kho ảnh/video đã đạt hạn mức của bản thử.");
    }
    const id = await ctx.db.insert("media", {
      ownerId: user._id,
      storageId: args.storageId,
      type: args.type,
      size: file.size,
    });
    await ctx.db.patch("settings", settings._id, {
      mediaBytes: settings.mediaBytes + file.size,
      videoBytes,
    });
    return id;
  },
});
export const discardInvalidUpload = mutation({
  args: { storageId: v.id("_storage") },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const user = await requireMember(ctx);
    await limiter.limit(ctx, "discardUploads", { key: user._id, throws: true });
    const existing = await ctx.db
      .query("media")
      .withIndex("by_storageId", q => q.eq("storageId", args.storageId))
      .unique();
    if (existing) return false;
    const file = await ctx.db.system.get("_storage", args.storageId);
    if (!file) return false;
    const contentType = (file.contentType ?? "").toLowerCase();
    const isAllowedImage = ALLOWED_IMAGE_MIMES.has(contentType);
    const isAllowedVideo = ALLOWED_VIDEO_MIMES.has(contentType);
    const settings = await settingsDoc(ctx);
    const mediaBytes = settings?.mediaBytes ?? 0;
    const videoBytes = settings?.videoBytes ?? 0;
    const isInvalid =
      contentType === "image/svg+xml" ||
      (!isAllowedImage && !isAllowedVideo) ||
      file.size <= 0 ||
      (isAllowedImage && file.size > MAX_IMAGE_BYTES) ||
      (isAllowedVideo && file.size > MAX_VIDEO_BYTES) ||
      mediaBytes + file.size > MAX_TOTAL_MEDIA_BYTES ||
      (isAllowedVideo && videoBytes + file.size > MAX_TOTAL_VIDEO_BYTES) ||
      Date.now() - file._creationTime > UPLOAD_REGISTRATION_WINDOW_MS;
    if (!isInvalid) return false;
    await ctx.storage.delete(args.storageId);
    return true;
  },
});

export const deleteComment = mutation({
  args: { commentId: v.id("comments") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const item = await ctx.db.get("comments", args.commentId);
    if (!item || (item.authorId !== user._id && user.role !== "admin")) {
      throw new ConvexError("Bạn không có quyền xóa bình luận này.");
    }
    await ctx.db.delete("comments", item._id);
    return null;
  },
});
export const editPost = mutation({
  args: { postId: v.id("posts"), title: v.string(), body: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireMember(ctx);
    const post = await ctx.db.get("posts", args.postId);
    if (!post || (post.authorId !== user._id && user.role !== "admin")) {
      throw new ConvexError("Bạn không có quyền sửa bài viết này.");
    }
    await limiter.limit(ctx, "edits", { key: user._id, throws: true });
    await ctx.db.patch("posts", post._id, {
      title: clean(args.title, 160, "Tiêu đề"),
      body: clean(args.body, 10000, "Nội dung", { multiline: true }),
      status: "pending",
      revision: (post.revision ?? 0) + 1,
      rejectionReason: undefined,
      reviewedAt: undefined,
    });
    return null;
  },
});

export const getClassStats = query({
  args: {},
  returns: v.object({
    memberCount: v.number(),
    postCount: v.number(),
    albumCount: v.number(),
    eventCount: v.number(),
    nextEvent: v.union(
      v.null(),
      v.object({
        _id: v.id("posts"),
        title: v.string(),
        eventAt: v.number(),
        eventLocation: v.optional(v.string()),
      }),
    ),
  }),
  handler: async ctx => {
    const members = await ctx.db.query("users").withIndex("by_role", q => q.eq("role", "member")).take(200);
    const admins = await ctx.db.query("users").withIndex("by_role", q => q.eq("role", "admin")).take(50);
    const approved = await ctx.db.query("posts").withIndex("by_status", q => q.eq("status", "approved")).take(200);
    let albumCount = 0;
    let eventCount = 0;
    const now = Date.now();
    let nextEvent: { _id: Id<"posts">; title: string; eventAt: number; eventLocation?: string } | null = null;
    for (const p of approved) {
      if (p.kind === "album") albumCount += 1;
      if (p.kind === "event") {
        eventCount += 1;
        if (p.eventAt !== undefined && p.eventAt >= now) {
          if (!nextEvent || p.eventAt < nextEvent.eventAt) {
            nextEvent = {
              _id: p._id,
              title: p.title,
              eventAt: p.eventAt,
              ...(p.eventLocation ? { eventLocation: p.eventLocation } : {}),
            };
          }
        }
      }
    }
    return {
      memberCount: members.length + admins.length,
      postCount: approved.length,
      albumCount,
      eventCount,
      nextEvent,
    };
  },
});

export const listMembers = query({
  args: {},
  returns: v.array(memberView),
  handler: async ctx => {
    const admins = await ctx.db.query("users").withIndex("by_role", q => q.eq("role", "admin")).take(50);
    const members = await ctx.db.query("users").withIndex("by_role", q => q.eq("role", "member")).take(200);
    const all = [...admins, ...members];
    return all.map(u => {
      const image = safeAvatarUrl(u.image);
      return {
        _id: u._id,
        name: sanitizeDisplayName(u.name, "Thành viên"),
        ...(image ? { image } : {}),
        ...(u.nickname ? { nickname: u.nickname } : {}),
        ...(u.bio ? { bio: u.bio } : {}),
        ...(u.classRole ? { classRole: u.classRole } : {}),
        role: u.role,
      };
    });
  },
});

export const updateProfile = mutation({
  args: {
    name: v.string(),
    nickname: v.optional(v.string()),
    bio: v.optional(v.string()),
    classRole: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await limiter.limit(ctx, "profile", { key: user._id, throws: true });
    const name = clean(args.name, 80, "Tên hiển thị");
    const nickname = cleanOptional(args.nickname, 40, "Biệt danh");
    const bio = cleanOptional(args.bio, 240, "Châm ngôn / giới thiệu", { multiline: true });
    const classRole = cleanOptional(args.classRole, 60, "Tổ / vai trò trong lớp");

    await ctx.db.patch("users", user._id, {
      name,
      nickname,
      bio,
      classRole,
    });
    return null;
  },
});

export const toggleReaction = mutation({
  args: { postId: v.id("posts"), kind: reactionKind },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const post = await ctx.db.get("posts", args.postId);
    if (!post || post.status !== "approved") {
      throw new ConvexError("Bài viết chưa được công khai.");
    }
    await limiter.limit(ctx, "reactions", { key: user._id, throws: true });
    const existing = await ctx.db
      .query("reactions")
      .withIndex("by_post_and_user", q => q.eq("postId", args.postId).eq("userId", user._id))
      .unique();
    if (existing) {
      if (existing.kind === args.kind) {
        await ctx.db.delete("reactions", existing._id);
      } else {
        await ctx.db.patch("reactions", existing._id, { kind: args.kind });
      }
    } else {
      await ctx.db.insert("reactions", { postId: args.postId, userId: user._id, kind: args.kind });
    }
    return null;
  },
});

export const toggleEventRsvp = mutation({
  args: { postId: v.id("posts") },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const post = await ctx.db.get("posts", args.postId);
    if (!post || post.status !== "approved" || post.kind !== "event") {
      throw new ConvexError("Sự kiện không tồn tại hoặc chưa công khai.");
    }
    await limiter.limit(ctx, "rsvps", { key: user._id, throws: true });
    const existing = await ctx.db
      .query("eventRsvps")
      .withIndex("by_post_and_user", q => q.eq("postId", args.postId).eq("userId", user._id))
      .unique();
    if (existing) {
      await ctx.db.delete("eventRsvps", existing._id);
      return false;
    }
    await ctx.db.insert("eventRsvps", { postId: args.postId, userId: user._id });
    return true;
  },
});

export const deletePost = mutation({
  args: { postId: v.id("posts") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireMember(ctx);
    const post = await ctx.db.get("posts", args.postId);
    if (!post || (post.authorId !== user._id && user.role !== "admin")) {
      throw new ConvexError("Bạn không có quyền xóa bài viết này.");
    }
    const comments = await ctx.db.query("comments").withIndex("by_postId", q => q.eq("postId", post._id)).take(200);
    for (const c of comments) await ctx.db.delete("comments", c._id);
    const reactions = await ctx.db.query("reactions").withIndex("by_postId", q => q.eq("postId", post._id)).take(200);
    for (const r of reactions) await ctx.db.delete("reactions", r._id);
    const rsvps = await ctx.db.query("eventRsvps").withIndex("by_postId", q => q.eq("postId", post._id)).take(200);
    for (const r of rsvps) await ctx.db.delete("eventRsvps", r._id);

    const settings = await settingsDoc(ctx);
    const featuredIds = new Set(settings?.featuredMediaIds ?? []);
    let freedBytes = 0;
    let freedVideoBytes = 0;
    for (const mediaId of post.mediaIds) {
      const item = await ctx.db.get("media", mediaId);
      if (!item || item.postId !== post._id) continue;
      if (featuredIds.has(item._id)) {
        await ctx.db.patch("media", item._id, { postId: undefined });
      } else {
        await ctx.storage.delete(item.storageId);
        freedBytes += item.size;
        if (item.type === "video") freedVideoBytes += item.size;
        await ctx.db.delete("media", item._id);
      }
    }
    if (settings && (freedBytes > 0 || freedVideoBytes > 0)) {
      await ctx.db.patch("settings", settings._id, {
        mediaBytes: Math.max(0, settings.mediaBytes - freedBytes),
        videoBytes: Math.max(0, settings.videoBytes - freedVideoBytes),
      });
    }
    await ctx.db.delete("posts", post._id);
    return null;
  },
});

export const hidePost = mutation({
  args: { postId: v.id("posts"), reason: v.string(), expectedRevision: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const reviewer = await requireAdmin(ctx);
    const post = await ctx.db.get("posts", args.postId);
    if (!post || post.status !== "approved") throw new ConvexError("Bài viết hiện không công khai.");
    if (args.expectedRevision !== undefined && (post.revision ?? 0) !== args.expectedRevision) {
      throw new ConvexError("Nội dung đã thay đổi. Hãy xem lại bài trước khi ẩn.");
    }
    const reason = clean(args.reason, 500, "Lý do ẩn bài", { multiline: true });
    await ctx.db.patch("posts", post._id, {
      status: "rejected",
      rejectionReason: reason,
      reviewedAt: Date.now(),
    });
    await ctx.db.insert("postModeration", {
      postId: post._id, reviewerId: reviewer._id, title: post.title, decision: "hidden", reason,
    });
    return null;
  },
});

export const revokeMembership = mutation({
  args: { userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get("users", args.userId);
    if (!target || target.role !== "member") {
      throw new ConvexError("Chỉ có thể thu hồi quyền của thành viên thường.");
    }
    await ctx.db.patch("users", target._id, {
      role: "visitor",
      membershipStatus: "none",
    });
    return null;
  },
});
