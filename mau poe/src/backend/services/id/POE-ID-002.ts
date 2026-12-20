import { defineService, ensure } from "../../core/service";
import { fold, jaccard, tokens } from "../../core/text";

export interface StudentRecord {
  studentId: string;
  registrationNo: string;
  surname: string;
  given: string[];
  dateOfBirth?: string;
  status: string;
}
export interface LinkInput {
  candidate: { registrationNo?: string; surname: string; given: string[]; dateOfBirth?: string };
  records: StudentRecord[];
}
export interface LinkMatch {
  studentId: string;
  score: number;
  basis: string[];
}
export interface LinkOutput {
  decision: "linked" | "needs_review" | "no_match";
  studentId: string | null;
  candidates: LinkMatch[];
  reason: string;
}

const normReg = (s?: string) => (s ?? "").toUpperCase().replace(/[\s]/g, "");

/** Matches a portfolio learner to the institutional student record; auto-links only on unambiguous evidence. */
export default defineService<LinkInput, LinkOutput>(
  {
    code: "POE-ID-002",
    name: "Link the learner to the institutional student record",
    roles: ["registrar", "programme_coordinator", "institution_admin"],
  },
  ({ candidate, records }) => {
    ensure(candidate.surname.trim().length > 0, "candidate surname is required");
    const cReg = normReg(candidate.registrationNo);
    const cTokens = tokens([candidate.surname, ...candidate.given].join(" "));
    const scored: LinkMatch[] = records
      .map((r) => {
        const basis: string[] = [];
        let score = 0;
        const nameScore = jaccard(cTokens, tokens([r.surname, ...r.given].join(" ")));
        if (cReg && normReg(r.registrationNo) === cReg) {
          score += 0.6;
          basis.push("registration number matches");
        }
        if (fold(r.surname) === fold(candidate.surname)) {
          score += 0.15;
          basis.push("surname matches");
        }
        score += nameScore * 0.15;
        if (nameScore >= 0.99) basis.push("all name parts match");
        if (candidate.dateOfBirth && r.dateOfBirth && candidate.dateOfBirth === r.dateOfBirth) {
          score += 0.1;
          basis.push("date of birth matches");
        }
        return { studentId: r.studentId, score: Math.round(score * 1000) / 1000, basis };
      })
      .filter((m) => m.score >= 0.25)
      .sort((a, b) => b.score - a.score || a.studentId.localeCompare(b.studentId));
    if (scored.length === 0)
      return {
        decision: "no_match",
        studentId: null,
        candidates: [],
        reason: "no record resembles the candidate",
      };
    const top = scored[0];
    const regHits = records.filter((r) => cReg && normReg(r.registrationNo) === cReg);
    if (regHits.length > 1)
      return {
        decision: "needs_review",
        studentId: null,
        candidates: scored.slice(0, 5),
        reason: "registration number appears on more than one record",
      };
    const inactive = records.find((r) => r.studentId === top.studentId)!.status !== "active";
    if (
      top.basis.includes("registration number matches") &&
      top.basis.includes("surname matches")
    ) {
      return inactive
        ? {
            decision: "needs_review",
            studentId: null,
            candidates: scored.slice(0, 5),
            reason: "matched record is not active",
          }
        : {
            decision: "linked",
            studentId: top.studentId,
            candidates: scored.slice(0, 5),
            reason: "registration number and surname agree",
          };
    }
    const second = scored[1];
    if (
      !cReg &&
      top.score >= 0.38 &&
      top.basis.includes("date of birth matches") &&
      top.basis.includes("all name parts match") &&
      (!second || top.score - second.score >= 0.1) &&
      !inactive
    ) {
      return {
        decision: "linked",
        studentId: top.studentId,
        candidates: scored.slice(0, 5),
        reason: "exact name and date of birth with no close alternative",
      };
    }
    return {
      decision: "needs_review",
      studentId: null,
      candidates: scored.slice(0, 5),
      reason: "evidence is not conclusive; a registrar must confirm",
    };
  },
);
