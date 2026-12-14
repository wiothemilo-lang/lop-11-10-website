import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";

const MB = 1024 * 1024;
const ABANDONED_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_IMAGE_BYTES = 10 * MB;
const MAX_VIDEO_BYTES = 50 * MB;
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

function isInvalidUnregisteredBlob(contentType: string | undefined, size: number): boolean {
  const mime = (contentType ?? "").toLowerCase();
  if (size <= 0) return true;
  if (ALLOWED_IMAGE_MIMES.has(mime)) return size > MAX_IMAGE_BYTES;
  if (ALLOWED_VIDEO_MIMES.has(mime)) return size > MAX_VIDEO_BYTES;
  return true;
}

// Clean abandoned uploads after 24 hours (and invalid unregistered blobs immediately),
// without unbounded table scans.
export const cleanupAbandoned = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const cutoff = Date.now() - ABANDONED_AGE_MS;
    const settings = await ctx.db
      .query("settings")
      .withIndex("by_key", q => q.eq("key", "class"))
      .unique();
    const featuredIds = new Set(settings?.featuredMediaIds ?? []);
    const result = await ctx.db.system
      .query("_storage")
      .order("asc")
      .paginate({ numItems: 100, cursor: args.cursor });

    let freedMediaBytes = 0;
    let freedVideoBytes = 0;

    for (const file of result.page) {
      const media = await ctx.db
        .query("media")
        .withIndex("by_storageId", q => q.eq("storageId", file._id))
        .unique();
      if (media?.postId || (media && featuredIds.has(media._id))) {
        continue;
      }
      const isOldEnough = file._creationTime < cutoff;
      const isInvalidBlob = !media && isInvalidUnregisteredBlob(file.contentType, file.size);
      if (!isOldEnough && !isInvalidBlob) {
        continue;
      }
      await ctx.storage.delete(file._id);
      if (media) {
        freedMediaBytes += media.size;
        if (media.type === "video") {
          freedVideoBytes += media.size;
        }
        await ctx.db.delete("media", media._id);
      }
    }

    if (freedMediaBytes > 0 || freedVideoBytes > 0) {
      const latestSettings = await ctx.db
        .query("settings")
        .withIndex("by_key", q => q.eq("key", "class"))
        .unique();
      if (latestSettings) {
        await ctx.db.patch("settings", latestSettings._id, {
          mediaBytes: Math.max(0, latestSettings.mediaBytes - freedMediaBytes),
          videoBytes: Math.max(0, latestSettings.videoBytes - freedVideoBytes),
        });
      }
    }

    const lastFile = result.page.at(-1);
    if (
      !result.isDone &&
      lastFile !== undefined &&
      result.continueCursor !== args.cursor
    ) {
      await ctx.scheduler.runAfter(0, internal.files.cleanupAbandoned, {
        cursor: result.continueCursor,
      });
    }
    return null;
  },
});
