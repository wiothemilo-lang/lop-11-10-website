/**
 * Server-side Cloudflare Turnstile verification helper.
 * Active automatically when `TURNSTILE_SECRET_KEY` is configured in environment variables.
 */

export interface TurnstileVerifyResult {
  success: boolean;
  enforced: boolean;
  errorCodes: string[];
}

const VERIFY_ENDPOINT = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstileToken(
  token: string | null | undefined,
  remoteIp?: string,
  secretKey: string | undefined = process.env.TURNSTILE_SECRET_KEY,
): Promise<TurnstileVerifyResult> {
  const secret = secretKey?.trim();
  if (!secret) {
    return { success: true, enforced: false, errorCodes: [] };
  }
  const cleanToken = typeof token === "string" ? token.trim() : "";
  if (!cleanToken || cleanToken.length > 2048) {
    return { success: false, enforced: true, errorCodes: ["missing-input-response"] };
  }

  const form = new URLSearchParams();
  form.set("secret", secret);
  form.set("response", cleanToken);
  if (remoteIp && remoteIp !== "unknown") {
    form.set("remoteip", remoteIp);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(VERIFY_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: controller.signal,
    });
    if (!res.ok) {
      return { success: false, enforced: true, errorCodes: ["siteverify-http-error"] };
    }
    const data = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
    return {
      success: data.success === true,
      enforced: true,
      errorCodes: Array.isArray(data["error-codes"]) ? data["error-codes"] : [],
    };
  } catch {
    return { success: false, enforced: true, errorCodes: ["siteverify-network-error"] };
  } finally {
    clearTimeout(timeout);
  }
}
