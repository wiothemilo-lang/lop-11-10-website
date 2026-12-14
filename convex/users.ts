import { v } from "convex/values";
import { vGoogleProfile } from "@convex-dev/auth/methods/google/server";
import { internalMutation, env } from "./_generated/server";
export const createUser = internalMutation({
  args: { method: v.object({ name: v.literal("google"), profile: vGoogleProfile }) },
  returns: v.id("users"),
  handler: async (ctx, args) => {
    const profile = args.method.profile;
    // This profile is supplied server-side by Google's validated OIDC flow.
    const adminEmail = env.ADMIN_EMAIL?.trim().toLowerCase();
    const isAdmin = Boolean(adminEmail && profile.emailVerified && profile.email?.toLowerCase() === adminEmail);
    return await ctx.db.insert("users", {
      name: profile.name?.trim().slice(0, 100) || "Thành viên",
      ...(profile.picture ? { image: profile.picture } : {}),
      role: isAdmin ? "admin" : "visitor",
      membershipStatus: isAdmin ? "approved" : "none",
    });
  },
});

export const onSignIn = internalMutation({
  args: { method: v.object({ name: v.literal("google"), profile: vGoogleProfile }), userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const profile = args.method.profile;
    const adminEmail = env.ADMIN_EMAIL?.trim().toLowerCase();
    if (adminEmail && profile.emailVerified && profile.email?.toLowerCase() === adminEmail) {
      await ctx.db.patch("users", args.userId, { role: "admin", membershipStatus: "approved" });
    }
    return null;
  },
});
