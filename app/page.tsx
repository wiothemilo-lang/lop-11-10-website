import { fetchQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";
import ClassForum from "@/components/ClassForum";

export const dynamic = "force-dynamic";

export default async function Page() {
  let initialSettings;
  let initialStats;
  try {
    if (process.env.NEXT_PUBLIC_CONVEX_URL) {
      [initialSettings, initialStats] = await Promise.all([
        fetchQuery(api.forum.getSettings, {}),
        fetchQuery(api.forum.getClassStats, {}),
      ]);
    }
  } catch {
    // Fall back gracefully to client-side Convex subscription if SSR fetch fails.
  }

  return <ClassForum initialSettings={initialSettings} initialStats={initialStats} />;
}
