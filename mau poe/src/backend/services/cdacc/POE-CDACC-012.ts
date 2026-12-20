import { defineService, ensure } from "../../core/service";
export interface Vocabulary {
  source: string;
  terms: Array<{ key: string; label: string; competent: boolean; final: boolean }>;
}
/** The outcome vocabulary (e.g. "Competent / Not Yet Competent") is configuration from the college's CDACC documents. This validates a vocabulary and translates/validates outcomes against it, so no hard-coded wording leaks into decisions. */
export default defineService<
  {
    vocabulary: Vocabulary;
    check?: { key: string }[];
    relabel?: { from: Vocabulary; key: string };
  },
  {
    valid: boolean;
    problems: string[];
    invalidKeys: string[];
    label?: string;
    competentKeys: string[];
  }
>(
  {
    code: "POE-CDACC-012",
    name: "Support the configured competency outcome vocabulary",
    roles: ["programme_coordinator", "qa_officer", "institution_admin", "internal_assessor"],
  },
  ({ vocabulary: v, check, relabel }) => {
    ensure(!!v.source?.trim(), "record which CDACC document the vocabulary comes from");
    const problems: string[] = [];
    const keys = new Set<string>();
    for (const t of v.terms) {
      if (!/^[a-z][a-z0-9_]*$/.test(t.key))
        problems.push(`key '${t.key}' must be lowercase letters, digits, underscore`);
      if (keys.has(t.key)) problems.push(`duplicate key '${t.key}'`);
      keys.add(t.key);
      if (!t.label.trim()) problems.push(`'${t.key}' has no label`);
    }
    if (!v.terms.some((t) => t.competent)) problems.push("no term means competent");
    if (!v.terms.some((t) => !t.competent)) problems.push("no term means not yet competent");
    if (new Set(v.terms.map((t) => t.label.toLowerCase())).size !== v.terms.length)
      problems.push("two terms share the same label");
    const invalid = (check ?? []).filter((c) => !keys.has(c.key)).map((c) => c.key);
    let label: string | undefined;
    if (relabel) {
      const old = relabel.from.terms.find((t) => t.key === relabel.key);
      const mapped =
        old && v.terms.find((t) => t.competent === old.competent && t.final === old.final);
      label = mapped?.label;
      if (!mapped) problems.push(`'${relabel.key}' has no equivalent in the new vocabulary`);
    }
    return {
      valid: !problems.length,
      problems,
      invalidKeys: invalid,
      label,
      competentKeys: v.terms.filter((t) => t.competent).map((t) => t.key),
    };
  },
);
