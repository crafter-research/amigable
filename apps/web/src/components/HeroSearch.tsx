"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { EntitySearchBox } from "./workbench/EntitySearchBox";

export function HeroSearch() {
  const router = useRouter();

  return (
    <div className="space-y-3">
      <EntitySearchBox
        inputId="buscar"
        placeholder="Municipio, ministerio, gobierno regional, RUC o CUI..."
        showPrompts={false}
        onSelectEntity={(id) => {
          if (id === "NATIONAL") {
            router.push("/cierre-2026");
          } else {
            router.push(`/e/${encodeURIComponent(id)}`);
          }
        }}
        onSelectCui={(cui) => {
          router.push(`/cui/${encodeURIComponent(cui)}`);
        }}
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-ink-3">
        <span>Prueba:</span>
        <Link
          href="/e/E.11.011"
          className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors"
        >
          MINSA
        </Link>
        <span aria-hidden="true">·</span>
        <Link
          href="/e/R.99.446"
          className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors"
        >
          GORE Cusco
        </Link>
        <span aria-hidden="true">·</span>
        <Link
          href="/e/MUNI.301250"
          className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors"
        >
          Municipalidad de Lima
        </Link>
        <span aria-hidden="true">·</span>
        <Link
          href="/cui/2600073"
          className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors"
        >
          CUI 2600073
        </Link>
        <span aria-hidden="true">·</span>
        <Link
          href="/e/20131373237"
          className="font-mono text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors"
        >
          RUC 20131373237
        </Link>
      </div>
    </div>
  );
}
