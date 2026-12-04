"use client";

import { useEffect, useState } from "react";
import { fmtFechaCorte } from "@/lib/format";
import { type FreshnessResult, computeFreshness } from "@/lib/freshness";

export function FreshnessBadge({
  asOf,
  origin = "snapshot",
  portalUrl,
}: {
  asOf: string;
  origin?: "live" | "snapshot";
  portalUrl?: string;
}) {
  const [fresh, setFresh] = useState<FreshnessResult | null>(null);

  useEffect(() => {
    setFresh(computeFreshness({ as_of: asOf, origin }));
  }, [asOf, origin]);

  const state = fresh?.state ?? "fresh";
  const label = fresh?.label ?? `Corte SIAF · ${fmtFechaCorte(asOf)}`;

  const dotClass =
    state === "live"
      ? "bg-accent"
      : state === "fresh"
        ? "bg-accent"
        : state === "aging"
          ? "bg-brass"
          : state === "stale"
            ? "bg-danger"
            : "bg-ink-3";

  const textClass =
    state === "live" || state === "fresh"
      ? "text-accent"
      : state === "aging"
        ? "text-brass-ink"
        : state === "stale"
          ? "text-danger"
          : "text-ink-2";

  return (
    <div
      className={`inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.08em] ${textClass}`}
    >
      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
        {state === "live" && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-65" />
        )}
        <span className={`relative inline-flex rounded-full h-2 w-2 ${dotClass}`} />
      </span>
      {state === "stale" && portalUrl ? (
        <a
          href={portalUrl}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-4"
        >
          {label} ↗
        </a>
      ) : (
        <span>{label}</span>
      )}
    </div>
  );
}
