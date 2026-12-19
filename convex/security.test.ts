/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import rateLimiter from "@convex-dev/rate-limiter/test";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  normalizeAllowedOrigin,
  resolveAllowedRedirectOrigins,
} from "./auth";
import {
  isVerifiedAdminEmail,
  sanitizeDisplayName,
  sanitizeProfileImageUrl,
} from "./users";

vi.mock("@convex-dev/auth/server", async importOriginal => {
  const actual = await importOriginal<typeof import("@convex-dev/auth/server")>();
  return {
    ...actual,
    getAuthUserId: async (ctx: {
      auth: { getUserIdentity: () => Promise<{ subject: string } | null> };
    }) => (await ctx.auth.getUserIdentity())?.subject ?? null,
  };
});

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

function setup() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  return t;
}

async function seedActors(t: ReturnType<typeof setup>) {
  return await t.run(async ctx => ({
    visitor: await ctx.db.insert("users", {
      name: "Khách A",
      role: "visitor",
      membershipStatus: "none",
    }),
    visitorB: await ctx.db.insert("users", {
      name: "Khách B",
      role: "visitor",
      membershipStatus: "none",
    }),
    memberA: await ctx.db.insert("users", {
      name: "Thành viên A",
      role: "member",
      membershipStatus: "approved",
    }),
    memberB: await ctx.db.insert("users", {
      name: "Thành viên B",
      role: "member",
      membershipStatus: "approved",
    }),
    admin: await ctx.db.insert("users", {
      name: "Quản trị viên",
      role: "admin",
      membershipStatus: "approved",
    }),
  }));
}

async function storeBlob(
  t: ReturnType<typeof setup>,
  content: BlobPart,
  type: string
): Promise<Id<"_storage">> {
  return await t.run(ctx => ctx.storage.store(new Blob([content], { type })));
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("1. Auth, OAuth redirect origins, and admin bootstrap security", () => {
  it("requires a server-verified, username-bound, one-use signup ticket when enabled", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "test-secret");
    const siteverify = vi.fn()
      .mockResolvedValueOnce(Response.json({ success: false }))
      .mockResolvedValueOnce(Response.json({ success: true }));
    vi.stubGlobal("fetch", siteverify);
    const t = setup();
    const username = "lop1110test";
    const password = "short";

    await expect(t.mutation(api.auth.signUpWithUsernamePassword, {
      username, password,
    })).rejects.toThrow("hoàn tất xác minh");
    await expect(t.action(api.auth.verifySignupChallenge, {
      username, challenge: "test-rejected-challenge",
    })).rejects.toThrow("Không thể xác minh");
    const signupToken = await t.action(api.auth.verifySignupChallenge, {
      username, challenge: "test-accepted-challenge",
    });
    expect(siteverify).toHaveBeenCalledTimes(2);
    await expect(t.mutation(api.auth.signUpWithUsernamePassword, {
      username: "anotheraccount", password, signupToken,
    })).rejects.toThrow("không hợp lệ");
    expect(await t.mutation(api.auth.signUpWithUsernamePassword, { username, password, signupToken }))
      .toMatchObject({ status: "error", userError: { error: "PASSWORD_TOO_SHORT" } });
    await expect(t.mutation(api.auth.signUpWithUsernamePassword, {
      username, password, signupToken,
    })).rejects.toThrow("không hợp lệ");
  });

  it("normalizes SITE_URL into bare origins and blocks open-redirect/malformed origins", () => {
    expect(normalizeAllowedOrigin("https://lop1110.vercel.app/callback?foo=1")).toBe(
      "https://lop1110.vercel.app"
    );
    expect(normalizeAllowedOrigin("http://localhost:3000/any")).toBe(
      "http://localhost:3000"
    );
    expect(normalizeAllowedOrigin("http://127.0.0.1:3000")).toBe(
      "http://127.0.0.1:3000"
    );

    const rejected = [
      undefined,
      null,
      "",
      "not-a-url",
      "http://lop1110.vercel.app",
      "http://127.0.0.1.evil.com",
      "javascript:alert(1)",
      "data:text/html,hi",
      "https://user:pass@lop1110.vercel.app",
      "https://lop1110.vercel.app@evil.com",
      "https://lop1110.vercel.app\\@evil.com",
      "https://lop1110.vercel.app\r\n",
      `https://${"a".repeat(500)}.com`,
    ];
    for (const candidate of rejected) {
      expect(normalizeAllowedOrigin(candidate), String(candidate)).toBeNull();
    }

    expect(resolveAllowedRedirectOrigins(undefined)).toEqual(["http://localhost:3000"]);
    expect(resolveAllowedRedirectOrigins("javascript:alert(1), http://evil.com")).toEqual([
      "http://localhost:3000",
    ]);
    expect(
      resolveAllowedRedirectOrigins(
        "https://lop1110.vercel.app/path, https://lop1110.vercel.app, http://evil.com"
      )
    ).toEqual(["https://lop1110.vercel.app"]);
  });

  it("sanitizes OAuth display names and profile picture URLs strictly", () => {
    expect(sanitizeDisplayName("  Nguyễn\u200B Minh\u202E Anh\u0000\u0007  ")).toBe(
      "Nguyễn Minh Anh"
    );
    expect(sanitizeDisplayName("\u0000\u200B\uFEFF\u202E   ")).toBe("Thành viên");
    expect(sanitizeDisplayName("A".repeat(200)).length).toBe(100);

    expect(
      sanitizeProfileImageUrl("https://lh3.googleusercontent.com/a/photo.jpg")
    ).toBe("https://lh3.googleusercontent.com/a/photo.jpg");

    const badAvatars = [
      "javascript:alert(1)",
      "data:image/svg+xml,<svg onload=alert(1)>",
      "vbscript:msgbox(1)",
      "http://lh3.googleusercontent.com/a/photo.jpg",
      "https://user:pass@lh3.googleusercontent.com/a/photo.jpg",
      "https://lh3.googleusercontent.com@evil.com/a.jpg",
      "https://lh3.googleusercontent.com:8443/a.jpg",
      "https://lh3.googleusercontent.com/a.jpg\u0000",
      `https://lh3.googleusercontent.com/${"a".repeat(1000)}`,
    ];
    for (const url of badAvatars) {
      expect(sanitizeProfileImageUrl(url), url).toBeUndefined();
    }
  });

  it("blocks unverified, whitespace, control-char, and homograph tricks in ADMIN_EMAIL bootstrap", async () => {
    vi.stubEnv("ADMIN_EMAIL", "admin@klass.test");

    expect(
      isVerifiedAdminEmail(
        { email: "admin@klass.test", emailVerified: false },
        "admin@klass.test"
      )
    ).toBe(false);
    expect(
      isVerifiedAdminEmail(
        { email: "admin@klass.test", emailVerified: undefined as unknown as boolean },
        "admin@klass.test"
      )
    ).toBe(false);
    expect(
      isVerifiedAdminEmail(
        { email: " admin@klass.test ", emailVerified: true },
        "admin@klass.test"
      )
    ).toBe(false);
    expect(
      isVerifiedAdminEmail(
        { email: "admin\u200B@klass.test", emailVerified: true },
        "admin@klass.test"
      )
    ).toBe(false);
    expect(
      isVerifiedAdminEmail(
        { email: "admin@klass.test\u0000", emailVerified: true },
        "admin@klass.test"
      )
    ).toBe(false);
    // Kelvin sign (U+212A) lowercases to 'k' under Unicode case-folding; must be rejected.
    expect(
      isVerifiedAdminEmail(
        { email: "admin@\u212Alass.test", emailVerified: true },
        "admin@klass.test"
      )
    ).toBe(false);
    // Exact ASCII case-insensitive match with emailVerified === true succeeds.
    expect(
      isVerifiedAdminEmail(
        { email: "ADMIN@KLASS.TEST", emailVerified: true },
        "admin@klass.test"
      )
    ).toBe(true);

    const t = setup();
    const attackerId = await t.mutation(internal.users.createUser, {
      method: {
        name: "google",
        profile: {
          id: "g-attacker",
          email: " admin@klass.test ",
          emailVerified: true,
          name: "Admin\u202E\u0000Fake",
          picture: "javascript:alert(1)",
        },
      },
    });
    const attacker = await t.run(ctx => ctx.db.get("users", attackerId));
    expect(attacker?.role).toBe("visitor");
    expect(attacker?.membershipStatus).toBe("none");
    expect(attacker?.name).toBe("AdminFake");
    expect(attacker?.image).toBeUndefined();

    // Unverified onSignIn must NOT escalate an existing visitor to admin.
    await t.mutation(internal.users.onSignIn, {
      method: {
        name: "google",
        profile: {
          id: "g-attacker",
          email: "admin@klass.test",
          emailVerified: false,
          name: "Attacker",
        },
      },
      userId: attackerId,
    });
    expect((await t.run(ctx => ctx.db.get("users", attackerId)))?.role).toBe("visitor");

    // Legitimate verified admin email upgrades on onSignIn.
    await t.mutation(internal.users.onSignIn, {
      method: {
        name: "google",
        profile: {
          id: "g-admin",
          email: "ADMIN@KLASS.TEST",
          emailVerified: true,
          name: "Real Admin",
        },
      },
      userId: attackerId,
    });
    const promoted = await t.run(ctx => ctx.db.get("users", attackerId));
    expect(promoted?.role).toBe("admin");
    expect(promoted?.membershipStatus).toBe("approved");
  });
});

describe("2. Injection resistance, control-char stripping, and input bounds", () => {
  it("treats SQLi, NoSQL operator strings, and prototype pollution keys as inert data", async () => {
    const t = setup();
    const ids = await seedActors(t);
    const member = t.withIdentity({ subject: ids.memberA });

    const sqliTitle = `' OR '1'='1"; DROP TABLE users;--`;
    const nosqlAndProtoBody = `{"$ne": null} {"$gt": ""} __proto__ constructor prototype`;

    await member.mutation(api.forum.createPost, {
      title: sqliTitle,
      body: nosqlAndProtoBody,
      kind: "post",
    });

    const posts = await member.query(api.forum.myPosts, {});
    expect(posts).toHaveLength(1);
    expect(posts[0].title).toBe(sqliTitle);
    expect(posts[0].body).toBe(nosqlAndProtoBody);

    // Ensure Object.prototype was never polluted.
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    // Convex runtime argument validator rejects NoSQL operator objects passed for string args.
    await expect(
      member.mutation(api.forum.createPost, {
        title: { $ne: null } as unknown as string,
        body: "Valid body",
        kind: "post",
      })
    ).rejects.toThrow();

    // Unexpected extra arguments (including prototype keys) are rejected by validators.
    const extraArgs: Record<string, unknown> = {
      title: "Hợp lệ",
      body: "Nội dung",
      kind: "post",
      status: "approved",
    };
    await expect(
      member.mutation(api.forum.createPost, extraArgs as never)
    ).rejects.toThrow();
  });

  it("strips null bytes, C0/C1 control chars, and Bidi overrides across all text inputs and enforces bounds", async () => {
    const t = setup();
    const ids = await seedActors(t);
    const visitor = t.withIdentity({ subject: ids.visitor });
    const member = t.withIdentity({ subject: ids.memberA });
    const admin = t.withIdentity({ subject: ids.admin });

    // Input made solely of null bytes / control / Bidi chars is rejected as empty.
    await expect(
      member.mutation(api.forum.createPost, {
        title: "\u0000\u0007\u001b\u007f\u202e   ",
        body: "Nội dung hợp lệ",
        kind: "post",
      })
    ).rejects.toThrow();

    // Control chars and Bidi overrides are stripped from title, body, eventLocation, comments, rejectionReason, settings, and join message.
    const validEventAt = Date.UTC(2026, 4, 20, 8, 0, 0);
    const postId = await member.mutation(api.forum.createPost, {
      title: "Họp\u0000 lớp\u202E\n11/10",
      body: "Dòng 1\u0000\u0007\r\nDòng 2\u2066",
      kind: "event",
      eventAt: validEventAt,
      eventLocation: "Sân\u0000 trường\u001b\tTHPT",
    });

    await admin.mutation(api.forum.reviewPost, {
      postId, approve: false, expectedRevision: 1,
      reason: "Cần\u0000 bổ sung\u202e giờ hẹn",
    });
    const rejectedMine = await member.query(api.forum.myPosts, {});
    expect(rejectedMine[0].title).toBe("Họp lớp 11/10");
    expect(rejectedMine[0].body).toBe("Dòng 1\nDòng 2");
    expect(rejectedMine[0].eventLocation).toBe("Sân trường THPT");
    expect(rejectedMine[0].rejectionReason).toBe("Cần bổ sung giờ hẹn");

    await member.mutation(api.forum.editPost, {
      postId,
      title: "Họp lớp\u0000 11/10 mới",
      body: "Nội dung\u0008 mới",
    });
    await admin.mutation(api.forum.reviewPost, { postId, approve: true, expectedRevision: 2 });

    await visitor.mutation(api.forum.comment, {
      postId,
      body: "Hẹn\u0000 gặp\u202e mọi người!",
    });
    const comments = await t.query(api.forum.listComments, { postId });
    expect(comments[0].body).toBe("Hẹn gặp mọi người!");

    await visitor.mutation(api.forum.requestMembership, {
      message: "Em\u0000 tên Nam\u202e",
    });
    const [req] = await admin.query(api.forum.listJoinRequests, {});
    expect(req.message).toBe("Em tên Nam");

    await admin.mutation(api.forum.updateSettings, {
      className: "11/10\u0000",
      schoolName: "THPT\u0007 Huỳnh Ngọc Huệ",
      cohort: "2025–2028\u202e",
      introText: "Xin\u0000 chào\u001b",
    });
    const settings = await t.query(api.forum.getSettings, {});
    expect(settings.className).toBe("11/10");
    expect(settings.schoolName).toBe("THPT Huỳnh Ngọc Huệ");
    expect(settings.cohort).toBe("2025–2028");
    expect(settings.introText).toBe("Xin chào");

    // Strict length & eventAt bounds.
    await expect(
      member.mutation(api.forum.createPost, {
        title: "x".repeat(161),
        body: "Hợp lệ",
        kind: "post",
      })
    ).rejects.toThrow();
    await expect(
      member.mutation(api.forum.createPost, {
        title: "Hợp lệ",
        body: "x".repeat(10001),
        kind: "post",
      })
    ).rejects.toThrow();
    await expect(
      visitor.mutation(api.forum.comment, { postId, body: "x".repeat(2001) })
    ).rejects.toThrow();

    for (const badEventAt of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Date.UTC(1999, 11, 31),
      Date.UTC(2100, 0, 2),
    ]) {
      await expect(
        member.mutation(api.forum.createPost, {
          title: "Sự kiện lỗi",
          body: "Nội dung",
          kind: "event",
          eventAt: badEventAt,
          eventLocation: "Sân trường",
        })
      ).rejects.toThrow();
    }
    await expect(
      member.mutation(api.forum.createPost, {
        title: "Thiếu địa điểm",
        body: "Nội dung",
        kind: "event",
        eventAt: validEventAt,
      })
    ).rejects.toThrow();
  });
});

describe("3. XSS & YouTube URL spoofing defense", () => {
  it("blocks malicious/spoofed YouTube URLs and normalizes valid YouTube URLs", async () => {
    const t = setup();
    const ids = await seedActors(t);
    const member = t.withIdentity({ subject: ids.memberA });

    const maliciousUrls = [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "http://www.youtube.com/watch?v=abc",
      "https://evil.com/youtube.com",
      "https://youtube.com.evil.com/watch?v=abc",
      "https://evil-youtube.com/watch?v=abc",
      "https://youtube.com@evil.com/watch?v=abc",
      "https://user:pass@www.youtube.com/watch?v=abc",
      "https://@www.youtube.com/watch?v=abc",
      "https://www.youtube.com\\@evil.com/watch?v=abc",
      "https://www.youtube.com:8443/watch?v=abc",
      "https://www.youtube.com/watch?v=abc\u0000",
      `https://www.youtube.com/watch?v=${"a".repeat(500)}`,
    ];

    for (const youtubeUrl of maliciousUrls) {
      await expect(
        member.mutation(api.forum.createPost, {
          title: "Video test",
          body: "Nội dung",
          kind: "post",
          youtubeUrl,
        }),
        youtubeUrl
      ).rejects.toThrow();
    }

    // Markup and script links in user text are refused on the server.
    await expect(
      member.mutation(api.forum.createPost, {
        title: `<script>alert(1)</script><img src=x onerror=alert(1)>`,
        body: "Nội dung",
        kind: "post",
      }),
    ).rejects.toThrow();
    await expect(
      member.mutation(api.forum.createPost, {
        title: "Bài thử",
        body: `<svg onload=alert(1)>`,
        kind: "post",
      }),
    ).rejects.toThrow();

    const postId = await member.mutation(api.forum.createPost, {
      title: "Video hợp lệ",
      body: "a < b và 1 < 2 là phép so sánh bình thường",
      kind: "post",
      youtubeUrl: "HTTPS://WWW.YOUTUBE.COM:443/watch?v=dQw4w9WgXcQ",
    });
    await expect(
      member.mutation(api.forum.comment, { postId, body: "<iframe src=x>" }),
    ).rejects.toThrow();

    const [post] = await member.query(api.forum.myPosts, {});
    expect(post.youtubeUrl).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(post.title).toBe("Video hợp lệ");
  });

  it("strips invisible characters and rejects content that is only invisible", async () => {
    const t = setup();
    const ids = await seedActors(t);
    const member = t.withIdentity({ subject: ids.memberA });

    await expect(
      member.mutation(api.forum.createPost, {
        title: "\u200B\u200B\uFEFF",
        body: "Nội dung",
        kind: "post",
      }),
    ).rejects.toThrow();

    const postId = await member.mutation(api.forum.createPost, {
      title: "B\u200Biết \uFEFFnói",
      body: "Nội dung bình thường",
      kind: "post",
    });
    const [post] = await member.query(api.forum.myPosts, {});
    expect(post._id).toBe(postId);
    expect(post.title).toBe("Biết nói");
  });

  it("strips unsafe legacy/tampered URLs on the read path (defense-in-depth)", async () => {
    const t = setup();
    const tampered = await t.run(async ctx => {
      const userId = await ctx.db.insert("users", {
        name: "Bad\u0000User",
        image: "javascript:alert(1)",
        role: "member",
        membershipStatus: "approved",
      });
      const postId = await ctx.db.insert("posts", {
        authorId: userId,
        title: "Legacy post",
        body: "Body",
        kind: "post",
        status: "approved",
        mediaIds: [],
        youtubeUrl: "https://youtube.com@evil.com/phish",
        rejectionReason: "Secret internal note",
      });
      await ctx.db.insert("comments", {
        postId,
        authorId: userId,
        body: "Hello",
      });
      return { userId, postId };
    });

    const [post] = await t.query(api.forum.listPosts, {});
    expect(post.youtubeUrl).toBeUndefined();
    expect(post.authorImage).toBeUndefined();
    expect(post.authorName).toBe("BadUser");
    expect(post.rejectionReason).toBeUndefined();

    const [comment] = await t.query(api.forum.listComments, { postId: tampered.postId });
    expect(comment.authorImage).toBeUndefined();
    expect(comment.authorName).toBe("BadUser");

    const me = await t.withIdentity({ subject: tampered.userId }).query(api.forum.me, {});
    expect(me?.image).toBeUndefined();
    expect(me?.name).toBe("BadUser");
  });
});

describe("4. Broken access control, RBAC matrix, IDOR, and zero PII leaks", () => {
  it("enforces full anonymous / visitor / member / admin RBAC matrix across all endpoints", async () => {
    const t = setup();
    const ids = await seedActors(t);
    const visitor = t.withIdentity({ subject: ids.visitor });
    const memberA = t.withIdentity({ subject: ids.memberA });
    const memberB = t.withIdentity({ subject: ids.memberB });
    const admin = t.withIdentity({ subject: ids.admin });

    const blob = await storeBlob(t, "png-bytes", "image/png");
    const mediaId = await memberA.mutation(api.forum.registerUpload, {
      storageId: blob,
      type: "image",
    });
    const postId = await memberA.mutation(api.forum.createPost, {
      title: "Bài của A",
      body: "Nội dung A",
      kind: "post",
      mediaIds: [mediaId],
    });
    await visitor.mutation(api.forum.requestMembership, { message: "Xin vào lớp" });
    const [joinReq] = await admin.query(api.forum.listJoinRequests, {});

    // Anonymous: public reads succeed, all private queries & mutations denied.
    expect(await t.query(api.forum.me, {})).toBeNull();
    expect(await t.query(api.forum.listPosts, {})).toHaveLength(0);
    expect((await t.query(api.forum.getSettings, {})).className).toBe("11/10");
    expect(await t.query(api.forum.getAuthStatus, {})).toEqual({
      googleConfigured: false,
      passwordEnabled: true,
      signupChallengeRequired: false,
    });
    await expect(t.query(api.forum.myPosts, {})).rejects.toThrow();
    await expect(t.query(api.forum.adminQueue, {})).rejects.toThrow();
    await expect(t.query(api.forum.listJoinRequests, {})).rejects.toThrow();
    await expect(t.mutation(api.forum.requestMembership, {})).rejects.toThrow();
    await expect(
      t.mutation(api.forum.createPost, { title: "X", body: "Y", kind: "post" })
    ).rejects.toThrow();
    await expect(
      t.mutation(api.forum.editPost, { postId, title: "X", body: "Y" })
    ).rejects.toThrow();
    await expect(t.mutation(api.forum.comment, { postId, body: "Hi" })).rejects.toThrow();
    await expect(t.mutation(api.forum.generateUploadUrl, {})).rejects.toThrow();
    await expect(
      t.mutation(api.forum.registerUpload, { storageId: blob, type: "image" })
    ).rejects.toThrow();
    await expect(
      t.mutation(api.forum.discardInvalidUpload, { storageId: blob })
    ).rejects.toThrow();
    await expect(
      t.mutation(api.forum.reviewPost, { postId, approve: true, expectedRevision: 2 })
    ).rejects.toThrow();
    await expect(
      t.mutation(api.forum.reviewMembership, { requestId: joinReq._id, approve: true })
    ).rejects.toThrow();
    await expect(
      t.mutation(api.forum.updateSettings, {
        className: "12/10",
        schoolName: "School",
        cohort: "2025",
      })
    ).rejects.toThrow();

    // Visitor: denied member & admin actions.
    await expect(
      visitor.mutation(api.forum.createPost, { title: "X", body: "Y", kind: "post" })
    ).rejects.toThrow();
    await expect(
      visitor.mutation(api.forum.editPost, { postId, title: "X", body: "Y" })
    ).rejects.toThrow();
    await expect(visitor.mutation(api.forum.generateUploadUrl, {})).rejects.toThrow();
    await expect(
      visitor.mutation(api.forum.discardInvalidUpload, { storageId: blob })
    ).rejects.toThrow();
    await expect(visitor.query(api.forum.adminQueue, {})).rejects.toThrow();
    await expect(visitor.query(api.forum.listJoinRequests, {})).rejects.toThrow();
    await expect(
      visitor.mutation(api.forum.reviewPost, { postId, approve: true, expectedRevision: 2 })
    ).rejects.toThrow();
    await expect(
      visitor.mutation(api.forum.reviewMembership, {
        requestId: joinReq._id,
        approve: true,
      })
    ).rejects.toThrow();
    await expect(
      visitor.mutation(api.forum.updateSettings, {
        className: "12/10",
        schoolName: "School",
        cohort: "2025",
      })
    ).rejects.toThrow();

    // Member: denied admin actions.
    await expect(memberB.query(api.forum.adminQueue, {})).rejects.toThrow();
    await expect(memberB.query(api.forum.listJoinRequests, {})).rejects.toThrow();
    await expect(
      memberB.mutation(api.forum.reviewPost, { postId, approve: true, expectedRevision: 2 })
    ).rejects.toThrow();
    await expect(
      memberB.mutation(api.forum.reviewMembership, {
        requestId: joinReq._id,
        approve: true,
      })
    ).rejects.toThrow();
    await expect(
      memberB.mutation(api.forum.updateSettings, {
        className: "12/10",
        schoolName: "School",
        cohort: "2025",
      })
    ).rejects.toThrow();
  });

  it("blocks cross-user IDOR on posts, comments, media ownership/reuse, and unapproved post access", async () => {
    const t = setup();
    const ids = await seedActors(t);
    const visitorA = t.withIdentity({ subject: ids.visitor });
    const visitorB = t.withIdentity({ subject: ids.visitorB });
    const memberA = t.withIdentity({ subject: ids.memberA });
    const memberB = t.withIdentity({ subject: ids.memberB });
    const admin = t.withIdentity({ subject: ids.admin });

    // Member A uploads an image.
    const imgA = await storeBlob(t, "img-a", "image/png");
    const mediaA = await memberA.mutation(api.forum.registerUpload, {
      storageId: imgA,
      type: "image",
    });

    // IDOR: Member B cannot steal Member A's uploaded mediaId.
    await expect(
      memberB.mutation(api.forum.createPost, {
        title: "Trộm ảnh",
        body: "Nội dung",
        kind: "album",
        mediaIds: [mediaA],
      })
    ).rejects.toThrow();

    // Member A creates Post 1 with mediaA.
    const post1 = await memberA.mutation(api.forum.createPost, {
      title: "Bài 1",
      body: "Nội dung 1",
      kind: "album",
      mediaIds: [mediaA],
    });

    // Media reuse: Member A cannot re-attach already-attached mediaA to Post 2.
    await expect(
      memberA.mutation(api.forum.createPost, {
        title: "Bài 2 tái sử dụng ảnh",
        body: "Nội dung 2",
        kind: "album",
        mediaIds: [mediaA],
      })
    ).rejects.toThrow();

    // Cross-user post edit & delete: Member B cannot edit or delete Member A's post.
    await expect(
      memberB.mutation(api.forum.editPost, {
        postId: post1,
        title: "Sửa lén",
        body: "Bị chiếm quyền",
      })
    ).rejects.toThrow();
    await expect(
      memberB.mutation(api.forum.deletePost, { postId: post1 })
    ).rejects.toThrow();

    await admin.mutation(api.forum.reviewPost, { postId: post1, approve: true, expectedRevision: 1 });

    // Admin hides post1 without reason -> rejected by validation.
    await expect(
      admin.mutation(api.forum.hidePost, { postId: post1, reason: "   " })
    ).rejects.toThrow();
    // Admin hides with reason -> cannot comment/react on hidden post, listComments returns [], cannot reviewPost while rejected.
    await admin.mutation(api.forum.hidePost, {
      postId: post1,
      reason: "Bổ sung mô tả",
    });
    await expect(
      visitorA.mutation(api.forum.comment, { postId: post1, body: "Bình luận bài bị ẩn" })
    ).rejects.toThrow();
    await expect(
      visitorA.mutation(api.forum.toggleReaction, { postId: post1, kind: "heart" })
    ).rejects.toThrow();
    expect(await t.query(api.forum.listComments, { postId: post1 })).toEqual([]);
    await expect(
      admin.mutation(api.forum.reviewPost, { postId: post1, approve: true, expectedRevision: 2 })
    ).rejects.toThrow();

    // Member A editing a hidden post resets it to pending (cannot bypass admin hide).
    await memberA.mutation(api.forum.editPost, {
      postId: post1,
      title: "Bài 1 đã chỉnh",
      body: "Nội dung đã bổ sung",
    });
    await expect(
      visitorA.mutation(api.forum.comment, { postId: post1, body: "Chưa duyệt lại" })
    ).rejects.toThrow();
    await admin.mutation(api.forum.reviewPost, { postId: post1, approve: true, expectedRevision: 2 });

    const commentId = await visitorA.mutation(api.forum.comment, {
      postId: post1,
      body: "Bình luận của A",
    });
    // Cross-user comment delete: Visitor B and Member B cannot delete Visitor A's comment.
    await expect(
      visitorB.mutation(api.forum.deleteComment, { commentId })
    ).rejects.toThrow();
    await expect(
      memberB.mutation(api.forum.deleteComment, { commentId })
    ).rejects.toThrow();
    // Author can delete own comment.
    await visitorA.mutation(api.forum.deleteComment, { commentId });

    // Admin can delete any user's comment.
    const commentId2 = await visitorB.mutation(api.forum.comment, {
      postId: post1,
      body: "Bình luận của B",
    });
    await admin.mutation(api.forum.deleteComment, { commentId: commentId2 });
    expect(await t.query(api.forum.listComments, { postId: post1 })).toEqual([]);
  });

  it("prevents duplicate pending membership request spam and blocks demoting admin/member", async () => {
    const t = setup();
    const ids = await seedActors(t);
    const visitor = t.withIdentity({ subject: ids.visitor });
    const admin = t.withIdentity({ subject: ids.admin });

    await visitor.mutation(api.forum.requestMembership, { message: "Lần 1" });
    await visitor.mutation(api.forum.requestMembership, { message: "Lần 2" });

    // Even if users.membershipStatus is desynced to "none", by_userId index blocks duplicates.
    await t.run(ctx => ctx.db.patch("users", ids.visitor, { membershipStatus: "none" }));
    await visitor.mutation(api.forum.requestMembership, { message: "Lần 3 desync" });

    const pendingRequests = await t.run(ctx =>
      ctx.db
        .query("membershipRequests")
        .withIndex("by_userId", q => q.eq("userId", ids.visitor))
        .collect()
    );
    expect(pendingRequests).toHaveLength(1);
    expect((await t.run(ctx => ctx.db.get("users", ids.visitor)))?.membershipStatus).toBe(
      "pending"
    );

    // Even if a malicious/legacy pending request points at an admin or member, reviewMembership refuses to demote/alter them.
    const bogusAdminReq = await t.run(ctx =>
      ctx.db.insert("membershipRequests", { userId: ids.admin, status: "pending" })
    );
    const bogusMemberReq = await t.run(ctx =>
      ctx.db.insert("membershipRequests", { userId: ids.memberA, status: "pending" })
    );

    await expect(
      admin.mutation(api.forum.reviewMembership, {
        requestId: bogusAdminReq,
        approve: false,
      })
    ).rejects.toThrow();
    await expect(
      admin.mutation(api.forum.reviewMembership, {
        requestId: bogusAdminReq,
        approve: true,
      })
    ).rejects.toThrow();
    await expect(
      admin.mutation(api.forum.reviewMembership, {
        requestId: bogusMemberReq,
        approve: false,
      })
    ).rejects.toThrow();

    expect((await t.run(ctx => ctx.db.get("users", ids.admin)))?.role).toBe("admin");
    expect((await t.run(ctx => ctx.db.get("users", ids.memberA)))?.role).toBe("member");
  });

  it("leaks zero PII or internal fields in public queries", async () => {
    const t = setup();
    const ids = await seedActors(t);
    const member = t.withIdentity({ subject: ids.memberA });

    const postId = await member.mutation(api.forum.createPost, {
      title: "Công khai",
      body: "Nội dung công khai",
      kind: "post",
    });
    await t.withIdentity({ subject: ids.admin }).mutation(api.forum.reviewPost, { postId, approve: true, expectedRevision: 1 });
    await member.mutation(api.forum.comment, { postId, body: "Chào lớp!" });

    const [post] = await t.query(api.forum.listPosts, {});
    expect("authorId" in post).toBe(false);
    expect("reviewedAt" in post).toBe(false);
    expect("email" in post).toBe(false);

    const [comment] = await t.query(api.forum.listComments, { postId });
    expect("authorId" in comment).toBe(false);
    expect("email" in comment).toBe(false);

    const settings = await t.query(api.forum.getSettings, {});
    expect("mediaBytes" in settings).toBe(false);
    expect("videoBytes" in settings).toBe(false);
    expect("key" in settings).toBe(false);

    const authStatus = await t.query(api.forum.getAuthStatus, {});
    expect(Object.keys(authStatus).sort()).toEqual(["googleConfigured", "passwordEnabled", "signupChallengeRequired"]);
  });
});

describe("5. Upload validation, _storage cleanup, quotas, and rate limiting", () => {
  it("blocks SVG/HTML/JS/0-byte/oversized/type-mismatched uploads and deletes rejected blobs from _storage", async () => {
    const t = setup();
    const ids = await seedActors(t);
    const member = t.withIdentity({ subject: ids.memberA });
    const memberB = t.withIdentity({ subject: ids.memberB });

    const svgId = await storeBlob(t, `<svg onload="alert(1)"/>`, "image/svg+xml");
    const htmlId = await storeBlob(t, `<script>alert(1)</script>`, "text/html");
    const jsId = await storeBlob(t, `alert(1)`, "application/javascript");
    const emptyId = await storeBlob(t, "", "image/png");
    const videoBlob = await storeBlob(t, "mp4-bytes", "video/mp4");
    const oversizedImage = await storeBlob(
      t,
      new Uint8Array(10 * 1024 * 1024 + 1),
      "image/png"
    );

    await expect(
      member.mutation(api.forum.registerUpload, { storageId: svgId, type: "image" })
    ).rejects.toThrow();
    await expect(
      member.mutation(api.forum.registerUpload, { storageId: htmlId, type: "image" })
    ).rejects.toThrow();
    await expect(
      member.mutation(api.forum.registerUpload, { storageId: jsId, type: "video" })
    ).rejects.toThrow();
    await expect(
      member.mutation(api.forum.registerUpload, { storageId: emptyId, type: "image" })
    ).rejects.toThrow();
    await expect(
      member.mutation(api.forum.registerUpload, { storageId: videoBlob, type: "image" })
    ).rejects.toThrow();
    await expect(
      member.mutation(api.forum.registerUpload, {
        storageId: oversizedImage,
        type: "image",
      })
    ).rejects.toThrow();

    // discardInvalidUpload commits _storage deletion for rejected invalid/oversized/0-byte blobs.
    for (const badStorageId of [svgId, htmlId, emptyId, oversizedImage]) {
      expect(
        await member.mutation(api.forum.discardInvalidUpload, { storageId: badStorageId })
      ).toBe(true);
      expect(await t.run(ctx => ctx.db.system.get("_storage", badStorageId))).toBeNull();
    }

    // discardInvalidUpload MUST NOT delete valid unregistered in-flight blobs or registered media.
    const validInFlight = await storeBlob(t, "good-png", "image/png");
    expect(
      await memberB.mutation(api.forum.discardInvalidUpload, { storageId: validInFlight })
    ).toBe(false);
    expect(await t.run(ctx => ctx.db.system.get("_storage", validInFlight))).not.toBeNull();

    const registeredMediaId = await member.mutation(api.forum.registerUpload, {
      storageId: validInFlight,
      type: "image",
    });
    expect(registeredMediaId).toBeTruthy();
    expect(
      await memberB.mutation(api.forum.discardInvalidUpload, { storageId: validInFlight })
    ).toBe(false);
    expect(await t.run(ctx => ctx.db.system.get("_storage", validInFlight))).not.toBeNull();

    // cleanupAbandoned handles empty pages safely and immediately purges unregistered invalid blobs (e.g. jsId)
    // while preserving valid recent blobs and featured media.
    await t.mutation(internal.files.cleanupAbandoned, { cursor: null });
    expect(await t.run(ctx => ctx.db.system.get("_storage", jsId))).toBeNull();
    expect(await t.run(ctx => ctx.db.system.get("_storage", validInFlight))).not.toBeNull();
    expect(await t.run(ctx => ctx.db.system.get("_storage", videoBlob))).not.toBeNull();

    // Safe on completely empty _storage as well.
    const emptyT = setup();
    await expect(
      emptyT.mutation(internal.files.cleanupAbandoned, { cursor: null })
    ).resolves.toBeNull();
  });

  it("rejects expired (>1h) upload registrations and cleans >24h abandoned blobs while preserving attached and featured media", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T00:00:00Z"));

    const t = setup();
    const ids = await seedActors(t);
    const member = t.withIdentity({ subject: ids.memberA });
    const admin = t.withIdentity({ subject: ids.admin });

    const attachedStorage = await storeBlob(t, "attached-png", "image/png");
    const featuredStorage = await storeBlob(t, "featured-png", "image/png");
    const abandonedVideoStorage = await storeBlob(t, "abandoned-mp4-data", "video/mp4");
    const expiredUnregistered = await storeBlob(t, "late-png", "image/png");

    const attachedMediaId = await member.mutation(api.forum.registerUpload, {
      storageId: attachedStorage,
      type: "image",
    });
    const featuredMediaId = await admin.mutation(api.forum.registerUpload, {
      storageId: featuredStorage,
      type: "image",
    });
    const abandonedMediaId = await member.mutation(api.forum.registerUpload, {
      storageId: abandonedVideoStorage,
      type: "video",
    });

    await member.mutation(api.forum.createPost, {
      title: "Có ảnh đính kèm",
      body: "Nội dung",
      kind: "album",
      mediaIds: [attachedMediaId],
    });
    await admin.mutation(api.forum.updateSettings, {
      className: "11/10",
      schoolName: "THPT Huỳnh Ngọc Huệ",
      cohort: "2025–2028",
      featuredMediaIds: [featuredMediaId],
    });

    // Advance 61 minutes: expiredUnregistered can no longer be registered, and discardInvalidUpload deletes it.
    vi.advanceTimersByTime(61 * 60 * 1000);
    await expect(
      member.mutation(api.forum.registerUpload, {
        storageId: expiredUnregistered,
        type: "image",
      })
    ).rejects.toThrow();
    expect(
      await member.mutation(api.forum.discardInvalidUpload, {
        storageId: expiredUnregistered,
      })
    ).toBe(true);
    expect(
      await t.run(ctx => ctx.db.system.get("_storage", expiredUnregistered))
    ).toBeNull();

    // Advance past 24 hours: cleanupAbandoned purges abandonedVideoStorage and frees its byte counters,
    // while keeping attachedStorage and featuredStorage intact.
    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    await t.mutation(internal.files.cleanupAbandoned, { cursor: null });

    expect(
      await t.run(ctx => ctx.db.system.get("_storage", abandonedVideoStorage))
    ).toBeNull();
    expect(await t.run(ctx => ctx.db.get("media", abandonedMediaId))).toBeNull();
    expect(
      await t.run(ctx => ctx.db.system.get("_storage", attachedStorage))
    ).not.toBeNull();
    expect(
      await t.run(ctx => ctx.db.system.get("_storage", featuredStorage))
    ).not.toBeNull();

    const settings = await t.run(ctx =>
      ctx.db
        .query("settings")
        .withIndex("by_key", q => q.eq("key", "class"))
        .unique()
    );
    expect(settings?.videoBytes).toBe(0);
    expect(settings?.mediaBytes).toBe("attached-png".length + "featured-png".length);
  });

  it("enforces media count (>10), duplicate mediaIds, featuredMediaIds constraints, and byte quotas", async () => {
    const t = setup();
    const ids = await seedActors(t);
    const member = t.withIdentity({ subject: ids.memberA });
    const admin = t.withIdentity({ subject: ids.admin });

    // Create 11 valid media records directly in DB (bypassing 10/min rate limit to test post cap).
    const elevenMediaIds: Array<Id<"media">> = [];
    for (let i = 0; i < 11; i++) {
      const storageId = await storeBlob(t, `img-${i}`, "image/png");
      const mediaId = await t.run(ctx =>
        ctx.db.insert("media", {
          ownerId: ids.memberA,
          storageId,
          type: "image",
          size: 5,
        })
      );
      elevenMediaIds.push(mediaId);
    }

    // >10 media per post rejected.
    await expect(
      member.mutation(api.forum.createPost, {
        title: "Quá nhiều ảnh",
        body: "11 ảnh",
        kind: "album",
        mediaIds: elevenMediaIds,
      })
    ).rejects.toThrow();

    // Duplicate mediaIds rejected.
    await expect(
      member.mutation(api.forum.createPost, {
        title: "Trùng ảnh",
        body: "Duplicate",
        kind: "album",
        mediaIds: [elevenMediaIds[0], elevenMediaIds[0]],
      })
    ).rejects.toThrow();

    // updateSettings rejects >8 featuredMediaIds, duplicate featuredMediaIds, and video featuredMediaIds.
    await expect(
      admin.mutation(api.forum.updateSettings, {
        className: "11/10",
        schoolName: "THPT Huỳnh Ngọc Huệ",
        cohort: "2025–2028",
        featuredMediaIds: elevenMediaIds.slice(0, 9),
      })
    ).rejects.toThrow();
    await expect(
      admin.mutation(api.forum.updateSettings, {
        className: "11/10",
        schoolName: "THPT Huỳnh Ngọc Huệ",
        cohort: "2025–2028",
        featuredMediaIds: [elevenMediaIds[0], elevenMediaIds[0]],
      })
    ).rejects.toThrow();

    const videoStorage = await storeBlob(t, "vid-bytes", "video/mp4");
    const videoMediaId = await admin.mutation(api.forum.registerUpload, {
      storageId: videoStorage,
      type: "video",
    });
    await expect(
      admin.mutation(api.forum.updateSettings, {
        className: "11/10",
        schoolName: "THPT Huỳnh Ngọc Huệ",
        cohort: "2025–2028",
        featuredMediaIds: [videoMediaId],
      })
    ).rejects.toThrow();

    // Storage quota enforcement (800 MB total / 500 MB video).
    await t.run(async ctx => {
      const settings = await ctx.db
        .query("settings")
        .withIndex("by_key", q => q.eq("key", "class"))
        .unique();
      await ctx.db.patch("settings", settings!._id, {
        mediaBytes: 800 * 1024 * 1024 - 1,
        videoBytes: 500 * 1024 * 1024 - 1,
      });
    });
    const overQuotaVideo = await storeBlob(t, "over-quota", "video/mp4");
    await expect(
      member.mutation(api.forum.registerUpload, {
        storageId: overQuotaVideo,
        type: "video",
      })
    ).rejects.toThrow();
    expect(
      await member.mutation(api.forum.discardInvalidUpload, { storageId: overQuotaVideo })
    ).toBe(true);

    await t.run(async ctx => {
      const settings = await ctx.db
        .query("settings")
        .withIndex("by_key", q => q.eq("key", "class"))
        .unique();
      await ctx.db.patch("settings", settings!._id, {
        mediaBytes: 800 * 1024 * 1024,
      });
    });
    await expect(member.mutation(api.forum.generateUploadUrl, {})).rejects.toThrow();
  });

  it("enforces rate limits on posts, comments, edits, uploads, registerUploads, and membership", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T00:00:00Z"));

    const t = setup();
    const ids = await seedActors(t);
    const visitor = t.withIdentity({ subject: ids.visitor });
    const memberA = t.withIdentity({ subject: ids.memberA });
    const memberB = t.withIdentity({ subject: ids.memberB });
    const admin = t.withIdentity({ subject: ids.admin });

    // posts: 3/min
    const post1 = await memberA.mutation(api.forum.createPost, {
      title: "P1",
      body: "B1",
      kind: "post",
    });
    await memberA.mutation(api.forum.createPost, { title: "P2", body: "B2", kind: "post" });
    await memberA.mutation(api.forum.createPost, { title: "P3", body: "B3", kind: "post" });
    await expect(
      memberA.mutation(api.forum.createPost, { title: "P4", body: "B4", kind: "post" })
    ).rejects.toThrow();

    await admin.mutation(api.forum.reviewPost, { postId: post1, approve: true, expectedRevision: 1 });

    // comments: 5/min
    for (let i = 0; i < 5; i++) {
      await visitor.mutation(api.forum.comment, { postId: post1, body: `C${i}` });
    }
    await expect(
      visitor.mutation(api.forum.comment, { postId: post1, body: "C6" })
    ).rejects.toThrow();

    // edits: 5/min
    for (let i = 0; i < 5; i++) {
      await memberA.mutation(api.forum.editPost, {
        postId: post1,
        title: `Edit ${i}`,
        body: `Body ${i}`,
      });
    }
    await expect(
      memberA.mutation(api.forum.editPost, {
        postId: post1,
        title: "Edit 6",
        body: "Body 6",
      })
    ).rejects.toThrow();

    // uploads (generateUploadUrl): 10/min
    for (let i = 0; i < 10; i++) {
      await memberB.mutation(api.forum.generateUploadUrl, {});
    }
    await expect(memberB.mutation(api.forum.generateUploadUrl, {})).rejects.toThrow();

    // registerUploads: 10/min
    for (let i = 0; i < 10; i++) {
      const s = await storeBlob(t, `b${i}`, "image/png");
      await memberB.mutation(api.forum.registerUpload, { storageId: s, type: "image" });
    }
    const eleventh = await storeBlob(t, "b11", "image/png");
    await expect(
      memberB.mutation(api.forum.registerUpload, { storageId: eleventh, type: "image" })
    ).rejects.toThrow();

    // membership: 1/min (reject then immediately re-request)
    await visitor.mutation(api.forum.requestMembership, { message: "Xin duyệt" });
    const [req] = await admin.query(api.forum.listJoinRequests, {});
    await admin.mutation(api.forum.reviewMembership, {
      requestId: req._id,
      approve: false,
    });
    await expect(
      visitor.mutation(api.forum.requestMembership, { message: "Xin lại ngay" })
    ).rejects.toThrow();
  });
});
