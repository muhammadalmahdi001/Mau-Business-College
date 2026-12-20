import { conflict, ensure, forbidden, needRt, notFound } from "../../core/service";
import type { Ctx } from "../../core/types";
import { C, C2 } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
export type AnnotationAuthor = "learner" | "assessor" | "verifier";
export interface Annotation {
  id: string;
  portfolioId: string;
  evidenceId: string | null;
  author: AnnotationAuthor;
  authorId: string;
  text: string;
  criterionId?: string;
  createdAt: string;
  editedAt?: string;
  history: Array<{ at: string; text: string }>;
  addendum?: boolean;
  visibleToLearner: boolean;
  resolved?: boolean;
  resolvedAt?: string;
  submittedLocked?: boolean;
}
export type AnnotationIn =
  | {
      op: "add";
      portfolioId: string;
      evidenceId?: string;
      text: string;
      criterionId?: string;
      visibleToLearner?: boolean;
    }
  | { op: "edit"; id: string; text: string }
  | { op: "resolve"; id: string }
  | { op: "list"; portfolioId: string; evidenceId?: string };
const strip = (s: string) =>
  s
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim();
/** Shared engine for learner (FOL-011), assessor (FOL-012) and verifier (FOL-013) annotations. The author kind decides who may write, who may read and when editing stops. */
export function annotate(kind: AnnotationAuthor, i: AnnotationIn, ctx: Ctx): any {
  const rt = needRt(ctx);
  const now = ctx.now().toISOString();
  const roleOk = (r: string) => ctx.actor.roles.includes(r as never);
  const canView = (a: Annotation, p: PortfolioDoc): boolean =>
    a.author === "learner"
      ? p.learnerId === ctx.actor.id || ctx.actor.roles.some((r) => r !== "student")
      : a.author === "assessor"
        ? p.learnerId === ctx.actor.id
          ? a.visibleToLearner
          : ctx.actor.roles.some((r) => r !== "student")
        : ctx.actor.roles.some((r) =>
            [
              "internal_verifier",
              "external_verifier",
              "qa_officer",
              "system_admin",
              "institution_admin",
              "programme_coordinator",
            ].includes(r),
          );
  const load = (pid: string) =>
    rt.store.list<Annotation>(C2.annotations, (a) => a.portfolioId === pid).map((x) => x.doc);
  if (i.op === "list") {
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    if (p.learnerId !== ctx.actor.id && ctx.actor.roles.every((r) => r === "student"))
      throw forbidden("not your portfolio");
    return {
      annotations: load(p.id)
        .filter((a) => canView(a, p) && (!i.evidenceId || a.evidenceId === i.evidenceId))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    };
  }
  if (i.op === "add") {
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    const text = strip(i.text);
    ensure(text.length >= 3 && text.length <= 4000, "a note must be 3-4000 characters");
    if (i.evidenceId) {
      const e = rt.store.get<EvidenceDoc>(C.evidence, i.evidenceId);
      ensure(!!e && e.portfolioId === p.id, "that evidence is not in this portfolio");
    }
    let addendum = false;
    if (kind === "learner") {
      if (p.learnerId !== ctx.actor.id) throw forbidden("only the learner writes learner notes");
      if (!["draft", "active", "returned"].includes(p.state)) {
        if (!["submitted", "under_review"].includes(p.state))
          throw conflict(`portfolio is ${p.state}`);
        addendum = true;
      }
    }
    if (kind === "assessor") {
      if (!roleOk("internal_assessor") && !roleOk("rpl_assessor") && !roleOk("external_assessor"))
        throw forbidden("assessors only");
      if (p.assessorId !== ctx.actor.id) throw forbidden("only the assigned assessor annotates");
      if (p.learnerId === ctx.actor.id) throw forbidden("no self-assessment");
      if (!["under_review", "returned"].includes(p.state))
        throw conflict("assessor notes are added while the portfolio is under review");
    }
    if (kind === "verifier") {
      if (!roleOk("internal_verifier") && !roleOk("external_verifier"))
        throw forbidden("verifiers only");
      const sampled = rt.store
        .list<{
          decisionId: string;
          verifierId: string | null;
        }>("poe.sample", (s) => s.verifierId === ctx.actor.id)
        .some(
          (s) =>
            rt.store.get<{ portfolioId: string }>(C.decision, s.doc.decisionId)?.portfolioId ===
            p.id,
        );
      const granted =
        rt.store.list<{
          actorId: string;
          portfolioIds: string[];
          revoked?: boolean;
          expiresAt: string;
        }>(
          "access.grants",
          (g) =>
            g.actorId === ctx.actor.id &&
            !g.revoked &&
            g.expiresAt > now &&
            g.portfolioIds.includes(p.id),
        ).length > 0;
      if (!sampled && !granted)
        throw forbidden("this portfolio is not in your verification sample");
    }
    const id = `AN-${String(rt.store.nextSeq("annotation.seq")).padStart(7, "0")}`;
    const a: Annotation = {
      id,
      portfolioId: p.id,
      evidenceId: i.evidenceId ?? null,
      author: kind,
      authorId: ctx.actor.id,
      text,
      criterionId: i.criterionId,
      createdAt: now,
      history: [],
      addendum,
      visibleToLearner:
        kind === "learner" ? true : kind === "assessor" ? i.visibleToLearner !== false : false,
    };
    rt.store.put(C2.annotations, id, a);
    if (kind === "learner") rt.store.put(C.portfolio, p.id, { ...p, lastActivityAt: now });
    return { annotation: a };
  }
  const a = rt.store.get<Annotation>(C2.annotations, i.id);
  if (!a) throw notFound("annotation not found");
  if (a.author !== kind) throw forbidden(`this is a ${a.author} note`);
  if (a.authorId !== ctx.actor.id && i.op === "edit")
    throw forbidden("you can only edit your own notes");
  const p = rt.store.get<PortfolioDoc>(C.portfolio, a.portfolioId)!;
  if (i.op === "resolve") {
    ensure(kind !== "learner" || p.learnerId === ctx.actor.id, "not yours");
    rt.store.put(C2.annotations, a.id, { ...a, resolved: true, resolvedAt: now });
    return { resolved: true };
  }
  if (a.addendum || (kind === "learner" && !["draft", "active", "returned"].includes(p.state)))
    throw conflict(
      "this note is part of a submitted portfolio and can no longer be edited; add an addendum",
    );
  const text = strip(i.text);
  ensure(text.length >= 3 && text.length <= 4000, "a note must be 3-4000 characters");
  rt.store.put(C2.annotations, a.id, {
    ...a,
    text,
    editedAt: now,
    history: [...a.history, { at: a.editedAt ?? a.createdAt, text: a.text }],
  });
  return { annotation: rt.store.get(C2.annotations, a.id) };
}
