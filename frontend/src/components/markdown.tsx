import { Fragment, useState, type ReactNode } from "react";

/**
 * Minimal, safe Markdown renderer for untrusted AI text.
 *
 * Only builds React elements (never innerHTML), so any HTML in the text is
 * shown literally. Links are rendered as plain text, never clickable.
 * Supports: headings, paragraphs, bold, italic, inline code, horizontal
 * rules, bullet / numbered lists and pipe tables.
 */

type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "para"; lines: string[] }
  | { kind: "hr" }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "table"; header: string[]; rows: string[][] };

const HR = /^\s*([-*_])(\s*\1){2,}\s*$/;
const HEADING = /^\s*(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const ORDERED = /^\s*\d+[.)]\s+(.*)$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function splitRow(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}

function parse(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    if (HR.test(line)) { blocks.push({ kind: "hr" }); i++; continue; }

    const h = HEADING.exec(line);
    if (h) { blocks.push({ kind: "heading", level: h[1].length, text: h[2] }); i++; continue; }

    if (TABLE_ROW.test(line) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const header = splitRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && TABLE_ROW.test(lines[i])) rows.push(splitRow(lines[i++]));
      blocks.push({ kind: "table", header, rows });
      continue;
    }

    const isBullet = BULLET.test(line);
    if (isBullet || ORDERED.test(line)) {
      const re = isBullet ? BULLET : ORDERED;
      const items: string[] = [];
      while (i < lines.length && re.test(lines[i])) {
        let item = re.exec(lines[i])![1];
        i++;
        // indented continuation lines belong to the same item
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !BULLET.test(lines[i]) && !ORDERED.test(lines[i])) {
          item += " " + lines[i].trim();
          i++;
        }
        items.push(item);
      }
      blocks.push({ kind: "list", ordered: !isBullet, items });
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length && lines[i].trim() &&
      !HR.test(lines[i]) && !HEADING.test(lines[i]) && !BULLET.test(lines[i]) && !ORDERED.test(lines[i]) &&
      !(TABLE_ROW.test(lines[i]) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]))
    ) {
      para.push(lines[i].trim());
      i++;
    }
    blocks.push({ kind: "para", lines: para });
  }
  return blocks;
}

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*|__[^_]+__)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)]+\))|\b(ev-[a-f0-9]{6,})\b/g;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(INLINE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(text.slice(last, idx));
    const [tok, code, bold, italic, link, evid] = m;
    if (code) {
      const inner = code.slice(1, -1);
      const isEvidence = /^ev-[a-f0-9]{6,}$/.test(inner);
      out.push(
        <code
          key={k++}
          className={
            isEvidence
              ? "rounded bg-info-bg px-1.5 py-0.5 font-mono text-[11.5px] text-info break-all"
              : "rounded bg-elevated px-1.5 py-0.5 font-mono text-[12px] text-fg break-words"
          }
        >
          {inner}
        </code>,
      );
    } else if (bold) {
      out.push(<strong key={k++} className="font-semibold text-fg">{inline(bold.slice(2, -2))}</strong>);
    } else if (italic) {
      out.push(<em key={k++}>{inline(italic.slice(1, -1))}</em>);
    } else if (link) {
      out.push(<Fragment key={k++}>{link.slice(1, link.indexOf("]"))}</Fragment>);
    } else if (evid) {
      out.push(<code key={k++} className="rounded bg-info-bg px-1.5 py-0.5 font-mono text-[11.5px] text-info break-all">{evid}</code>);
    } else {
      out.push(tok);
    }
    last = idx + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderBlock(b: Block, key: number): ReactNode {
  switch (b.kind) {
    case "heading":
      return b.level <= 3 ? (
        <h3 key={key} className="m-0 mt-2 border-b border-line pb-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-muted first:mt-0">
          {inline(b.text)}
        </h3>
      ) : (
        <h4 key={key} className="m-0 mt-1 text-[13px] font-semibold text-fg">{inline(b.text)}</h4>
      );
    case "hr":
      return null; // section headings already separate content
    case "para": {
      // Lines that look like "**Label**: value" render as a compact key/value list.
      const kv = b.lines.map((l) => /^\*\*([^*]+?):?\*\*:?\s*(.+)$/.exec(l));
      if (b.lines.length > 1 && kv.every(Boolean)) {
        return (
          <dl key={key} className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-lg border border-line bg-bg/40 p-3 text-[13px]">
            {kv.map((m, j) => (
              <Fragment key={j}>
                <dt className="text-muted">{m![1].replace(/:$/, "")}</dt>
                <dd className="m-0 min-w-0 break-words text-fg">{inline(m![2])}</dd>
              </Fragment>
            ))}
          </dl>
        );
      }
      return (
        <p key={key} className="m-0 text-[13.5px] leading-relaxed text-fg">
          {b.lines.map((l, j) => (
            <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>
          ))}
        </p>
      );
    }
    case "list": {
      const Tag = b.ordered ? "ol" : "ul";
      return (
        <Tag key={key} className={`m-0 flex flex-col gap-1.5 pl-5 text-[13.5px] leading-relaxed text-fg ${b.ordered ? "list-decimal" : "list-disc"} marker:text-subtle`}>
          {b.items.map((it, j) => <li key={j} className="pl-1">{inline(it)}</li>)}
        </Tag>
      );
    }
    case "table":
      // Stacked rows: the first column is the main text, the others become
      // small labelled lines. Reads well in narrow columns, unlike a wide table.
      return (
        <ul key={key} className="m-0 flex list-none flex-col gap-2 p-0">
          {b.rows.map((r, j) => (
            <li key={j} className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-line bg-bg/40 p-3">
              <div className="break-words text-[13px] leading-relaxed text-fg">{inline(r[0] ?? "")}</div>
              {r.slice(1).map((c, n) =>
                c ? (
                  <div key={n} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-[12px] text-muted">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-subtle">{b.header[n + 1]}</span>
                    <span className="min-w-0 break-words">{inline(c)}</span>
                  </div>
                ) : null,
              )}
            </li>
          ))}
        </ul>
      );
  }
}

export function Markdown({ text, className = "" }: { text: string; className?: string }) {
  const blocks = parse(text);
  return <div className={`flex min-w-0 flex-col gap-3 ${className}`}>{blocks.map(renderBlock)}</div>;
}

/** Markdown that collapses to a preview when long, with a toggle to expand. */
export function CollapsibleMarkdown({ text, previewBlocks = 6 }: { text: string; previewBlocks?: number }) {
  const [open, setOpen] = useState(false);
  const blocks = parse(text).filter((b) => b.kind !== "hr");
  const long = blocks.length > previewBlocks + 2;
  const shown = long && !open ? blocks.slice(0, previewBlocks) : blocks;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="relative flex min-w-0 flex-col gap-3">
        {shown.map(renderBlock)}
        {long && !open && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-surface to-transparent" />}
      </div>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="self-start rounded-md border border-line px-3 py-1.5 text-xs font-medium text-accent hover:bg-hover"
        >
          {open ? "Show less" : "Show full summary"}
        </button>
      )}
    </div>
  );
}
