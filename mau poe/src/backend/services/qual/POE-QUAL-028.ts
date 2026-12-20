import { defineService } from "../../core/service";
export default defineService<
  {
    assessments: Array<{
      evidenceId: string;
      valid?: boolean;
      sufficient?: boolean;
      current?: boolean;
      authentic?: boolean | null;
    }>;
  },
  {
    total: number;
    passedAll: number;
    failedBy: Record<"valid" | "sufficient" | "current" | "authentic", number>;
    authenticityUnchecked: number;
  }
>(
  {
    code: "POE-QUAL-028",
    name: "Produce evidence-quality summaries",
    roles: "any",
    covers: ["POE-QUAL-001", "POE-QUAL-004"],
  },
  ({ assessments }) => {
    const f = { valid: 0, sufficient: 0, current: 0, authentic: 0 };
    let ok = 0;
    let un = 0;
    for (const a of assessments) {
      let all = true;
      if (a.valid === false) {
        f.valid++;
        all = false;
      }
      if (a.sufficient === false) {
        f.sufficient++;
        all = false;
      }
      if (a.current === false) {
        f.current++;
        all = false;
      }
      if (a.authentic === false) {
        f.authentic++;
        all = false;
      }
      if (a.authentic == null) un++;
      if (all && a.authentic !== null) ok++;
    }
    return { total: assessments.length, passedAll: ok, failedBy: f, authenticityUnchecked: un };
  },
);
