import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { isSameOriginAuthRequest } from "@/lib/serverAuth";
import { verifyTurnstileToken } from "@/lib/turnstile";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginAuthRequest(request)) {
    return Response.json({ success: false, error: "Forbidden" }, { status: 403 });
  }

  const ip = getClientIp(request);
  const rl = checkRateLimit("turnstile", ip, { limit: 20, windowMs: 60_000 });
  if (!rl.allowed) {
    return Response.json(
      { success: false, error: "Quá nhiều yêu cầu xác minh. Vui lòng thử lại sau." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
    );
  }

  let token: string | undefined;
  try {
    const body = (await request.json()) as { token?: unknown };
    if (typeof body?.token === "string") token = body.token;
  } catch {
    return Response.json({ success: false, error: "Invalid JSON" }, { status: 400 });
  }

  const result = await verifyTurnstileToken(token, ip);
  if (!result.success) {
    return Response.json(
      { success: false, error: "Xác minh Cloudflare Turnstile thất bại. Hãy thử lại." },
      { status: 403 },
    );
  }

  return Response.json(
    { success: true, enforced: result.enforced },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
