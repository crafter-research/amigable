"use client";

import { useMemo, useState } from "react";
import entityIndexData from "@/data/entity-index.json";
import snapshotData from "@/data/live-snapshot.json";
import projectsSnapshot from "@/data/projects-snapshot.json";
import { AvancePanel } from "./AvancePanel";
import { ComparePanel } from "./ComparePanel";
import { EntitySearchBox } from "./EntitySearchBox";
import { ProjectsPanel } from "./ProjectsPanel";
import { SeriesPanel } from "./SeriesPanel";
import type {
  BudgetEnvelope,
  ComparePayload,
  EntityItem,
  ProjectDetailPayload,
  SeriesPayload,
} from "./types";

const ALL_ENTITIES = entityIndexData.entities as EntityItem[];
const NATIONAL_AVG_PCT =
  (snapshotData.national_diario.summary?.avance_pct as number | null) ?? 80.7;

type ScopeMode = "todo" | "actividades" | "proyectos";

export function WorkbenchRoot() {
  const [activeTab, setActiveTab] = useState<
    "avance" | "proyectos" | "compare" | "series"
  >("avance");
  const [sourceFeed, setSourceFeed] = useState<"diario" | "mensual">("diario");
  const [scope, setScope] = useState<ScopeMode>("todo");
  const [exactMode, setExactMode] = useState(false);

  // Strict fail-closed entity state: NEVER fall back to national_diario while loading or on error
  const [selectedId, setSelectedId] = useState<string>("NATIONAL");
  const [selectedLabel, setSelectedLabel] = useState<string>(
    "República del Perú",
  );
  const [liveEnvelope, setLiveEnvelope] = useState<BudgetEnvelope | null>(null);
  const [loadingLive, setLoadingLive] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  // Projects (CUI) + Invierte.pe SSI state
  const [projectsEnv, setProjectsEnv] = useState<BudgetEnvelope>(
    projectsSnapshot.default_projects as unknown as BudgetEnvelope,
  );
  const [loadingProjectsList, setLoadingProjectsList] = useState(false);
  const [projectsListError, setProjectsListError] = useState<string | null>(
    null,
  );
  const [activeProject, setActiveProject] =
    useState<ProjectDetailPayload | null>(
      projectsSnapshot.featured_project as unknown as ProjectDetailPayload,
    );
  const [loadingProject, setLoadingProject] = useState(false);
  const [projectError, setProjectError] = useState<string | null>(null);

  // Compare state
  const [compareData, setCompareData] = useState<ComparePayload>(
    snapshotData.default_compare as unknown as ComparePayload,
  );
  const [compareInput, setCompareInput] = useState("minsa, minedu, mtc");
  const [loadingCompare, setLoadingCompare] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  // Series state
  const [seriesChoice, setSeriesChoice] = useState<"NATIONAL" | "E.11.011">(
    "NATIONAL",
  );
  const [customSeries, setCustomSeries] = useState<SeriesPayload | null>(null);
  const [loadingSeries, setLoadingSeries] = useState(false);
  const [seriesError, setSeriesError] = useState<string | null>(null);

  const featuredMap = snapshotData.featured as unknown as Record<
    string,
    BudgetEnvelope
  >;

  const activeEnvelope: BudgetEnvelope | null = useMemo(() => {
    if (loadingLive || liveError) return null;
    if (liveEnvelope) return liveEnvelope;
    if (scope !== "todo") return null;
    if (selectedId === "NATIONAL") {
      return (
        sourceFeed === "mensual"
          ? snapshotData.national_mensual
          : snapshotData.national_diario
      ) as unknown as BudgetEnvelope;
    }
    if (sourceFeed === "diario" && featuredMap[selectedId]) {
      return featuredMap[selectedId];
    }
    return null;
  }, [
    liveEnvelope,
    loadingLive,
    liveError,
    selectedId,
    sourceFeed,
    scope,
    featuredMap,
  ]);

  const selectEntity = async (
    id: string,
    label?: string,
    feed = sourceFeed,
    nextScope = scope,
  ) => {
    const foundName =
      label ??
      (id === "NATIONAL"
        ? "República del Perú"
        : ALL_ENTITIES.find((e) => e.id === id)?.nombre ?? id);

    setActiveTab("avance");
    setSelectedId(id);
    setSelectedLabel(foundName);
    setLiveError(null);

    if (
      nextScope === "todo" &&
      (id === "NATIONAL" || (feed === "diario" && featuredMap[id]))
    ) {
      setLiveEnvelope(null);
      setLoadingLive(false);
      return;
    }

    setLiveEnvelope(null);
    setLoadingLive(true);
    try {
      const params = new URLSearchParams({
        source: feed,
        scope: nextScope,
        by: id === "NATIONAL" ? "nivel" : "generica",
        year: "2026",
      });
      if (id !== "NATIONAL") params.set("entity", id);
      const res = await fetch(`/api/budget?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLiveError(
          data?.error?.message ??
            "No se pudo consultar esta entidad en el MEF en este momento.",
        );
      } else {
        setLiveEnvelope(data as BudgetEnvelope);
      }
    } catch {
      setLiveError(
        "No se pudo conectar con el servicio de consulta. Intenta nuevamente o usa la CLI local.",
      );
    } finally {
      setLoadingLive(false);
    }
  };

  const handleFeedSwitch = (feed: "diario" | "mensual") => {
    if (feed === sourceFeed) return;
    setSourceFeed(feed);
    void selectEntity(selectedId, selectedLabel, feed, scope);
  };

  const handleScopeSwitch = (nextScope: ScopeMode) => {
    if (nextScope === scope) return;
    setScope(nextScope);
    void selectEntity(selectedId, selectedLabel, sourceFeed, nextScope);
  };

  const loadEntityProjects = async (entityId: string) => {
    setProjectsListError(null);
    if (entityId === projectsSnapshot.default_entity_id && sourceFeed === "diario") {
      setProjectsEnv(
        projectsSnapshot.default_projects as unknown as BudgetEnvelope,
      );
      return;
    }
    setLoadingProjectsList(true);
    try {
      const res = await fetch(
        `/api/budget?entity=${encodeURIComponent(entityId)}&by=proyecto&scope=proyectos&sort=-saldo&top=12&year=2026&source=${sourceFeed}`,
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setProjectsListError(
          data?.error?.message ?? "No se pudo cargar la cartera de proyectos.",
        );
      } else {
        setProjectsEnv(data as BudgetEnvelope);
      }
    } catch {
      setProjectsListError("Error de red consultando proyectos.");
    } finally {
      setLoadingProjectsList(false);
    }
  };

  const inspectProjectCui = async (cui: string) => {
    setActiveTab("proyectos");
    setProjectError(null);
    if (cui === projectsSnapshot.featured_cui) {
      setActiveProject(
        projectsSnapshot.featured_project as unknown as ProjectDetailPayload,
      );
      return;
    }
    setLoadingProject(true);
    try {
      const res = await fetch(
        `/api/project?cui=${encodeURIComponent(cui)}&year=2026`,
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setProjectError(
          data?.error?.message ??
            `No se encontró información para el CUI ${cui}.`,
        );
      } else {
        setActiveProject(data as ProjectDetailPayload);
      }
    } catch {
      setProjectError("Error de red consultando /api/project.");
    } finally {
      setLoadingProject(false);
    }
  };

  const runLiveCompare = async (entitiesCsv: string) => {
    setCompareInput(entitiesCsv);
    setCompareError(null);
    setLoadingCompare(true);
    try {
      const res = await fetch(
        `/api/compare?entities=${encodeURIComponent(entitiesCsv)}&by=categoria&year=2026&source=${sourceFeed}`,
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setCompareError(
          data?.error?.message ?? "No se pudo completar el comparativo.",
        );
      } else {
        setCompareData(data as ComparePayload);
      }
    } catch {
      setCompareError("Error de red consultando /api/compare.");
    } finally {
      setLoadingCompare(false);
    }
  };

  const runLiveSeriesForSelected = async () => {
    if (selectedId === "NATIONAL" || selectedId === "E.11.011") {
      setCustomSeries(null);
      setSeriesChoice(selectedId);
      return;
    }
    setLoadingSeries(true);
    setSeriesError(null);
    try {
      const res = await fetch(
        `/api/series?entity=${encodeURIComponent(selectedId)}&from=2020&to=2026&freq=anual&source=${sourceFeed}`,
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setSeriesError(
          data?.error?.message ?? "No se pudo cargar la serie histórica.",
        );
      } else {
        setCustomSeries(data as SeriesPayload);
      }
    } catch {
      setSeriesError("Error de red consultando /api/series.");
    } finally {
      setLoadingSeries(false);
    }
  };

  const activeSeries: SeriesPayload = customSeries
    ? customSeries
    : seriesChoice === "E.11.011"
      ? (snapshotData.minsa_series as unknown as SeriesPayload)
      : (snapshotData.national_series as unknown as SeriesPayload);

  const scopeFlag = scope !== "todo" ? ` --scope ${scope}` : "";
  const sourceFlag = sourceFeed === "mensual" ? " --source mensual" : "";
  const cliCommand =
    activeTab === "avance"
      ? selectedId === "NATIONAL"
        ? `amigable budget get --by nivel${scopeFlag}${sourceFlag}`
        : `amigable budget get --entity ${selectedId} --by generica${scopeFlag}${sourceFlag}`
      : activeTab === "compare"
        ? `amigable budget compare --entities "${compareInput.replace(/\s+/g, "")}" --by categoria`
        : `amigable budget series${activeSeries.entity ? ` --entity ${activeSeries.entity.id}` : ""} --from 2020 --to 2026 --freq anual`;

  return (
    <section
      id="explorador"
      aria-label="Explorador presupuestal"
      className="rounded-card border border-rule bg-paper-card shadow-card overflow-visible"
    >
      <div className="p-5 sm:p-6 border-b border-rule space-y-4">
        <EntitySearchBox
          onSelectEntity={(id, label) => void selectEntity(id, label)}
          onSelectCui={(cui) => void inspectProjectCui(cui)}
        />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
          <div
            role="tablist"
            aria-label="Vistas del explorador"
            className="inline-flex rounded-control bg-paper-well p-1 self-start max-w-full overflow-x-auto"
          >
            {(
              [
                ["avance", "Avance"],
                ["proyectos", "Proyectos (CUI)"],
                ["compare", "Comparar"],
                ["series", "Historia 2020-2026"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                onClick={() => {
                  setActiveTab(id);
                  if (
                    id === "proyectos" &&
                    selectedId !== "NATIONAL" &&
                    projectsEnv.entity?.id !== selectedId
                  ) {
                    void loadEntityProjects(selectedId);
                  }
                }}
                className={`px-3.5 py-1.5 rounded-[7px] text-[13px] font-medium transition-all whitespace-nowrap cursor-pointer ${
                  activeTab === id
                    ? "bg-paper-card text-ink shadow-card"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === "avance" && (
              <div
                aria-label="Tipo de gasto"
                className="inline-flex rounded-control bg-paper-well p-1"
              >
                {(
                  [
                    ["todo", "Todo"],
                    ["actividades", "Actividades"],
                    ["proyectos", "Obras"],
                  ] as const
                ).map(([s, lbl]) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={scope === s}
                    onClick={() => handleScopeSwitch(s)}
                    className={`px-2.5 py-1 rounded-[7px] text-xs font-medium transition-all cursor-pointer ${
                      scope === s
                        ? "bg-paper-card text-ink shadow-card"
                        : "text-ink-2 hover:text-ink"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}

            <div className="inline-flex rounded-control bg-paper-well p-1">
              <button
                type="button"
                aria-pressed={sourceFeed === "diario"}
                onClick={() => handleFeedSwitch("diario")}
                className={`px-2.5 py-1 rounded-[7px] text-xs font-medium transition-all cursor-pointer ${
                  sourceFeed === "diario"
                    ? "bg-paper-card text-ink shadow-card"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                Diario
              </button>
              <button
                type="button"
                aria-pressed={sourceFeed === "mensual"}
                onClick={() => handleFeedSwitch("mensual")}
                className={`px-2.5 py-1 rounded-[7px] text-xs font-medium transition-all cursor-pointer ${
                  sourceFeed === "mensual"
                    ? "bg-paper-card text-ink shadow-card"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                Mensual
              </button>
            </div>

            <div className="inline-flex rounded-control bg-paper-well p-1">
              <button
                type="button"
                aria-pressed={!exactMode}
                onClick={() => setExactMode(false)}
                className={`px-2.5 py-1 rounded-[7px] text-xs font-medium transition-all cursor-pointer ${
                  !exactMode
                    ? "bg-paper-card text-ink shadow-card"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                Millones
              </button>
              <button
                type="button"
                aria-pressed={exactMode}
                onClick={() => setExactMode(true)}
                className={`px-2.5 py-1 rounded-[7px] text-xs font-medium transition-all cursor-pointer ${
                  exactMode
                    ? "bg-paper-card text-ink shadow-card"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                Exacto
              </button>
            </div>
          </div>
        </div>
      </div>

      {activeTab === "avance" && (
        <AvancePanel
          envelope={activeEnvelope}
          loading={loadingLive}
          error={liveError}
          selectedId={selectedId}
          selectedLabel={selectedLabel}
          sourceFeed={sourceFeed}
          exactMode={exactMode}
          nationalAvgPct={NATIONAL_AVG_PCT}
          cliCommand={cliCommand}
          onRetry={() =>
            void selectEntity(selectedId, selectedLabel, sourceFeed, scope)
          }
          onResetNational={() => {
            setScope("todo");
            void selectEntity("NATIONAL", "República del Perú", "diario", "todo");
          }}
        />
      )}

      {activeTab === "proyectos" && (
        <ProjectsPanel
          projectsEnv={projectsEnv}
          loadingList={loadingProjectsList}
          listError={projectsListError}
          activeProject={activeProject}
          loadingProject={loadingProject}
          projectError={projectError}
          exactMode={exactMode}
          onSelectEntityProjects={(entityId) =>
            void loadEntityProjects(entityId)
          }
          onInspectCui={(cui) => void inspectProjectCui(cui)}
        />
      )}

      {activeTab === "compare" && (
        <ComparePanel
          data={compareData}
          loading={loadingCompare}
          error={compareError}
          compareInput={compareInput}
          exactMode={exactMode}
          cliCommand={cliCommand}
          onRunPreset={(csv) => void runLiveCompare(csv)}
        />
      )}

      {activeTab === "series" && (
        <SeriesPanel
          series={activeSeries}
          loading={loadingSeries}
          error={seriesError}
          seriesChoice={seriesChoice}
          hasCustom={Boolean(customSeries)}
          selectedId={selectedId}
          selectedLabel={selectedLabel}
          exactMode={exactMode}
          cliCommand={cliCommand}
          onPickNational={() => {
            setCustomSeries(null);
            setSeriesChoice("NATIONAL");
          }}
          onPickMinsa={() => {
            setCustomSeries(null);
            setSeriesChoice("E.11.011");
          }}
          onLoadSelected={() => void runLiveSeriesForSelected()}
        />
      )}
    </section>
  );
}
