import {
  AmigableError,
  type AmigableEnvelope,
  DEFAULT_YEAR,
  MAX_SUPPORTED_YEAR,
  type SsiProjectFicha,
  getProjectByCui,
  queryBudget,
} from "@amigable/core";
import { unstable_cache } from "next/cache";
import cierreData from "@/data/cierre-2026.json";
import liveSnapshot from "@/data/live-snapshot.json";
import projectsSnapshot from "@/data/projects-snapshot.json";
import type { BudgetEnvelope } from "@/components/workbench/types";
import { withUpstreamGuard } from "./guard";

export interface CierreEntityRow {
  id: string;
  code: string;
  nombre: string;
  ruc: string | null;
  departamento: string | null;
  pim: string;
  devengado: string;
  saldo: string;
  avance_pct: number | null;
  pct_certificado: number | null;
  cuello: string | null;
}

export interface CierreGapWork {
  cui: string;
  nombre: string;
  entidad: string;
  departamento: string | null;
  pim_anio: string;
  costo_actualizado: string;
  avance_financiero_acum_pct: number;
  avance_fisico_pct: number;
  brecha_pp: number;
}

export interface CierreDataset {
  generated_at: string;
  year: number;
  as_of: string;
  datos_abiertos_last_modified: string | null;
  totals: {
    gores_summary: BudgetEnvelope["summary"];
    nacional_sectores_summary: BudgetEnvelope["summary"];
    municipalidades_summary: BudgetEnvelope["summary"];
    municipalidades_total_count: number;
  };
  ministerios: CierreEntityRow[];
  gores: CierreEntityRow[];
  municipalidades: CierreEntityRow[];
  top_brecha_obras: CierreGapWork[];
}

export function getLiveSnapshot() {
  return liveSnapshot;
}

export function getCierreDataset(): CierreDataset {
  return cierreData as unknown as CierreDataset;
}

const fetchEntityBudgetCached = unstable_cache(
  async (
    entityId: string,
    year: number,
    scope: "todo" | "actividades" | "proyectos",
  ) => {
    return withUpstreamGuard(() =>
      queryBudget({
        entity: entityId,
        year,
        scope,
        by: "generica",
        sort: "-pim",
        top: 30,
      }),
    );
  },
  ["amigable-entity-budget-v1"],
  { revalidate: 3600, tags: ["siaf"] },
);

const fetchProjectCachedInner = unstable_cache(
  async (cui: string, year: number) => {
    return withUpstreamGuard(() => getProjectByCui({ cui, year }));
  },
  ["amigable-project-cui-v1"],
  { revalidate: 3600, tags: ["siaf", "ssi"] },
);

export type EntityBudgetResult =
  | { state: "live"; env: AmigableEnvelope }
  | { state: "snapshot"; env: BudgetEnvelope }
  | { state: "empty"; year: number }
  | { state: "unavailable"; reason: string };

export async function getEntityBudget(
  entityId: string,
  year = DEFAULT_YEAR,
  scope: "todo" | "actividades" | "proyectos" = "todo",
): Promise<EntityBudgetResult> {
  try {
    const env = await fetchEntityBudgetCached(entityId, year, scope);
    return { state: "live", env };
  } catch (err) {
    if (err instanceof AmigableError && err.code === "EMPTY_RESULT") {
      return { state: "empty", year };
    }
    // Fall back to featured snapshot when same year and default scope
    if (year === DEFAULT_YEAR && scope === "todo") {
      const featured = (
        liveSnapshot.featured as unknown as Record<string, BudgetEnvelope>
      )[entityId];
      if (featured) {
        return { state: "snapshot", env: featured };
      }
    }
    return {
      state: "unavailable",
      reason:
        err instanceof Error
          ? err.message
          : "No se pudo consultar MEF Consulta Amigable en este momento.",
    };
  }
}

export type ProjectCuiResult =
  | {
      state: "live" | "snapshot";
      env: AmigableEnvelope<{
        cui: string;
        ssi_url: string;
        ssi: SsiProjectFicha | null;
        por_nivel: AmigableEnvelope["rows"];
        ejecutoras: Array<{
          nivel: string;
          row: AmigableEnvelope["rows"][number];
        }>;
      }>;
    }
  | { state: "not_found" }
  | { state: "unavailable"; reason: string };

export async function getProjectCached(
  cui: string,
  year = DEFAULT_YEAR,
): Promise<ProjectCuiResult> {
  try {
    const env = await fetchProjectCachedInner(cui, year);
    return { state: "live", env };
  } catch (err) {
    if (err instanceof AmigableError && err.code === "EMPTY_RESULT") {
      return { state: "not_found" };
    }
    const feat = (
      projectsSnapshot as unknown as {
        featured_project?: {
          data?: { cui?: string };
        };
      }
    ).featured_project;
    if (year === DEFAULT_YEAR && feat?.data?.cui === cui) {
      return {
        state: "snapshot",
        env: feat as unknown as Extract<ProjectCuiResult, { env: unknown }>["env"],
      };
    }
    return {
      state: "unavailable",
      reason:
        err instanceof Error
          ? err.message
          : "No se pudo consultar el proyecto en este momento.",
    };
  }
}

export function findCierrePeerContext(entityId: string): {
  groupLabel: string;
  rank: number;
  total: number;
  peers: CierreEntityRow[];
} | null {
  const cierre = getCierreDataset();
  const groups: Array<{ label: string; rows: CierreEntityRow[] }> = [
    { label: "Sectores nacionales", rows: cierre.ministerios },
    { label: "Gobiernos regionales", rows: cierre.gores },
    { label: "Top municipalidades", rows: cierre.municipalidades },
  ];
  for (const g of groups) {
    const idx = g.rows.findIndex((r) => r.id === entityId);
    if (idx >= 0) {
      const peers: CierreEntityRow[] = [];
      for (const offset of [-1, 1, -2, 2]) {
        const candidate = g.rows[idx + offset];
        if (candidate && candidate.id !== entityId && peers.length < 3) {
          peers.push(candidate);
        }
      }
      return {
        groupLabel: g.label,
        rank: idx + 1,
        total: g.rows.length,
        peers,
      };
    }
  }
  return null;
}

export function getSupportedYearsDesc(): number[] {
  const years: number[] = [];
  for (let y = MAX_SUPPORTED_YEAR; y >= 2016; y--) {
    years.push(y);
  }
  return years;
}
