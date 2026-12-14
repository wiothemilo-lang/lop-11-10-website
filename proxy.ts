import { convexAuthNextjsProxy } from "@/lib/convexAuth";
// The forum is public. Refresh sessions without redirecting anonymous visitors.
export default convexAuthNextjsProxy(async () => {});
export const config = { matcher: ["/((?!auth(?:/|$)|_next/static|_next/image|favicon.ico).*)"] };
