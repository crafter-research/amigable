import { AmigableError, DEFAULT_YEAR, queryBudget } from "@amigable/core";
import { NextResponse } from "next/server";
import {
  ApiValidationError,
  assertAllowedParams,
  cacheHeadersForStatus,
  getCircuitRetryAfterSec,
  parseSafeBy,
  parseSafeScope,
  parseSafeSort,
  parseSafeSource,
  parseSafeText,
  parseSafeTop,
  parseSafeYear,
  withUpstreamGuard,
} from "@/lib/server/guard";

export const runtime = "nodejs";
export const preferredRegion = ["gru1"];
export const dynamic = "force-dynamic";

const ALLOWED = [
  "entity",
  "year",
  "source",
  "by",
  "scope",
  "sort",
  "top",
  "categoria",
  "funcion",
  "fuente",
  "rubro",
  "generica",
  "proyecto",
];

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    assertAllowedParams(searchParams, ALLOWED);

    const entity = parseSafeText(searchParams.get("entity"), "entity");
    const year = parseSafeYear(searchParams.get("year"), DEFAULT_YEAR);
    const source = parseSafeSource(searchParams.get("source"));
    const by = parseSafeBy(searchParams.get("by"));
    const scope = parseSafeScope(searchParams.get("scope"));
    const sort = parseSafeSort(searchParams.get("sort"));
    const top = parseSafeTop(searchParams.get("top"), 20, 50);

    const filters = {
      categoria: parseSafeText(searchParams.get("categoria"), "categoria"),
      funcion: parseSafeText(searchParams.get("funcion"), "funcion"),
      fuente: parseSafeText(searchParams.get("fuente"), "fuente"),
      rubro: parseSafeText(searchParams.get("rubro"), "rubro"),
      generica: parseSafeText(searchParams.get("generica"), "generica"),
      proyecto: parseSafeText(searchParams.get("proyecto"), "proyecto"),
    };

    const data = await withUpstreamGuard(() =>
      queryBudget({
        entity,
        year,
        source,
        by,
        scope,
        sort,
        top,
        filters,
      }),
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
