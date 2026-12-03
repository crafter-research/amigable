import { METHODOLOGY_DOCS, getMethodologyDoc } from "@amigable/core";
import Link from "next/link";

const DOC_TITLES: Record<string, string> = {
  ejecucion: "Fases de ejecución presupuestal (SIAF)",
  trampas: "Errores silenciosos y límites verificados del portal MEF",
  reglas: "Reglas determinísticas de saldos, cuello y alertas CUI",
  dimensiones: "Catálogo de 26 dimensiones y alias observados",
};

export default function MetodologiaPage() {
  const docs = METHODOLOGY_DOCS.map((id) => ({
    ...getMethodologyDoc(id),
    title: DOC_TITLES[id] ?? id,
  }));

  return (
    <div className="mx-auto max-w-[960px] px-5 sm:px-6 py-12 sm:py-16 space-y-12">
      <header className="space-y-4">
        <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-accent">
          Documentación verificable · amigable://methodology
        </div>
        <h1 className="text-[36px] sm:text-[48px] leading-[1.08] font-semibold tracking-[-0.035em] text-ink">
          Metodología e invariantes SIAF
        </h1>
        <p className="text-[16px] leading-[1.6] text-ink-2 max-w-2xl">
          Estos 4 documentos son exactamente los mismos que sirven el CLI (
          <code className="font-mono text-[13px] text-ink">
            amigable skills get core --full
          </code>
          ) y el servidor MCP (
          <code className="font-mono text-[13px] text-ink">
            get_methodology
          </code>
          ). Cero deriva entre la web y el binario.
        </p>
        <div className="flex flex-wrap gap-2 pt-2">
          {docs.map((d) => (
            <a
              key={d.id}
              href={`#${d.id}`}
              className="rounded-full border border-rule bg-paper-card px-3.5 py-1.5 text-xs font-medium text-ink-2 hover:border-accent hover:text-ink transition-colors"
            >
              {d.id}
            </a>
          ))}
        </div>
      </header>

      <div className="space-y-6">
        {docs.map((d) => (
          <section
            key={d.id}
            id={d.id}
            className="rounded-card border border-rule bg-paper-card shadow-card p-6 space-y-4 scroll-mt-20"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-rule pb-3">
              <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ink">
                {d.title}
              </h2>
              <span className="font-mono text-[12px] text-ink-3">
                methodology/{d.id}.md
              </span>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-[14px] leading-[1.65] text-ink-2">
              {d.markdown}
            </pre>
          </section>
        ))}
      </div>

      <footer className="border-t border-rule pt-6 flex items-center justify-between text-xs text-ink-3">
        <Link href="/" className="font-medium text-accent hover:underline">
          ← Volver al explorador
        </Link>
        <span>amigable.crafter.ing · Crafter Research</span>
      </footer>
    </div>
  );
}
