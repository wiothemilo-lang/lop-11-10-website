import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const postKind = v.union(v.literal("post"), v.literal("album"), v.literal("event"));
export const postStatus = v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected"));
export const role = v.union(v.literal("visitor"), v.literal("member"), v.literal("admin"));
export const membershipStatus = v.union(v.literal("none"), v.literal("pending"), v.literal("approved"), v.literal("rejected"));
export const mediaType = v.union(v.literal("image"), v.literal("video"));
export const reactionKind = v.union(
  v.literal("heart"),
  v.literal("haha"),
  v.literal("fire"),
  v.literal("memory")
);
export const confessionTag = v.union(
  v.literal("thanks"),
  v.literal("crush"),
  v.literal("memory"),
  v.literal("confide"),
  v.literal("feedback")
);
export default defineSchema({
  users: defineTable({
    name: v.string(),
    image: v.optional(v.string()),
    nickname: v.optional(v.string()),
    bio: v.optional(v.string()),
    classRole: v.optional(v.string()),
    role,
    membershipStatus,
  }).index("by_role", ["role"]),
  settings: defineTable({ key: v.literal("class"), className: v.string(), schoolName: v.string(), cohort: v.string(), introText: v.optional(v.string()), featuredMediaIds: v.optional(v.array(v.id("media"))), mediaBytes: v.number(), videoBytes: v.number() }).index("by_key", ["key"]),
  membershipRequests: defineTable({ userId: v.id("users"), message: v.optional(v.string()), status: v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected")) }).index("by_userId", ["userId"]).index("by_status", ["status"]),
  posts: defineTable({ authorId: v.id("users"), title: v.string(), body: v.string(), kind: postKind, status: postStatus, revision: v.optional(v.number()), mediaIds: v.array(v.id("media")), youtubeUrl: v.optional(v.string()), eventAt: v.optional(v.number()), eventLocation: v.optional(v.string()), rejectionReason: v.optional(v.string()), reviewedAt: v.optional(v.number()) }).index("by_status", ["status"]).index("by_status_and_kind", ["status", "kind"]).index("by_authorId", ["authorId"]),
  postModeration: defineTable({
    postId: v.id("posts"),
    reviewerId: v.id("users"),
    title: v.string(),
    decision: v.union(v.literal("approved"), v.literal("rejected"), v.literal("hidden")),
    reason: v.optional(v.string()),
  }),
  signupChecks: defineTable({
    token: v.string(), username: v.string(), challengeDigest: v.string(), expiresAt: v.number(), purgeAt: v.number(),
  }).index("by_purgeAt", ["purgeAt"]).index("by_token", ["token"]).index("by_challengeDigest", ["challengeDigest"]),
  media: defineTable({ ownerId: v.id("users"), storageId: v.id("_storage"), type: mediaType, size: v.number(), postId: v.optional(v.id("posts")) }).index("by_storageId", ["storageId"]).index("by_ownerId", ["ownerId"]),
  comments: defineTable({ postId: v.id("posts"), authorId: v.id("users"), body: v.string() }).index("by_postId", ["postId"]),
  reactions: defineTable({ postId: v.id("posts"), userId: v.id("users"), kind: reactionKind }).index("by_postId", ["postId"]).index("by_post_and_user", ["postId", "userId"]),
  eventRsvps: defineTable({ postId: v.id("posts"), userId: v.id("users") }).index("by_postId", ["postId"]).index("by_post_and_user", ["postId", "userId"]),
  confessions: defineTable({
    authorId: v.id("users"),
    content: v.string(),
    toLabel: v.optional(v.string()),
    tag: confessionTag,
    isAnonymous: v.boolean(),
    status: postStatus,
    heartCount: v.number(),
    reviewedAt: v.optional(v.number()),
    rejectionReason: v.optional(v.string()),
  })
    .index("by_status", ["status"])
    .index("by_authorId", ["authorId"]),
  confessionHearts: defineTable({
    confessionId: v.id("confessions"),
    userId: v.id("users"),
  })
    .index("by_confessionId", ["confessionId"])
    .index("by_confession_and_user", ["confessionId", "userId"]),
  polls: defineTable({
    authorId: v.id("users"),
    question: v.string(),
    options: v.array(v.string()),
    allowMultiple: v.boolean(),
    closesAt: v.optional(v.number()),
    closed: v.boolean(),
  }).index("by_closed", ["closed"]),
  pollVotes: defineTable({
    pollId: v.id("polls"),
    userId: v.id("users"),
    optionIndexes: v.array(v.number()),
  })
    .index("by_pollId", ["pollId"])
    .index("by_poll_and_user", ["pollId", "userId"]),
  studySchedule: defineTable({
    key: v.literal("class"),
    timetable: v.array(
      v.object({
        dayOfWeek: v.number(), // 1 = Thứ 2 ... 6 = Thứ 7
        morning: v.array(v.string()),
        afternoon: v.array(v.string()),
      })
    ),
    dutyRoster: v.array(
      v.object({
        dayOfWeek: v.number(), // 1 = Thứ 2 ... 6 = Thứ 7
        groupName: v.string(),
        note: v.optional(v.string()),
      })
    ),
  }).index("by_key", ["key"]),
  exams: defineTable({
    title: v.string(),
    subject: v.optional(v.string()),
    examAt: v.number(),
    note: v.optional(v.string()),
    createdBy: v.id("users"),
  }).index("by_examAt", ["examAt"]),
});
