// A45 AI057 — prompt-injection resistance for retrieved content: every retrieved source (library text, course material, web page) is scanned for instruction-like text and hidden characters; hostile sources are dropped, suspicious ones are cleaned, and what remains is wrapped in labelled delimiters with an instruction not to obey it. Every non-clean scan is recorded.
import { prisma } from "./prisma.js";
import {
  scanRetrieved,
  neutralizeRetrieved,
  wrapUntrusted,
  injectionAction,
  INJECTION_GUARD_INSTRUCTION,
  type InjectionScan,
} from "./a45-aitrust-rules.js";
import { mustViewAi, j, bounded, type Actor } from "./a45-ai-kit.js";

export type RawSource = { title: string; text: string; url?: string };
export type SafeSource = {
  n: number;
  title: string;
  url: string;
  wrapped: string;
  action: "none" | "neutralized" | "dropped";
  score: number;
};
/** Cleans a list of retrieved sources for one request. Returns the wrapped text for the prompt and the system suffix that tells the model not to obey it. */
export async function sanitize(userId: string | null, context: string, sources: RawSource[]) {
  const kept: SafeSource[] = [];
  const dropped: { title: string; reason: string }[] = [];
  const events = [];
  for (const [i, s] of sources.entries()) {
    const scan: InjectionScan = scanRetrieved(s.text);
    const action = injectionAction(scan);
    if (action !== "none")
      events.push({
        userId,
        context: context.slice(0, 60),
        sourceTitle: s.title.slice(0, 120),
        hits: j(scan.hits),
        score: scan.score,
        action,
      });
    if (action === "dropped") {
      dropped.push({
        title: s.title,
        reason: `contained instruction-like text (${scan.hits.slice(0, 3).join(", ")})`,
      });
      continue;
    }
    const text = action === "neutralized" ? neutralizeRetrieved(s.text) : s.text;
    const n = kept.length + 1;
    kept.push({
      n,
      title: s.title,
      url: s.url ?? "",
      wrapped: wrapUntrusted(n, s.title, text),
      action,
      score: scan.score,
    });
    void i;
  }
  try {
    if (events.length) await prisma.a45AiTrustInjectionEvent.createMany({ data: events });
  } catch {
    /* recording must not stop the answer */
  }
  return {
    sources: kept,
    dropped,
    systemSuffix: kept.length ? INJECTION_GUARD_INSTRUCTION : "",
    prompt: kept.map((k) => k.wrapped).join("\n\n"),
  };
}
export async function recent(actor: Actor, limit = 50) {
  mustViewAi(actor);
  return prisma.a45AiTrustInjectionEvent.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 50, 1, 200),
  });
}
export async function summary(actor: Actor, days = 30, now = new Date()) {
  mustViewAi(actor);
  const rows = await prisma.a45AiTrustInjectionEvent.groupBy({
    by: ["context", "action"],
    where: { createdAt: { gte: new Date(now.getTime() - bounded(days, 30, 1, 366) * 86_400_000) } },
    _count: { _all: true },
    _max: { score: true },
  });
  return rows.map((r) => ({
    context: r.context,
    action: r.action,
    count: r._count._all,
    maxScore: r._max.score,
  }));
}
/** Lets staff paste a suspect passage and see how it would be treated; nothing is stored. */
export async function test(actor: Actor, text: string) {
  mustViewAi(actor);
  const scan = scanRetrieved(text.slice(0, 50_000));
  const action = injectionAction(scan);
  return {
    ...scan,
    action,
    cleaned: action === "neutralized" ? neutralizeRetrieved(text.slice(0, 50_000)) : null,
  };
}
