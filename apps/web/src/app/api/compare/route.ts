import { AmigableError, compareEntities } from "@amigable/core";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawEntities = (searchParams.get("entities") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const year = searchParams.get("year") ? Number(searchParams.get("year")) : 2026;
  const source = searchParams.get("source") === "mensual" ? "mensual" : "diario";
  const by = searchParams.get("by") || undefined;
  const sort = searchParams.get("sort") || "-avance";

  try {
    const res = await compareEntities({
      entities: rawEntities,
      year,
      source,
      by,
      sort,
      top: 12,
    });
    return NextResponse.json(res, {
      headers: {
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch (err) {
    if (err instanceof AmigableError) {
      const status =
        err.exitCode === 2 ? 400 : err.exitCode === 4 ? 502 : 500;
      return NextResponse.json(err.toJSON(), { status });
    }
    return NextResponse.json(
      { ok: false, error: { code: "INTERNAL_ERROR", message: String(err) } },
      { status: 500 },
    );
  }
}
