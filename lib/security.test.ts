import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";
import * as refreshRoute from "../app/auth/refresh/route";
import * as signinRoute from "../app/auth/signin/route";
import * as signoutRoute from "../app/auth/signout/route";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  ALLOWED_MEDIA_MIME_TYPES,
  ALLOWED_VIDEO_MIME_TYPES,
  buildContentSecurityPolicy,
  classifyAllowedUploadMime,
  getSecurityHeaders,
  isAllowedImageMime,
  safeExternalUrl,
  safeMediaUrl,
  safeYouTubeUrl,
} from "./security";
import {
  getAuthCookieOptions,
  isSameOriginAuthRequest,
  normalizeServerOrigin,
  resolveServerAllowedOrigins,
  withAuthSecurity,
} from "./serverAuth";

function parseCspDirectives(csp: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawDirective of csp.split(";")) {
    const trimmed = rawDirective.trim();
    if (!trimmed) continue;
    const spaceIdx = trimmed.indexOf(" ");
    if (spaceIdx === -1) {
      map.set(trimmed, "");
    } else {
      map.set(trimmed.slice(0, spaceIdx), trimmed.slice(spaceIdx + 1).trim());
    }
  }
  return map;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("safeExternalUrl", () => {
  it("accepts and normalizes valid HTTPS URLs", () => {
    expect(safeExternalUrl("https://example.com/path?a=1#frag")).toBe(
      "https://example.com/path?a=1#frag"
    );
    expect(safeExternalUrl("  HTTPS://Example.COM:443/docs  ")).toBe(
      "https://example.com/docs"
    );
  });

  it("rejects empty, nullish, non-string, and overly long inputs", () => {
    expect(safeExternalUrl(undefined)).toBeNull();
    expect(safeExternalUrl(null)).toBeNull();
    expect(safeExternalUrl("")).toBeNull();
    expect(safeExternalUrl("   \t\n  ")).toBeNull();
    expect(safeExternalUrl(123 as unknown as string)).toBeNull();
    expect(safeExternalUrl(`https://example.com/${"a".repeat(2040)}`)).toBeNull();
  });

  it("blocks XSS and non-HTTPS schemes", () => {
    const dangerous = [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(document.cookie)",
      "  javascript:alert(1)",
      "java\tscript:alert(1)",
      "java\nscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "data:image/svg+xml,<svg onload=alert(1)>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "blob:https://example.com/550e8400-e29b-41d4-a716-446655440000",
      "ftp://example.com/file.zip",
      "http://example.com/insecure",
      "//example.com/protocol-relative",
      "https:///missing-host",
    ];
    for (const payload of dangerous) {
      expect(safeExternalUrl(payload), payload).toBeNull();
    }
  });

  it("blocks embedded credentials, authority spoofing, and control characters", () => {
    const spoofed = [
      "https://user:pass@example.com/path",
      "https://user@example.com/path",
      "https://@example.com/path",
      "https://trusted.com@evil.com/path",
      "https://trusted.com\\@evil.com/path",
      "https://evil.com\\trusted.com",
      "https://example.com/path\u0000null",
      "https://example.com/path\r\nX-Injected: 1",
      "https://example.com/path\u007f",
    ];
    for (const payload of spoofed) {
      expect(safeExternalUrl(payload), payload).toBeNull();
    }
  });
});

describe("safeYouTubeUrl", () => {
  it("accepts exact allowlisted HTTPS YouTube hostnames", () => {
    expect(safeYouTubeUrl("https://youtube.com/watch?v=dQw4w9WgXcQ")).toBe(
      "https://youtube.com/watch?v=dQw4w9WgXcQ"
    );
    expect(safeYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s")).toBe(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"
    );
    expect(safeYouTubeUrl("https://youtu.be/dQw4w9WgXcQ")).toBe(
      "https://youtu.be/dQw4w9WgXcQ"
    );
    expect(safeYouTubeUrl("https://m.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ"
    );
    expect(safeYouTubeUrl("HTTPS://WWW.YOUTUBE.COM:443/shorts/abc123")).toBe(
      "https://www.youtube.com/shorts/abc123"
    );
  });

  it("blocks YouTube host spoofing, non-HTTPS, custom ports, credentials, and length abuse", () => {
    const malicious = [
      "https://evil.com/youtube.com",
      "https://evil.com/watch?v=1&ref=youtube.com",
      "https://youtube.com.evil.com/watch?v=1",
      "https://evil-youtube.com/watch?v=1",
      "https://notyoutu.be/abc",
      "https://music.youtube.com/watch?v=1",
      "https://youtube.com@evil.com/watch?v=1",
      "https://user:pass@www.youtube.com/watch?v=1",
      "https://www.youtube.com\\@evil.com/watch?v=1",
      "https://www.youtube.com%2f@evil.com/watch?v=1",
      "http://www.youtube.com/watch?v=1",
      "https://www.youtube.com:8443/watch?v=1",
      "javascript:alert('https://youtube.com')",
      "data:text/html,https://www.youtube.com/watch?v=1",
      `https://www.youtube.com/watch?v=${"x".repeat(500)}`,
      "https://www.youtube.com/watch?v=abc\u0000",
    ];
    for (const payload of malicious) {
      expect(safeYouTubeUrl(payload), payload).toBeNull();
    }
  });
});

describe("safeMediaUrl", () => {
  it("allows safe local /landing/ raster paths and blocks traversal, SVG, and arbitrary paths", () => {
    expect(safeMediaUrl("/landing/classroom-light.jpg")).toBe(
      "/landing/classroom-light.jpg"
    );
    expect(safeMediaUrl("/landing/nested/photo_01.webp")).toBe(
      "/landing/nested/photo_01.webp"
    );

    const blockedLocal = [
      "/landing/../favicon.svg",
      "/landing/..%2fsecret.jpg",
      "/landing/evil.svg",
      "/landing/evil.SVG",
      "/landing//double-slash.jpg",
      "/landing/photo.jpg?onerror=alert(1)",
      "/landing/photo.jpg#hash",
      "/favicon.svg",
      "/etc/passwd",
      "//evil.com/image.png",
    ];
    for (const payload of blockedLocal) {
      expect(safeMediaUrl(payload), payload).toBeNull();
    }
  });

  it("allows valid HTTPS media URLs and blocks dangerous schemes and credentials", () => {
    expect(
      safeMediaUrl("https://happy-otter-123.convex.cloud/api/storage/abc")
    ).toBe("https://happy-otter-123.convex.cloud/api/storage/abc");
    expect(safeMediaUrl("https://lh3.googleusercontent.com/a/avatar")).toBe(
      "https://lh3.googleusercontent.com/a/avatar"
    );

    const blocked = [
      "javascript:alert(1)",
      "data:image/svg+xml,<svg onload=alert(1)>",
      "data:image/png;base64,iVBORw0KGgo=",
      "vbscript:msgbox(1)",
      "blob:https://example.com/123",
      "file:///tmp/photo.png",
      "http://evil.com/photo.png",
      "https://user:pass@happy-otter-123.convex.cloud/api/storage/abc",
      "https://lh3.googleusercontent.com@evil.com/avatar.png",
    ];
    for (const payload of blocked) {
      expect(safeMediaUrl(payload), payload).toBeNull();
    }
  });

  it("restricts local HTTP media URLs to localhost/127.0.0.1 in non-production only", () => {
    expect(
      safeMediaUrl("http://127.0.0.1:3210/api/storage/1", { allowLocalHttp: true })
    ).toBe("http://127.0.0.1:3210/api/storage/1");
    expect(
      safeMediaUrl("http://localhost:3210/api/storage/1", { allowLocalHttp: true })
    ).toBe("http://localhost:3210/api/storage/1");

    expect(
      safeMediaUrl("http://127.0.0.1:3210/api/storage/1", { allowLocalHttp: false })
    ).toBeNull();
    expect(
      safeMediaUrl("http://localhost:3210/api/storage/1", { allowLocalHttp: false })
    ).toBeNull();

    expect(
      safeMediaUrl("http://localhost@evil.com/x.png", { allowLocalHttp: true })
    ).toBeNull();
    expect(
      safeMediaUrl("http://user:pass@127.0.0.1:3210/x.png", { allowLocalHttp: true })
    ).toBeNull();

    vi.stubEnv("NODE_ENV", "production");
    expect(safeMediaUrl("http://127.0.0.1:3210/api/storage/1")).toBeNull();
    expect(safeMediaUrl("http://localhost:3210/api/storage/1")).toBeNull();
  });
});

describe("upload MIME classification", () => {
  it("matches exact raster image and video allowlists and rejects SVG/HTML/scripts", () => {
    expect(ALLOWED_IMAGE_MIME_TYPES).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/avif",
      "image/gif",
    ]);
    expect(ALLOWED_VIDEO_MIME_TYPES).toEqual([
      "video/mp4",
      "video/webm",
      "video/quicktime",
    ]);
    expect(ALLOWED_MEDIA_MIME_TYPES).toHaveLength(8);

    for (const mime of ALLOWED_IMAGE_MIME_TYPES) {
      expect(classifyAllowedUploadMime(mime)).toBe("image");
      expect(classifyAllowedUploadMime(`  ${mime.toUpperCase()}  `)).toBe("image");
      expect(isAllowedImageMime(mime)).toBe(true);
    }

    for (const mime of ALLOWED_VIDEO_MIME_TYPES) {
      expect(classifyAllowedUploadMime(mime)).toBe("video");
      expect(isAllowedImageMime(mime)).toBe(false);
    }

    const rejected = [
      "image/svg+xml",
      "IMAGE/SVG+XML",
      "image/svg+xml; charset=utf-8",
      "text/html",
      "application/javascript",
      "application/xhtml+xml",
      "application/octet-stream",
      "image/x-icon",
      "",
      null,
      undefined,
    ];
    for (const mime of rejected) {
      expect(classifyAllowedUploadMime(mime), String(mime)).toBeNull();
      expect(isAllowedImageMime(mime), String(mime)).toBe(false);
    }
  });
});

describe("HTTP security headers and next.config.ts", () => {
  it("disables X-Powered-By and attaches security headers to /(.*) in next.config.ts", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(typeof nextConfig.headers).toBe("function");

    const rules = await nextConfig.headers!();
    const catchAll = rules.find(rule => rule.source === "/(.*)");
    expect(catchAll).toBeDefined();

    const byKey = new Map(catchAll!.headers.map(h => [h.key, h.value]));
    expect(byKey.get("X-Content-Type-Options")).toBe("nosniff");
    expect(byKey.get("X-Frame-Options")).toBe("DENY");
    expect(byKey.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(byKey.get("Permissions-Policy")).toBe(
      "camera=(), microphone=(), geolocation=(), payment=()"
    );
    expect(byKey.get("Content-Security-Policy")).toBeTruthy();
  });

  it("enforces strict production CSP without unsafe-eval and with HSTS", () => {
    const headers = getSecurityHeaders({ isProd: true });
    const byKey = new Map(headers.map(h => [h.key, h.value]));

    expect(byKey.get("Strict-Transport-Security")).toBe(
      "max-age=63072000; includeSubDomains; preload"
    );
    expect(byKey.get("X-Content-Type-Options")).toBe("nosniff");
    expect(byKey.get("X-Frame-Options")).toBe("DENY");

    const csp = byKey.get("Content-Security-Policy")!;
    expect(csp).toBe(buildContentSecurityPolicy(true));
    const directives = parseCspDirectives(csp);

    expect(directives.get("default-src")).toBe("'self'");
    expect(directives.get("script-src")).toBe("'self' 'unsafe-inline' https://challenges.cloudflare.com");
    expect(directives.get("script-src")).not.toContain("'unsafe-eval'");
    expect(directives.get("style-src")).toBe("'self' 'unsafe-inline'");
    expect(directives.get("object-src")).toBe("'none'");
    expect(directives.get("frame-src")).toBe("https://challenges.cloudflare.com");
    expect(directives.get("frame-ancestors")).toBe("'none'");
    expect(directives.get("base-uri")).toBe("'self'");
    expect(directives.get("form-action")).toBe("'self'");
    expect(directives.has("upgrade-insecure-requests")).toBe(true);

    // Production CSP must not allow localhost/127.0.0.1 HTTP/WS endpoints.
    expect(csp).not.toContain("http://127.0.0.1");
    expect(csp).not.toContain("http://localhost");
    expect(csp).not.toContain("ws://127.0.0.1");
    expect(csp).not.toContain("ws://localhost");

    // Required Convex & Google OAuth origins remain permitted.
    expect(directives.get("img-src")).toContain("https://*.convex.cloud");
    expect(directives.get("img-src")).toContain("https://lh3.googleusercontent.com");
    expect(directives.get("connect-src")).toContain("https://*.convex.cloud");
    expect(directives.get("connect-src")).toContain("wss://*.convex.cloud");
    expect(directives.get("connect-src")).toContain("https://accounts.google.com");
  });

  it("relaxes only local dev directives when isProd is false and omits HSTS/upgrade-insecure-requests", () => {
    const headers = getSecurityHeaders({ isProd: false });
    const byKey = new Map(headers.map(h => [h.key, h.value]));

    expect(byKey.has("Strict-Transport-Security")).toBe(false);
    expect(byKey.get("X-Content-Type-Options")).toBe("nosniff");
    expect(byKey.get("X-Frame-Options")).toBe("DENY");

    const csp = byKey.get("Content-Security-Policy")!;
    const directives = parseCspDirectives(csp);
    expect(directives.has("upgrade-insecure-requests")).toBe(false);
    expect(directives.get("object-src")).toBe("'none'");
    expect(directives.get("frame-ancestors")).toBe("'none'");
  });
});

describe("SSR auth CSRF, origin, cookie, and /auth/* route security", () => {
  it("normalizes trusted server origins and enforces secure cookies in production", () => {
    expect(normalizeServerOrigin("https://Class1110.vercel.app/some/path?x=1")).toBe(
      "https://class1110.vercel.app"
    );
    expect(normalizeServerOrigin("http://localhost:3000/callback")).toBe(
      "http://localhost:3000"
    );
    expect(normalizeServerOrigin("http://127.0.0.1:3000")).toBe(
      "http://127.0.0.1:3000"
    );
    expect(normalizeServerOrigin("http://example.com")).toBeNull();
    expect(normalizeServerOrigin("javascript:alert(1)")).toBeNull();
    expect(normalizeServerOrigin("https://user:pass@example.com")).toBeNull();
    expect(normalizeServerOrigin("https://trusted.com@evil.com")).toBeNull();
    expect(normalizeServerOrigin("https://example.com\r\n")).toBeNull();

    expect(
      resolveServerAllowedOrigins(
        "https://class1110.vercel.app/path, http://evil.com, javascript:alert(1), http://localhost:3000"
      )
    ).toEqual(["https://class1110.vercel.app", "http://localhost:3000"]);

    expect(getAuthCookieOptions(true)).toEqual({ path: "/", secure: true });
    expect(getAuthCookieOptions(false)).toEqual({ path: "/", secure: false });
  });

  it("enforces Origin, Sec-Fetch-Site, scheme downgrade, and Host checks on auth requests", () => {
    const prodSameOrigin = new Request("https://class1110.vercel.app/auth/signout", {
      method: "POST",
      headers: {
        host: "class1110.vercel.app",
        origin: "https://class1110.vercel.app",
        "sec-fetch-site": "same-origin",
      },
    });
    expect(isSameOriginAuthRequest(prodSameOrigin, { isProduction: true })).toBe(true);

    const devSameOrigin = new Request("http://localhost:3000/auth/refresh", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "sec-fetch-site": "same-origin",
      },
    });
    expect(isSameOriginAuthRequest(devSameOrigin, { isProduction: false })).toBe(true);

    const blockedRequests: Array<[string, Request, boolean]> = [
      [
        "missing Origin",
        new Request("https://class1110.vercel.app/auth/signout", {
          method: "POST",
          headers: { host: "class1110.vercel.app", "sec-fetch-site": "same-origin" },
        }),
        true,
      ],
      [
        "null Origin",
        new Request("https://class1110.vercel.app/auth/signout", {
          method: "POST",
          headers: { host: "class1110.vercel.app", origin: "null" },
        }),
        true,
      ],
      [
        "cross-site Origin",
        new Request("https://class1110.vercel.app/auth/signout", {
          method: "POST",
          headers: {
            host: "class1110.vercel.app",
            origin: "https://evil.example",
            "sec-fetch-site": "cross-site",
          },
        }),
        true,
      ],
      [
        "same-site subdomain Sec-Fetch-Site",
        new Request("https://class1110.vercel.app/auth/signout", {
          method: "POST",
          headers: {
            host: "class1110.vercel.app",
            origin: "https://class1110.vercel.app",
            "sec-fetch-site": "same-site",
          },
        }),
        true,
      ],
      [
        "HTTP-to-HTTPS scheme downgrade in production",
        new Request("https://class1110.vercel.app/auth/signout", {
          method: "POST",
          headers: {
            host: "class1110.vercel.app",
            origin: "http://class1110.vercel.app",
            "sec-fetch-site": "same-origin",
          },
        }),
        true,
      ],
      [
        "HTTP Origin behind X-Forwarded-Proto: https",
        new Request("http://localhost:3000/auth/signout", {
          method: "POST",
          headers: {
            host: "localhost:3000",
            origin: "http://localhost:3000",
            "x-forwarded-proto": "https",
          },
        }),
        false,
      ],
      [
        "Origin containing path",
        new Request("https://class1110.vercel.app/auth/signout", {
          method: "POST",
          headers: {
            host: "class1110.vercel.app",
            origin: "https://class1110.vercel.app/evil",
          },
        }),
        true,
      ],
      [
        "Origin containing credentials",
        new Request("https://class1110.vercel.app/auth/signout", {
          method: "POST",
          headers: {
            host: "class1110.vercel.app",
            origin: "https://user@class1110.vercel.app",
          },
        }),
        true,
      ],
      [
        "Malformed Host header",
        new Request("https://class1110.vercel.app/auth/signout", {
          method: "POST",
          headers: {
            host: "class1110.vercel.app/evil",
            origin: "https://class1110.vercel.app",
          },
        }),
        true,
      ],
    ];

    for (const [label, req, isProduction] of blockedRequests) {
      expect(
        isSameOriginAuthRequest(req, { isProduction, allowedOrigins: [] }),
        label
      ).toBe(false);
    }
  });

  it("blocks CSRF and form-encoded POSTs in withAuthSecurity and sets no-store headers", async () => {
    const inner = vi.fn(async () => Response.json({ ok: true }));
    const protectedHandler = withAuthSecurity(inner, {
      isProduction: true,
      allowedOrigins: [],
    });

    const crossSiteRes = await protectedHandler(
      new Request("https://class1110.vercel.app/auth/signout", {
        method: "POST",
        headers: {
          host: "class1110.vercel.app",
          origin: "https://evil.example",
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
        },
        body: "{}",
      })
    );
    expect(crossSiteRes.status).toBe(403);
    expect(await crossSiteRes.json()).toEqual({ tokens: null });
    expect(crossSiteRes.headers.get("cache-control")).toBe("no-store, private");
    expect(crossSiteRes.headers.get("pragma")).toBe("no-cache");
    expect(crossSiteRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(inner).not.toHaveBeenCalled();

    for (const formType of [
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=abc",
      "text/plain",
    ]) {
      const formRes = await protectedHandler(
        new Request("https://class1110.vercel.app/auth/signout", {
          method: "POST",
          headers: {
            host: "class1110.vercel.app",
            origin: "https://class1110.vercel.app",
            "sec-fetch-site": "same-origin",
            "content-type": formType,
          },
          body: "a=1",
        })
      );
      expect(formRes.status, formType).toBe(415);
      expect(formRes.headers.get("cache-control")).toBe("no-store, private");
      expect(inner).not.toHaveBeenCalled();
    }

    const okRes = await protectedHandler(
      new Request("https://class1110.vercel.app/auth/signout", {
        method: "POST",
        headers: {
          host: "class1110.vercel.app",
          origin: "https://class1110.vercel.app",
          "sec-fetch-site": "same-origin",
          "content-type": "application/json; charset=utf-8",
        },
        body: "{}",
      })
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("no-store, private");
    expect(okRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(inner).toHaveBeenCalledTimes(1);
  });

  it("mounts POST-only dynamic route handlers that block cross-site and form POSTs on /auth/*", async () => {
    const routes = [
      { name: "signin", mod: signinRoute, path: "/auth/signin" },
      { name: "signout", mod: signoutRoute, path: "/auth/signout" },
      { name: "refresh", mod: refreshRoute, path: "/auth/refresh" },
    ];

    for (const { name, mod, path } of routes) {
      expect(mod.dynamic, name).toBe("force-dynamic");
      expect(typeof mod.POST, name).toBe("function");
      expect("GET" in mod, `${name} must not expose GET`).toBe(false);

      const csrfRes = await mod.POST(
        new Request(`https://class1110.vercel.app${path}`, {
          method: "POST",
          headers: {
            host: "class1110.vercel.app",
            origin: "https://attacker.example",
            "sec-fetch-site": "cross-site",
          },
        })
      );
      expect(csrfRes.status, `${name} cross-site`).toBe(403);
      expect(csrfRes.headers.get("cache-control")).toBe("no-store, private");

      const formRes = await mod.POST(
        new Request(`https://class1110.vercel.app${path}`, {
          method: "POST",
          headers: {
            host: "class1110.vercel.app",
            origin: "https://class1110.vercel.app",
            "sec-fetch-site": "same-origin",
            "content-type": "application/x-www-form-urlencoded",
          },
          body: "x=1",
        })
      );
      expect(formRes.status, `${name} form-encoded`).toBe(415);
      expect(formRes.headers.get("cache-control")).toBe("no-store, private");
    }
  });
});

describe("Login username & auth JSON payload SQLi/NoSQLi hardening", () => {
  it("blocks SQL injection, NoSQL operators, and unsafe chars in login usernames", async () => {
    const { validateLoginUsername, hasDangerousJsonKeys } = await import("./security");
    const { withAuthSecurity } = await import("./serverAuth");

    for (const bad of [
      "' OR '1'='1",
      "admin'--",
      '"; DROP TABLE users;--',
      "admin; SELECT * FROM users",
      "user$ne",
      "user{1}",
      "<script>alert(1)</script>",
      "ab",
      "a".repeat(41),
      "bad..name",
      " leading",
      "trailing ",
      "admin\u0000",
    ]) {
      expect(validateLoginUsername(bad).ok, bad).toBe(false);
    }

    expect(validateLoginUsername("minh_anh.11-10")).toEqual({
      ok: true,
      username: "minh_anh.11-10",
    });

    expect(hasDangerousJsonKeys({ args: { $ne: null } })).toBe(true);
    expect(hasDangerousJsonKeys(JSON.parse('{"args":{"__proto__":{"admin":true}}}'))).toBe(true);
    expect(hasDangerousJsonKeys({ args: { username: "minh_anh", password: "Password123!" } })).toBe(false);

    // withAuthSecurity rejects SQLi usernames & NoSQL/proto keys on POST /auth/signin with 400
    const handler = withAuthSecurity(async () => Response.json({ ok: true }), {
      isProduction: true,
      allowedOrigins: ["https://11-10-hnh-page.vercel.app"],
    });

    const sqliReq = new Request("https://11-10-hnh-page.vercel.app/auth/signin", {
      method: "POST",
      headers: {
        host: "11-10-hnh-page.vercel.app",
        origin: "https://11-10-hnh-page.vercel.app",
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        args: { username: "' OR '1'='1", password: "Password123!" },
      }),
    });
    expect((await handler(sqliReq)).status).toBe(400);

    const nosqlReq = new Request("https://11-10-hnh-page.vercel.app/auth/signin", {
      method: "POST",
      headers: {
        host: "11-10-hnh-page.vercel.app",
        origin: "https://11-10-hnh-page.vercel.app",
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        args: { username: { $ne: "" }, password: "Password123!" },
      }),
    });
    expect((await handler(nosqlReq)).status).toBe(400);

    const validReq = new Request("https://11-10-hnh-page.vercel.app/auth/signin", {
      method: "POST",
      headers: {
        host: "11-10-hnh-page.vercel.app",
        origin: "https://11-10-hnh-page.vercel.app",
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        args: { username: "minh_anh_1110", password: "Password123!" },
      }),
    });
    expect((await handler(validReq)).status).toBe(200);
  });
});

describe("DDoS IP rate limiting & Cloudflare Turnstile verification", () => {
  it("uses Vercel ingress addresses and enforces sliding-window 429 rate limits", async () => {
    const { checkRateLimit, getClientIp, resetRateLimits } = await import("./rateLimit");
    const { withAuthSecurity } = await import("./serverAuth");
    const { verifyTurnstileToken } = await import("./turnstile");

    resetRateLimits("test-ns");
    const cfReq = new Request("https://11-10-hnh-page.vercel.app/auth/signin", {
      headers: {
        "cf-connecting-ip": "203.0.113.42",
        "x-forwarded-for": "198.51.100.1, 10.0.0.1",
      },
    });
    expect(getClientIp(cfReq, true)).toBe("198.51.100.1");
    expect(getClientIp(cfReq, false)).toBe("unknown");

    // 3 requests allowed, 4th blocked with retryAfterSeconds >= 1
    expect(checkRateLimit("test-ns", "203.0.113.42", { limit: 3, windowMs: 60_000 }, 1000).allowed).toBe(true);
    expect(checkRateLimit("test-ns", "203.0.113.42", { limit: 3, windowMs: 60_000 }, 2000).allowed).toBe(true);
    expect(checkRateLimit("test-ns", "203.0.113.42", { limit: 3, windowMs: 60_000 }, 3000).allowed).toBe(true);
    const blocked = checkRateLimit("test-ns", "203.0.113.42", { limit: 3, windowMs: 60_000 }, 4000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(57);

    // withAuthSecurity returns 429 + Retry-After when IP rate limit is exceeded
    resetRateLimits("test-auth-rl");
    const handler = withAuthSecurity(async () => Response.json({ ok: true }), {
      isProduction: true,
      allowedOrigins: ["https://11-10-hnh-page.vercel.app"],
      rateLimitNamespace: "test-auth-rl",
      rateLimit: { limit: 2, windowMs: 60_000 },
    });
    const makeReq = () =>
      new Request("https://11-10-hnh-page.vercel.app/auth/signin", {
        method: "POST",
        headers: {
          host: "11-10-hnh-page.vercel.app",
          origin: "https://11-10-hnh-page.vercel.app",
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
          "cf-connecting-ip": "198.51.100.99",
        },
        body: JSON.stringify({ args: { username: "minh_anh", password: "Password123!" } }),
      });

    expect((await handler(makeReq())).status).toBe(200);
    expect((await handler(makeReq())).status).toBe(200);
    const rlRes = await handler(makeReq());
    expect(rlRes.status).toBe(429);
    expect(rlRes.headers.get("retry-after")).toBeTruthy();

    // Turnstile degrades safely when TURNSTILE_SECRET_KEY is not set, and rejects empty token when set
    expect(await verifyTurnstileToken(null, "203.0.113.42", "")).toEqual({
      success: true,
      enforced: false,
      errorCodes: [],
    });
    const enforcedFail = await verifyTurnstileToken("", "203.0.113.42", "test-secret");
    expect(enforcedFail.success).toBe(false);
    expect(enforcedFail.enforced).toBe(true);
  });
});
