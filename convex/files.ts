import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";

// Clean abandoned uploads after 24 hours, without unbounded table scans.
export const cleanupAbandoned = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const settings = await ctx.db.query("settings").withIndex("by_key", q => q.eq("key", "class")).unique();
    const featuredIds = new Set(settings?.featuredMediaIds ?? []);
    const result = await ctx.db.system.query("_storage").order("asc").paginate({ numItems: 100, cursor: args.cursor });
    for (const file of result.page) {
      if (file._creationTime >= cutoff) continue;
      const media = await ctx.db.query("media").withIndex("by_storageId", q => q.eq("storageId", file._id)).unique();
      if (media?.postId || (media && featuredIds.has(media._id))) continue;
      await ctx.storage.delete(file._id);
      if (media) {
        const latestSettings = await ctx.db.query("settings").withIndex("by_key", q => q.eq("key", "class")).unique();
        if (latestSettings) await ctx.db.patch("settings", latestSettings._id, { mediaBytes: Math.max(0, latestSettings.mediaBytes - media.size), videoBytes: Math.max(0, latestSettings.videoBytes - (media.type === "video" ? media.size : 0)) });
        await ctx.db.delete("media", media._id);
      }
    }
    if (!result.isDone && result.page.at(-1)!._creationTime < cutoff) await ctx.scheduler.runAfter(0, internal.files.cleanupAbandoned, { cursor: result.continueCursor });
    return null;
  },
});
