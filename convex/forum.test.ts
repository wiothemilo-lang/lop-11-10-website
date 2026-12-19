/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import rateLimiter from "@convex-dev/rate-limiter/test";
import schema from "./schema";
import { api, internal } from "./_generated/api";

// Test our authorization policy independently of Google's external OAuth flow.
vi.mock("@convex-dev/auth/server", () => ({
  getAuthUserId: async (ctx: { auth: { getUserIdentity: () => Promise<{ subject: string } | null> } }) => (await ctx.auth.getUserIdentity())?.subject ?? null,
}));
const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
function setup() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  return t;
}
async function users(t: ReturnType<typeof setup>) {
  return await t.run(async ctx => ({
    visitor: await ctx.db.insert("users", { name: "Khách", role: "visitor", membershipStatus: "none" }),
    member: await ctx.db.insert("users", { name: "Thành viên", role: "member", membershipStatus: "approved" }),
    admin: await ctx.db.insert("users", { name: "Admin", role: "admin", membershipStatus: "approved" }),
  }));
}
describe("class forum authorization and moderation", () => {
  it("bootstraps only the configured, Google-verified admin email", async () => {
    vi.stubEnv("ADMIN_EMAIL", "admin@class.test");
    try {
      const t = setup();
      const unverified = await t.mutation(internal.users.createUser, { method: { name: "google", profile: { id: "unverified", email: "admin@class.test", emailVerified: false, name: "Không xác minh" } } });
      const stranger = await t.mutation(internal.users.createUser, { method: { name: "google", profile: { id: "stranger", email: "other@class.test", emailVerified: true, name: "Khách" } } });
      const admin = await t.mutation(internal.users.createUser, { method: { name: "google", profile: { id: "verified", email: "admin@class.test", emailVerified: true, name: "Quản trị viên" } } });
      const rows = await t.run(async ctx => ({ unverified: await ctx.db.get("users", unverified), stranger: await ctx.db.get("users", stranger), admin: await ctx.db.get("users", admin) }));
      expect(rows.unverified?.role).toBe("visitor");
      expect(rows.stranger?.role).toBe("visitor");
      expect(rows.admin?.role).toBe("admin");
    } finally { vi.unstubAllEnvs(); }
  });
  it("allows anonymous public reads but denies writes and private queues", async () => {
    const t = setup();
    expect(await t.query(api.forum.listPosts, {})).toEqual([]);
    expect((await t.query(api.forum.getSettings, {})).className).toBe("11/10");
    await expect(t.mutation(api.forum.createPost, { title: "Bài thử", body: "Nội dung", kind: "post" })).rejects.toThrow();
    await expect(t.query(api.forum.adminQueue, {})).rejects.toThrow();
    await expect(t.mutation(api.forum.generateUploadUrl, {})).rejects.toThrow();
  });
  it("queues member posts for approval and supports admin hide/re-review, reactions, RSVP, and profile updates", async () => {
    const t = setup(), ids = await users(t);
    const visitor = t.withIdentity({ subject: ids.visitor }), member = t.withIdentity({ subject: ids.member }), admin = t.withIdentity({ subject: ids.admin });
    await expect(visitor.mutation(api.forum.createPost, { title: "Bài thử", body: "Nội dung", kind: "post" })).rejects.toThrow();
    const postId = await member.mutation(api.forum.createPost, { title: "Bài thử", body: "Nội dung", kind: "post" });
    expect(await t.query(api.forum.listPosts, {})).toEqual([]);
    expect((await member.query(api.forum.myPosts, {}))[0].status).toBe("pending");
    const queueArgs = { status: "pending" as const, paginationOpts: { numItems: 12, cursor: null } };
    await expect(visitor.query(api.forum.listModerationPosts, queueArgs)).rejects.toThrow();
    const original = (await admin.query(api.forum.listModerationPosts, queueArgs)).page[0];
    await member.mutation(api.forum.editPost, { postId, title: "Bài thử", body: "Nội dung mới" });
    await expect(admin.mutation(api.forum.reviewPost, {
      postId, approve: true, expectedRevision: original.revision,
    })).rejects.toThrow("Nội dung đã thay đổi");
    await admin.mutation(api.forum.reviewPost, { postId, approve: true, expectedRevision: 2 });
    expect((await t.query(api.forum.listPosts, {}))[0]._id).toBe(postId);
    expect((await member.query(api.forum.myPosts, {}))[0].status).toBe("approved");

    // Reactions & comments on live post
    await visitor.mutation(api.forum.toggleReaction, { postId, kind: "heart" });
    expect((await t.query(api.forum.listPosts, {}))[0].reactionCounts.heart).toBe(1);
    await visitor.mutation(api.forum.comment, { postId, body: "Chúc lớp mình vui!" });
    expect((await t.query(api.forum.listComments, { postId }))[0].authorName).toBe("Khách");

    // Admin can hide post; member editing a hidden post puts it back to pending for admin review
    await expect(member.mutation(api.forum.hidePost, { postId, reason: "Không được phép" })).rejects.toThrow();
    await admin.mutation(api.forum.hidePost, { postId, reason: "Cần chỉnh lại nội dung" });
    expect(await t.query(api.forum.listPosts, {})).toEqual([]);
    expect(await t.query(api.forum.listComments, { postId })).toEqual([]);
    await member.mutation(api.forum.editPost, { postId, title: "Đã sửa", body: "Xin duyệt lại" });
    expect((await member.query(api.forum.myPosts, {}))[0].status).toBe("pending");
    await admin.mutation(api.forum.reviewPost, { postId, approve: true, expectedRevision: 3 });
    expect((await t.query(api.forum.listPosts, {}))[0].title).toBe("Đã sửa");

    await expect(visitor.query(api.forum.listPostModeration, {})).rejects.toThrow();
    const history = await admin.query(api.forum.listPostModeration, {});
    expect(history.map(entry => entry.decision).sort()).toEqual(["approved", "approved", "hidden"]);
    expect(history.find(entry => entry.decision === "hidden")?.title).toBe("Bài thử");

    // Event RSVP & Member Profile Directory
    const eventId = await member.mutation(api.forum.createPost, {
      title: "Họp lớp cuối năm",
      body: "Hẹn nhau nhé!",
      kind: "event",
      eventAt: Date.UTC(2027, 4, 20, 10, 0),
      eventLocation: "Sân trường THPT Huỳnh Ngọc Huệ",
    });
    await admin.mutation(api.forum.reviewPost, { postId: eventId, approve: true, expectedRevision: 1 });
    expect(await visitor.mutation(api.forum.toggleEventRsvp, { postId: eventId })).toBe(true);
    const events = await t.query(api.forum.listPosts, { kind: "event" });
    expect(events[0].rsvpCount).toBe(1);
    await member.mutation(api.forum.updateProfile, { name: "Minh Anh", nickname: "Mèo", classRole: "Tổ 2", bio: "11/10 mãi đỉnh" });
    const members = await t.query(api.forum.listMembers, {});
    expect(members.find(m => m._id === ids.member)?.nickname).toBe("Mèo");
  });
  it("only admin grants membership and changes the class name", async () => {
    const t = setup(), ids = await users(t);
    const visitor = t.withIdentity({ subject: ids.visitor }), admin = t.withIdentity({ subject: ids.admin });
    await visitor.mutation(api.forum.requestMembership, { message: "Mình là thành viên lớp." });
    const [request] = await admin.query(api.forum.listJoinRequests, {});
    await expect(visitor.mutation(api.forum.reviewMembership, { requestId: request._id, approve: true })).rejects.toThrow();
    await admin.mutation(api.forum.reviewMembership, { requestId: request._id, approve: true });
    expect((await visitor.query(api.forum.me, {}))?.role).toBe("member");
    await expect(visitor.mutation(api.forum.updateSettings, { className: "12/10", schoolName: "THPT Huỳnh Ngọc Huệ", cohort: "2025–2028" })).rejects.toThrow();
    const coverFile = await t.run(ctx => ctx.storage.store(new Blob(["cover image"], { type: "image/png" })));
    const coverMediaId = await admin.mutation(api.forum.registerUpload, { storageId: coverFile, type: "image" });
    await admin.mutation(api.forum.updateSettings, { className: "12/10", schoolName: "THPT Huỳnh Ngọc Huệ", cohort: "2025–2028", introText: "Một thời áo trắng không quên.", featuredMediaIds: [coverMediaId] });
    const updated = await t.query(api.forum.getSettings, {});
    expect(updated.className).toBe("12/10");
    expect(updated.introText).toBe("Một thời áo trắng không quên.");
    expect(updated.featuredMedia).toHaveLength(1);
    expect(updated.featuredMedia[0]._id).toBe(coverMediaId);
  });
  it("checks file metadata server-side and ownership before attaching media", async () => {
    const t = setup(), ids = await users(t);
    const member = t.withIdentity({ subject: ids.member }), admin = t.withIdentity({ subject: ids.admin });
    const invalid = await t.run(ctx => ctx.storage.store(new Blob(["not an image"], { type: "text/html" })));
    await expect(member.mutation(api.forum.registerUpload, { storageId: invalid, type: "image" })).rejects.toThrow();
    const file = await t.run(ctx => ctx.storage.store(new Blob(["image bytes"], { type: "image/png" })));
    const mediaId = await member.mutation(api.forum.registerUpload, { storageId: file, type: "image" });
    await expect(admin.mutation(api.forum.createPost, { title: "Không sở hữu", body: "Nội dung", kind: "album", mediaIds: [mediaId] })).rejects.toThrow();
    await expect(member.mutation(api.forum.registerUpload, { storageId: file, type: "image" })).rejects.toThrow();
  });
  it("frees storage files and counters when a post is deleted, but keeps featured photos", async () => {
    const t = setup(), ids = await users(t);
    const member = t.withIdentity({ subject: ids.member }), admin = t.withIdentity({ subject: ids.admin });
    const postFile = await t.run(ctx => ctx.storage.store(new Blob(["post photo"], { type: "image/png" })));
    const featuredFile = await t.run(ctx => ctx.storage.store(new Blob(["featured photo"], { type: "image/png" })));
    const postMedia = await member.mutation(api.forum.registerUpload, { storageId: postFile, type: "image" });
    const featuredMedia = await admin.mutation(api.forum.registerUpload, { storageId: featuredFile, type: "image" });
    await admin.mutation(api.forum.updateSettings, {
      className: "11/10",
      schoolName: "THPT Huỳnh Ngọc Huệ",
      cohort: "2025–2028",
      featuredMediaIds: [featuredMedia],
    });
    const postId = await member.mutation(api.forum.createPost, {
      title: "Có ảnh",
      body: "Nội dung",
      kind: "album",
      mediaIds: [postMedia],
    });
    await member.mutation(api.forum.deletePost, { postId });

    expect(await t.run(ctx => ctx.db.system.get("_storage", postFile))).toBeNull();
    expect(await t.run(ctx => ctx.db.get("media", postMedia))).toBeNull();
    expect(await t.run(ctx => ctx.db.system.get("_storage", featuredFile))).not.toBeNull();
    const settings = await t.run(ctx =>
      ctx.db.query("settings").withIndex("by_key", q => q.eq("key", "class")).unique(),
    );
    expect(settings?.mediaBytes).toBe("featured photo".length);
  });
});
