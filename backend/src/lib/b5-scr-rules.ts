// B5 SCR-010 command injection review rules. Pure (no filesystem, no database): the scanner works on text handed to it.
import { createHash } from "node:crypto";
export type Hit = {
  line: number;
  pattern: "child_process" | "exec" | "spawn" | "eval" | "new_function" | "vm";
  snippet: string;
  dynamicArg: boolean;
  shell: boolean;
};
const CP_IMPORT = /(?:from\s+|require\(\s*)["'](?:node:)?child_process["']/;
const VM_IMPORT = /(?:from\s+|require\(\s*)["'](?:node:)?vm["']/;
const ALWAYS_EXEC = /\b(execSync|execFileSync|spawnSync)\s*\(/;
const CP_CALL = /(?<![.\w])(exec|execFile|spawn|fork)\s*\(/;
const MEMBER_CALL =
  /\b(?:cp|child_process|childProcess)\.(exec|execFile|spawn|fork|execSync|spawnSync|execFileSync)\s*\(/;
const EVAL = /(?<![.\w])eval\s*\(/;
const NEW_FN = /\bnew\s+Function\s*\(/;
const VM_CALL =
  /\bvm\.(runInContext|runInNewContext|runInThisContext|Script|compileFunction)\b|\bnew\s+vm\.Script\b/;
/** True when index idx of the line sits inside a '...', "..." or `...` literal (so `"const x = eval(y)"` in a test fixture is not a call). */
export function inString(line: string, idx: number): boolean {
  let q = "";
  for (let i = 0; i < idx; i++) {
    const c = line[i];
    if (q) {
      if (c === "\\") i++;
      else if (c === q) q = "";
    } else if (c === '"' || c === "'" || c === "`") q = c;
  }
  return q !== "";
}
const isComment = (l: string) => /^\s*(\/\/|\*|\/\*)/.test(l);
/** Is the first argument anything other than a plain string literal? A template literal with ${} or any concatenation or identifier counts as dynamic. */
export function firstArgDynamic(after: string): boolean {
  const a = after.trimStart();
  if (!a) return true; // argument starts on the next line: treat as dynamic, a person must look
  const q = a[0];
  if (q === '"' || q === "'") {
    const end = a.indexOf(q, 1);
    const rest = end < 0 ? "" : a.slice(end + 1).trimStart();
    return end < 0 || /^[+]/.test(rest);
  }
  if (q === "`") {
    const end = a.indexOf("`", 1);
    if (end < 0) return true;
    return a.slice(1, end).includes("${") || /^[+]/.test(a.slice(end + 1).trimStart());
  }
  return true;
}
export function scanSource(text: string): Hit[] {
  const lines = text.split(/\r?\n/);
  const hasCp = CP_IMPORT.test(text);
  const hasVm = VM_IMPORT.test(text);
  const hits: Hit[] = [];
  lines.forEach((raw, i) => {
    if (isComment(raw)) return;
    const line = raw.replace(/\/\/.*$/, (m) =>
      /["'`]/.test(raw.slice(0, raw.indexOf(m))) && !/^\/\/\s/.test(m) ? m : "",
    );
    const push = (pattern: Hit["pattern"], idx: number, openLen: number) => {
      const rest = line.slice(idx + openLen);
      const tail = [rest, ...lines.slice(i + 1, i + 3)].join(" ");
      hits.push({
        line: i + 1,
        pattern,
        snippet: raw.trim().slice(0, 240),
        dynamicArg: firstArgDynamic(rest),
        shell: /shell\s*:\s*true/.test(tail),
      });
    };
    if (CP_IMPORT.test(line)) {
      hits.push({
        line: i + 1,
        pattern: "child_process",
        snippet: raw.trim().slice(0, 240),
        dynamicArg: false,
        shell: false,
      });
      return;
    }
    if (VM_IMPORT.test(line)) {
      hits.push({
        line: i + 1,
        pattern: "vm",
        snippet: raw.trim().slice(0, 240),
        dynamicArg: false,
        shell: false,
      });
      return;
    }
    let m: RegExpExecArray | null;
    if ((m = MEMBER_CALL.exec(line)) && !inString(line, m.index)) {
      push(/spawn|fork/.test(m[1]) ? "spawn" : "exec", m.index, m[0].length);
      return;
    }
    if ((m = ALWAYS_EXEC.exec(line)) && !inString(line, m.index)) {
      push(/spawn/.test(m[1]) ? "spawn" : "exec", m.index, m[0].length);
      return;
    }
    if (hasCp && (m = CP_CALL.exec(line)) && !inString(line, m.index)) {
      push(/spawn|fork/.test(m[1]) ? "spawn" : "exec", m.index, m[0].length);
      return;
    }
    if ((m = EVAL.exec(line)) && !inString(line, m.index)) {
      push("eval", m.index, m[0].length);
      return;
    }
    if ((m = NEW_FN.exec(line)) && !inString(line, m.index)) {
      push("new_function", m.index, m[0].length);
      return;
    }
    if (hasVm && VM_CALL.test(line)) {
      hits.push({
        line: i + 1,
        pattern: "vm",
        snippet: raw.trim().slice(0, 240),
        dynamicArg: true,
        shell: false,
      });
    }
  });
  return hits;
}
/** exec-family with a shell string, eval and new Function are only low when the argument is a literal. A shell:true spawn with a dynamic argument is as bad as exec. */
export function riskOf(
  h: Pick<Hit, "pattern" | "dynamicArg" | "shell">,
): "high" | "medium" | "low" {
  if (h.pattern === "child_process") return "low";
  if (!h.dynamicArg) return h.shell ? "medium" : "low";
  if (h.pattern === "spawn") return h.shell ? "high" : "medium";
  return "high";
}
export const fingerprint = (file: string, h: Hit, occurrence: number) =>
  createHash("sha1")
    .update(`${file}\n${h.pattern}\n${h.snippet.replace(/\s+/g, " ")}\n${occurrence}`)
    .digest("hex");
export const TRIAGE = ["accepted_safe", "fix_required", "fixed"] as const;
export function triageProblem(i: {
  role: string;
  risk: string;
  from: string;
  to: string;
  rationale: string;
}): string | null {
  if (!(TRIAGE as readonly string[]).includes(i.to)) return "Choose a decision.";
  if (i.from === "gone") return "That sink is no longer in the code; there is nothing to review.";
  if (i.to === "fixed" && i.from !== "fix_required")
    return "Mark a sink 'fix required' first; it becomes fixed once the next scan no longer finds it, or when you confirm the change.";
  if (i.rationale.trim().length < 20) return "Give the reason in at least 20 characters.";
  if (i.to === "accepted_safe" && i.risk === "high") {
    if (i.role !== "SUPER_ADMIN")
      return "A high-risk sink can only be accepted as safe by a Super Admin, as a second pair of eyes.";
    if (i.rationale.trim().length < 60)
      return "Accepting a high-risk sink needs at least 60 characters: say what input reaches it and why that input cannot be controlled.";
  }
  return null;
}
export const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "coverage",
  "tests",
  "scripts",
  "e2e",
]);
export const isScannable = (name: string) =>
  /\.(ts|js|mjs|cjs)$/.test(name) && !/\.d\.ts$/.test(name) && !/\.test\.(ts|js)$/.test(name);
