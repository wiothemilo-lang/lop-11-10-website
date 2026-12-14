/**
 * Lightweight, memory-bounded sliding-window IP rate limiter for Next.js Edge/Node routes.
 * Recognizes Cloudflare (`cf-connecting-ip`) and Vercel (`x-forwarded-for`, `x-real-ip`) headers.
 */

export interface RateLimitConfig {
  /** Maximum requests allowed within `windowMs`. */
  limit: number;
  /** Window size in milliseconds. */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

interface Bucket {
  timestamps: number[];
  lastSeen: number;
}

const MAX_TRACKED_KEYS = 5000;
const stores = new Map<string, Map<string, Bucket>>();

function getStore(namespace: string): Map<string, Bucket> {
  let store = stores.get(namespace);
  if (!store) {
    store = new Map<string, Bucket>();
    stores.set(namespace, store);
  }
  return store;
}

function pruneStore(store: Map<string, Bucket>, now: number, windowMs: number) {
  for (const [key, bucket] of store.entries()) {
    if (now - bucket.lastSeen > windowMs) {
      store.delete(key);
    }
  }
  // Hard cap to prevent memory exhaustion under distributed IP spoofing
  if (store.size > MAX_TRACKED_KEYS) {
    const excess = store.size - MAX_TRACKED_KEYS;
    let removed = 0;
    for (const key of store.keys()) {
      store.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

/**
 * Extracts the client IP address from standard Cloudflare / Vercel proxy headers.
 */
export function getClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp && cfIp.length <= 64) return cfIp;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp && realIp.length <= 64) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first && first.length <= 64) return first;
  }

  return "unknown";
}

/**
 * Evaluates and records a request against a sliding-window rate limit.
 */
export function checkRateLimit(
  namespace: string,
  key: string,
  config: RateLimitConfig,
  now: number = Date.now(),
): RateLimitResult {
  const store = getStore(namespace);
  if (store.size >= MAX_TRACKED_KEYS) {
    pruneStore(store, now, config.windowMs);
  }

  const cutoff = now - config.windowMs;
  const existing = store.get(key);
  const recent = existing ? existing.timestamps.filter(t => t > cutoff) : [];

  if (recent.length >= config.limit) {
    const oldest = recent[0] ?? now;
    const retryAfterMs = Math.max(1000, oldest + config.windowMs - now);
    store.set(key, { timestamps: recent, lastSeen: now });
    return {
      allowed: false,
      limit: config.limit,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  recent.push(now);
  store.set(key, { timestamps: recent, lastSeen: now });
  return {
    allowed: true,
    limit: config.limit,
    remaining: Math.max(0, config.limit - recent.length),
    retryAfterSeconds: 0,
  };
}

/** Test-only helper to reset in-memory buckets between test cases. */
export function resetRateLimits(namespace?: string): void {
  if (namespace) {
    stores.delete(namespace);
  } else {
    stores.clear();
  }
}
