import { CopyCommand } from "./CopyCommand";

const CARDS = [
  {
    eyebrow: "Terminal",
    title: "CLI en Node ESM",
    description:
      "Cualquier entidad en ~2 s; JSON automático en pipes y CSV UTF-8 BOM para Excel.",
    command: "npx amigable avance minsa",
  },
  {
    eyebrow: "MCP 2026-07-28 + Skills",
    title: "Claude, Codex y Cursor",
    description:
      "10 tools read-only (con RUC SUNAT), server/discover y Skills over MCP (SEP-2640: skills/list, skills/get, skill://).",
    command: "claude mcp add --transport http amigable https://amigable.crafter.ing/mcp",
  },
  {
    eyebrow: "Skills evergreen",
    title: "Instala el skill en tu agente",
    description:
      "Stub ligero que carga la guía operativa y los playbooks SIAF versionados desde el binario.",
    command: "npx skills add crafter-research/amigable --skill amigable",
  },
];

const MCP_TOOLS = [
  "search_entity",
  "get_overview",
  "query_budget",
  "compare_entities",
  "query_series",
  "project_alerts",
  "get_project",
  "list_catalog",
  "server_status",
  "get_methodology",
];

const MCP_PROMPTS = [
  "auditoria_entidad",
  "comparar_entidades",
  "investigar_obra_cui",
];

const EXTRA_COMMANDS = `# Comparar entidades y cruzar sus programas presupuestales en común
npx amigable budget compare --entities "minsa,minedu,mtc" --by categoria

# Serie histórica filtrable (anual 2016-2026 o mensual continua YYYY-MM)
npx amigable budget series --entity E.11.011 --from 2020 --to 2026 --freq anual

# Evidencia auditable OCI (HTML crudo + receipt.json con SHA-256)
npx amigable budget get --entity E.11.011 --by generica --evidence-dir /tmp/oci

# MCP local por stdio (recomendado para uso intensivo sin IP compartida)
claude mcp add amigable -- npx -y amigable mcp`;

export function ConnectStrip() {
  return (
    <section id="conectar" className="space-y-8">
      <div className="space-y-2.5 max-w-2xl">
        <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-accent">
          Para humanos y agentes
        </div>
        <h2 className="text-[28px] leading-[1.15] sm:text-[40px] sm:leading-[1.1] font-semibold tracking-[-0.03em] text-ink">
          Úsalo desde tu terminal o desde tu agente de IA
        </h2>
        <p className="text-[15px] leading-[1.6] text-ink-2">
          Los mismos datos y verificaciones al centavo que esta web, sin
          navegador y sin dependencias de Python.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {CARDS.map((card) => (
          <div
            key={card.eyebrow}
            className="min-w-0 rounded-card border border-rule bg-paper-card shadow-card p-5 flex flex-col justify-between gap-5"
          >
            <div className="space-y-2">
              <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-3">
                {card.eyebrow}
              </div>
              <h3 className="text-[18px] leading-[1.33] font-semibold tracking-[-0.015em] text-ink">
                {card.title}
              </h3>
              <p className="text-[14px] leading-[1.55] text-ink-2">
                {card.description}
              </p>
            </div>
            <CopyCommand command={card.command} variant="dark" size="sm" />
          </div>
        ))}
      </div>

      <div className="space-y-2.5 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-ink-3 mr-1">
            10 tools MCP:
          </span>
          {MCP_TOOLS.map((tool) => (
            <span
              key={tool}
              className="rounded-full border border-rule bg-paper-card px-2.5 py-1 font-mono text-[12px] text-ink-2"
            >
              {tool}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-ink-3 mr-1">
            3 prompts:
          </span>
          {MCP_PROMPTS.map((p) => (
            <span
              key={p}
              className="rounded-full border border-rule bg-paper-well/60 px-2.5 py-1 font-mono text-[12px] text-ink-2"
            >
              {p}
            </span>
          ))}
        </div>
      </div>

      <details className="rounded-card border border-rule bg-paper-card px-5 py-3.5 text-sm">
        <summary className="cursor-pointer font-medium text-ink select-none">
          Más comandos (comparar programas, series, evidencia OCI y MCP local)
        </summary>
        <pre className="mt-3 overflow-x-auto rounded-control border border-rule bg-paper-well p-4 font-mono text-[13px] leading-relaxed text-ink">
          <code>{EXTRA_COMMANDS}</code>
        </pre>
      </details>
    </section>
  );
}
