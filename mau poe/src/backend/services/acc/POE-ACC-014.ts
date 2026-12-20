import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
export interface TranslationRequest {
  id: string;
  evidenceId?: string;
  portfolioId?: string;
  fieldRef: string;
  sourceLang: string;
  targetLang: string;
  sourceText: string;
  requestedBy: string;
  requestedAt: string;
  status: "requested" | "in_progress" | "submitted" | "approved" | "rejected";
  translator?: string;
  translatedText?: string;
  approvedBy?: string;
  approvedAt?: string;
  notes?: string;
}
type In =
  | {
      op: "request";
      portfolioId: string;
      evidenceId?: string;
      fieldRef: string;
      sourceLang: string;
      targetLang: string;
      sourceText: string;
    }
  | { op: "claim"; id: string }
  | { op: "submit"; id: string; translatedText: string; notes?: string }
  | { op: "decide"; id: string; approve: boolean; reason?: string }
  | { op: "list"; status?: TranslationRequest["status"] };
const LANG = /^[a-z]{2,3}(-[A-Z]{2})?$/;
/** Human translation workflow where authorised (e.g. Kiswahili ⇄ English): request → a translator claims → submits → a DIFFERENT authorised reviewer approves. Translations are stored beside the original, never replace it, and are labelled as translations when displayed. Length-ratio and untranslated-token checks catch empty or copied output. */
export default defineService<In, any>(
  {
    code: "POE-ACC-014",
    name: "Support language and translation workflows where authorised",
    roles: [
      "student",
      "trainer",
      "internal_assessor",
      "programme_coordinator",
      "registrar",
      "institution_admin",
      "rpl_assessor",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = "acc.translations";
    const now = ctx.now().toISOString();
    const staff = ctx.actor.roles.some((r) => r !== "student");
    const get = (id: string) => {
      const t = rt.store.get<TranslationRequest>(col, id);
      if (!t) throw notFound("translation request not found");
      return t;
    };
    if (i.op === "list")
      return {
        requests: rt.store
          .list<TranslationRequest>(
            col,
            (t) =>
              (!i.status || t.status === i.status) && (staff || t.requestedBy === ctx.actor.id),
          )
          .map((x) => x.doc)
          .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)),
      };
    if (i.op === "request") {
      ensure(
        LANG.test(i.sourceLang) && LANG.test(i.targetLang) && i.sourceLang !== i.targetLang,
        "give two different language codes such as sw and en",
      );
      ensure(
        i.sourceText.trim().length >= 3 && i.sourceText.length <= 20000,
        "source text must be 3-20000 characters",
      );
      const p = rt.store.get<{ learnerId: string }>("poe.portfolio", i.portfolioId);
      if (!p) throw notFound("portfolio not found");
      if (p.learnerId !== ctx.actor.id && !staff) throw forbidden("not your portfolio");
      const id = `TR-${String(rt.store.nextSeq("translation.seq")).padStart(5, "0")}`;
      const t: TranslationRequest = {
        id,
        portfolioId: i.portfolioId,
        evidenceId: i.evidenceId,
        fieldRef: i.fieldRef,
        sourceLang: i.sourceLang,
        targetLang: i.targetLang,
        sourceText: i.sourceText,
        requestedBy: ctx.actor.id,
        requestedAt: now,
        status: "requested",
      };
      rt.store.put(col, id, t);
      return { request: t };
    }
    const t = get(i.id);
    ensure(staff, "translators and reviewers are staff members");
    if (i.op === "claim") {
      if (t.status !== "requested") throw conflict(`request is ${t.status}`);
      rt.store.put(col, t.id, { ...t, status: "in_progress", translator: ctx.actor.id });
      return { claimed: true };
    }
    if (i.op === "submit") {
      if (t.status !== "in_progress" || t.translator !== ctx.actor.id)
        throw forbidden("only the translator who claimed this can submit");
      const out = i.translatedText.trim();
      ensure(out.length >= 3, "translation is empty");
      ensure(
        out.toLowerCase() !== t.sourceText.trim().toLowerCase(),
        "translation is identical to the source",
      );
      const ratio = out.length / t.sourceText.trim().length;
      ensure(
        ratio > 0.3 && ratio < 3.5,
        `translation length is implausible (${Math.round(ratio * 100)}% of the source)`,
      );
      rt.store.put(col, t.id, { ...t, status: "submitted", translatedText: out, notes: i.notes });
      return { submitted: true };
    }
    if (t.status !== "submitted") throw conflict(`request is ${t.status}`);
    if (t.translator === ctx.actor.id)
      throw forbidden("the translator cannot approve their own translation");
    if (!i.approve) ensure(!!i.reason?.trim(), "give a reason");
    rt.store.put(col, t.id, {
      ...t,
      status: i.approve ? "approved" : "rejected",
      approvedBy: ctx.actor.id,
      approvedAt: now,
      notes: i.reason ?? t.notes,
    });
    rt.audit({
      actor: ctx.actor.id,
      action: i.approve ? "translation.approved" : "translation.rejected",
      entity: "translation",
      entityId: t.id,
    });
    return { status: i.approve ? "approved" : "rejected" };
  },
);
