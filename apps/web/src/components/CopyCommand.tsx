"use client";

import { useState } from "react";

interface CopyCommandProps {
  command: string;
  variant?: "dark" | "light";
  size?: "sm" | "md";
  className?: string;
  /** Prompt glyph before the text; pass null to hide it (e.g. for URLs). */
  prefix?: string | null;
  label?: string;
}

export function CopyCommand({
  command,
  variant = "dark",
  size = "md",
  className = "",
  prefix = "$",
  label = "Copiar comando",
}: CopyCommandProps) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  const handleCopy = async () => {
    try {
      if (!navigator.clipboard) {
        throw new Error("clipboard_unavailable");
      }
      await navigator.clipboard.writeText(command);
      setStatus("copied");
      setTimeout(() => setStatus("idle"), 1800);
    } catch {
      setStatus("failed");
      setTimeout(() => setStatus("idle"), 3500);
    }
  };

  const isDark = variant === "dark";
  const heightCls =
    size === "sm" ? "h-9 px-3 text-xs" : "h-12 px-4 text-[13px]";

  return (
    <div className={`inline-flex flex-col min-w-0 max-w-full ${className}`}>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={`${label}: ${command}`}
        className={`group relative flex items-center justify-between gap-3 w-full rounded-control border font-mono transition-colors cursor-pointer ${heightCls} ${
          isDark
            ? "border-[#2D2A26] bg-[#181715] text-[#ECE8E1] hover:border-[#49443E]"
            : "border-rule bg-paper text-ink hover:border-rule-strong"
        }`}
      >
        <span className="flex items-center gap-2 min-w-0 overflow-hidden">
          {prefix ? (
            <span
              aria-hidden="true"
              className={
                isDark ? "text-[#3DBB85] shrink-0" : "text-accent shrink-0"
              }
            >
              {prefix}
            </span>
          ) : null}
          <code className="truncate select-all text-left">{command}</code>
        </span>

        <span
          className={`shrink-0 inline-flex items-center gap-1.5 font-sans text-xs font-medium pl-2 ${
            status === "copied"
              ? isDark
                ? "text-[#3DBB85]"
                : "text-accent"
              : status === "failed"
                ? "text-danger"
                : isDark
                  ? "text-[#A9A299] group-hover:text-[#ECE8E1]"
                  : "text-ink-3 group-hover:text-ink"
          }`}
        >
          {status === "copied" ? (
            <>
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M3.5 8.5L6.5 11.5L12.5 4.5"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              Copiado
            </>
          ) : status === "failed" ? (
            "No se pudo copiar"
          ) : (
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <rect
                x="5.5"
                y="5.5"
                width="8"
                height="8"
                rx="1.5"
                stroke="currentColor"
                strokeWidth="1.4"
              />
              <path
                d="M10.5 5.5V3.5C10.5 2.67 9.83 2 9 2H3.5C2.67 2 2 2.67 2 3.5V9C2 9.83 2.67 10.5 3.5 10.5H5.5"
                stroke="currentColor"
                strokeWidth="1.4"
              />
            </svg>
          )}
        </span>
      </button>
      <span className="sr-only" aria-live="polite">
        {status === "copied"
          ? "Copiado al portapapeles"
          : status === "failed"
            ? "No se pudo copiar automáticamente; selecciona el comando manualmente"
            : ""}
      </span>
    </div>
  );
}
