import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EditorialMarkdown } from "@/components/EditorialMarkdown";
import { fmtFechaCorte } from "@/lib/format";
import { PACKAGE_ROOT } from "@amigable/core";
import type { Metadata } from "next";
import Link from "next/link";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Changelog y releases",
  description:
    "Historial automático de versiones de amigable (CLI, servidor MCP 2026-07-28 y web amigable.crafter.ing) sincronizado con GitHub Releases y npm.",
  alternates: { canonical: "/changelog" },
  openGraph: {
    title: "Changelog y releases · amigable",
    description:
      "Historial automático de versiones de amigable (CLI, servidor MCP y web) sincronizado con GitHub Releases y npm.",
    url: "https://amigable.crafter.ing/changelog",
    siteName: "amigable · Crafter Research",
    locale: "es_PE",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Changelog y releases · amigable",
    description:
      "Historial automático de versiones de amigable (CLI, servidor MCP y web).",
  },
};

interface ReleaseEntry {
  version: string;
  tag: string;
  date: string;
  body: string;
  githubUrl: string;
  npmUrl: string;
  source: "github" | "changelog";
}

function parseBundledChangelog(): ReleaseEntry[] {
  const path = join(PACKAGE_ROOT, "CHANGELOG.md");
  if (!existsSync(path)) return [];
  const raw = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  const sections = raw.split(/^## \[/m).slice(1);
  const out: ReleaseEntry[] = [];
  for (const sec of sections) {
    const firstNl = sec.indexOf("\n");
    const header = firstNl >= 0 ? sec.slice(0, firstNl) : sec;
    const body = firstNl >= 0 ? sec.slice(firstNl + 1).trim() : "";
    const m = /^([^\]\s]+)\]\s*(?:-\s*(\d{4}-\d{2}-\d{2}))?/.exec(header);
    if (!m?.[1]) continue;
    const version = m[1].replace(/^v/, "");
    const tag = `v${version}`;
    out.push({
      version,
      tag,
      date: m[2] ?? "2026-12-04",
      body,
      githubUrl: `https://github.com/crafter-research/amigable/releases/tag/${tag}`,
      npmUrl: `https://www.npmjs.com/package/amigable/v/${version}`,
      source: "changelog",
    });
  }
  return out;
}

interface GithubReleaseApiItem {
  tag_name?: string;
  published_at?: string;
  body?: string;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
}

async function fetchReleasesMerged(): Promise<{
  entries: ReleaseEntry[];
  syncedWithGithub: boolean;
}> {
  const localEntries = parseBundledChangelog();
  const byTag = new Map(localEntries.map((e) => [e.tag, e]));

  try {
    const res = await fetch(
      "https://api.github.com/repos/crafter-research/amigable/releases?per_page=30",
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "amigable-web/changelog",
        },
        next: { revalidate: 3600 },
      },
    );
    if (!res.ok) {
      return { entries: localEntries, syncedWithGithub: false };
    }
    const items = (await res.json()) as GithubReleaseApiItem[];
    for (const item of items) {
      if (item.draft || !item.tag_name) continue;
      const tag = item.tag_name.startsWith("v")
        ? item.tag_name
        : `v${item.tag_name}`;
      const version = tag.replace(/^v/, "");
      const date = item.published_at ? item.published_at.slice(0, 10) : "";
      const existing = byTag.get(tag);
      const body =
        item.body && item.body.trim().length > 0
          ? item.body.trim()
          : (existing?.body ?? "");
      byTag.set(tag, {
        version,
        tag,
        date: date || existing?.date || "2026-12-04",
        body,
        githubUrl:
          item.html_url ??
          `https://github.com/crafter-research/amigable/releases/tag/${tag}`,
        npmUrl: `https://www.npmjs.com/package/amigable/v/${version}`,
        source: "github",
      });
    }

    const sorted = [...byTag.values()].sort((a, b) =>
      b.version.localeCompare(a.version, undefined, { numeric: true }),
    );
    return { entries: sorted, syncedWithGithub: true };
  } catch {
    return { entries: localEntries, syncedWithGithub: false };
  }
}

export default async function ChangelogPage() {
  const { entries, syncedWithGithub } = await fetchReleasesMerged();
  const latest = entries[0];

  return (
    <main className="mx-auto max-w-[960px] px-5 sm:px-6 py-12 sm:py-16 space-y-10">
      <header className="space-y-4">
        <div className="flex items-center gap-2 font-mono text-xs text-ink-3">
          <Link href="/" className="hover:text-ink transition-colors">
            amigable
          </Link>
          <span>/</span>
          <span className="text-ink">Changelog</span>
        </div>

        <div className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-accent">
          <span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
          <span>
            {syncedWithGithub
              ? "Sincronizado automáticamente con GitHub Releases"
              : "Historial desde CHANGELOG.md"}
          </span>
        </div>

        <h1 className="text-[34px] sm:text-[48px] leading-[1.08] font-semibold tracking-[-0.04em] text-ink">
          Changelog
        </h1>

        <p className="text-[16px] leading-[1.6] text-ink-2 max-w-2xl">
          Cada versión publicada en{" "}
          <code className="font-mono text-[13px] text-ink">main</code> se
          publica en npm con OIDC Trusted Publishing (Sigstore provenance) y
          aparece aquí automáticamente.
        </p>

        {latest && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs font-mono">
            <span className="rounded-full bg-accent-tint px-3 py-1 font-medium text-accent">
              Última versión: {latest.tag}
            </span>
            <a
              href="https://www.npmjs.com/package/amigable"
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-rule bg-paper-card px-3 py-1 text-ink-2 hover:text-ink transition-colors"
            >
              npm: amigable ↗
            </a>
            <a
              href="https://github.com/crafter-research/amigable/releases"
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-rule bg-paper-card px-3 py-1 text-ink-2 hover:text-ink transition-colors"
            >
              GitHub Releases ↗
            </a>
          </div>
        )}
      </header>

      <div className="space-y-6">
        {entries.map((rel, idx) => (
          <article
            key={rel.tag}
            id={rel.tag}
            className="rounded-card border border-rule bg-paper-card shadow-card overflow-hidden scroll-mt-20"
          >
            <div className="border-b border-rule bg-paper-well/40 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-mono text-[18px] font-semibold text-ink">
                  {rel.tag}
                </h2>
                {idx === 0 && (
                  <span className="rounded-full bg-accent px-2.5 py-0.5 font-mono text-[11px] font-medium text-white">
                    latest
                  </span>
                )}
                <span className="font-mono text-xs text-ink-3">
                  {fmtFechaCorte(rel.date)}
                </span>
              </div>

              <div className="flex items-center gap-3 font-mono text-xs text-ink-2">
                <a
                  href={rel.npmUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-accent transition-colors"
                >
                  npm ↗
                </a>
                <a
                  href={rel.githubUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-accent transition-colors"
                >
                  GitHub ↗
                </a>
              </div>
            </div>

            <div className="px-6 py-5">
              {rel.body ? (
                <EditorialMarkdown markdown={rel.body} skipFirstH1={false} />
              ) : (
                <p className="text-sm text-ink-3">
                  Ver notas completas en{" "}
                  <a
                    href={rel.githubUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent underline underline-offset-4"
                  >
                    GitHub Release {rel.tag} ↗
                  </a>
                  .
                </p>
              )}
            </div>
          </article>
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
            href="/metodologia"
            className="text-ink-2 hover:text-ink transition-colors"
          >
            Metodología
          </Link>
        </div>
        <span>amigable.crafter.ing · Crafter Research</span>
      </footer>
    </main>
  );
}
