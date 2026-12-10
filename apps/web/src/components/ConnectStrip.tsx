import Link from "next/link";
import { CopyCommand } from "./CopyCommand";

const MCP_URL = "https://amigable.crafter.ing/mcp";

const CLIENT_TILES = [
  {
    id: "claude",
    name: "Claude",
    hint: "Configuración → Conectores",
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    hint: "Conectores · modo desarrollador",
  },
  {
    id: "cursor",
    name: "Cursor",
    hint: "Instalación en 1 clic",
  },
  {
    id: "terminal",
    name: "Terminal",
    hint: "CLI, Claude Code, Codex y Skills",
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

const DEV_COMMANDS = `# CLI (Node 20+): cualquier entidad en ~2 s, JSON en pipes y CSV para Excel
npx amigable avance minsa

# MCP 2026-07-28 + Skills over MCP (SEP-2640) en Claude Code
claude mcp add --transport http amigable ${MCP_URL}

# Skill evergreen para tu agente
npx skills add crafter-research/amigable --skill amigable

# Comparar entidades y cruzar sus programas presupuestales en común
npx amigable budget compare --entities "minsa,minedu,mtc" --by categoria

# Serie histórica filtrable (anual 2016-2026 o mensual continua YYYY-MM)
npx amigable budget series --entity E.11.011 --from 2020 --to 2026 --freq anual

# Evidencia auditable OCI (HTML crudo + receipt.json con SHA-256)
npx amigable budget get --entity E.11.011 --by generica --evidence-dir /tmp/oci

# MCP local por stdio (recomendado para uso intensivo sin IP compartida)
claude mcp add amigable -- npx -y amigable mcp

# Reportar un problema a los mantenedores (vista previa sin enviar)
npx amigable feedback --help`;

export function ConnectStrip() {
  return (
    <section id="conectar" className="space-y-8">
      <div className="space-y-2.5 max-w-2xl">
        <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-accent">
          Gratis, sin cuenta, sin API key
        </div>
        <h2 className="text-[28px] leading-[1.15] sm:text-[40px] sm:leading-[1.1] font-semibold tracking-[-0.03em] text-ink">
          Conecta amigable a tu chat en 2 pasos
        </h2>
        <p className="text-[15px] leading-[1.6] text-ink-2">
          Copia el enlace, pégalo como conector en tu asistente y pregunta en
          español. Los mismos datos y verificaciones al centavo que esta web.
        </p>
      </div>

      <div className="max-w-2xl">
        <CopyCommand
          command={MCP_URL}
          prefix={null}
          label="Copiar enlace del conector"
          variant="light"
          className="w-full"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {CLIENT_TILES.map((tile) => (
          <Link
            key={tile.id}
            href={`/conectar?cliente=${tile.id}`}
            className="group min-w-0 rounded-card border border-rule bg-paper-card shadow-card p-5 flex flex-col gap-1.5 transition-colors hover:border-rule-strong"
          >
            <span className="text-[18px] leading-[1.33] font-semibold tracking-[-0.015em] text-ink">
              {tile.name}
            </span>
            <span className="text-[14px] leading-[1.55] text-ink-2">
              {tile.hint}
            </span>
            <span className="pt-2 text-[13px] font-medium text-accent group-hover:text-accent-strong">
              Ver pasos →
            </span>
          </Link>
        ))}
      </div>

      <div className="space-y-2.5 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-ink-3 mr-1">
            10 tools de consulta + submit_feedback:
          </span>
          {MCP_TOOLS.map((tool) => (
            <span
              key={tool}
              className="rounded-full border border-rule bg-paper-card px-2.5 py-1 font-mono text-[12px] text-ink-2"
            >
              {tool}
            </span>
          ))}
          <span className="rounded-full border border-dashed border-rule-strong bg-paper-card px-2.5 py-1 font-mono text-[12px] text-ink-2">
            submit_feedback
          </span>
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
          Para desarrolladores: CLI, Claude Code, Skills y MCP local
        </summary>
        <pre className="mt-3 overflow-x-auto rounded-control border border-rule bg-paper-well p-4 font-mono text-[13px] leading-relaxed text-ink">
          <code>{DEV_COMMANDS}</code>
        </pre>
      </details>
    </section>
  );
}
