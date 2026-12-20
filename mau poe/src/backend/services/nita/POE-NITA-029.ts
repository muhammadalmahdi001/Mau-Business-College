import { defineService } from "../../core/service";
export default defineService<
  {
    internal: Array<{ candidateRef: string; trade: string; outcome: string }>;
    external: Array<{ candidateRef: string; trade: string; outcome: string }>;
  },
  {
    matched: number;
    mismatched: Array<{ candidateRef: string; internal: string; external: string }>;
    missingExternal: string[];
    unexpectedExternal: string[];
  }
>(
  {
    code: "POE-NITA-029",
    name: "Support authorised result reconciliation",
    roles: ["registrar", "qa_officer", "centre_manager"],
    covers: ["POE-NITA-028", "POE-INT-024"],
  },
  ({ internal, external }) => {
    const ex = new Map(external.map((e) => [`${e.candidateRef}|${e.trade}`, e]));
    const mismatched: Array<{ candidateRef: string; internal: string; external: string }> = [];
    const missing: string[] = [];
    let m = 0;
    for (const i of internal) {
      const e = ex.get(`${i.candidateRef}|${i.trade}`);
      if (!e) missing.push(i.candidateRef);
      else if (e.outcome !== i.outcome)
        mismatched.push({ candidateRef: i.candidateRef, internal: i.outcome, external: e.outcome });
      else m++;
    }
    const ik = new Set(internal.map((i) => `${i.candidateRef}|${i.trade}`));
    return {
      matched: m,
      mismatched,
      missingExternal: missing,
      unexpectedExternal: external
        .filter((e) => !ik.has(`${e.candidateRef}|${e.trade}`))
        .map((e) => e.candidateRef),
    };
  },
);
