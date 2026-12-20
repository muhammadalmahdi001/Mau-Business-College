import { defineService, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { EvidenceDoc } from "../../runtime/domain";
import type { Reflection } from "./reflection-core";
const PHRASES = [
  /\bin conclusion\b/i,
  /\bit is (important|worth) (to note|noting)\b/i,
  /\bdelve(d)? into\b/i,
  /\bas an ai\b/i,
  /\bin today'?s (fast-paced|rapidly)\b/i,
  /\boverall,? this (experience|task|project)\b/i,
  /\bplays a (crucial|vital|pivotal) role\b/i,
  /\bseamless(ly)?\b/i,
  /\bleverag(e|ed|ing)\b/i,
  /\bfoster(ed|ing)? a (sense|culture)\b/i,
  /\bunderscor(e|ed|es)\b/i,
];
type In =
  | { op: "classify"; text: string }
  | { op: "gate"; portfolioId: string; criterionId: string };
/**
 * Keeps reflection text — and any text declared as AI-assisted — from being counted as proof of PRACTICAL performance.
 * `gate` takes a criterion and returns which of the portfolio's evidence may support a performance judgement for it: reflections never can (they are self-report), declared AI-assisted written
 * items can only support knowledge criteria, and anything flagged simulated needs the criterion to allow simulation. `classify` is an ADVISORY text check (boilerplate phrases, uniform sentence length, no concrete detail):
 * it never accuses; it only suggests an assessor ask the learner to explain in person.
 */
export default defineService<In, any>(
  {
    code: "POE-REF-014",
    name: "Prevent AI-generated reflection text from being represented as verified practical performance",
    roles: [
      "internal_assessor",
      "rpl_assessor",
      "internal_verifier",
      "external_verifier",
      "qa_officer",
      "trainer",
      "student",
    ],
  },
  (i, ctx) => {
    if (i.op === "classify") {
      const t = i.text;
      const words = t.trim().split(/\s+/).filter(Boolean);
      const hits = PHRASES.filter((p) => p.test(t)).length;
      const sentences = t.split(/(?<=[.!?])\s+/).filter((s) => s.trim());
      const lens = sentences.map((s) => s.split(/\s+/).length);
      const mean = lens.reduce((a, b) => a + b, 0) / Math.max(1, lens.length);
      const sd = Math.sqrt(
        lens.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, lens.length),
      );
      const concrete = (
        t.match(
          /\b\d+([.,]\d+)?\s?(mm|cm|m|kg|g|l|ml|v|a|hrs?|hours|minutes|min|%|kes|ksh)\b|\b[A-Z][a-z]+ (Road|Street|Ltd|Limited|Hospital|School|Farm|Garage)\b|\b\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?\b/g,
        ) ?? []
      ).length;
      const signals: string[] = [];
      if (hits >= 2) signals.push(`${hits} stock phrases common in generated text`);
      if (sentences.length >= 6 && mean > 12 && sd < 3)
        signals.push("sentence lengths are unusually uniform");
      if (words.length >= 80 && concrete === 0)
        signals.push("no concrete detail (measurements, names, places, dates)");
      const first = (t.match(/\b(I|my|me)\b/g) ?? []).length;
      if (words.length >= 80 && first / words.length < 0.01)
        signals.push("almost no first-person description of own actions");
      return {
        advisory: true,
        signals,
        suggestion:
          signals.length >= 2
            ? "Ask the learner to talk through this work in person or demonstrate it; this check is a prompt for a conversation, not evidence of misconduct."
            : null,
        words: words.length,
      };
    }
    const rt = needRt(ctx);
    const p = rt.store.get<{ id: string; learnerId: string; unitIds: string[] }>(
      C.portfolio,
      i.portfolioId,
    );
    if (!p) throw notFound("portfolio not found");
    const crit = rt.store.get<{
      id: string;
      knowledge?: boolean;
      practical?: boolean;
      allowSimulated?: boolean;
    }>(C2.criteria, i.criterionId);
    const practical = !!crit && (crit.practical === true || crit.knowledge === false);
    const ai = new Set(
      rt.store
        .list<Reflection>(
          C2.reflections,
          (r) => r.portfolioId === p.id && r.aiAssistance?.used === true,
        )
        .map((x) => x.doc.evidenceId)
        .filter(Boolean) as string[],
    );
    const ev = rt.store
      .list<
        EvidenceDoc & { aiAssisted?: boolean }
      >(C.evidence, (e) => e.portfolioId === p.id && e.criterionIds.includes(i.criterionId) && !["rejected", "superseded", "disposed"].includes(e.status as string))
      .map((x) => x.doc);
    const out = ev.map((e) => {
      const why =
        e.kind === "reflection"
          ? "a reflection is the learner's own account, not observed performance"
          : practical && (ai.has(e.id) || e.aiAssisted)
            ? "declared as AI-assisted; cannot support a practical performance judgement"
            : e.simulated && !crit?.allowSimulated
              ? "simulated evidence is not allowed for this criterion"
              : null;
      return { evidenceId: e.id, mayEvidencePerformance: !why, reason: why };
    });
    return {
      criterionId: i.criterionId,
      practical,
      items: out,
      performanceEvidenceCount: out.filter((x) => x.mayEvidencePerformance).length,
      onlyReflectiveEvidence: out.length > 0 && out.every((x) => !x.mayEvidencePerformance),
    };
  },
);
