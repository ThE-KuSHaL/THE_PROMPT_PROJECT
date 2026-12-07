import React from 'react';

function renderInline(text: string, keyPrefix: string, depth = 0): React.ReactNode[] {
  if (depth > 4) return [text];
  const tokens: React.ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${partIdx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={key}
          className="font-mono-code rounded bg-[#1A2230] px-1.5 py-0.5 text-[12px] text-sky-300 border border-[#263244]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={key} className="font-semibold text-slate-100">
          {renderInline(token.slice(2, -2), key, depth + 1)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(
        <em key={key} className="italic text-slate-200">
          {renderInline(token.slice(1, -1), key, depth + 1)}
        </em>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        const isExternal = href.startsWith('http://') || href.startsWith('https://');
        tokens.push(
          isExternal ? (
            <a
              key={key}
              href={href}
              onClick={(e) => {
                e.preventDefault();
                window.forgeApi?.openExternal?.(href);
              }}
              className="text-sky-400 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-300"
            >
              {label}
            </a>
          ) : (
            <span key={key} className="text-sky-300">
              {label}
            </span>
          )
        );
      } else {
        tokens.push(token);
      }
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

export function MarkdownView({ content }: { content: string }): React.ReactElement {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code blocks
    if (line.trimStart().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing fence
      blocks.push(
        <div
          key={`code-${blockKey++}`}
          className="my-3 overflow-hidden rounded-lg border border-[#1F2937] bg-[#090D12]"
        >
          {lang && (
            <div className="border-b border-[#1F2937] bg-[#0F151E] px-3 py-1 text-[11px] font-mono-code uppercase tracking-wider text-slate-400">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto p-3 text-[12.5px] leading-relaxed font-mono-code text-slate-200">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>
      );
      continue;
    }

    // Markdown table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const parseRow = (rowLine: string) =>
        rowLine
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());

      const headers = parseRow(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(parseRow(lines[i]));
        i += 1;
      }

      blocks.push(
        <div key={`tbl-${blockKey++}`} className="my-3 overflow-x-auto rounded-lg border border-[#1F2937]">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="bg-[#121821] text-slate-200">
              <tr>
                {headers.map((h, idx) => (
                  <th key={idx} className="border-b border-[#1F2937] px-3 py-2 font-semibold">
                    {renderInline(h, `th-${blockKey}-${idx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F2937]/70 bg-[#0D1219]">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-[#121821]/60">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-slate-300 align-top">
                      {renderInline(cell, `td-${blockKey}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls =
        level === 1
          ? 'mt-5 mb-2.5 text-lg font-semibold text-white tracking-tight border-b border-[#1F2937] pb-2'
          : level === 2
            ? 'mt-5 mb-2 text-[15px] font-semibold text-sky-200 tracking-tight'
            : level === 3
              ? 'mt-3.5 mb-1.5 text-[14px] font-semibold text-slate-100'
              : 'mt-2.5 mb-1 text-[13px] font-semibold text-slate-300';
      blocks.push(
        <div key={`h-${blockKey++}`} className={cls}>
          {renderInline(text, `h-${blockKey}`)}
        </div>
      );
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^\s*---+\s*$/.test(line)) {
      blocks.push(<hr key={`hr-${blockKey++}`} className="my-4 border-[#1F2937]" />);
      i += 1;
      continue;
    }

    // Blockquote
    if (line.trimStart().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith('>')) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${blockKey++}`}
          className="my-2.5 border-l-2 border-sky-500/60 bg-[#121821]/70 px-3 py-2 text-[13px] text-slate-300 rounded-r"
        >
          {quoteLines.map((ql, qIdx) => (
            <p key={qIdx} className="leading-relaxed">
              {renderInline(ql, `bq-${blockKey}-${qIdx}`)}
            </p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered or ordered list (with indented continuation lines & fenced blocks preserved cleanly)
    const listStartMatch = line.match(/^\s*([-*]|(\d+)\.)\s+/);
    if (listStartMatch) {
      const ordered = Boolean(listStartMatch[2]);
      const startNum = listStartMatch[2] ? Number.parseInt(listStartMatch[2], 10) : 1;
      const items: string[] = [];

      while (i < lines.length) {
        const curr = lines[i];
        const itemMatch = ordered
          ? curr.match(/^\s*\d+\.\s+(.*)$/)
          : curr.match(/^\s*[-*]\s+(.*)$/);

        if (itemMatch) {
          items.push(itemMatch[1]);
          i += 1;
          // Consume indented continuation lines belonging to this list item
          while (
            i < lines.length &&
            /^\s{2,}\S/.test(lines[i]) &&
            !lines[i].trimStart().startsWith('```') &&
            !/^\s*([-*]|\d+\.)\s+/.test(lines[i])
          ) {
            items[items.length - 1] += ' ' + lines[i].trim();
            i += 1;
          }
          continue;
        }
        break;
      }

      if (ordered) {
        blocks.push(
          <ol
            key={`list-${blockKey++}`}
            start={startNum}
            className="my-2 list-decimal space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-slate-300"
          >
            {items.map((item, idx) => (
              <li key={idx}>{renderInline(item, `li-${blockKey}-${idx}`)}</li>
            ))}
          </ol>
        );
      } else {
        blocks.push(
          <ul
            key={`list-${blockKey++}`}
            className="my-2 list-disc space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-slate-300"
          >
            {items.map((item, idx) => (
              <li key={idx}>{renderInline(item, `li-${blockKey}-${idx}`)}</li>
            ))}
          </ul>
        );
      }
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Paragraph
    const paraLines: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trimStart().startsWith('#') &&
      !lines[i].trimStart().startsWith('```') &&
      !lines[i].trimStart().startsWith('>') &&
      !/^\s*([-*]|\d+\.)\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }

    blocks.push(
      <p key={`p-${blockKey++}`} className="my-2 text-[13.5px] leading-relaxed text-slate-300">
        {renderInline(paraLines.join(' '), `p-${blockKey}`)}
      </p>
    );
  }

  return <div className="space-y-0.5">{blocks}</div>;
}
