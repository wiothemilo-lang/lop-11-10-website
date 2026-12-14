import { convexAuthNextjsProxy } from "@/lib/convexAuth";

// The forum is public: proactively refresh valid sessions via httpOnly cookies
// without leaking tokens or redirecting anonymous visitors.
export default convexAuthNextjsProxy(async () => {});

// Exclude `/auth/*` handlers and static public assets to avoid redundant or racing
// session refreshes on static asset fetches.
export const config = {
  matcher: [
    "/((?!auth(?:/|$)|_next/static|_next/image|landing(?:/|$)|favicon\\.ico$|favicon\\.svg$|convex\\.svg$|robots\\.txt$|sitemap\\.xml$).*)",
  ],
};
