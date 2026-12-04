import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-[780px] px-5 sm:px-6 py-20 space-y-6">
      <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-brass-ink">
        404 · No encontrado
      </div>
      <h1 className="text-[32px] sm:text-[44px] leading-[1.1] font-semibold tracking-[-0.035em] text-ink">
        No encontramos esa entidad u obra.
      </h1>
      <p className="text-[16px] leading-[1.6] text-ink-2">
        Verifica el código de entidad (ej.{" "}
        <code className="font-mono text-ink">E.11.011</code>,{" "}
        <code className="font-mono text-ink">R.99.446</code>,{" "}
        <code className="font-mono text-ink">MUNI.300684</code>), el RUC de 11
        dígitos o el CUI de 7 dígitos (ej.{" "}
        <code className="font-mono text-ink">2600073</code>).
      </p>
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Link
          href="/"
          className="h-11 px-5 inline-flex items-center rounded-control bg-accent text-white text-sm font-medium hover:bg-accent-strong transition-colors"
        >
          Volver al inicio
        </Link>
        <Link
          href="/cierre-2026"
          className="h-11 px-5 inline-flex items-center rounded-control border border-rule-strong bg-paper-card text-sm font-medium text-ink hover:bg-paper-well transition-colors"
        >
          Ver ranking Cierre 2026
        </Link>
      </div>
    </main>
  );
}
