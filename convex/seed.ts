import { v, ConvexError } from "convex/values";
import { internalMutation, mutation, env } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { SEED_IMAGE_GROUP, SEED_IMAGE_FOOTBALL, SEED_IMAGE_CLASSROOM } from "./seedImages";

const SAMPLE_ALBUM_TITLE = "Album ảnh hoạt động của lớp 11/10";

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function seedSampleData(ctx: MutationCtx) {
  // Clear existing data so the seed is safe to run again.
  for (const table of ["comments", "reactions", "eventRsvps", "membershipRequests", "media", "posts", "settings", "users"] as const) {
    const rows = await ctx.db.query(table).collect();
    for (const row of rows) {
      await ctx.db.delete(table, row._id);
    }
  }
  const files = await ctx.db.system.query("_storage").collect();
  for (const file of files) {
    await ctx.storage.delete(file._id);
  }

  const adminId = await ctx.db.insert("users", {
    name: "Nguyễn Minh Anh",
    role: "admin",
    membershipStatus: "approved",
    nickname: "Minh Anh",
    classRole: "Lớp trưởng",
    bio: "Ba năm cấp ba, cùng nhau giữ thật nhiều kỷ niệm.",
  });
  const linhId = await ctx.db.insert("users", {
    name: "Trần Khánh Linh",
    role: "member",
    membershipStatus: "approved",
    nickname: "Mèo Béo",
    classRole: "Tổ 1 · Lớp phó học tập",
    bio: "Mê sách và thích chụp ảnh cho cả lớp.",
  });
  const namId = await ctx.db.insert("users", {
    name: "Lê Hoàng Nam",
    role: "member",
    membershipStatus: "approved",
    classRole: "Tổ 2 · Bí thư chi đoàn",
    bio: "Cứ có kèo bóng là có mặt.",
  });
  const hanId = await ctx.db.insert("users", {
    name: "Phạm Gia Hân",
    role: "member",
    membershipStatus: "approved",
    classRole: "Tổ 3",
    bio: "Hát hay không bằng hay hát.",
  });
  const baoId = await ctx.db.insert("users", {
    name: "Đỗ Quốc Bảo",
    role: "member",
    membershipStatus: "approved",
    nickname: "Bảo Bối",
    classRole: "Tổ 4",
  });
  const vyId = await ctx.db.insert("users", {
    name: "Võ Thảo Vy",
    role: "member",
    membershipStatus: "approved",
    classRole: "Tổ 1",
    bio: "Yêu màu hồng, ghét sự giả dối.",
  });
  const members = [adminId, linhId, namId, hanId, baoId, vyId];

  let mediaBytes = 0;
  const storeImage = async (base64: string) => {
    const bytes = decodeBase64(base64);
    const storageId = await ctx.storage.store(new Blob([bytes.buffer as ArrayBuffer], { type: "image/jpeg" }));
    mediaBytes += bytes.length;
    return await ctx.db.insert("media", {
      ownerId: adminId,
      storageId,
      type: "image" as const,
      size: bytes.length,
    });
  };
  const groupMediaId = await storeImage(SEED_IMAGE_GROUP);
  const footballMediaId = await storeImage(SEED_IMAGE_FOOTBALL);
  const classroomMediaId = await storeImage(SEED_IMAGE_CLASSROOM);

  await ctx.db.insert("settings", {
    key: "class",
    className: "11/10",
    schoolName: "THPT Huỳnh Ngọc Huệ",
    cohort: "2025–2028",
    introText: "Một bài viết, một tấm ảnh, một kỷ niệm. Những ngày cùng nhau đều đáng được giữ lại.",
    featuredMediaIds: [groupMediaId, footballMediaId, classroomMediaId],
    mediaBytes,
    videoBytes: 0,
  });

  const pastEventId = await ctx.db.insert("posts", {
    authorId: adminId,
    title: "Lễ khai giảng năm học 2025–2026",
    body: "Sáng nay cả lớp có mặt đông đủ. Năm học mới bắt đầu bằng tiếng trống trường và nụ cười của cô chủ nhiệm.",
    kind: "event",
    status: "approved",
    mediaIds: [],
    eventAt: Date.UTC(2025, 8, 5, 1, 0),
    eventLocation: "Sân trường THPT Huỳnh Ngọc Huệ",
    reviewedAt: Date.now(),
  });
  const notesPostId = await ctx.db.insert("posts", {
    authorId: linhId,
    title: "Lịch kiểm tra cuối học kỳ I",
    body: "Cả lớp lưu ý:\n- Thứ Hai: Ngữ văn\n- Thứ Tư: Toán\n- Thứ Sáu: Vật lý\nChúc cả lớp ôn bài thật tốt nhé!",
    kind: "post",
    status: "approved",
    mediaIds: [],
  });
  const albumId = await ctx.db.insert("posts", {
    authorId: hanId,
    title: SAMPLE_ALBUM_TITLE,
    body: "Tổng hợp lại những khoảnh khắc đẹp trong học kỳ vừa qua: giờ ra chơi, trang trí lớp và cả những buổi chiều trên sân bóng.",
    kind: "album",
    status: "approved",
    mediaIds: [groupMediaId, footballMediaId, classroomMediaId],
  });
  // Attach all three photos to the album post, so no photo points to another post.
  for (const mediaId of [groupMediaId, footballMediaId, classroomMediaId]) {
    await ctx.db.patch("media", mediaId, { postId: albumId });
  }
  await ctx.db.insert("posts", {
    authorId: vyId,
    title: "Trang trí lớp đón Tết",
    body: "Cả lớp cùng cắt giấy, treo đèn lồng và vẽ bảng. Thành quả sau một buổi chiều thật đẹp!",
    kind: "post",
    status: "approved",
    mediaIds: [],
  });
  const futureEventId = await ctx.db.insert("posts", {
    authorId: namId,
    title: "Giao hữu bóng đá khối 11",
    body: "Chiều thứ Bảy tuần này lớp mình đá giao hữu với lớp 11/9. Ai rảnh ra cổ vũ cho đội lớp nhé!",
    kind: "event",
    status: "approved",
    mediaIds: [],
    eventAt: Date.UTC(2027, 0, 10, 10, 0),
    eventLocation: "Sân bóng của trường",
  });
  const newestPostId = await ctx.db.insert("posts", {
    authorId: namId,
    title: "Giờ ra chơi trên sân trường",
    body: "Nắng đẹp quá, cả lớp ra sân làm vài kiểu ảnh. Ai cũng cười tươi hết cỡ!",
    kind: "post",
    status: "approved",
    mediaIds: [],
  });

  await ctx.db.insert("comments", { postId: newestPostId, authorId: linhId, body: "Ảnh đẹp quá trời!" });
  await ctx.db.insert("comments", { postId: newestPostId, authorId: vyId, body: "Cho xin ảnh gốc với lớp ơi 😆" });
  await ctx.db.insert("comments", { postId: albumId, authorId: baoId, body: "Album xịn thật sự." });
  await ctx.db.insert("comments", { postId: notesPostId, authorId: hanId, body: "Cảm ơn lớp phó nhiều nhé!" });

  const kinds = ["heart", "haha", "fire", "memory"] as const;
  for (const postId of [pastEventId, notesPostId, albumId, futureEventId, newestPostId]) {
    for (let i = 0; i < members.length; i += 1) {
      if ((i + postId.length) % 3 === 0) continue;
      await ctx.db.insert("reactions", {
        postId,
        userId: members[i],
        kind: kinds[(i + postId.length) % kinds.length],
      });
    }
  }
  for (const userId of [adminId, linhId, hanId, baoId]) {
    await ctx.db.insert("eventRsvps", { postId: futureEventId, userId });
  }
  await ctx.db.insert("eventRsvps", { postId: pastEventId, userId: adminId });

  return albumId;
}

/**
 * Development-only seed for trying the forum locally and in previews.
 * Running it clears all forum tables and storage, then inserts fresh sample data.
 * Each album photo belongs to the album post only.
 *
 * Run with: npx convex run seed:sampleData
 */
export const sampleData = internalMutation({
  args: {},
  returns: v.id("posts"),
  handler: async ctx => await seedSampleData(ctx),
});

/**
 * Clears seeded/test data from all forum & engagement tables and storage.
 * Internal-only so it can only be invoked via Convex CLI (`npx convex run seed:clearSampleData`).
 */
export const clearSampleData = internalMutation({
  args: {},
  returns: v.object({ deletedDocs: v.number(), deletedFiles: v.number() }),
  handler: async ctx => {
    let deletedDocs = 0;
    const tables = [
      "comments",
      "reactions",
      "eventRsvps",
      "membershipRequests",
      "confessionHearts",
      "confessions",
      "pollVotes",
      "polls",
      "exams",
      "studySchedule",
      "media",
      "posts",
      "settings",
      "users",
    ] as const;
    for (const table of tables) {
      const rows = await ctx.db.query(table).collect();
      for (const row of rows) {
        await ctx.db.delete(table, row._id);
        deletedDocs += 1;
      }
    }
    let deletedFiles = 0;
    const files = await ctx.db.system.query("_storage").collect();
    for (const file of files) {
      await ctx.storage.delete(file._id);
      deletedFiles += 1;
    }
    return { deletedDocs, deletedFiles };
  },
});

async function hasAnyData(ctx: MutationCtx): Promise<boolean> {
  for (const table of ["users", "posts", "media", "comments", "reactions", "eventRsvps", "membershipRequests", "settings"] as const) {
    const row = await ctx.db.query(table).first();
    if (row !== null) return true;
  }
  const file = await ctx.db.system.query("_storage").first();
  return file !== null;
}

function secretsMatch(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Public seed used by `npm run seed`.
 * An empty deployment can be seeded without a password.
 * A deployment that already has data needs SEED_SECRET (set in Convex
 * environment variables) and the same value passed as `secret`.
 * This keeps a public call from wiping real class data by accident.
 */
export const sampleDataPublic = mutation({
  args: { secret: v.optional(v.string()) },
  returns: v.id("posts"),
  handler: async (ctx, args) => {
    if (await hasAnyData(ctx)) {
      const configured = env.SEED_SECRET;
      if (!configured) {
        throw new ConvexError(
          "Deployment đã có dữ liệu. Hãy đặt SEED_SECRET trong biến môi trường Convex rồi truyền đúng mật khẩu để seed lại.",
        );
      }
      if (!args.secret || !secretsMatch(args.secret, configured)) {
        throw new ConvexError("Mật khẩu seed không đúng.");
      }
    }
    return await seedSampleData(ctx);
  },
});
