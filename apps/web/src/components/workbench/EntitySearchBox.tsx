"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import entityIndexData from "@/data/entity-index.json";
import { type EntityItem, KIND_LABELS } from "./types";

const ALL_ENTITIES = entityIndexData.entities as EntityItem[];

const NEGATIVE_ENTITIES: Record<string, string> = {
  essalud:
    "EsSalud administra seguridad social bajo ámbito FONAFE / MTPE; su ejecución no se publica en Consulta Amigable del MEF.",
  petroperu:
    "Petroperú es una empresa estatal bajo ámbito FONAFE; no figura en Consulta Amigable SIAF.",
  sedapal:
    "SEDAPAL es una empresa estatal bajo ámbito FONAFE; no figura en Consulta Amigable SIAF.",
  fonafe:
    "Las empresas del Estado bajo FONAFE se reportan en el portal de FONAFE, no en Consulta Amigable SIAF.",
  "banco de la nacion":
    "El Banco de la Nación opera bajo régimen FONAFE y no se ejecuta mediante Consulta Amigable SIAF.",
};

const TERRITORIAL_AMB: Record<
  string,
  Array<{ id: string; role: string; label: string }>
> = {
  cusco: [
    { id: "R.99.446", role: "Gobierno Regional", label: "GORE Cusco (Pliego 446)" },
    { id: "MUNI.300684", role: "Municipalidad Provincial", label: "Municipalidad Provincial del Cusco" },
    { id: "MD.08", role: "Agregado municipal", label: "Todas las municipalidades de Cusco" },
    { id: "T.08", role: "Territorio (3 niveles)", label: "Gasto nacional, regional y local en Cusco" },
  ],
  lima: [
    { id: "R.99.463", role: "Gobierno Regional", label: "GORE Lima (Pliego 463)" },
    { id: "MUNI.301250", role: "Municipalidad Metropolitana", label: "Municipalidad Metropolitana de Lima (MML)" },
    { id: "MD.15", role: "Agregado municipal", label: "Todas las municipalidades de Lima" },
    { id: "T.15", role: "Territorio (3 niveles)", label: "Gasto de los 3 niveles en Lima" },
  ],
  callao: [
    { id: "R.99.464", role: "Gobierno Regional", label: "GORE Callao (Pliego 464)" },
    { id: "MUNI.300677", role: "Municipalidad Provincial", label: "Municipalidad Provincial del Callao" },
    { id: "MD.07", role: "Agregado municipal", label: "Todas las municipalidades del Callao" },
    { id: "T.07", role: "Territorio (3 niveles)", label: "Gasto de los 3 niveles en Callao" },
  ],
};

function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

export function EntitySearchBox({
  onSelectEntity,
  onSelectCui,
  inputId = "buscar-explorador",
  placeholder = "Busca entidad, RUC o CUI de obra: MINSA, Cusco, 20131373237, 2600073...",
  showPrompts = true,
}: {
  onSelectEntity: (id: string, label?: string) => void;
  onSelectCui?: (cui: string) => void;
  inputId?: string;
  placeholder?: string;
  showPrompts?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [searchText, setSearchText] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (inputId !== "buscar") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    const onHash = () => {
      if (window.location.hash === `#${inputId}`) {
        setTimeout(() => inputRef.current?.focus(), 120);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("hashchange", onHash);
    };
  }, [inputId]);

  const searchResult = useMemo(() => {
    const q = norm(searchText);
    if (!q) return null;
    if (/^\d{6,8}$/.test(q) && onSelectCui) {
      return { type: "cui" as const, cui: q };
    }
    for (const [k, reason] of Object.entries(NEGATIVE_ENTITIES)) {
      if (q === k || q.includes(k)) {
        return { type: "not_in_source" as const, term: k, reason };
      }
    }
    if (TERRITORIAL_AMB[q]) {
      return {
        type: "territorial" as const,
        term: q,
        choices: TERRITORIAL_AMB[q],
      };
    }
    const matches: EntityItem[] = [];
    for (const ent of ALL_ENTITIES) {
      const hay = norm(
        `${ent.id} ${ent.ruc ?? ""} ${ent.nombre} ${ent.departamento ?? ""} ${ent.aliases.join(" ")}`,
      );
      if (hay.includes(q)) {
        matches.push(ent);
        if (matches.length >= 8) break;
      }
    }
    return { type: "matches" as const, matches };
  }, [searchText]);

  const selectableOptions = useMemo(() => {
    if (!searchResult) return [];
    if (searchResult.type === "territorial") {
      return searchResult.choices.map((c) => ({ id: c.id, label: c.label }));
    }
    if (searchResult.type === "matches") {
      return searchResult.matches.map((m) => ({ id: m.id, label: m.nombre }));
    }
    return [];
  }, [searchResult]);

  useEffect(() => {
    setActiveIdx(0);
  }, [searchText]);

  const choose = (id: string, label?: string) => {
    setSearchText("");
    setDropdownOpen(false);
    onSelectEntity(id, label);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setDropdownOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (!dropdownOpen || selectableOptions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % selectableOptions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx(
        (i) => (i - 1 + selectableOptions.length) % selectableOptions.length,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (searchResult?.type === "cui") {
        setSearchText("");
        setDropdownOpen(false);
        onSelectCui?.(searchResult.cui);
        return;
      }
      const item = selectableOptions[activeIdx];
      if (item) choose(item.id, item.label);
    }
  };

  const tryPrompt = (term: string) => {
    setSearchText(term);
    setDropdownOpen(true);
    inputRef.current?.focus();
  };

  const isVisible =
    dropdownOpen && searchText.trim().length > 0 && Boolean(searchResult);

  return (
    <div className="space-y-2.5">
      <div className="relative">
        <label htmlFor="buscar" className="sr-only">
          Busca cualquiera de las 3,177 entidades del Estado
        </label>
        <svg
          width="18"
          height="18"
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3"
        >
          <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M13.5 13.5L17.5 17.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isVisible}
          aria-controls={`${inputId}-listbox`}
          aria-autocomplete="list"
          value={searchText}
          onFocus={() => setDropdownOpen(true)}
          onBlur={() => setTimeout(() => setDropdownOpen(false), 180)}
          onChange={(e) => {
            setSearchText(e.target.value);
            setDropdownOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full h-[52px] rounded-control border border-rule-strong bg-paper pl-11 pr-12 text-[15px] text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none transition-colors"
        />
        <kbd
          aria-hidden="true"
          className="hidden sm:inline-flex items-center justify-center absolute right-3.5 top-1/2 -translate-y-1/2 h-6 min-w-6 px-1.5 rounded border border-rule bg-paper-card font-mono text-[11px] text-ink-3"
        >
          /
        </kbd>

        {isVisible && searchResult && (
          <div
            id="entity-listbox"
            role="listbox"
            className="absolute left-0 right-0 top-full z-30 mt-2 rounded-control border border-rule-strong bg-paper-card shadow-pop overflow-hidden"
          >
            {searchResult.type === "cui" && (
              <div className="p-2">
                <button
                  type="button"
                  role="option"
                  aria-selected={true}
                  onMouseDown={() => {
                    setSearchText("");
                    setDropdownOpen(false);
                    onSelectCui?.(searchResult.cui);
                  }}
                  className="w-full flex items-center justify-between gap-3 rounded-lg bg-accent-tint/60 px-3.5 py-3 text-left hover:bg-accent-tint transition-colors cursor-pointer"
                >
                  <div>
                    <div className="text-[14px] font-semibold text-ink">
                      Abrir ficha de obra CUI {searchResult.cui}
                    </div>
                    <div className="text-xs text-ink-2">
                      Avance físico F12-B, costo viable vs actualizado y enlace a
                      Invierte.pe SSI
                    </div>
                  </div>
                  <span className="font-mono text-xs font-medium text-accent shrink-0">
                    Invierte.pe →
                  </span>
                </button>
              </div>
            )}

            {searchResult.type === "not_in_source" && (
              <div className="p-4 space-y-1.5 border-l-4 border-danger bg-danger-tint/40">
                <div className="font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-danger">
                  Fuera de Consulta Amigable · ENTITY_NOT_IN_SOURCE
                </div>
                <p className="text-[14px] text-ink leading-relaxed">
                  {searchResult.reason}
                </p>
              </div>
            )}

            {searchResult.type === "territorial" && (
              <div className="p-2 space-y-1">
                <div className="px-3 py-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-brass-ink">
                  4 sentidos presupuestales de &ldquo;{searchResult.term}
                  &rdquo; · elige uno
                </div>
                {searchResult.choices.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    role="option"
                    aria-selected={idx === activeIdx}
                    onMouseDown={() => choose(c.id, c.label)}
                    onMouseEnter={() => setActiveIdx(idx)}
                    className={`w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      idx === activeIdx ? "bg-paper-well" : "hover:bg-paper-well"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-ink truncate">
                        {c.label}
                      </div>
                      <div className="text-xs text-ink-3">{c.role}</div>
                    </div>
                    <span className="font-mono text-xs text-accent shrink-0">
                      {c.id}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {searchResult.type === "matches" && (
              <div className="max-h-72 overflow-y-auto p-1.5">
                {searchResult.matches.length === 0 ? (
                  <div className="p-3 text-sm text-ink-3">
                    Sin coincidencias en el catálogo 2026 (3,177 entidades).
                  </div>
                ) : (
                  searchResult.matches.map((m, idx) => (
                    <button
                      key={m.id}
                      type="button"
                      role="option"
                      aria-selected={idx === activeIdx}
                      onMouseDown={() => choose(m.id, m.nombre)}
                      onMouseEnter={() => setActiveIdx(idx)}
                      className={`w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer ${
                        idx === activeIdx ? "bg-paper-well" : "hover:bg-paper-well"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[14px] font-medium text-ink truncate">
                          {m.nombre}
                        </div>
                        <div className="text-xs text-ink-3">
                          {KIND_LABELS[m.kind] ?? m.kind}
                          {m.departamento ? ` · ${m.departamento}` : ""}
                          {m.ruc ? ` · RUC ${m.ruc}` : ""}
                        </div>
                      </div>
                      <span className="font-mono text-xs text-accent shrink-0">
                        {m.id}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {showPrompts && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-3">
          <span>Prueba:</span>
          <button
            type="button"
            onClick={() => tryPrompt("Cusco")}
            className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors cursor-pointer"
          >
            Cusco
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => tryPrompt("EsSalud")}
            className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors cursor-pointer"
          >
            EsSalud
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => choose("E.11.011", "M. DE SALUD")}
            className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors cursor-pointer"
          >
            MINSA
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => tryPrompt("Miraflores")}
            className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors cursor-pointer"
          >
            Miraflores
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => choose("NATIONAL", "República del Perú")}
            className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors cursor-pointer"
          >
            Total nacional
          </button>
        </div>
      )}
    </div>
  );
}
