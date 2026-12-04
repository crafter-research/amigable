import { AmigableError, DEFAULT_YEAR, getProjectByCui } from "@amigable/core";
import { NextResponse } from "next/server";
import {
  ApiValidationError,
  assertAllowedParams,
  cacheHeadersForStatus,
  getCircuitRetryAfterSec,
  parseSafeCui,
  parseSafeYear,
  withUpstreamGuard,
} from "@/lib/server/guard";

export const runtime = "nodejs";
export const preferredRegion = ["gru1"];
export const dynamic = "force-dynamic";

const ALLOWED = ["cui", "year"];

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    assertAllowedParams(searchParams, ALLOWED);
    const cui = parseSafeCui(searchParams.get("cui"));
    const year = parseSafeYear(searchParams.get("year"), DEFAULT_YEAR);

    const data = await withUpstreamGuard(() =>
      getProjectByCui({ cui, year }),
    );
    return NextResponse.json(data, {
      status: 200,
      headers: cacheHeadersForStatus(200),
    });
  } catch (err) {
    if (err instanceof ApiValidationError) {
      return NextResponse.json(
        { ok: false, error: { code: "INVALID_PARAMS", message: err.message } },
        { status: 400, headers: cacheHeadersForStatus(400) },
      );
    }
    if (err instanceof AmigableError) {
      const status =
        err.code === "UPSTREAM_BLOCKED"
          ? 503
          : err.exitCode === 2
            ? 400
            : err.exitCode === 3
              ? 404
              : 502;
      return NextResponse.json(err.toJSON(), {
        status,
        headers: {
          ...cacheHeadersForStatus(status),
          ...(status === 503
            ? { "Retry-After": String(getCircuitRetryAfterSec()) }
            : {}),
        },
      });
    }
    return NextResponse.json(
      { ok: false, error: { code: "INTERNAL_ERROR", message: String(err) } },
      { status: 500, headers: cacheHeadersForStatus(500) },
    );
  }
}
