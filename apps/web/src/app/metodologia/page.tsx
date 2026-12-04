import { CopyCommand } from "@/components/CopyCommand";
import { EditorialMarkdown } from "@/components/EditorialMarkdown";
import { METHODOLOGY_DOCS, getMethodologyDoc } from "@amigable/core";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Metodología e invariantes SIAF",
  description:
    "Fases presupuestales PIA a Girado, trampas verificadas del portal MEF Consulta Amigable, reglas de saldos y alertas CUI, y catálogo de 26 dimensiones.",
  alternates: { canonical: "/metodologia" },
  openGraph: {
    title: "Metodología e invariantes SIAF · amigable",
    description:
      "Fases presupuestales PIA a Girado, trampas verificadas del portal MEF Consulta Amigable y reglas determinísticas.",
    url: "https://amigable.crafter.ing/metodologia",
    siteName: "amigable · Crafter Research",
    locale: "es_PE",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Metodología e invariantes SIAF · amigable",
    description:
      "Fases presupuestales PIA a Girado, trampas verificadas del portal MEF Consulta Amigable y reglas determinísticas.",
  },
};

const DOC_META: Record<
  string,
  { title: string; eyebrow: string; summary: string }
> = {
  ejecucion: {
    eyebrow: "01 · Ciclo SIAF",
    title: "Fases de ejecución presupuestal",
    summary:
      "Cómo se relacionan PIA, PIM, Certificación, Compromiso Anual, Compromiso Mensual, Devengado y Girado.",
  },
  trampas: {
    eyebrow: "02 · Integridad fail-closed",
    title: "Errores silenciosos y límites del portal MEF",
    summary:
      "Los bugs verificados empíricamente en apps5.mineco.gob.pe que amigable bloquea antes de emitir cifras.",
  },
  reglas: {
    eyebrow: "03 · Cálculo determinístico",
    title: "Reglas de saldos, cuello de botella y alertas CUI",
    summary:
      "Fórmulas auditables para detectar dónde se traba el presupuesto sin inventar proyecciones.",
  },
  dimensiones: {
    eyebrow: "04 · Taxonomía MEF",
    title: "Catálogo de 26 dimensiones y alias observados",
    summary:
      "Códigos canónicos, cadenas obligatorias de ancestros y alias de genéricas, fuentes y rubros.",
  },
};

export default function MetodologiaPage() {
  const docs = METHODOLOGY_DOCS.map((id) => ({
    ...getMethodologyDoc(id),
    meta: DOC_META[id] ?? { eyebrow: id, title: id, summary: "" },
  }));

  return (
    <main className="mx-auto max-w-[1040px] px-5 sm:px-6 py-12 sm:py-16 space-y-10">
      <header className="space-y-5">
        <div className="flex items-center gap-2 font-mono text-xs text-ink-3">
          <Link href="/" className="hover:text-ink transition-colors">
            amigable
          </Link>
          <span>/</span>
          <span className="text-ink">Metodología</span>
        </div>

        <div className="space-y-3">
          <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-accent">
            Documentación verificable · amigable://methodology
          </div>
          <h1 className="text-[34px] sm:text-[48px] leading-[1.08] font-semibold tracking-[-0.04em] text-ink">
            Metodología e invariantes SIAF
          </h1>
          <p className="text-[16px] leading-[1.6] text-ink-2 max-w-2xl">
            Estos 4 documentos son exactamente la misma fuente que sirven el CLI
            y el servidor MCP. Cero deriva entre la web, la terminal y tus
            agentes.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <nav
            aria-label="Secciones de metodología"
            className="flex flex-wrap gap-2"
          >
            {docs.map((d) => (
              <a
                key={d.id}
                href={`#${d.id}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-paper-card px-3.5 py-1.5 text-xs font-medium text-ink-2 hover:border-accent hover:text-ink transition-colors shadow-card"
              >
                <span className="font-mono text-[11px] text-accent">
                  {d.meta.eyebrow.split(" · ")[0]}
                </span>
                <span>{d.meta.title}</span>
              </a>
            ))}
          </nav>

          <CopyCommand
            command="npx amigable skills get core --full"
            variant="light"
            size="sm"
          />
        </div>
      </header>

      <div className="space-y-6">
        {docs.map((d) => (
          <section
            key={d.id}
            id={d.id}
            className="rounded-card border border-rule bg-paper-card shadow-card overflow-hidden scroll-mt-20"
          >
            <div className="border-b border-rule bg-paper-well/40 px-6 py-5 flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-accent">
                  {d.meta.eyebrow}
                </div>
                <h2 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.02em] text-ink">
                  {d.meta.title}
                </h2>
                {d.meta.summary && (
                  <p className="text-[13.5px] text-ink-2 max-w-2xl">
                    {d.meta.summary}
                  </p>
                )}
              </div>
              <span className="font-mono text-[11px] text-ink-3 rounded-full border border-rule bg-paper-card px-2.5 py-1">
                methodology/{d.id}.md
              </span>
            </div>

            <div className="px-6 py-6">
              <EditorialMarkdown markdown={d.markdown} />
            </div>
          </section>
        ))}
      </div>

      <footer className="border-t border-rule pt-6 flex flex-wrap items-center justify-between gap-4 text-xs text-ink-3">
        <div className="flex items-center gap-4">
          <Link href="/" className="font-medium text-accent hover:underline">
            ← Volver al inicio
          </Link>
          <Link
            href="/cierre-2026"
            className="text-ink-2 hover:text-ink transition-colors"
          >
            Cierre 2026
          </Link>
          <Link
            href="/changelog"
            className="text-ink-2 hover:text-ink transition-colors"
          >
            Changelog
          </Link>
        </div>
        <span>amigable.crafter.ing · Crafter Research</span>
      </footer>
    </main>
  );
}
