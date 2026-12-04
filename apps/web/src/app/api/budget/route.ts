import { AmigableError, queryBudget } from "@amigable/core";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const entity = searchParams.get("entity") || undefined;
  const year = searchParams.get("year") ? Number(searchParams.get("year")) : 2026;
  const source = searchParams.get("source") === "mensual" ? "mensual" : "diario";
  const by = searchParams.get("by") || (entity ? "generica" : "nivel");
  const scope = (searchParams.get("scope") || "todo") as
    | "todo"
    | "actividades"
    | "proyectos";
  const sort = searchParams.get("sort") || undefined;
  const top = searchParams.get("top")
    ? Math.min(Math.max(Number(searchParams.get("top")), 1), 50)
    : 20;
  const categoria = searchParams.get("categoria") || undefined;
  const generica = searchParams.get("generica") || undefined;
  const fuente = searchParams.get("fuente") || undefined;

  try {
    const res = await queryBudget({
      entity,
      year,
      source,
      by,
      scope,
      sort,
      top,
      filters: {
        ...(categoria ? { categoria } : {}),
        ...(generica ? { generica } : {}),
        ...(fuente ? { fuente } : {}),
      },
    });
    return NextResponse.json(res, {
      headers: {
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch (err) {
    if (err instanceof AmigableError) {
      const status =
        err.exitCode === 2 ? 400 : err.exitCode === 3 ? 404 : err.exitCode === 4 ? 502 : 500;
      return NextResponse.json(err.toJSON(), { status });
    }
    return NextResponse.json(
      { ok: false, error: { code: "INTERNAL_ERROR", message: String(err) } },
      { status: 500 },
    );
  }
}
