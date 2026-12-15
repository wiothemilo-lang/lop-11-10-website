import { getAuthUserId } from "@convex-dev/auth/server";
import { RateLimiter, MINUTE } from "@convex-dev/rate-limiter";
import { v, ConvexError } from "convex/values";
import { query, mutation } from "./_generated/server";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { components } from "./_generated/api";
import { confessionTag, postStatus } from "./schema";

const MIN_TIMESTAMP = Date.UTC(2020, 0, 1);
const MAX_TIMESTAMP = Date.UTC(2100, 0, 1);

const engagementLimiter = new RateLimiter(components.rateLimiter, {
  submitConfession: { kind: "token bucket", rate: 3, period: MINUTE, capacity: 3 },
  confessionHeart: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 30 },
  createPoll: { kind: "token bucket", rate: 3, period: MINUTE, capacity: 3 },
  castVote: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 30 },
});

const BLOCKED_MARKUP_RE =
  /<\s*\/?\s*(?:script|iframe|object|embed|svg|style|link|meta|img|form|input|video|audio|source|body|html|marquee)\b|javascript\s*:/i;

function isDangerousControlCode(code: number, allowWhitespace: boolean): boolean {
  if (allowWhitespace && (code === 0x09 || code === 0x0a || code === 0x0d)) return false;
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

function cleanText(
  value: string,
  max: number,
  label: string,
  options: { min?: number; multiline?: boolean } = {},
): string {
  const min = options.min ?? 1;
  const multiline = options.multiline ?? false;
  if (value.length > max * 4 + 1024) {
    throw new ConvexError(`${label} cần có nội dung và không quá ${max} ký tự.`);
  }
  let sanitized = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (!isDangerousControlCode(code, true)) sanitized += value[i];
  }
  sanitized = sanitized.replace(/\r\n?/g, "\n");
  if (!multiline) sanitized = sanitized.replace(/[\n\t]+/g, " ");
  const result = sanitized.trim();
  if (BLOCKED_MARKUP_RE.test(result)) {
    throw new ConvexError("Nội dung chứa mã không được phép.");
  }
  if (result.length < min || result.length > max) {
    throw new ConvexError(`${label} cần có nội dung và không quá ${max} ký tự.`);
  }
  return result;
}

function cleanOptionalText(
  value: string | undefined,
  max: number,
  label: string,
  options: { multiline?: boolean } = {},
): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return cleanText(trimmed, max, label, { min: 1, multiline: options.multiline });
}

function validateTimestamp(ts: number, label: string): number {
  if (!Number.isFinite(ts) || !Number.isInteger(ts) || ts < MIN_TIMESTAMP || ts > MAX_TIMESTAMP) {
    throw new ConvexError(`${label} không hợp lệ.`);
  }
  return ts;
}

async function currentUser(ctx: QueryCtx | MutationCtx): Promise<Doc<"users"> | null> {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  return await ctx.db.get(userId);
}

async function requireApprovedMember(ctx: MutationCtx): Promise<Doc<"users">> {
  const user = await currentUser(ctx);
  if (!user) throw new ConvexError("Vui lòng đăng nhập để thực hiện thao tác này.");
  if (user.role !== "admin" && user.membershipStatus !== "approved") {
    throw new ConvexError("Chỉ thành viên lớp 11/10 đã được duyệt mới có thể thực hiện.");
  }
  return user;
}

async function requireAdmin(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const user = await currentUser(ctx);
  if (!user || user.role !== "admin") {
    throw new ConvexError("Chỉ quản trị viên mới có quyền thực hiện thao tác này.");
  }
  return user;
}

const DEFAULT_TIMETABLE = [
  { dayOfWeek: 1, morning: ["Chào cờ", "Toán", "Toán", "Ngữ văn", "Tiếng Anh"], afternoon: ["Hoạt động trải nghiệm"] },
  { dayOfWeek: 2, morning: ["Vật lí", "Hóa học", "Toán", "Lịch sử", "Tin học"], afternoon: ["Giáo dục thể chất"] },
  { dayOfWeek: 3, morning: ["Ngữ văn", "Ngữ văn", "Tiếng Anh", "Sinh học", "Địa lí"], afternoon: ["Bồi dưỡng / Tự học"] },
  { dayOfWeek: 4, morning: ["Toán", "Vật lí", "Hóa học", "GDKT & PL", "Tiếng Anh"], afternoon: ["Giáo dục QP-AN"] },
  { dayOfWeek: 5, morning: ["Ngữ văn", "Toán", "Tin học", "Vật lí", "Công nghệ"], afternoon: [] },
  { dayOfWeek: 6, morning: ["Tiếng Anh", "Hóa học", "Sinh học", "Lịch sử", "Sinh hoạt lớp"], afternoon: [] },
];

const DEFAULT_DUTY_ROSTER = [
  { dayOfWeek: 1, groupName: "Tổ 1", note: "Quét lớp, lau bảng, kiểm tra quạt & đèn" },
  { dayOfWeek: 2, groupName: "Tổ 2", note: "Quét lớp, đổ rác, kê ngay ngắn bàn ghế" },
  { dayOfWeek: 3, groupName: "Tổ 3", note: "Quét lớp, lau bảng, tưới cây hành lang" },
  { dayOfWeek: 4, groupName: "Tổ 4", note: "Quét lớp, đổ rác, kiểm tra cửa sổ" },
  { dayOfWeek: 5, groupName: "Tổ 1", note: "Quét lớp, lau bảng, sắp xếp góc học tập" },
  { dayOfWeek: 6, groupName: "Tổ 2", note: "Tổng vệ sinh cuối tuần trước giờ Sinh hoạt lớp" },
];

// ============================================================================
// 1. STUDY HUB: TIMETABLE, DUTY ROSTER & EXAM COUNTDOWN
// ============================================================================

export const getStudyHub = query({
  args: {},
  handler: async ctx => {
    const schedule = await ctx.db
      .query("studySchedule")
      .withIndex("by_key", q => q.eq("key", "class"))
      .unique();

    const exams = await ctx.db.query("exams").withIndex("by_examAt").order("asc").take(30);

    return {
      timetable: schedule?.timetable ?? DEFAULT_TIMETABLE,
      dutyRoster: schedule?.dutyRoster ?? DEFAULT_DUTY_ROSTER,
      isCustomSchedule: Boolean(schedule),
      exams: exams.map(e => ({
        _id: e._id,
        title: e.title,
        subject: e.subject,
        examAt: e.examAt,
        note: e.note,
      })),
    };
  },
});

export const saveTimetable = mutation({
  args: {
    timetable: v.array(
      v.object({
        dayOfWeek: v.number(),
        morning: v.array(v.string()),
        afternoon: v.array(v.string()),
      }),
    ),
  },
  handler: async (ctx, { timetable }) => {
    await requireAdmin(ctx);
    if (timetable.length === 0 || timetable.length > 6) {
      throw new ConvexError("Thời khóa biểu cần từ 1 đến 6 ngày (Thứ 2 – Thứ 7).");
    }
    const seenDays = new Set<number>();
    const normalized = timetable
      .map(entry => {
        if (!Number.isInteger(entry.dayOfWeek) || entry.dayOfWeek < 1 || entry.dayOfWeek > 6) {
          throw new ConvexError("Ngày trong tuần không hợp lệ (1–6).");
        }
        if (seenDays.has(entry.dayOfWeek)) {
          throw new ConvexError("Trùng ngày trong thời khóa biểu.");
        }
        seenDays.add(entry.dayOfWeek);
        const morning = entry.morning
          .map(s => s.trim())
          .filter(Boolean)
          .slice(0, 8)
          .map(s => cleanText(s, 60, "Tên môn học"));
        const afternoon = entry.afternoon
          .map(s => s.trim())
          .filter(Boolean)
          .slice(0, 6)
          .map(s => cleanText(s, 60, "Tên môn học"));
        return { dayOfWeek: entry.dayOfWeek, morning, afternoon };
      })
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek);

    const existing = await ctx.db
      .query("studySchedule")
      .withIndex("by_key", q => q.eq("key", "class"))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, { timetable: normalized });
    } else {
      await ctx.db.insert("studySchedule", {
        key: "class",
        timetable: normalized,
        dutyRoster: DEFAULT_DUTY_ROSTER,
      });
    }
    return { ok: true };
  },
});

export const saveDutyRoster = mutation({
  args: {
    dutyRoster: v.array(
      v.object({
        dayOfWeek: v.number(),
        groupName: v.string(),
        note: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, { dutyRoster }) => {
    await requireAdmin(ctx);
    if (dutyRoster.length === 0 || dutyRoster.length > 6) {
      throw new ConvexError("Lịch trực nhật cần từ 1 đến 6 ngày (Thứ 2 – Thứ 7).");
    }
    const seenDays = new Set<number>();
    const normalized = dutyRoster
      .map(entry => {
        if (!Number.isInteger(entry.dayOfWeek) || entry.dayOfWeek < 1 || entry.dayOfWeek > 6) {
          throw new ConvexError("Ngày trực nhật không hợp lệ (1–6).");
        }
        if (seenDays.has(entry.dayOfWeek)) {
          throw new ConvexError("Trùng ngày trong lịch trực nhật.");
        }
        seenDays.add(entry.dayOfWeek);
        return {
          dayOfWeek: entry.dayOfWeek,
          groupName: cleanText(entry.groupName, 40, "Tên tổ trực nhật"),
          note: cleanOptionalText(entry.note, 160, "Ghi chú trực nhật"),
        };
      })
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek);

    const existing = await ctx.db
      .query("studySchedule")
      .withIndex("by_key", q => q.eq("key", "class"))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, { dutyRoster: normalized });
    } else {
      await ctx.db.insert("studySchedule", {
        key: "class",
        timetable: DEFAULT_TIMETABLE,
        dutyRoster: normalized,
      });
    }
    return { ok: true };
  },
});

export const addExam = mutation({
  args: {
    title: v.string(),
    subject: v.optional(v.string()),
    examAt: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const title = cleanText(args.title, 100, "Tên kỳ thi");
    const subject = cleanOptionalText(args.subject, 60, "Môn thi");
    const note = cleanOptionalText(args.note, 220, "Ghi chú ôn tập");
    const examAt = validateTimestamp(args.examAt, "Ngày thi");
    const id = await ctx.db.insert("exams", {
      title,
      subject,
      examAt,
      note,
      createdBy: admin._id,
    });
    return { id };
  },
});

export const deleteExam = mutation({
  args: { examId: v.id("exams") },
  handler: async (ctx, { examId }) => {
    await requireAdmin(ctx);
    const exam = await ctx.db.get(examId);
    if (!exam) throw new ConvexError("Không tìm thấy kỳ thi.");
    await ctx.db.delete(examId);
    return { ok: true };
  },
});

// ============================================================================
// 2. CONFESSIONS / LƯU BÚT LỚP (ANONYMOUS + ADMIN MODERATED)
// ============================================================================

const confessionPublicView = v.object({
  _id: v.id("confessions"),
  _creationTime: v.number(),
  content: v.string(),
  toLabel: v.optional(v.string()),
  tag: confessionTag,
  isAnonymous: v.boolean(),
  authorName: v.string(),
  authorImage: v.optional(v.string()),
  heartCount: v.number(),
  myHeart: v.boolean(),
  isMine: v.boolean(),
});

export const listApprovedConfessions = query({
  args: { tag: v.optional(confessionTag) },
  returns: v.array(confessionPublicView),
  handler: async (ctx, { tag }) => {
    const me = await currentUser(ctx);
    const docs = await ctx.db
      .query("confessions")
      .withIndex("by_status", q => q.eq("status", "approved"))
      .order("desc")
      .take(100);

    const filtered = tag ? docs.filter(d => d.tag === tag) : docs;

    return await Promise.all(
      filtered.map(async doc => {
        let authorName = "Một bạn lớp 11/10";
        let authorImage: string | undefined = undefined;
        if (!doc.isAnonymous) {
          const author = await ctx.db.get(doc.authorId);
          authorName = author?.nickname || author?.name || "Thành viên 11/10";
          authorImage = author?.image;
        }
        const myHeart = me
          ? Boolean(
              await ctx.db
                .query("confessionHearts")
                .withIndex("by_confession_and_user", q =>
                  q.eq("confessionId", doc._id).eq("userId", me._id),
                )
                .unique(),
            )
          : false;

        return {
          _id: doc._id,
          _creationTime: doc._creationTime,
          content: doc.content,
          toLabel: doc.toLabel,
          tag: doc.tag,
          isAnonymous: doc.isAnonymous,
          authorName,
          authorImage,
          heartCount: doc.heartCount,
          myHeart,
          isMine: me ? doc.authorId === me._id : false,
        };
      }),
    );
  },
});

export const listMyConfessions = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("confessions"),
      _creationTime: v.number(),
      content: v.string(),
      toLabel: v.optional(v.string()),
      tag: confessionTag,
      isAnonymous: v.boolean(),
      status: postStatus,
      rejectionReason: v.optional(v.string()),
    }),
  ),
  handler: async ctx => {
    const me = await currentUser(ctx);
    if (!me) return [];
    const docs = await ctx.db
      .query("confessions")
      .withIndex("by_authorId", q => q.eq("authorId", me._id))
      .order("desc")
      .take(30);
    return docs.map(d => ({
      _id: d._id,
      _creationTime: d._creationTime,
      content: d.content,
      toLabel: d.toLabel,
      tag: d.tag,
      isAnonymous: d.isAnonymous,
      status: d.status,
      rejectionReason: d.rejectionReason,
    }));
  },
});

export const listPendingConfessions = query({
  args: {},
  handler: async ctx => {
    const me = await currentUser(ctx);
    if (!me || me.role !== "admin") return [];
    const docs = await ctx.db
      .query("confessions")
      .withIndex("by_status", q => q.eq("status", "pending"))
      .order("desc")
      .take(50);

    return await Promise.all(
      docs.map(async d => {
        const author = await ctx.db.get(d.authorId);
        return {
          _id: d._id,
          _creationTime: d._creationTime,
          content: d.content,
          toLabel: d.toLabel,
          tag: d.tag,
          isAnonymous: d.isAnonymous,
          submittedByLabel: d.isAnonymous
            ? "Ẩn danh (thành viên đã duyệt)"
            : author?.nickname || author?.name || "Thành viên 11/10",
        };
      }),
    );
  },
});

export const submitConfession = mutation({
  args: {
    content: v.string(),
    toLabel: v.optional(v.string()),
    tag: confessionTag,
    isAnonymous: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await requireApprovedMember(ctx);
    const { ok } = await engagementLimiter.limit(ctx, "submitConfession", { key: user._id });
    if (!ok) {
      throw new ConvexError("Bạn đang gửi lưu bút quá nhanh. Vui lòng thử lại sau 1 phút.");
    }
    const content = cleanText(args.content, 1200, "Nội dung lưu bút", { min: 6, multiline: true });
    const toLabel = cleanOptionalText(args.toLabel, 60, "Người nhận");

    const id = await ctx.db.insert("confessions", {
      authorId: user._id,
      content,
      toLabel,
      tag: args.tag,
      isAnonymous: args.isAnonymous,
      status: "pending",
      heartCount: 0,
    });
    return { id };
  },
});

export const reviewConfession = mutation({
  args: {
    confessionId: v.id("confessions"),
    decision: v.union(v.literal("approved"), v.literal("rejected")),
    rejectionReason: v.optional(v.string()),
  },
  handler: async (ctx, { confessionId, decision, rejectionReason }) => {
    await requireAdmin(ctx);
    const doc = await ctx.db.get(confessionId);
    if (!doc) throw new ConvexError("Không tìm thấy lưu bút.");
    await ctx.db.patch(confessionId, {
      status: decision,
      reviewedAt: Date.now(),
      rejectionReason:
        decision === "rejected"
          ? cleanOptionalText(rejectionReason, 200, "Lý do từ chối")
          : undefined,
    });
    return { ok: true };
  },
});

export const deleteConfession = mutation({
  args: { confessionId: v.id("confessions") },
  handler: async (ctx, { confessionId }) => {
    const user = await requireApprovedMember(ctx);
    const doc = await ctx.db.get(confessionId);
    if (!doc) throw new ConvexError("Không tìm thấy lưu bút.");
    if (user.role !== "admin" && doc.authorId !== user._id) {
      throw new ConvexError("Bạn không có quyền xoá lưu bút này.");
    }
    const hearts = await ctx.db
      .query("confessionHearts")
      .withIndex("by_confessionId", q => q.eq("confessionId", confessionId))
      .collect();
    for (const h of hearts) {
      await ctx.db.delete(h._id);
    }
    await ctx.db.delete(confessionId);
    return { ok: true };
  },
});

export const toggleConfessionHeart = mutation({
  args: { confessionId: v.id("confessions") },
  handler: async (ctx, { confessionId }) => {
    const user = await requireApprovedMember(ctx);
    const { ok } = await engagementLimiter.limit(ctx, "confessionHeart", { key: user._id });
    if (!ok) throw new ConvexError("Thao tác quá nhanh, vui lòng chậm lại.");

    const doc = await ctx.db.get(confessionId);
    if (!doc || doc.status !== "approved") {
      throw new ConvexError("Lưu bút không tồn tại hoặc chưa được duyệt.");
    }
    const existing = await ctx.db
      .query("confessionHearts")
      .withIndex("by_confession_and_user", q =>
        q.eq("confessionId", confessionId).eq("userId", user._id),
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
      await ctx.db.patch(confessionId, { heartCount: Math.max(0, doc.heartCount - 1) });
      return { hearted: false };
    }
    await ctx.db.insert("confessionHearts", { confessionId, userId: user._id });
    await ctx.db.patch(confessionId, { heartCount: doc.heartCount + 1 });
    return { hearted: true };
  },
});

// ============================================================================
// 3. CLASS POLLS / BÌNH CHỌN NHANH (REAL-TIME, ANONYMOUS VOTES)
// ============================================================================

export const listPolls = query({
  args: {},
  handler: async ctx => {
    const me = await currentUser(ctx);
    const polls = await ctx.db.query("polls").order("desc").take(40);
    const now = Date.now();

    return await Promise.all(
      polls.map(async poll => {
        const author = await ctx.db.get(poll.authorId);
        const votes = await ctx.db
          .query("pollVotes")
          .withIndex("by_pollId", q => q.eq("pollId", poll._id))
          .collect();

        const optionCounts = new Array<number>(poll.options.length).fill(0);
        let myOptionIndexes: number[] = [];

        for (const vote of votes) {
          for (const idx of vote.optionIndexes) {
            if (idx >= 0 && idx < optionCounts.length) {
              optionCounts[idx] += 1;
            }
          }
          if (me && vote.userId === me._id) {
            myOptionIndexes = vote.optionIndexes;
          }
        }

        const isExpired = Boolean(poll.closesAt && now >= poll.closesAt);
        const isClosed = poll.closed || isExpired;

        return {
          _id: poll._id,
          _creationTime: poll._creationTime,
          question: poll.question,
          options: poll.options,
          allowMultiple: poll.allowMultiple,
          closesAt: poll.closesAt,
          isClosed,
          authorName: author?.nickname || author?.name || "Thành viên 11/10",
          isMine: me ? poll.authorId === me._id : false,
          voterCount: votes.length,
          optionCounts,
          myOptionIndexes,
        };
      }),
    );
  },
});

export const createPoll = mutation({
  args: {
    question: v.string(),
    options: v.array(v.string()),
    allowMultiple: v.boolean(),
    closesAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await requireApprovedMember(ctx);
    const { ok } = await engagementLimiter.limit(ctx, "createPoll", { key: user._id });
    if (!ok) {
      throw new ConvexError("Bạn đang tạo bình chọn quá nhanh. Vui lòng thử lại sau 1 phút.");
    }
    const question = cleanText(args.question, 200, "Câu hỏi bình chọn", { min: 4 });
    const cleanedOptions = args.options
      .map(o => o.trim())
      .filter(Boolean)
      .map(o => cleanText(o, 100, "Phương án bình chọn"));

    const uniqueOptions = Array.from(new Set(cleanedOptions));
    if (uniqueOptions.length < 2 || uniqueOptions.length > 8) {
      throw new ConvexError("Bình chọn cần từ 2 đến 8 phương án khác nhau.");
    }

    let closesAt: number | undefined = undefined;
    if (args.closesAt !== undefined) {
      closesAt = validateTimestamp(args.closesAt, "Thời hạn đóng bình chọn");
      if (closesAt <= Date.now()) {
        throw new ConvexError("Thời hạn đóng bình chọn phải ở tương lai.");
      }
    }

    const id = await ctx.db.insert("polls", {
      authorId: user._id,
      question,
      options: uniqueOptions,
      allowMultiple: args.allowMultiple,
      closesAt,
      closed: false,
    });
    return { id };
  },
});

export const castVote = mutation({
  args: {
    pollId: v.id("polls"),
    optionIndexes: v.array(v.number()),
  },
  handler: async (ctx, { pollId, optionIndexes }) => {
    const user = await requireApprovedMember(ctx);
    const { ok } = await engagementLimiter.limit(ctx, "castVote", { key: user._id });
    if (!ok) throw new ConvexError("Bạn thao tác quá nhanh, vui lòng thử lại.");

    const poll = await ctx.db.get(pollId);
    if (!poll) throw new ConvexError("Không tìm thấy cuộc bình chọn.");
    if (poll.closed || (poll.closesAt && Date.now() >= poll.closesAt)) {
      throw new ConvexError("Cuộc bình chọn này đã kết thúc.");
    }

    const unique = Array.from(new Set(optionIndexes));
    if (unique.length === 0) {
      throw new ConvexError("Vui lòng chọn ít nhất một phương án.");
    }
    if (!poll.allowMultiple && unique.length > 1) {
      throw new ConvexError("Cuộc bình chọn này chỉ cho phép chọn 1 phương án.");
    }
    for (const idx of unique) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= poll.options.length) {
        throw new ConvexError("Phương án bình chọn không hợp lệ.");
      }
    }

    const existing = await ctx.db
      .query("pollVotes")
      .withIndex("by_poll_and_user", q => q.eq("pollId", pollId).eq("userId", user._id))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, { optionIndexes: unique });
    } else {
      await ctx.db.insert("pollVotes", { pollId, userId: user._id, optionIndexes: unique });
    }
    return { ok: true };
  },
});

export const closePoll = mutation({
  args: { pollId: v.id("polls") },
  handler: async (ctx, { pollId }) => {
    const user = await requireApprovedMember(ctx);
    const poll = await ctx.db.get(pollId);
    if (!poll) throw new ConvexError("Không tìm thấy cuộc bình chọn.");
    if (user.role !== "admin" && poll.authorId !== user._id) {
      throw new ConvexError("Chỉ người tạo hoặc quản trị viên mới có thể đóng bình chọn.");
    }
    await ctx.db.patch(pollId, { closed: true });
    return { ok: true };
  },
});

export const deletePoll = mutation({
  args: { pollId: v.id("polls") },
  handler: async (ctx, { pollId }) => {
    const user = await requireApprovedMember(ctx);
    const poll = await ctx.db.get(pollId);
    if (!poll) throw new ConvexError("Không tìm thấy cuộc bình chọn.");
    if (user.role !== "admin" && poll.authorId !== user._id) {
      throw new ConvexError("Chỉ người tạo hoặc quản trị viên mới có thể xoá bình chọn.");
    }
    const votes = await ctx.db
      .query("pollVotes")
      .withIndex("by_pollId", q => q.eq("pollId", pollId))
      .collect();
    for (const vote of votes) {
      await ctx.db.delete(vote._id);
    }
    await ctx.db.delete(pollId);
    return { ok: true };
  },
});
