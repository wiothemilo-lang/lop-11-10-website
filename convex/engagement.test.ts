/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import rateLimiter from "@convex-dev/rate-limiter/test";
import { api } from "./_generated/api";
import schema from "./schema";

vi.mock("@convex-dev/auth/server", () => ({
  getAuthUserId: async (ctx: {
    auth: { getUserIdentity: () => Promise<{ subject: string } | null> };
  }) => (await ctx.auth.getUserIdentity())?.subject ?? null,
}));

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setup() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);

  const ids = await t.run(async ctx => {
    const adminId = await ctx.db.insert("users", {
      name: "Admin Lớp",
      role: "admin",
      membershipStatus: "approved",
    });
    const memberId = await ctx.db.insert("users", {
      name: "Nguyễn Văn A",
      nickname: "An",
      role: "member",
      membershipStatus: "approved",
    });
    const visitorId = await ctx.db.insert("users", {
      name: "Khách Lạ",
      role: "visitor",
      membershipStatus: "none",
    });
    return { adminId, memberId, visitorId };
  });

  const asAdmin = t.withIdentity({ subject: ids.adminId });
  const asMember = t.withIdentity({ subject: ids.memberId });
  const asVisitor = t.withIdentity({ subject: ids.visitorId });
  return { t, ids, asAdmin, asMember, asVisitor };
}

describe("Daily engagement features (Confessions, Polls, Study Hub)", () => {
  it("keeps anonymous confessions private and hidden until admin approves", async () => {
    const { t, asAdmin, asMember, asVisitor } = await setup();

    // Unapproved visitor cannot submit
    await expect(
      asVisitor.mutation(api.engagement.submitConfession, {
        content: "Xin chào lớp 11/10 mình là người ngoài",
        tag: "thanks",
        isAnonymous: true,
      }),
    ).rejects.toThrow();

    // Approved member submits an anonymous confession
    const { id } = await asMember.mutation(api.engagement.submitConfession, {
      content: "Cảm ơn cả lớp đã giúp mình ôn thi giữa kỳ rất nhiều!",
      toLabel: "Cả lớp 11/10",
      tag: "thanks",
      isAnonymous: true,
    });

    // Not visible publicly before admin approval
    const beforeApproval = await t.query(api.engagement.listApprovedConfessions, {});
    expect(beforeApproval).toHaveLength(0);

    // Pending queue visible to admin without leaking real name for anonymous submission
    const pending = await asAdmin.query(api.engagement.listPendingConfessions, {});
    expect(pending).toHaveLength(1);
    expect(pending[0].submittedByLabel).not.toContain("Nguyễn Văn A");

    // Admin approves
    await asAdmin.mutation(api.engagement.reviewConfession, {
      confessionId: id,
      decision: "approved",
    });

    // Public list displays it without leaking author identity
    const afterApproval = await t.query(api.engagement.listApprovedConfessions, {});
    expect(afterApproval).toHaveLength(1);
    expect(afterApproval[0].isAnonymous).toBe(true);
    expect(afterApproval[0].authorName).toBe("Một bạn lớp 11/10");
    expect(afterApproval[0].authorImage).toBeUndefined();
    expect("authorId" in afterApproval[0]).toBe(false);

    // Heart toggle works for approved member
    await asMember.mutation(api.engagement.toggleConfessionHeart, { confessionId: id });
    const afterHeart = await asMember.query(api.engagement.listApprovedConfessions, {});
    expect(afterHeart[0].heartCount).toBe(1);
    expect(afterHeart[0].myHeart).toBe(true);
  });

  it("enforces single-choice voting, closing rules, and anonymous vote tallies on Polls", async () => {
    const { asAdmin, asMember, asVisitor } = await setup();

    // Visitor cannot create poll
    await expect(
      asVisitor.mutation(api.engagement.createPoll, {
        question: "Chọn màu áo lớp?",
        options: ["Đen", "Trắng"],
        allowMultiple: false,
      }),
    ).rejects.toThrow();

    // Approved member creates single-choice poll
    const { id: pollId } = await asMember.mutation(api.engagement.createPoll, {
      question: "Lớp mình chọn màu áo đồng phục nào?",
      options: ["Đen Obsidian", "Xanh Navy", "Kem Vintage"],
      allowMultiple: false,
    });

    // Multi-option vote rejected on single-choice poll
    await expect(
      asMember.mutation(api.engagement.castVote, {
        pollId,
        optionIndexes: [0, 1],
      }),
    ).rejects.toThrow();

    // Valid single-choice votes from member and admin
    await asMember.mutation(api.engagement.castVote, { pollId, optionIndexes: [0] });
    await asAdmin.mutation(api.engagement.castVote, { pollId, optionIndexes: [1] });

    const polls = await asMember.query(api.engagement.listPolls, {});
    expect(polls).toHaveLength(1);
    expect(polls[0].voterCount).toBe(2);
    expect(polls[0].optionCounts).toEqual([1, 1, 0]);
    expect(polls[0].myOptionIndexes).toEqual([0]);
    // Ensure voter identities are never exposed
    expect(JSON.stringify(polls[0])).not.toContain("Admin Lớp");

    // Closing poll blocks further votes
    await asMember.mutation(api.engagement.closePoll, { pollId });
    await expect(
      asAdmin.mutation(api.engagement.castVote, { pollId, optionIndexes: [2] }),
    ).rejects.toThrow();
  });

  it("restricts timetable, duty roster, and exam edits to admins only", async () => {
    const { t, asAdmin, asMember } = await setup();

    // Member cannot edit timetable or add exams
    await expect(
      asMember.mutation(api.engagement.saveTimetable, {
        timetable: [{ dayOfWeek: 1, morning: ["Toán"], afternoon: [] }],
      }),
    ).rejects.toThrow();

    await expect(
      asMember.mutation(api.engagement.addExam, {
        title: "Thi giữa kỳ",
        examAt: Date.now() + 86_400_000 * 7,
      }),
    ).rejects.toThrow();

    // Admin updates timetable, duty roster, and adds exam
    await asAdmin.mutation(api.engagement.saveTimetable, {
      timetable: [
        { dayOfWeek: 1, morning: ["Chào cờ", "Toán", "Văn"], afternoon: ["Thể dục"] },
      ],
    });
    await asAdmin.mutation(api.engagement.saveDutyRoster, {
      dutyRoster: [{ dayOfWeek: 1, groupName: "Tổ 3", note: "Lau bảng sạch" }],
    });
    const { id: examId } = await asAdmin.mutation(api.engagement.addExam, {
      title: "Kiểm tra cuối kỳ I",
      subject: "Toán & Ngữ văn",
      examAt: Date.now() + 86_400_000 * 14,
    });

    const hub = await t.query(api.engagement.getStudyHub, {});
    expect(hub.isCustomSchedule).toBe(true);
    expect(hub.timetable[0].morning).toEqual(["Chào cờ", "Toán", "Văn"]);
    expect(hub.dutyRoster[0].groupName).toBe("Tổ 3");
    expect(hub.exams).toHaveLength(1);

    await asAdmin.mutation(api.engagement.deleteExam, { examId });
    const hubAfter = await t.query(api.engagement.getStudyHub, {});
    expect(hubAfter.exams).toHaveLength(0);
  });
});
