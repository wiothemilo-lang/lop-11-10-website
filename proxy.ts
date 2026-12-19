import { NextResponse } from "next/server";
import { convexAuthNextjsProxy } from "@/lib/convexAuth";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";

// Apply a per-instance burst limit and refresh sessions without redirecting visitors.
export default convexAuthNextjsProxy(async request => {
  const ip = getClientIp(request);
  const rl = checkRateLimit("edge-page", ip, { limit: 120, windowMs: 60_000 });
  if (!rl.allowed) {
    return new NextResponse("Quá nhiều yêu cầu từ địa chỉ IP của bạn. Vui lòng thử lại sau ít phút.", {
      status: 429,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Retry-After": String(rl.retryAfterSeconds),
        "X-RateLimit-Limit": String(rl.limit),
        "X-RateLimit-Remaining": "0",
      },
    });
  }
});

// Exclude `/auth/*`, `/api/*`, and static public assets to avoid redundant or racing
// session refreshes on static asset fetches.
export const config = {
  matcher: [
    "/((?!auth(?:/|$)|api(?:/|$)|_next/static|_next/image|landing(?:/|$)|favicon\\.ico$|favicon\\.svg$|convex\\.svg$|robots\\.txt$|sitemap\\.xml$).*)",
  ],
};
