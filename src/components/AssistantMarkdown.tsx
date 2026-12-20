import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

function renderInlineSegment(rawText: string, keyPrefix: string): ReactNode[] {
  const ESC_STAR = "\u0000STAR\u0000";
  const text = rawText.replace(/\\\*/g, ESC_STAR).replace(/\\([_`~])/g, "$1");
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  const restore = (s: string) => s.replaceAll(ESC_STAR, "*");

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(restore(text.slice(lastIndex, match.index)));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold text-foreground">
          {restore(token.slice(2, -2))}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded-md bg-background/70 px-1.5 py-0.5 font-mono text-[11px] text-primary"
        >
          {restore(token.slice(1, -1))}
        </code>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={key} className="italic">
          {restore(token.slice(1, -1))}
        </em>,
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(restore(text.slice(lastIndex)));
  }
  return nodes;
}

function renderInline(rawText: string, keyPrefix: string): ReactNode[] {
  const segments = rawText.split(/<br\s*\/?\s*>/gi);
  return segments.flatMap((segment, index) => [
    ...renderInlineSegment(segment, `${keyPrefix}-${index}`),
    ...(index < segments.length - 1 ? [<br key={`${keyPrefix}-br-${index}`} />] : []),
  ]);
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?[\s:-]+\|[\s|:-]+\|?$/.test(trimmed) && trimmed.includes("-");
}

function parseTableRow(line: string): string[] {
  let inner = line.trim();
  if (inner.startsWith("|")) inner = inner.slice(1);
  if (inner.endsWith("|")) inner = inner.slice(0, -1);
  return inner.split("|").map((cell) => cell.trim());
}

function normalizeTableRow(row: string[], columnCount: number): string[] {
  if (row.length === columnCount) return row;
  if (row.length < columnCount) {
    return [...row, ...Array.from({ length: columnCount - row.length }, () => "")];
  }

  return [...row.slice(0, columnCount - 1), row.slice(columnCount - 1).join(" | ")];
}

function isNumericCell(value: string): boolean {
  const plain = value.replace(/[*_`]/g, "").trim();
  return /^[+\-−]?₹?\s*\d[\d,]*(?:\.\d+)?%?$/.test(plain);
}

/**
 * Safe, zero-dependency Markdown renderer for AI assistant replies.
 * Uses pure React nodes (no dangerouslySetInnerHTML) with styled glass tables,
 * bold headings, lists, and tabular currency alignment.
 */
export function AssistantMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();

    if (!line) {
      i += 1;
      continue;
    }

    // Markdown table
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim() !== "") {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }

      const normalizedRows = rows.map((row) => normalizeTableRow(row, headers.length));

      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-2 overflow-hidden rounded-xl border border-border bg-background/45"
        >
          <table className="w-full table-auto border-collapse break-words text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-[var(--surface-tint)]">
                {headers.map((h, ci) => {
                  const right =
                    normalizedRows.length > 0 &&
                    normalizedRows.every((r) => isNumericCell(r[ci] ?? ""));
                  return (
                    <th
                      key={ci}
                      className={cn(
                        "break-words px-2.5 py-2 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground",
                        right && "text-right",
                      )}
                    >
                      {renderInline(h, `th-${i}-${ci}`)}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {normalizedRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-[var(--surface-tint)]/60 transition-colors">
                  {headers.map((_, ci) => {
                    const cell = row[ci]?.trim() || "—";
                    const right = isNumericCell(cell);
                    return (
                      <td
                        key={ci}
                        className={cn(
                          "break-words px-2.5 py-2 text-foreground whitespace-normal",
                          right && "text-right font-semibold tabular-nums whitespace-nowrap",
                        )}
                      >
                        {renderInline(cell, `td-${i}-${ri}-${ci}`)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Markdown headings or standalone **Section Title**
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    const boldTitleMatch =
      !headingMatch && /^\*\*[^*]+\*\*:?$/.test(line) ? line.replace(/^\*\*|\*\*:?$/g, "") : null;
    if (headingMatch || boldTitleMatch) {
      const titleText = headingMatch ? headingMatch[2] : boldTitleMatch!;
      blocks.push(
        <p
          key={`h-${i}`}
          className="pt-1.5 font-display text-xs font-semibold text-foreground tracking-tight"
        >
          {renderInline(titleText, `hd-${i}`)}
        </p>,
      );
      i += 1;
      continue;
    }

    // Bullet list
    if (/^[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="space-y-1 pl-0.5">
          {items.map((item, idx) => (
            <li
              key={idx}
              className="flex items-start gap-2 text-xs leading-relaxed text-foreground/90"
            >
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              <span className="min-w-0 flex-1">{renderInline(item, `li-${i}-${idx}`)}</span>
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="space-y-1 pl-0.5">
          {items.map((item, idx) => (
            <li
              key={idx}
              className="flex items-start gap-2 text-xs leading-relaxed text-foreground/90"
            >
              <span className="shrink-0 font-semibold text-primary tabular-nums">{idx + 1}.</span>
              <span className="min-w-0 flex-1">{renderInline(item, `oli-${i}-${idx}`)}</span>
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Normal paragraph
    blocks.push(
      <p key={`p-${i}`} className="text-xs leading-relaxed text-foreground/90">
        {renderInline(line, `p-${i}`)}
      </p>,
    );
    i += 1;
  }

  return <div className="space-y-2">{blocks}</div>;
}
