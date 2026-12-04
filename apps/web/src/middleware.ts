import { NextResponse, type NextRequest } from "next/server";

/**
 * Best-effort per-instance sliding-window token bucket rate limiter for /api/* and /mcp.
 * Primary edge enforcement lives in Vercel WAF; this prevents runaway single-IP bursts
 * from burning upstream MEF egress quotas.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const WINDOW_MS = 60_000;
const MAX_ENTRIES = 2_000;

function checkLimit(key: string, limit: number): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  if (buckets.size > MAX_ENTRIES) {
    for (const [k, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(k);
    }
  }
  const cur = buckets.get(key);
  if (!cur || cur.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return { ok: true, retryAfter: 0 };
  }
  if (cur.count >= limit) {
    return {
      ok: false,
      retryAfter: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)),
    };
  }
  cur.count += 1;
  return { ok: true, retryAfter: 0 };
}

export function middleware(req: NextRequest) {
  if (req.method === "OPTIONS") return NextResponse.next();

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";

  const isMcp = req.nextUrl.pathname.startsWith("/mcp");
  const limit = isMcp ? 60 : 30;
  const bucketKey = `${isMcp ? "mcp" : "api"}:${ip}`;
  const res = checkLimit(bucketKey, limit);

  if (!res.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "RATE_LIMITED",
          message:
            "Demasiadas solicitudes por minuto. Espera unos segundos o instala el CLI local (`npx amigable`).",
        },
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(res.retryAfter),
          "Cache-Control": "no-store",
        },
      },
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*", "/mcp"],
};
