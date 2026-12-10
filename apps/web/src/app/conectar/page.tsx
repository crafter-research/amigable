import { CopyButton } from "@/components/CopyButton";
import { CopyCommand } from "@/components/CopyCommand";
import type { Metadata } from "next";
import Link from "next/link";

const MCP_URL = "https://amigable.crafter.ing/mcp";

export const metadata: Metadata = {
  title: "Conecta amigable a Claude o ChatGPT",
  description:
    "Pregúntale al presupuesto del Perú desde tu chat. Gratis, sin instalar nada, sin cuenta y sin clave: copia un enlace y pégalo en Claude, ChatGPT o Cursor.",
  alternates: { canonical: "/conectar" },
  openGraph: {
    title: "Pregúntale al presupuesto del Perú desde tu chat · amigable",
    description:
      "Gratis, sin instalar nada, sin cuenta y sin clave. Copia un enlace y pégalo en tu asistente.",
    url: "https://amigable.crafter.ing/conectar",
    siteName: "amigable · Crafter Research",
    locale: "es_PE",
    type: "website",
  },
};

type Cliente = "claude" | "chatgpt" | "cursor" | "terminal";

const TABS: Array<{ id: Cliente; label: string }> = [
  { id: "claude", label: "Claude" },
  { id: "chatgpt", label: "ChatGPT" },
  { id: "cursor", label: "Cursor" },
  { id: "terminal", label: "Soy técnico" },
];

const CURSOR_CONFIG_B64 = Buffer.from(
  JSON.stringify({ url: MCP_URL }),
  "utf8",
).toString("base64");
const CURSOR_DEEPLINK = `cursor://anysphere.cursor-deeplink/mcp/install?name=amigable&config=${encodeURIComponent(CURSOR_CONFIG_B64)}`;
const CURSOR_JSON = JSON.stringify(
  { mcpServers: { amigable: { url: MCP_URL } } },
  null,
  2,
);

const TECH_COMMANDS: Array<{ label: string; command: string }> = [
  {
    label: "Claude Code",
    command: `claude mcp add --transport http amigable ${MCP_URL}`,
  },
  { label: "Codex", command: `codex mcp add amigable --url ${MCP_URL}` },
  { label: "CLI (Node 20+)", command: "npx amigable avance minsa" },
  {
    label: "Skill para tu agente",
    command: "npx skills add crafter-research/amigable --skill amigable",
  },
  {
    label: "MCP local por stdio",
    command: "claude mcp add amigable -- npx -y amigable mcp",
  },
  { label: "Reportar un problema", command: "npx amigable feedback --help" },
];

const PROMPTS: Array<{ perfil: string; prompt: string }> = [
  {
    perfil: "Planeamiento (OPP)",
    prompt:
      "Con amigable, dame el resumen ejecutivo 2026 del Gobierno Regional del Cusco: cuánto lleva gastado, en qué fase se traba y sus 5 proyectos con más saldo por gastar.",
  },
  {
    perfil: "Municipalidad",
    prompt:
      "Con amigable, ¿cómo va la ejecución 2026 de la Municipalidad Provincial de Arequipa por genérica de gasto? Cita la fecha de corte.",
  },
  {
    perfil: "Obras e inversión",
    prompt:
      "Con amigable, revisa la obra CUI 2001621: avance físico vs. financiero, costo actualizado y qué unidades ejecutoras la financian.",
  },
  {
    perfil: "Periodismo",
    prompt:
      "Con amigable, compara MINSA, MINEDU y MTC en 2026: PIM, devengado, avance y saldo, ordenados por avance.",
  },
  {
    perfil: "Investigación",
    prompt:
      "Con amigable, muestra la serie anual 2019-2026 del gasto en la función Salud del Gobierno Regional de Piura.",
  },
];

const FAQ: Array<{ q: string; a: string }> = [
  {
    q: "No veo las herramientas",
    a: "Abre un chat nuevo después de agregar el conector y actívalo desde el menú de herramientas del chat (en Claude, el botón de herramientas junto al cuadro de texto; en ChatGPT, el selector de conectores del modo desarrollador). Si sigue sin aparecer, elimina el conector y vuelve a agregarlo con el enlace exacto.",
  },
  {
    q: "¿Es oficial del MEF?",
    a: "No. amigable es un proyecto independiente y no oficial de Crafter Research que lee los datos públicos de Consulta Amigable (MEF / SIAF) e Invierte.pe. Cada respuesta cita la fecha de corte y el enlace al portal oficial para que puedas verificarla.",
  },
  {
    q: "¿Qué datos se registran?",
    a: "Solo métricas técnicas anónimas de cada llamada (herramienta, tipo de cliente, duración y resultado). No guardamos tus mensajes ni los valores de tus consultas.",
  },
];

function parseCliente(raw: string | string[] | undefined): Cliente {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === "chatgpt" || value === "cursor" || value === "terminal"
    ? value
    : "claude";
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-tint font-mono text-[13px] font-semibold text-accent">
        {n}
      </span>
      <div className="pt-1 text-[15px] leading-[1.6] text-ink-2">
        {children}
      </div>
    </li>
  );
}

function ClientePanel({ cliente }: { cliente: Cliente }) {
  if (cliente === "chatgpt") {
    return (
      <div className="space-y-5">
        <ol className="space-y-4">
          <Step n={1}>
            En ChatGPT abre <strong className="text-ink">Configuración</strong>{" "}
            → <strong className="text-ink">Conectores</strong>. Si no ves la
            opción para crear uno, activa el{" "}
            <strong className="text-ink">Modo desarrollador</strong> en la
            configuración avanzada de conectores.
          </Step>
          <Step n={2}>
            Crea un conector llamado <code className="font-mono">amigable</code>
            , pega el enlace de arriba y elige{" "}
            <strong className="text-ink">Autenticación: Ninguna</strong>.
          </Step>
        </ol>
        <p className="rounded-control border border-rule bg-paper-well px-4 py-3 text-[13px] leading-[1.55] text-ink-2">
          Nota honesta: los conectores personalizados requieren un plan de
          ChatGPT compatible. Si no aparece la opción, tu plan o tu espacio de
          trabajo todavía no la incluye; puedes usar Claude o Cursor.
        </p>
      </div>
    );
  }

  if (cliente === "cursor") {
    return (
      <div className="space-y-5">
        <ol className="space-y-4">
          <Step n={1}>
            Con Cursor instalado, haz clic en el botón. Cursor abrirá la
            instalación del servidor MCP con el enlace ya cargado.
          </Step>
          <Step n={2}>
            Confirma con <strong className="text-ink">Install</strong> y
            pregunta en el chat del agente.
          </Step>
        </ol>
        <a
          href={CURSOR_DEEPLINK}
          className="inline-flex h-11 items-center justify-center rounded-control bg-accent px-5 text-[14px] font-medium text-white transition-colors hover:bg-accent-strong"
        >
          Agregar amigable a Cursor
        </a>
        <details className="rounded-control border border-rule bg-paper px-4 py-3 text-[13px]">
          <summary className="cursor-pointer select-none font-medium text-ink">
            ¿No abre? Pega esto en ~/.cursor/mcp.json
          </summary>
          <pre className="mt-3 overflow-x-auto rounded-control border border-rule bg-paper-well p-4 font-mono text-[13px] leading-relaxed text-ink">
            <code>{CURSOR_JSON}</code>
          </pre>
        </details>
      </div>
    );
  }

  if (cliente === "terminal") {
    return (
      <div className="space-y-4">
        <p className="text-[15px] leading-[1.6] text-ink-2">
          Los mismos datos y verificaciones al centavo, desde tu terminal o tu
          agente de código.
        </p>
        <div className="grid gap-3">
          {TECH_COMMANDS.map((item) => (
            <div key={item.label} className="min-w-0 space-y-1.5">
              <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-3">
                {item.label}
              </div>
              <CopyCommand
                command={item.command}
                variant="dark"
                size="sm"
                className="w-full"
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <ol className="space-y-4">
        <Step n={1}>
          Abre Claude → <strong className="text-ink">Configuración</strong> →{" "}
          <strong className="text-ink">Conectores</strong> →{" "}
          <strong className="text-ink">Add custom connector</strong>.
        </Step>
        <Step n={2}>
          Nombre <code className="font-mono">amigable</code>, pega el enlace y
          haz clic en <strong className="text-ink">Add</strong>. Luego, en un
          chat nuevo, actívalo desde el menú de herramientas.
        </Step>
      </ol>
      <a
        href="https://claude.ai/settings/connectors"
        target="_blank"
        rel="noreferrer"
        className="inline-flex h-11 items-center justify-center rounded-control bg-accent px-5 text-[14px] font-medium text-white transition-colors hover:bg-accent-strong"
      >
        Abrir Conectores de Claude →
      </a>
    </div>
  );
}

export default async function ConectarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const cliente = parseCliente((await searchParams).cliente);

  return (
    <main className="mx-auto max-w-[1040px] space-y-14 px-5 py-12 sm:px-6 sm:py-16">
      <header className="space-y-5">
        <div className="flex items-center gap-2 font-mono text-xs text-ink-3">
          <Link href="/" className="transition-colors hover:text-ink">
            amigable
          </Link>
          <span>/</span>
          <span className="text-ink">Usar con IA</span>
        </div>
        <div className="max-w-3xl space-y-3">
          <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-accent">
            Claude · ChatGPT · Cursor · Terminal
          </div>
          <h1 className="text-[34px] font-semibold leading-[1.08] tracking-[-0.04em] text-ink sm:text-[48px]">
            Pregúntale al presupuesto del Perú desde tu chat
          </h1>
          <p className="text-[17px] leading-[1.55] text-ink-2 sm:text-[19px]">
            Gratis, sin instalar nada, sin cuenta y sin clave. Solo copia un
            enlace y pégalo en tu asistente.
          </p>
        </div>
      </header>

      <section
        aria-labelledby="enlace"
        className="space-y-4 rounded-card border border-rule bg-paper-card p-5 shadow-card sm:p-7"
      >
        <div className="space-y-1">
          <h2
            id="enlace"
            className="text-[18px] font-semibold tracking-[-0.015em] text-ink"
          >
            Copiar enlace del conector
          </h2>
          <p className="text-[14px] text-ink-2">
            Es el mismo para Claude, ChatGPT y Cursor.
          </p>
        </div>
        <CopyCommand
          command={MCP_URL}
          prefix={null}
          label="Copiar enlace del conector"
          variant="light"
          className="w-full"
        />
      </section>

      <section aria-labelledby="pasos" className="space-y-5">
        <h2
          id="pasos"
          className="text-[24px] font-semibold tracking-[-0.03em] text-ink sm:text-[30px]"
        >
          Elige tu asistente
        </h2>
        <nav
          aria-label="Asistentes"
          className="flex flex-wrap gap-2 border-b border-rule pb-3"
        >
          {TABS.map((tab) => {
            const active = tab.id === cliente;
            return (
              <Link
                key={tab.id}
                href={`/conectar?cliente=${tab.id}`}
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={`inline-flex h-9 items-center rounded-full border px-4 text-[14px] font-medium transition-colors ${
                  active
                    ? "border-accent bg-accent-tint text-accent"
                    : "border-rule bg-paper-card text-ink-2 hover:border-rule-strong hover:text-ink"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
        <div className="rounded-card border border-rule bg-paper-card p-5 shadow-card sm:p-7">
          <ClientePanel cliente={cliente} />
        </div>
      </section>

      <section aria-labelledby="preguntas" className="space-y-5">
        <div className="space-y-1">
          <h2
            id="preguntas"
            className="text-[24px] font-semibold tracking-[-0.03em] text-ink sm:text-[30px]"
          >
            Prueba tu primera pregunta ahora
          </h2>
          <p className="text-[15px] text-ink-2">
            Copia una y pégala en el chat donde conectaste amigable.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {PROMPTS.map((item) => (
            <div
              key={item.perfil}
              className="flex min-w-0 flex-col justify-between gap-4 rounded-card border border-rule bg-paper-card p-5 shadow-card"
            >
              <div className="space-y-2">
                <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-3">
                  {item.perfil}
                </div>
                <p className="text-[15px] leading-[1.55] text-ink">
                  {item.prompt}
                </p>
              </div>
              <div>
                <CopyButton text={item.prompt} label="Copiar pregunta" />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="faq" className="space-y-4">
        <h2
          id="faq"
          className="text-[24px] font-semibold tracking-[-0.03em] text-ink sm:text-[30px]"
        >
          Preguntas frecuentes
        </h2>
        <div className="space-y-3">
          {FAQ.map((item) => (
            <details
              key={item.q}
              className="rounded-card border border-rule bg-paper-card px-5 py-3.5"
            >
              <summary className="cursor-pointer select-none text-[15px] font-medium text-ink">
                {item.q}
              </summary>
              <p className="mt-2 text-[14px] leading-[1.6] text-ink-2">
                {item.a}
              </p>
            </details>
          ))}
        </div>
        <p
          id="privacidad"
          className="rounded-control border border-rule bg-paper-well px-4 py-3 text-[13px] leading-[1.6] text-ink-2"
        >
          Privacidad: la herramienta{" "}
          <code className="font-mono">submit_feedback</code> solo envía un
          reporte a los mantenedores si tú lo apruebas en el chat. Incluye el
          tipo de problema, la herramienta, una nota, lo esperado vs. lo
          obtenido y los parámetros de la consulta ya sanitizados. Nunca incluye
          tus mensajes; emails, teléfonos, DNI, enlaces externos y claves se
          eliminan antes de enviarlo.
        </p>
      </section>

      <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule pt-5 font-mono text-[12px] text-ink-3">
        <span>Proyecto no oficial</span>
        <span aria-hidden="true">·</span>
        <span>Datos públicos del MEF (SIAF e Invierte.pe)</span>
        <span aria-hidden="true">·</span>
        <a href="#privacidad" className="transition-colors hover:text-ink">
          Qué registramos
        </a>
        <span aria-hidden="true">·</span>
        <Link href="/metodologia" className="transition-colors hover:text-ink">
          Cómo verificamos
        </Link>
      </footer>
    </main>
  );
}
