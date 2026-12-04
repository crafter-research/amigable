"use client";

import { useState } from "react";

export function CitationBox({
  citation,
  permalink,
}: {
  citation: string;
  permalink: string;
}) {
  const [copied, setCopied] = useState(false);
  const fullText = `${citation} Vía ${permalink}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="rounded-control border border-rule bg-paper-well/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="space-y-1 min-w-0">
        <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-3">
          Cómo citar
        </div>
        <p className="text-[13px] text-ink-2 break-words">{fullText}</p>
      </div>
      <button
        type="button"
        onClick={copy}
        className="shrink-0 h-8 px-3 rounded-control border border-rule-strong bg-paper-card text-xs font-medium text-ink hover:bg-paper-well transition-colors cursor-pointer"
      >
        {copied ? "Cita copiada ✓" : "Copiar cita"}
      </button>
    </div>
  );
}
