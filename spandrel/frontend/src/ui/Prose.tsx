import { Fragment, ReactNode } from "react";

/** Minimal, safe Markdown subset (no raw HTML): headings, bold/italic/code, lists, quotes, paragraphs and [n] citation markers. */
export function Inline({ text, onCite }: { text: string; onCite?: (n: number) => void }): JSX.Element {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*|\[\d{1,2}\])/g;
  let last = 0,
    m: RegExpExecArray | null,
    k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**")) out.push(<strong key={k++}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={k++}>{t.slice(1, -1)}</code>);
    else if (t.startsWith("[")) {
      const n = Number(t.slice(1, -1));
      out.push(
        <button key={k++} type="button" className="cite" onClick={() => onCite?.(n)} title={`Source ${n}`}>
          {n}
        </button>,
      );
    } else out.push(<em key={k++}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

export function Prose({
  text,
  onCite,
  className = "",
}: {
  text: string;
  onCite?: (n: number) => void;
  className?: string;
}) {
  const lines = (text || "").replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0,
    key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      blocks.push(
        <h4 key={key++}>
          <Inline text={h[2]} onCite={onCite} />
        </h4>,
      );
      i++;
      continue;
    }
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*•]\s+/, ""));
      blocks.push(
        <ul key={key++}>
          {items.map((t, j) => (
            <li key={j}>
              <Inline text={t} onCite={onCite} />
            </li>
          ))}
        </ul>,
      );
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ""));
      blocks.push(
        <ol key={key++}>
          {items.map((t, j) => (
            <li key={j}>
              <Inline text={t} onCite={onCite} />
            </li>
          ))}
        </ol>,
      );
      continue;
    }
    if (/^>\s?/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push(
        <blockquote key={key++}>
          <Inline text={q.join(" ")} onCite={onCite} />
        </blockquote>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*[-*•]\s|\s*\d+[.)]\s|>)/.test(lines[i]))
      para.push(lines[i++]);
    blocks.push(
      <p key={key++}>
        {para.map((t, j) => (
          <Fragment key={j}>
            {j > 0 && <br />}
            <Inline text={t} onCite={onCite} />
          </Fragment>
        ))}
      </p>,
    );
  }
  return <div className={`prose ${className}`}>{blocks}</div>;
}
