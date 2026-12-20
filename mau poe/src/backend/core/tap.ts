/**
 * Parser for the TAP output of `node --test`. It reads what the runner actually printed; nothing is inferred. Used by the test-report
 * services (POE-TST-027 failed/skipped report, POE-TST-028 fabrication check, POE-TST-030 acceptance report).
 */
export interface TapTest {
  n: number;
  ok: boolean;
  name: string;
  skip?: string;
  todo?: string;
  durationMs?: number;
  error?: string;
  code?: string[];
  depth: number;
}
export interface TapSummary {
  tests: number;
  suites: number;
  pass: number;
  fail: number;
  cancelled: number;
  skipped: number;
  todo: number;
  durationMs: number;
}
export interface TapParse {
  tests: TapTest[];
  summary: Partial<TapSummary>;
  plan?: number;
  problems: string[];
}

const CODE_RE = /POE-[A-Z]+-\d{3}/g;
export function codesIn(name: string): string[] {
  const m = /^(POE-[A-Z]+-\d{3})((?:[/,]\d{3})*)/.exec(name);
  if (!m) return [];
  const prefix = m[1].slice(0, -3);
  const out = [m[1]];
  for (const x of m[2].matchAll(/[/,](\d{3})/g)) out.push(prefix + x[1]);
  return out;
}
export const allCodesIn = (s: string): string[] => [...new Set(s.match(CODE_RE) ?? [])];

export function parseTap(text: string): TapParse {
  const lines = text.split(/\r?\n/);
  const tests: TapTest[] = [];
  const summary: Partial<TapSummary> = {};
  const problems: string[] = [];
  let plan: number | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = /^(\s*)(not ok|ok) (\d+) - (.*)$/.exec(line);
    if (m) {
      const depth = m[1].length / 4;
      let name = m[4];
      let skip: string | undefined, todo: string | undefined;
      const d = /\s+#\s+(SKIP|TODO)\b\s*(.*)$/i.exec(name);
      if (d) {
        name = name.slice(0, d.index);
        if (d[1].toUpperCase() === "SKIP") skip = d[2] || "skipped";
        else todo = d[2] || "todo";
      }
      const t: TapTest = {
        n: Number(m[3]),
        ok: m[2] === "ok",
        name: name.trim(),
        depth,
        skip,
        todo,
      };
      // the YAML block that follows (indented) carries duration and, for failures, the error
      const ind = m[1] + "  ";
      let j = i + 1;
      if (lines[j]?.startsWith(ind + "---")) {
        j++;
        const block: string[] = [];
        while (j < lines.length && !lines[j].startsWith(ind + "...")) {
          block.push(lines[j].slice(ind.length));
          j++;
        }
        const dm = /^duration_ms:\s*([\d.]+)/m.exec(block.join("\n"));
        if (dm) t.durationMs = Number(dm[1]);
        const em = /^error:\s*(.*)$/m.exec(block.join("\n"));
        if (em) t.error = em[1].replace(/^['"]|['"]$/g, "").slice(0, 400);
        const cm = /^code:\s*(.*)$/m.exec(block.join("\n"));
        if (cm) t.code = [cm[1]];
        i = j;
      }
      tests.push(t);
      continue;
    }
    const s = /^# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) ([\d.]+)/.exec(line);
    if (s) {
      const key = s[1] === "duration_ms" ? "durationMs" : s[1];
      (summary as any)[key] = Number(s[2]);
    }
    const pl = /^1\.\.(\d+)$/.exec(line);
    if (pl && !lines[i].startsWith(" ")) plan = Number(pl[1]);
  }
  if (!tests.length) problems.push("no test lines found");
  return { tests, summary, plan, problems };
}
