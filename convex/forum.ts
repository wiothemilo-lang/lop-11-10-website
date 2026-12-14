import { getAuthUserId } from "@convex-dev/auth/server";
import { RateLimiter, MINUTE } from "@convex-dev/rate-limiter";
import { v, ConvexError } from "convex/values";
import { query, mutation, env } from "./_generated/server";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { components } from "./_generated/api";
import { mediaType, postKind, postStatus, role, membershipStatus } from "./schema";

const defaults = {
  className: "11/10",
  schoolName: "THPT Huỳnh Ngọc Huệ",
  cohort: "2025–2028",
  introText: "Một bài viết, một tấm ảnh, một kỷ niệm. Những ngày cùng nhau đều đáng được giữ lại.",
};
const MB = 1024 * 1024;
const limiter = new RateLimiter(components.rateLimiter, {
  comments: { kind: "token bucket", rate: 5, period: MINUTE, capacity: 5 },
  posts: { kind: "token bucket", rate: 3, period: MINUTE, capacity: 3 },
  uploads: { kind: "token bucket", rate: 10, period: MINUTE, capacity: 10 },
  membership: { kind: "token bucket", rate: 1, period: MINUTE, capacity: 1 },
});
const userView = v.object({ _id: v.id("users"), name: v.string(), image: v.optional(v.string()), role, membershipStatus });
const mediaView = v.object({ _id: v.id("media"), storageId: v.id("_storage"), type: mediaType, size: v.number(), url: v.union(v.string(), v.null()) });
const postView = v.object({ _id: v.id("posts"), _creationTime: v.number(), title: v.string(), body: v.string(), kind: postKind, status: postStatus, authorName: v.string(), authorImage: v.optional(v.string()), media: v.array(mediaView), youtubeUrl: v.optional(v.string()), eventAt: v.optional(v.number()), eventLocation: v.optional(v.string()), rejectionReason: v.optional(v.string()) });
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
function clean(value: string, max: number, label: string) {
  const result = value.trim();
  if (!result || result.length > max) throw new ConvexError(`${label} cần có nội dung và không quá ${max} ký tự.`);
  return result;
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
async function viewPost(ctx: QueryCtx | MutationCtx, post: Doc<"posts">) {
  const author = await ctx.db.get("users", post.authorId);
  const media = [];
  for (const id of post.mediaIds) {
    const item = await ctx.db.get("media", id);
    if (item && item.postId === post._id) media.push({ _id: item._id, storageId: item.storageId, type: item.type, size: item.size, url: await ctx.storage.getUrl(item.storageId) });
  }
  return { _id: post._id, _creationTime: post._creationTime, title: post.title, body: post.body, kind: post.kind, status: post.status, authorName: author?.name ?? "Thành viên", ...(author?.image ? { authorImage: author.image } : {}), media, ...(post.youtubeUrl ? { youtubeUrl: post.youtubeUrl } : {}), ...(post.eventAt !== undefined ? { eventAt: post.eventAt } : {}), ...(post.eventLocation ? { eventLocation: post.eventLocation } : {}), ...(post.rejectionReason ? { rejectionReason: post.rejectionReason } : {}) };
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
    for (const id of doc?.featuredMediaIds ?? []) {
      const item = await ctx.db.get("media", id);
      if (item && item.type === "image") {
        const url = await ctx.storage.getUrl(item.storageId);
        if (url) featuredMedia.push({ _id: item._id, url });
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
export const getAuthStatus = query({ args: {}, returns: v.object({ googleConfigured: v.boolean() }), handler: async () => ({ googleConfigured: Boolean(env.AUTH_GOOGLE_CLIENT_ID && env.AUTH_GOOGLE_CLIENT_SECRET) }) });
export const me = query({ args: {}, returns: v.union(v.null(), userView), handler: async ctx => {
  const user = await currentUser(ctx);
  return user ? { _id: user._id, name: user.name, ...(user.image ? { image: user.image } : {}), role: user.role, membershipStatus: user.membershipStatus } : null;
}});
export const listPosts = query({ args: { kind: v.optional(postKind) }, returns: v.array(postView), handler: async (ctx, args) => {
  const posts = args.kind ? await ctx.db.query("posts").withIndex("by_status_and_kind", q => q.eq("status", "approved").eq("kind", args.kind!)).order("desc").take(30) : await ctx.db.query("posts").withIndex("by_status", q => q.eq("status", "approved")).order("desc").take(30);
  return await Promise.all(posts.map(post => viewPost(ctx, post)));
}});
export const myPosts = query({ args: {}, returns: v.array(postView), handler: async ctx => {
  const user = await requireUser(ctx);
  const posts = await ctx.db.query("posts").withIndex("by_authorId", q => q.eq("authorId", user._id)).order("desc").take(30);
  return await Promise.all(posts.map(post => viewPost(ctx, post)));
}});
export const requestMembership = mutation({ args: { message: v.optional(v.string()) }, returns: v.null(), handler: async (ctx, args) => {
  const user = await requireUser(ctx);
  if (user.role === "member" || user.role === "admin" || user.membershipStatus === "pending") return null;
  await limiter.limit(ctx, "membership", { key: user._id, throws: true });
  if ((args.message?.length ?? 0) > 500) throw new ConvexError("Lời nhắn không quá 500 ký tự.");
  await ctx.db.insert("membershipRequests", { userId: user._id, ...(args.message?.trim() ? { message: args.message.trim() } : {}), status: "pending" });
  await ctx.db.patch("users", user._id, { membershipStatus: "pending" });
  return null;
}});
export const createPost = mutation({ args: { title: v.string(), body: v.string(), kind: postKind, mediaIds: v.optional(v.array(v.id("media"))), youtubeUrl: v.optional(v.string()), eventAt: v.optional(v.number()), eventLocation: v.optional(v.string()) }, returns: v.id("posts"), handler: async (ctx, args) => {
  const user = await requireMember(ctx);
  await limiter.limit(ctx, "posts", { key: user._id, throws: true });
  const title = clean(args.title, 160, "Tiêu đề"), body = clean(args.body, 10000, "Nội dung");
  const mediaIds = args.mediaIds ?? [];
  if (mediaIds.length > 10 || new Set(mediaIds).size !== mediaIds.length) throw new ConvexError("Mỗi bài tối đa 10 tệp khác nhau.");
  if (args.kind === "event" && (!args.eventAt || !Number.isFinite(args.eventAt) || !args.eventLocation?.trim())) throw new ConvexError("Sự kiện cần thời gian và địa điểm.");
  if (args.youtubeUrl) {
    let url: URL;
    try { url = new URL(args.youtubeUrl); } catch { throw new ConvexError("Đường dẫn video không hợp lệ."); }
    if (url.protocol !== "https:" || !["youtube.com", "www.youtube.com", "youtu.be", "m.youtube.com"].includes(url.hostname)) throw new ConvexError("Chỉ hỗ trợ đường dẫn HTTPS của YouTube.");
  }
  const items = [];
  for (const id of mediaIds) {
    const item = await ctx.db.get("media", id);
    if (!item || item.ownerId !== user._id || item.postId) throw new ConvexError("Tệp không thuộc bạn hoặc đã được gắn vào bài khác.");
    items.push(item);
  }
  const id = await ctx.db.insert("posts", { authorId: user._id, title, body, kind: args.kind, status: "pending", mediaIds, ...(args.youtubeUrl ? { youtubeUrl: args.youtubeUrl } : {}), ...(args.eventAt !== undefined ? { eventAt: args.eventAt } : {}), ...(args.eventLocation?.trim() ? { eventLocation: clean(args.eventLocation, 300, "Địa điểm") } : {}) });
  for (const item of items) await ctx.db.patch("media", item._id, { postId: id });
  return id;
}});
export const listComments = query({ args: { postId: v.id("posts") }, returns: v.array(v.object({ _id: v.id("comments"), _creationTime: v.number(), body: v.string(), authorName: v.string(), authorImage: v.optional(v.string()) })), handler: async (ctx, args) => {
  const post = await ctx.db.get("posts", args.postId);
  if (!post || post.status !== "approved") return [];
  const comments = await ctx.db.query("comments").withIndex("by_postId", q => q.eq("postId", args.postId)).order("desc").take(50);
  return await Promise.all(comments.map(async item => { const author = await ctx.db.get("users", item.authorId); return { _id: item._id, _creationTime: item._creationTime, body: item.body, authorName: author?.name ?? "Thành viên", ...(author?.image ? { authorImage: author.image } : {}) }; }));
}});
export const comment = mutation({ args: { postId: v.id("posts"), body: v.string() }, returns: v.id("comments"), handler: async (ctx, args) => {
  const user = await requireUser(ctx);
  const post = await ctx.db.get("posts", args.postId);
  if (!post || post.status !== "approved") throw new ConvexError("Bài viết chưa được công khai.");
  await limiter.limit(ctx, "comments", { key: user._id, throws: true });
  return await ctx.db.insert("comments", { postId: args.postId, authorId: user._id, body: clean(args.body, 2000, "Bình luận") });
}});
export const adminQueue = query({ args: {}, returns: v.array(postView), handler: async ctx => {
  await requireAdmin(ctx);
  const posts = await ctx.db.query("posts").withIndex("by_status", q => q.eq("status", "pending")).order("desc").take(50);
  return await Promise.all(posts.map(post => viewPost(ctx, post)));
}});
export const reviewPost = mutation({ args: { postId: v.id("posts"), approve: v.boolean(), reason: v.optional(v.string()) }, returns: v.null(), handler: async (ctx, args) => {
  await requireAdmin(ctx);
  const post = await ctx.db.get("posts", args.postId);
  if (!post || post.status !== "pending") throw new ConvexError("Bài viết không còn trong hàng chờ.");
  if (!args.approve && !args.reason?.trim()) throw new ConvexError("Hãy nêu lý do để người viết có thể chỉnh sửa.");
  await ctx.db.patch("posts", args.postId, { status: args.approve ? "approved" : "rejected", reviewedAt: Date.now(), ...(args.approve ? {} : { rejectionReason: clean(args.reason!, 500, "Lý do") }) });
  return null;
}});
export const listJoinRequests = query({ args: {}, returns: v.array(v.object({ _id: v.id("membershipRequests"), _creationTime: v.number(), name: v.string(), image: v.optional(v.string()), message: v.optional(v.string()) })), handler: async ctx => {
  await requireAdmin(ctx);
  const requests = await ctx.db.query("membershipRequests").withIndex("by_status", q => q.eq("status", "pending")).order("desc").take(50);
  return await Promise.all(requests.map(async item => { const user = await ctx.db.get("users", item.userId); return { _id: item._id, _creationTime: item._creationTime, name: user?.name ?? "Người dùng", ...(user?.image ? { image: user.image } : {}), ...(item.message ? { message: item.message } : {}) }; }));
}});
export const reviewMembership = mutation({ args: { requestId: v.id("membershipRequests"), approve: v.boolean() }, returns: v.null(), handler: async (ctx, args) => {
  await requireAdmin(ctx);
  const request = await ctx.db.get("membershipRequests", args.requestId);
  if (!request || request.status !== "pending") throw new ConvexError("Yêu cầu không còn trong hàng chờ.");
  const user = await ctx.db.get("users", request.userId);
  if (!user || user.role === "admin") throw new ConvexError("Không thể thay đổi quyền của tài khoản này.");
  await ctx.db.patch("membershipRequests", request._id, { status: args.approve ? "approved" : "rejected" });
  await ctx.db.patch("users", request.userId, { role: args.approve ? "member" : "visitor", membershipStatus: args.approve ? "approved" : "rejected" });
  return null;
}});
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
      patch.introText = clean(args.introText, 400, "Lời giới thiệu lớp");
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
      }
      patch.featuredMediaIds = args.featuredMediaIds;
    }
    await ctx.db.patch("settings", settings._id, patch);
    return null;
  },
});
export const generateUploadUrl = mutation({ args: {}, returns: v.string(), handler: async ctx => {
  const user = await requireMember(ctx);
  await limiter.limit(ctx, "uploads", { key: user._id, throws: true });
  const settings = await settingsDoc(ctx);
  if ((settings?.mediaBytes ?? 0) >= 800 * MB) throw new ConvexError("Kho ảnh/video đã đạt hạn mức của bản thử.");
  return await ctx.storage.generateUploadUrl();
}});
export const registerUpload = mutation({ args: { storageId: v.id("_storage"), type: mediaType }, returns: v.id("media"), handler: async (ctx, args) => {
  const user = await requireMember(ctx);
  const existing = await ctx.db.query("media").withIndex("by_storageId", q => q.eq("storageId", args.storageId)).unique();
  if (existing) throw new ConvexError("Tệp đã được đăng ký.");
  const file = await ctx.db.system.get("_storage", args.storageId);
  if (!file) throw new ConvexError("Không tìm thấy tệp tải lên.");
  const allowed = args.type === "image" ? ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"] : ["video/mp4", "video/webm", "video/quicktime"];
  if (!allowed.includes(file.contentType ?? "") || file.size > (args.type === "image" ? 10 : 50) * MB) throw new ConvexError("Tệp sai định dạng hoặc vượt giới hạn dung lượng.");
  const settings = await ensureSettings(ctx);
  const videoBytes = settings.videoBytes + (args.type === "video" ? file.size : 0);
  if (settings.mediaBytes + file.size > 800 * MB || videoBytes > 500 * MB) throw new ConvexError("Kho ảnh/video đã đạt hạn mức của bản thử.");
  const id = await ctx.db.insert("media", { ownerId: user._id, storageId: args.storageId, type: args.type, size: file.size });
  await ctx.db.patch("settings", settings._id, { mediaBytes: settings.mediaBytes + file.size, videoBytes });
  return id;
}});

export const deleteComment = mutation({ args: { commentId: v.id("comments") }, returns: v.null(), handler: async (ctx, args) => {
  const user = await requireUser(ctx);
  const item = await ctx.db.get("comments", args.commentId);
  if (!item || (item.authorId !== user._id && user.role !== "admin")) throw new ConvexError("Bạn không có quyền xóa bình luận này.");
  await ctx.db.delete("comments", item._id);
  return null;
}});
export const editPost = mutation({ args: { postId: v.id("posts"), title: v.string(), body: v.string() }, returns: v.null(), handler: async (ctx, args) => {
  const user = await requireMember(ctx);
  const post = await ctx.db.get("posts", args.postId);
  if (!post || (post.authorId !== user._id && user.role !== "admin")) throw new ConvexError("Bạn không có quyền sửa bài viết này.");
  await ctx.db.patch("posts", post._id, { title: clean(args.title, 160, "Tiêu đề"), body: clean(args.body, 10000, "Nội dung"), status: "pending", rejectionReason: undefined, reviewedAt: undefined });
  return null;
}});
