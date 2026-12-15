import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

describe("sample data seed", () => {
  it("creates the class album with 3 photos that belong only to the album", async () => {
    const t = convexTest(schema, modules);
    const albumId = await t.mutation(internal.seed.sampleData, {});

    const album = await t.run(async ctx => await ctx.db.get("posts", albumId));
    expect(album?.title).toBe("Album ảnh hoạt động của lớp 11/10");
    expect(album?.kind).toBe("album");
    expect(album?.mediaIds).toHaveLength(3);

    const albumMediaIds = new Set(album!.mediaIds);
    for (const mediaId of albumMediaIds) {
      const media = await t.run(async ctx => await ctx.db.get("media", mediaId));
      expect(media).not.toBeNull();
      expect(media?.type).toBe("image");
      expect(media?.size).toBeGreaterThan(0);
      // Every album photo points back to the album, not to any other post.
      expect(media?.postId).toBe(albumId);
      const file = await t.run(async ctx => await ctx.db.system.get("_storage", media!.storageId));
      expect(file).not.toBeNull();
    }

    const posts = await t.run(async ctx => await ctx.db.query("posts").collect());
    for (const post of posts) {
      if (post._id === albumId) continue;
      for (const mediaId of post.mediaIds) {
        expect(albumMediaIds.has(mediaId)).toBe(false);
      }
    }

    const albumView = (await t.query(api.forum.listPosts, { kind: "album" }))[0];
    expect(albumView.title).toBe("Album ảnh hoạt động của lớp 11/10");
    expect(albumView.media).toHaveLength(3);
    expect(albumView.media.every(m => m.url !== null)).toBe(true);
  });

  it("is safe to run again without piling up rows or files", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.seed.sampleData, {});
    const albumId = await t.mutation(internal.seed.sampleData, {});

    const counts = await t.run(async ctx => ({
      users: (await ctx.db.query("users").collect()).length,
      posts: (await ctx.db.query("posts").collect()).length,
      media: (await ctx.db.query("media").collect()).length,
      files: (await ctx.db.system.query("_storage").collect()).length,
    }));
    expect(counts).toEqual({ users: 6, posts: 6, media: 3, files: 3 });

    const albumView = (await t.query(api.forum.listPosts, { kind: "album" }))[0];
    expect(albumView._id).toBe(albumId);
    expect(albumView.media).toHaveLength(3);
  });

  it("lets the public seed run on an empty deployment, and needs SEED_SECRET once data exists", async () => {
    vi.stubEnv("SEED_SECRET", "");
    try {
      const t = convexTest(schema, modules);
      const albumId = await t.mutation(api.seed.sampleDataPublic, {});
      expect(albumId).toBeTruthy();

      // The deployment now has data, so a public call without the right secret is refused.
      await expect(t.mutation(api.seed.sampleDataPublic, {})).rejects.toThrow();
      await expect(t.mutation(api.seed.sampleDataPublic, { secret: "sai" })).rejects.toThrow();

      vi.stubEnv("SEED_SECRET", "mat-khau-thu");
      await expect(t.mutation(api.seed.sampleDataPublic, { secret: "sai" })).rejects.toThrow();
      await expect(
        t.mutation(api.seed.sampleDataPublic, { secret: "mat-khau-thu-dai-hon" }),
      ).rejects.toThrow();
      const again = await t.mutation(api.seed.sampleDataPublic, { secret: "mat-khau-thu" });
      expect(again).toBeTruthy();

      const counts = await t.run(async ctx => ({
        users: (await ctx.db.query("users").collect()).length,
        posts: (await ctx.db.query("posts").collect()).length,
      }));
      expect(counts).toEqual({ users: 6, posts: 6 });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
