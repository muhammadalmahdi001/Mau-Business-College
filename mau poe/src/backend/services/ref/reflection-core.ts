import { conflict, ensure, forbidden, needRt, notFound } from "../../core/service";
import type { Ctx } from "../../core/types";
import { C, C2 } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
export type ReflectionKind =
  | "context"
  | "contribution"
  | "methods"
  | "lessons"
  | "development_needs";
export interface Reflection {
  id: string;
  portfolioId: string;
  evidenceId: string | null;
  kind: ReflectionKind;
  text: string;
  createdAt: string;
  editedAt?: string;
  history: Array<{ at: string; text: string }>;
  wordCount: number;
  aiAssistance?: { used: boolean; tools: string[]; howUsed: string; declaredAt: string };
}
export interface ReflectionIn {
  op: "save" | "get" | "check";
  portfolioId: string;
  evidenceId?: string;
  text?: string;
}
export interface Rules {
  minWords: number;
  maxWords: number;
  mustMention?: Array<{ pattern: RegExp; hint: string }>;
  avoid?: Array<{ pattern: RegExp; hint: string }>;
  prompt: string;
}
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const strip = (s: string) =>
  s
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim();
/** Shared engine for the five reflection kinds. Quality rules are per kind; saving is the learner's own, while the portfolio is still editable; every edit keeps history. `check` returns advice without saving. */
export function reflect(kind: ReflectionKind, rules: Rules, i: ReflectionIn, ctx: Ctx): any {
  const rt = needRt(ctx);
  const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
  if (!p) throw notFound("portfolio not found");
  const own = p.learnerId === ctx.actor.id;
  if (!own && ctx.actor.roles.every((r) => r === "student")) throw forbidden("not your portfolio");
  const key = `${p.id}:${i.evidenceId ?? "-"}:${kind}`;
  const cur = rt.store.get<Reflection>(C2.reflections, key);
  if (i.op === "get")
    return {
      reflection: cur,
      prompt: rules.prompt,
      minWords: rules.minWords,
      maxWords: rules.maxWords,
    };
  const text = strip(i.text ?? "");
  const n = words(text);
  const advice: string[] = [];
  if (n < rules.minWords) advice.push(`write at least ${rules.minWords} words (you have ${n})`);
  if (n > rules.maxWords) advice.push(`keep it under ${rules.maxWords} words (you have ${n})`);
  for (const m of rules.mustMention ?? []) if (!m.pattern.test(text)) advice.push(m.hint);
  for (const a of rules.avoid ?? []) if (a.pattern.test(text)) advice.push(a.hint);
  const sentences = text.split(/[.!?]+\s/).filter((s) => s.trim());
  if (n >= 30 && sentences.length < 2) advice.push("use more than one sentence");
  const uniq = new Set(text.toLowerCase().split(/\s+/));
  if (n >= 40 && uniq.size / n < 0.35)
    advice.push("the text repeats the same words; say it differently");
  if (i.op === "check") return { ok: !advice.length, advice, words: n, prompt: rules.prompt };
  if (!own) throw forbidden("only the learner writes their reflections");
  if (!["draft", "active", "returned"].includes(p.state))
    throw conflict(`portfolio is ${p.state}; reflections can no longer be changed`);
  if (i.evidenceId) {
    const e = rt.store.get<{ portfolioId: string }>(C.evidence, i.evidenceId);
    ensure(!!e && e.portfolioId === p.id, "that evidence is not in this portfolio");
  }
  ensure(!advice.length, advice.join("; "));
  const now = ctx.now().toISOString();
  const doc: Reflection = {
    id: key,
    portfolioId: p.id,
    evidenceId: i.evidenceId ?? null,
    kind,
    text,
    createdAt: cur?.createdAt ?? now,
    editedAt: cur ? now : undefined,
    history: cur ? [...cur.history, { at: cur.editedAt ?? cur.createdAt, text: cur.text }] : [],
    wordCount: n,
    aiAssistance: cur?.aiAssistance,
  };
  rt.store.put(C2.reflections, key, doc);
  rt.store.put(C.portfolio, p.id, { ...p, lastActivityAt: now });
  return { reflection: doc, advice: [] };
}
