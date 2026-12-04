"use client";

import Link from "next/link";
import { useState } from "react";
import type { BudgetEnvelope } from "@/components/workbench/types";
import {
  buildReceiptJson,
  downloadBlob,
  safeFileSlug,
  toBudgetCsv,
} from "@/lib/export";
import { CopyCommand } from "./CopyCommand";

export function CitableActions({
  envelope,
  permalinkPath,
  year,
  scopeSlug = "todo",
  by = "generica",
  ruc,
  cliCommand,
  showOpenPermalink = false,
}: {
  envelope: BudgetEnvelope | null;
  permalinkPath: string;
  year: number;
  scopeSlug?: string;
  by?: string;
  ruc?: string | null;
  cliCommand: string;
  showOpenPermalink?: boolean;
}) {
  const [linkCopied, setLinkCopied] = useState(false);
  const [busyReceipt, setBusyReceipt] = useState(false);

  const disabled = !envelope || envelope.rows.length === 0;
  const fullPermalink = `https://amigable.crafter.ing${permalinkPath}`;

  const copyLink = async () => {
    try {
      const shareUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}${permalinkPath}`
          : fullPermalink;
      if (
        typeof navigator !== "undefined" &&
        "share" in navigator &&
        window.innerWidth < 640
      ) {
        await navigator.share({
          title: envelope?.entity?.nombre ?? "amigable",
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 1800);
    } catch {
      // ignore user cancel or blocked clipboard
    }
  };

  const handleDownloadCsv = () => {
    if (!envelope) return;
    const csv = toBudgetCsv(envelope.rows);
    const idSlug = safeFileSlug(envelope.entity?.id ?? "nacional");
    const filename = `amigable_${idSlug}_${year}_${scopeSlug}_${envelope.provenance.as_of}.csv`;
    downloadBlob(csv, filename, "text/csv;charset=utf-8");
  };

  const handleDownloadReceipt = async () => {
    if (!envelope) return;
    setBusyReceipt(true);
    try {
      const csv = toBudgetCsv(envelope.rows);
      const json = await buildReceiptJson({
        envelope,
        permalink: fullPermalink,
        year,
        scope: scopeSlug,
        by,
        ruc,
        cliCommand,
        csvText: csv,
      });
      const idSlug = safeFileSlug(envelope.entity?.id ?? "nacional");
      const filename = `amigable_receipt_${idSlug}_${year}_${envelope.provenance.as_of}.json`;
      downloadBlob(json, filename, "application/json;charset=utf-8");
    } finally {
      setBusyReceipt(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-rule">
      <div className="flex flex-wrap items-center gap-2">
        {showOpenPermalink ? (
          <Link
            href={permalinkPath}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-control bg-accent text-white text-xs font-medium hover:bg-accent-strong transition-colors"
          >
            Abrir enlace citable ↗
          </Link>
        ) : (
          <button
            type="button"
            onClick={copyLink}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-control bg-accent text-white text-xs font-medium hover:bg-accent-strong transition-colors cursor-pointer"
          >
            {linkCopied ? "Link copiado ✓" : "Copiar link"}
          </button>
        )}

        <button
          type="button"
          onClick={handleDownloadCsv}
          disabled={disabled}
          title={
            disabled
              ? "Sin datos verificados para exportar"
              : "Descargar CSV UTF-8 con BOM para Excel"
          }
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-control border border-rule-strong bg-paper-card text-xs font-medium text-ink hover:bg-paper-well disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          Descargar CSV
        </button>

        <button
          type="button"
          onClick={handleDownloadReceipt}
          disabled={disabled || busyReceipt}
          title={
            disabled
              ? "Sin datos verificados para exportar"
              : "Descargar recibo auditable con SHA-256 y URL oficial MEF"
          }
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-control border border-rule-strong bg-paper-card text-xs font-medium text-ink hover:bg-paper-well disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          {busyReceipt ? "Generando..." : "receipt.json"}
        </button>

        {envelope?.provenance.portal_url && (
          <a
            href={envelope.provenance.portal_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 h-9 px-3 rounded-control border border-rule text-xs font-medium text-accent hover:bg-accent-tint/50 transition-colors"
          >
            Ver en MEF ↗
          </a>
        )}
      </div>

      <CopyCommand command={cliCommand} variant="light" size="sm" />
    </div>
  );
}
