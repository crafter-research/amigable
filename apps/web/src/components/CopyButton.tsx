"use client";

import { useState } from "react";

interface CopyButtonProps {
  text: string;
  label?: string;
  className?: string;
}

export function CopyButton({
  text,
  label = "Copiar",
  className = "",
}: CopyButtonProps) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  const handleCopy = async () => {
    try {
      if (!navigator.clipboard) throw new Error("clipboard_unavailable");
      await navigator.clipboard.writeText(text);
      setStatus("copied");
      setTimeout(() => setStatus("idle"), 1800);
    } catch {
      setStatus("failed");
      setTimeout(() => setStatus("idle"), 3500);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`${label}: ${text}`}
      className={`inline-flex h-8 items-center gap-1.5 rounded-control border border-rule bg-paper px-3 text-[12px] font-medium transition-colors cursor-pointer hover:border-rule-strong ${
        status === "copied"
          ? "text-accent"
          : status === "failed"
            ? "text-danger"
            : "text-ink-2 hover:text-ink"
      } ${className}`}
    >
      {status === "copied"
        ? "Copiado"
        : status === "failed"
          ? "Selecciona y copia"
          : label}
      <span className="sr-only" aria-live="polite">
        {status === "copied" ? "Copiado al portapapeles" : ""}
      </span>
    </button>
  );
}
