// A41 SRCH024 — source attribution for AI search answers. Given an answer and the references behind it, resolves each reference to a real, visible item (title, course, link), drops references the person may not open, and marks answer sentences that no source supports so the screen can flag them. The tutor reply uses `attributeRefs` for its source references.
import { prisma } from "./prisma.js";
import { groundSentences, indexText, normalize } from "./a41-srch-rules.js";
import { scopeOf, type Actor } from "./a41-kit.js";
import { scopeWhere, urlFor } from "./search-engine-kit.js";
export type Ref = { kind?: string; refId?: string; title?: string };
export async function resolve(actor: Actor, refs: Ref[]) {
  const scope = await scopeOf(actor),
    out: {
      kind: string;
      refId: string;
      title: string;
      courseId: string | null;
      url: string;
      text: string;
    }[] = [],
    dropped: Ref[] = [];
  for (const r of refs.slice(0, 12)) {
    const row =
      r.refId && r.kind
        ? await prisma.searchIndexEntry.findFirst({
            where: { kind: r.kind, refId: r.refId, AND: [scopeWhere(scope)] },
          })
        : r.title
          ? await prisma.searchIndexEntry.findFirst({
              where: { title: { equals: r.title, mode: "insensitive" }, AND: [scopeWhere(scope)] },
            })
          : null;
    if (row)
      out.push({
        kind: row.kind,
        refId: row.refId,
        title: row.title,
        courseId: row.courseId,
        url: urlFor(row.kind, row.refId, row.courseId, actor.role),
        text: row.body,
      });
    else dropped.push(r);
  }
  return { sources: out, dropped };
}
export async function attribute(actor: Actor, answer: string, refs: Ref[]) {
  const { sources, dropped } = await resolve(actor, refs),
    grounded = groundSentences(
      indexText(answer, 4000),
      sources.map((s) => ({ title: s.title, text: s.text })),
    );
  return {
    citations: sources.map((s, i) => ({ n: i + 1, kind: s.kind, title: s.title, url: s.url })),
    sentences: grounded.map((g) => ({
      text: g.sentence,
      citedBy: g.sources.map((i) => i + 1),
      supported: g.supported,
    })),
    unsupportedCount: grounded.filter((g) => !g.supported).length,
    droppedReferences: dropped.length,
    note: dropped.length
      ? "Some references are not available to you and were left out."
      : undefined,
  };
}
/** Tutor replies carry free-text source names; turn them into links where the name matches an item the person can open. */
export async function attributeRefs(actor: Actor, names: string[]) {
  const { sources } = await resolve(
    actor,
    names.map((title) => ({ title: normalize(title) ? title.split(":")[0].trim() : title })),
  );
  return sources.map((s, i) => ({ n: i + 1, title: s.title, kind: s.kind, url: s.url }));
}
