"use client";

import { useState } from "react";
import {
  fmtExacto,
  fmtFechaCorte,
  fmtMilMillones,
  fmtMillonesCelda,
  fmtPct,
} from "@/lib/format";
import { CopyCommand } from "../CopyCommand";
import {
  type BudgetEnvelope,
  type ProjectDetailPayload,
  cleanRowLabel,
} from "./types";

const ALERT_BADGE: Record<string, string> = {
  SIN_CERTIFICAR: "Sin certificar",
  SIN_DEVENGADO: "Sin gasto",
  BAJO_PROMEDIO_ENTIDAD: "Bajo prom.",
  DEVENGADO_SIN_GIRAR: "Por girar",
  SECUENCIA_INVERTIDA: "Sec. invertida",
};

export function ProjectsPanel({
  projectsEnv,
  loadingList,
  listError,
  activeProject,
  loadingProject,
  projectError,
  exactMode,
  onSelectEntityProjects,
  onInspectCui,
}: {
  projectsEnv: BudgetEnvelope;
  loadingList: boolean;
  listError: string | null;
  activeProject: ProjectDetailPayload | null;
  loadingProject: boolean;
  projectError: string | null;
  exactMode: boolean;
  onSelectEntityProjects: (entityId: string) => void;
  onInspectCui: (cui: string) => void;
}) {
  const [cuiInput, setCuiInput] = useState("");
  const ssi = activeProject?.data.ssi ?? null;
  const activeCui = activeProject?.data.cui ?? null;

  const fmtVal = (v: string | null | undefined) =>
    exactMode ? fmtExacto(v) : fmtMilMillones(v, { decimals: 1 });
  const fmtCell = (v: string | null | undefined) =>
    exactMode ? fmtExacto(v, false) : fmtMillonesCelda(v);

  const handleCuiSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = cuiInput.replace(/\D/g, "").trim();
    if (cleaned.length >= 6 && cleaned.length <= 8) {
      onInspectCui(cleaned);
      setCuiInput("");
    }
  };

  const cliCommand = activeCui
    ? `amigable project get ${activeCui} --year 2026`
    : `amigable project alerts --entity ${projectsEnv.entity?.id ?? "MUNI.300684"}`;

  return (
    <div>
      <div className="p-5 sm:p-7 space-y-7">
        {/* Header + entity presets + direct CUI lookup */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.025em] text-ink">
              Proyectos de inversión y obras públicas (CUI)
            </h2>
            <p className="text-xs text-ink-3">
              {projectsEnv.entity
                ? `${projectsEnv.entity.nombre} (${projectsEnv.entity.id})`
                : "Municipalidad Provincial del Cusco"}{" "}
              · corte SIAF {fmtFechaCorte(projectsEnv.provenance.as_of)} + ficha
              en vivo de Invierte.pe SSI.
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-3 pt-0.5">
              <span>Ver obras de:</span>
              {(
                [
                  ["MUNI.300684", "MP Cusco"],
                  ["MUNI.301250", "MML Lima"],
                  ["R.99.446", "GORE Cusco"],
                  ["E.11.011", "MINSA"],
                  ["E.36.036", "MTC"],
                ] as const
              ).map(([id, label], i) => (
                <span key={id} className="inline-flex items-center gap-3">
                  {i > 0 && <span aria-hidden="true">·</span>}
                  <button
                    type="button"
                    onClick={() => onSelectEntityProjects(id)}
                    className={`underline underline-offset-4 cursor-pointer ${
                      projectsEnv.entity?.id === id
                        ? "text-accent font-medium decoration-accent"
                        : "text-ink-2 decoration-rule-strong hover:text-accent"
                    }`}
                  >
                    {label}
                  </button>
                </span>
              ))}
            </div>
          </div>

          <form
            onSubmit={handleCuiSubmit}
            className="flex items-center gap-2 shrink-0"
          >
            <label htmlFor="cui-lookup" className="sr-only">
              Buscar obra por código CUI
            </label>
            <input
              id="cui-lookup"
              type="text"
              inputMode="numeric"
              value={cuiInput}
              onChange={(e) => setCuiInput(e.target.value)}
              placeholder="CUI (ej. 2640680)"
              className="h-9 w-40 rounded-control border border-rule-strong bg-paper px-3 font-mono text-xs text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              className="h-9 rounded-control bg-accent px-3.5 text-xs font-medium text-accent-ink hover:bg-accent-strong transition-colors cursor-pointer"
            >
              Ver ficha
            </button>
          </form>
        </div>

        {/* INTEGRATED INVIERTE.PE SSI OBRA CARD */}
        {loadingProject ? (
          <div
            className="rounded-card border border-rule bg-paper p-5 space-y-3"
            aria-busy="true"
          >
            <div className="h-4 w-44 rounded bg-paper-well animate-pulse" />
            <div className="h-6 w-3/4 rounded bg-paper-well animate-pulse" />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[0, 1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-16 rounded-control bg-paper-well animate-pulse"
                />
              ))}
            </div>
            <p className="text-xs font-mono text-ink-3">
              Consultando ficha de obra en Invierte.pe SSI (ofi5.mef.gob.pe)...
            </p>
          </div>
        ) : projectError ? (
          <div className="rounded-control border border-danger/30 bg-danger-tint/50 p-4 text-xs text-danger">
            {projectError}
          </div>
        ) : activeProject ? (
          <div className="rounded-card border border-rule-strong bg-paper p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-accent text-accent-ink px-2.5 py-0.5 font-mono font-medium">
                    CUI {activeProject.data.cui}
                  </span>
                  {ssi?.situacion && (
                    <span className="rounded-full bg-accent-tint text-accent px-2.5 py-0.5 font-medium">
                      {ssi.situacion}
                    </span>
                  )}
                  {ssi?.estado && (
                    <span className="rounded-full bg-paper-well text-ink-2 px-2.5 py-0.5 font-medium">
                      {ssi.estado}
                    </span>
                  )}
                  {ssi?.fecha_ult_act_f12b && (
                    <span className="text-ink-3">
                      Formato 12-B al {fmtFechaCorte(ssi.fecha_ult_act_f12b)}
                    </span>
                  )}
                </div>
                <h3 className="text-[17px] sm:text-[19px] font-semibold leading-snug tracking-[-0.015em] text-ink">
                  {ssi?.nombre ?? `Proyecto de inversión CUI ${activeProject.data.cui}`}
                </h3>
                {ssi?.uei && (
                  <p className="text-xs text-ink-3">
                    UEI: <span className="text-ink-2">{ssi.uei}</span>
                  </p>
                )}
              </div>

              <a
                href={activeProject.data.ssi_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center h-9 px-3.5 rounded-control border border-accent bg-accent-tint text-xs font-medium text-accent hover:bg-accent hover:text-accent-ink transition-colors shrink-0"
              >
                Abrir ficha Invierte.pe SSI ↗
              </a>
            </div>

            {!ssi && activeProject.summary && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-control bg-paper-card border border-rule px-3.5 py-3">
                    <div className="text-xs text-ink-3">PIM {activeProject.query.year}</div>
                    <div className="text-base font-semibold tabular-nums text-ink mt-0.5">
                      {fmtVal(activeProject.summary.pim)}
                    </div>
                  </div>
                  <div className="rounded-control bg-paper-card border border-rule px-3.5 py-3">
                    <div className="text-xs text-ink-3">Gastado {activeProject.query.year}</div>
                    <div className="text-base font-semibold tabular-nums text-ink mt-0.5">
                      {fmtVal(activeProject.summary.devengado)}
                    </div>
                  </div>
                  <div className="rounded-control bg-paper-card border border-rule px-3.5 py-3">
                    <div className="text-xs text-ink-3">Avance {activeProject.query.year}</div>
                    <div className="text-base font-semibold tabular-nums text-accent mt-0.5">
                      {fmtPct(activeProject.summary.avance_pct)}
                    </div>
                  </div>
                  <div className="rounded-control bg-paper-card border border-rule px-3.5 py-3">
                    <div className="text-xs text-ink-3">Por gastar</div>
                    <div className="text-base font-semibold tabular-nums text-ink mt-0.5">
                      {fmtVal(activeProject.summary.fases.saldo_por_devengar)}
                    </div>
                  </div>
                </div>
                <div className="rounded-control bg-brass-tint px-4 py-2.5 text-xs text-ink-2">
                  <strong className="font-semibold text-brass-ink">
                    Ficha física F12-B (Invierte.pe SSI):{" "}
                  </strong>
                  <code className="font-mono text-ink">ofi5.mef.gob.pe</code> bloqueó
                  o agotó el tiempo desde el servidor en la nube. Abre el enlace
                  oficial arriba o corre{" "}
                  <code className="font-mono text-ink">
                    npx amigable project get {activeProject.data.cui}
                  </code>{" "}
                  en tu terminal local desde Perú.
                </div>
              </div>
            )}

            {ssi && (
              <>
                {/* Dual progress comparison: Physical F12-B vs Financial */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-control border border-rule bg-paper-card p-4 space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-ink-2">
                        Avance físico de obra (F12-B)
                      </span>
                      <span className="text-2xl font-semibold tabular-nums text-ink">
                        {fmtPct(ssi.avance_fisico_pct)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-paper-well overflow-hidden">
                      <div
                        className="h-full rounded-full bg-brass"
                        style={{
                          width: `${Math.max(2, Math.min(100, ssi.avance_fisico_pct ?? 0))}%`,
                        }}
                      />
                    </div>
                    <div className="text-[11px] text-ink-3">
                      Avance físico reportado por la Unidad Ejecutora de
                      Inversiones.
                    </div>
                  </div>

                  <div className="rounded-control border border-rule bg-paper-card p-4 space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-ink-2">
                        Avance financiero acumulado
                      </span>
                      <span className="text-2xl font-semibold tabular-nums text-accent">
                        {fmtPct(ssi.avance_financiero_acum_pct)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-paper-well overflow-hidden">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{
                          width: `${Math.max(2, Math.min(100, ssi.avance_financiero_acum_pct ?? 0))}%`,
                        }}
                      />
                    </div>
                    <div className="text-[11px] text-ink-3 tabular-nums">
                      {fmtVal(ssi.devengado_acumulado)} devengado acumulado de{" "}
                      {fmtVal(ssi.costo_actualizado)}.
                    </div>
                  </div>
                </div>

                {ssi.brecha_financiero_fisico_pp !== null &&
                  Math.abs(ssi.brecha_financiero_fisico_pp) >= 15 && (
                    <div className="rounded-control bg-brass-tint px-4 py-2.5 text-xs text-ink">
                      <strong className="font-semibold text-brass-ink">
                        Brecha financiero vs físico:{" "}
                      </strong>
                      <span className="tabular-nums font-medium">
                        {ssi.brecha_financiero_fisico_pp >= 0 ? "+" : ""}
                        {ssi.brecha_financiero_fisico_pp.toFixed(1)} pp
                      </span>{" "}
                      {ssi.brecha_financiero_fisico_pp > 0
                        ? "(el gasto acumulado va por encima del avance físico reportado en F12-B)."
                        : "(el avance físico reportado va por encima del devengado acumulado)."}
                    </div>
                  )}

                {/* 4 compact KPIs */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-control bg-paper-card border border-rule px-3.5 py-3">
                    <div className="text-xs text-ink-3">Costo viable</div>
                    <div className="text-base font-semibold tabular-nums text-ink mt-0.5 break-words">
                      {fmtVal(ssi.monto_viable)}
                    </div>
                  </div>
                  <div className="rounded-control bg-paper-card border border-rule px-3.5 py-3">
                    <div className="text-xs text-ink-3">Costo actualizado</div>
                    <div className="text-base font-semibold tabular-nums text-ink mt-0.5 break-words">
                      {fmtVal(ssi.costo_actualizado)}{" "}
                      {ssi.variacion_costo_pct !== null && (
                        <span
                          className={`text-xs font-medium ${
                            ssi.variacion_costo_pct > 10
                              ? "text-brass-ink"
                              : "text-accent"
                          }`}
                        >
                          ({ssi.variacion_costo_pct >= 0 ? "+" : ""}
                          {ssi.variacion_costo_pct}%)
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-control bg-paper-card border border-rule px-3.5 py-3">
                    <div className="text-xs text-ink-3">Plazo de ejecución</div>
                    <div className="text-sm font-semibold tabular-nums text-ink mt-1">
                      {ssi.fecha_inicio_ejecucion && ssi.fecha_fin_ejecucion
                        ? `${ssi.fecha_inicio_ejecucion} -> ${ssi.fecha_fin_ejecucion}`
                        : "Sin fechas F12-B"}
                    </div>
                  </div>
                  <div className="rounded-control bg-paper-card border border-rule px-3.5 py-3">
                    <div className="text-xs text-ink-3">Beneficiarios</div>
                    <div className="text-base font-semibold tabular-nums text-ink mt-0.5">
                      {ssi.beneficiarios
                        ? ssi.beneficiarios.toLocaleString("en-US")
                        : "No reportado"}
                    </div>
                  </div>
                </div>

                {(ssi.modalidad_ejecucion || ssi.tiene_expediente_tecnico !== null) && (
                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-3 pt-1">
                    {ssi.modalidad_ejecucion && (
                      <span>
                        Modalidad:{" "}
                        <span className="text-ink-2">{ssi.modalidad_ejecucion}</span>
                      </span>
                    )}
                    {ssi.tiene_expediente_tecnico !== null && (
                      <span>
                        Expediente técnico:{" "}
                        <span className="text-ink-2">
                          {ssi.tiene_expediente_tecnico ? "Registrado" : "No"}
                        </span>
                      </span>
                    )}
                    {ssi.funcion && (
                      <span>
                        Función: <span className="text-ink-2">{ssi.funcion}</span>
                      </span>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}

        {/* PROJECTS LIST TABLE */}
        {loadingList ? (
          <div className="rounded-control bg-paper-well px-4 py-3 text-xs font-mono text-ink-2">
            Cargando cartera de proyectos de inversión (ordenado por mayor saldo por gastar)...
          </div>
        ) : listError ? (
          <div className="rounded-control border border-danger/30 bg-danger-tint/50 px-4 py-3 text-xs text-danger">
            {listError}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[14px] font-semibold text-ink">
                Top {projectsEnv.rows.length} proyectos por saldo pendiente{" "}
                <span className="font-normal text-ink-3">
                  {exactMode ? "(S/ exacto)" : "(S/ millones)"}
                </span>
              </h3>
              <span className="text-xs text-ink-3">
                Haz clic en cualquier obra para cargar su ficha de Invierte.pe
                SSI
              </span>
            </div>

            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-rule-strong text-xs font-medium text-ink-3">
                    <th className="py-2.5 pr-3 font-medium">CUI y Obra</th>
                    <th className="py-2.5 px-2.5 text-right font-medium">PIM</th>
                    <th className="py-2.5 px-2.5 text-right font-medium">
                      Gastado
                    </th>
                    <th className="py-2.5 px-2.5 text-right font-medium">
                      Avance
                    </th>
                    <th className="py-2.5 px-2.5 text-right font-medium">
                      Por gastar
                    </th>
                    <th className="py-2.5 pl-2.5 text-right font-medium">
                      Ficha SSI
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {projectsEnv.rows.map((r) => {
                    const rowCui = r.code;
                    const isSelected = activeCui === rowCui;
                    return (
                      <tr
                        key={r.code}
                        className={`transition-colors ${
                          isSelected
                            ? "bg-accent-tint/50"
                            : "hover:bg-paper-well/60"
                        }`}
                      >
                        <td className="py-3 pr-3 text-ink max-w-[360px]">
                          <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                            <span className="font-mono text-xs font-semibold text-accent">
                              {rowCui}
                            </span>
                            {r.alertas.slice(0, 2).map((a) => (
                              <span
                                key={a}
                                className="rounded bg-brass-tint px-1.5 py-0.5 text-[10px] font-medium text-brass-ink"
                              >
                                {ALERT_BADGE[a] ?? a}
                              </span>
                            ))}
                          </div>
                          <div className="text-[13px] text-ink-2 line-clamp-2">
                            {cleanRowLabel(r.label)}
                          </div>
                        </td>
                        <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap">
                          {fmtCell(r.pim)}
                        </td>
                        <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap">
                          {fmtCell(r.devengado)}
                        </td>
                        <td className="py-3 px-2.5 text-right tabular-nums font-medium whitespace-nowrap">
                          {fmtPct(r.avance_pct)}
                        </td>
                        <td className="py-3 px-2.5 text-right tabular-nums text-ink-2 whitespace-nowrap">
                          {fmtCell(r.fases.saldo_por_devengar)}
                        </td>
                        <td className="py-3 pl-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onInspectCui(rowCui)}
                            className={`rounded-control px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                              isSelected
                                ? "bg-accent text-accent-ink"
                                : "border border-rule-strong bg-paper text-ink hover:border-accent hover:text-accent"
                            }`}
                          >
                            {isSelected ? "Abierta" : "Ver ficha"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile stacked project list */}
            <div className="sm:hidden divide-y divide-rule border-t border-rule">
              {projectsEnv.rows.map((r) => (
                <div key={r.code} className="py-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-accent">
                      CUI {r.code}
                    </span>
                    <button
                      type="button"
                      onClick={() => onInspectCui(r.code)}
                      className="rounded-control border border-rule-strong bg-paper px-2.5 py-1 text-xs font-medium text-ink"
                    >
                      Ver ficha SSI
                    </button>
                  </div>
                  <div className="text-xs text-ink leading-snug">
                    {cleanRowLabel(r.label)}
                  </div>
                  <div className="text-xs text-ink-2 tabular-nums flex flex-wrap gap-x-3">
                    <span>PIM {fmtMilMillones(r.pim)}</span>
                    <span>Avance {fmtPct(r.avance_pct)}</span>
                    <span>Saldo {fmtMilMillones(r.fases.saldo_por_devengar)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-rule bg-paper-well/60 px-5 sm:px-7 py-3.5 rounded-b-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <CopyCommand
          command={cliCommand}
          variant="light"
          size="sm"
          className="w-full sm:max-w-lg"
        />
        <a
          href={activeProject?.data.ssi_url ?? projectsEnv.provenance.portal_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-accent hover:underline shrink-0"
        >
          Ver en Invierte.pe SSI ↗
        </a>
      </div>
    </div>
  );
}
