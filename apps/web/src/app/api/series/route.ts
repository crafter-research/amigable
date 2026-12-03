import { AmigableError, querySeries } from "@amigable/core";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const entity = searchParams.get("entity") || undefined;
  const from = searchParams.get("from") ? Number(searchParams.get("from")) : 2020;
  const to = searchParams.get("to") ? Number(searchParams.get("to")) : 2026;
  const freq = searchParams.get("freq") === "mensual" ? "mensual" : "anual";
  const source = searchParams.get("source") === "mensual" ? "mensual" : "diario";

  try {
    const res = await querySeries({
      entity,
      from,
      to,
      freq,
      source,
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
