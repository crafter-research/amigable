import type { ReactNode } from "react";

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Matches: **bold**, `code`, [label](https://... or /...)
  const rx =
    /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(((?:https?:\/\/|\/)[^)\s]+)\))/g;
  let last = 0;
  let key = 0;

  for (const m of text.matchAll(rx)) {
    const start = m.index ?? 0;
    if (start > last) {
      nodes.push(text.slice(last, start));
    }
    if (m[2] !== undefined) {
      nodes.push(
        <strong key={key++} className="font-semibold text-ink">
          {m[2]}
        </strong>,
      );
    } else if (m[3] !== undefined) {
      nodes.push(
        <code
          key={key++}
          className="rounded-md border border-rule bg-paper-well px-1.5 py-0.5 font-mono text-[12.5px] text-ink"
        >
          {m[3]}
        </code>,
      );
    } else if (m[4] !== undefined && m[5] !== undefined) {
      const isExternal = m[5].startsWith("http");
      nodes.push(
        <a
          key={key++}
          href={m[5]}
          target={isExternal ? "_blank" : undefined}
          rel={isExternal ? "noreferrer" : undefined}
          className="text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent transition-colors"
        >
          {m[4]}
        </a>,
      );
    }
    last = start + m[0].length;
  }
  if (last < text.length) {
    nodes.push(text.slice(last));
  }
  return nodes;
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

/**
 * Clean zero-dependency editorial Markdown renderer tuned for Geist + warm paper tokens.
 * Supports headings (##, ###), paragraphs, ordered/unordered lists, tables, blockquotes,
 * fenced code blocks, bold, inline code, and safe http(s)/relative links.
 */
export function EditorialMarkdown({
  markdown,
  skipFirstH1 = true,
}: {
  markdown: string;
  skipFirstH1?: boolean;
}) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let skippedH1 = false;
  let blockKey = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <pre
          key={blockKey++}
          className="overflow-x-auto rounded-control border border-rule bg-paper-well p-4 font-mono text-[12.5px] leading-[1.65] text-ink"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    // Headings
    const hMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (hMatch?.[1] && hMatch[2]) {
      const level = hMatch[1].length;
      const title = hMatch[2].trim();
      i++;
      if (level === 1 && skipFirstH1 && !skippedH1) {
        skippedH1 = true;
        continue;
      }
      if (level <= 2) {
        blocks.push(
          <h3
            key={blockKey++}
            className="pt-4 first:pt-0 text-[18px] leading-[1.3] font-semibold tracking-[-0.02em] text-ink"
          >
            {renderInline(title)}
          </h3>,
        );
      } else {
        blocks.push(
          <h4
            key={blockKey++}
            className="pt-2 text-[15px] leading-[1.35] font-semibold text-ink"
          >
            {renderInline(title)}
          </h4>,
        );
      }
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={blockKey++}
          className="rounded-control border-l-[3px] border-accent bg-accent-tint/45 px-4 py-3 text-[14px] leading-[1.6] text-ink-2"
        >
          {renderInline(quoteLines.join(" "))}
        </blockquote>,
      );
      continue;
    }

    // Markdown table
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1] ?? "")
    ) {
      const headerCells = splitTableRow(trimmed);
      i += 2;
      const bodyRows: string[][] = [];
      while (
        i < lines.length &&
        (lines[i] ?? "").trim().includes("|") &&
        (lines[i] ?? "").trim().length > 0
      ) {
        bodyRows.push(splitTableRow(lines[i] ?? ""));
        i++;
      }
      blocks.push(
        <div
          key={blockKey++}
          className="overflow-x-auto rounded-control border border-rule"
        >
          <table className="w-full text-left border-collapse text-[13.5px]">
            <thead>
              <tr className="border-b border-rule bg-paper-well/60 text-[11px] font-mono uppercase tracking-[0.06em] text-ink-3">
                {headerCells.map((cell, ci) => (
                  <th key={ci} className="py-2.5 px-3.5 font-medium">
                    {renderInline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-ink-2">
              {bodyRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-paper-well/40 transition-colors">
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className="py-2.5 px-3.5 align-top leading-[1.5]"
                    >
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol
          key={blockKey++}
          className="space-y-2.5 pl-1 text-[14.5px] leading-[1.6] text-ink-2"
        >
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-paper-well font-mono text-[11px] font-medium text-ink-2 tabular-nums">
                {idx + 1}
              </span>
              <span className="min-w-0 flex-1">{renderInline(item)}</span>
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*+]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul
          key={blockKey++}
          className="space-y-2 text-[14.5px] leading-[1.6] text-ink-2"
        >
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
              />
              <span className="min-w-0 flex-1">{renderInline(item)}</span>
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Paragraph (coalesce contiguous plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = (lines[i] ?? "").trim();
      if (
        !cur ||
        cur.startsWith("#") ||
        cur.startsWith("```") ||
        cur.startsWith(">") ||
        /^[-*+]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        (cur.includes("|") &&
          i + 1 < lines.length &&
          isTableSeparator(lines[i + 1] ?? ""))
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push(
        <p key={blockKey++} className="text-[14.5px] leading-[1.65] text-ink-2">
          {renderInline(paraLines.join(" "))}
        </p>,
      );
    } else {
      i++;
    }
  }

  return <div className="space-y-4">{blocks}</div>;
}
