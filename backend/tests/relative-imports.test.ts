// A6b — every named import from a sibling source file must exist in that file. A6 once rewrote curriculum-rules.ts and
// dropped four exports routes/curriculum.ts still imported; nothing caught it because no check loads the whole API without a database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}

function exportsOf(src: string): { names: Set<string>; star: string[] } {
  const names = new Set<string>();
  const star: string[] = [];
  for (const m of src.matchAll(
    /export\s+(?:async\s+)?(?:function\*?|const|let|var|class|enum|type|interface)\s+([A-Za-z0-9_$]+)/g,
  ))
    names.add(m[1]);
  for (const m of src.matchAll(/export\s*(?:type\s*)?\{([^}]*)\}(?:\s*from\s*["'][^"']+["'])?/g)) {
    for (const part of m[1].split(",")) {
      const t = part.trim();
      if (!t) continue;
      const alias = t.split(/\s+as\s+/);
      names.add((alias[1] ?? alias[0]).replace(/^type\s+/, "").trim());
    }
  }
  for (const m of src.matchAll(/export\s*\*\s*from\s*["']([^"']+)["']/g)) star.push(m[1]);
  if (/export\s+default/.test(src)) names.add("default");
  return { names, star };
}

function resolveTs(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec.replace(/\.js$/, ""));
  for (const c of [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")])
    if (existsSync(c)) return c;
  return null;
}

function allExports(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return new Set();
  seen.add(file);
  const { names, star } = exportsOf(readFileSync(file, "utf8"));
  for (const s of star) {
    const t = resolveTs(file, s);
    if (t) for (const n of allExports(t, seen)) names.add(n);
  }
  return names;
}

test("every named import from a relative source file exists in that file", () => {
  const files = walk(resolve(import.meta.dirname, "../src"));
  const problems: string[] = [];
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(
      /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["'](\.[^"']*)["']/g,
    )) {
      const target = resolveTs(f, m[2]);
      if (!target) {
        problems.push(`${f}: cannot resolve ${m[2]}`);
        continue;
      }
      const have = allExports(target);
      for (const part of m[1].split(",")) {
        const name = part
          .trim()
          .replace(/^type\s+/, "")
          .split(/\s+as\s+/)[0]
          .trim();
        if (name && !have.has(name))
          problems.push(
            `${f.replace(resolve(import.meta.dirname, ".."), "")}: "${name}" is not exported by ${m[2]}`,
          );
      }
    }
  }
  assert.deepEqual(problems, []);
});
