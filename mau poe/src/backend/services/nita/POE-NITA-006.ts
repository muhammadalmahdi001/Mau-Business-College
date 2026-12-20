import { defineService, ensure } from "../../core/service";
/** Assessment guidelines are CONFIGURATION entered from the official guideline document; none are assumed. This service checks a candidate's attempt against whatever the college configured. */
export interface Guidelines {
  source: string;
  passMarkPct: number;
  maxAttempts: number;
  retakeWaitDays: number;
  minPracticalHours?: number;
  practicalPassMarkPct?: number;
  requiresBothParts: boolean;
}
export default defineService<
  {
    guidelines: Guidelines;
    attempts: Array<{
      on: string;
      theoryPct?: number;
      practicalPct?: number;
      practicalHours?: number;
    }>;
    wantsToSitOn: string;
  },
  {
    mayAttempt: boolean;
    reasons: string[];
    attemptNo: number;
    passed: boolean;
    nextEligibleOn: string | null;
  }
>(
  {
    code: "POE-NITA-006",
    name: "Support configurable NITA assessment guidelines",
    roles: ["centre_manager", "registrar", "programme_coordinator"],
  },
  ({ guidelines: g, attempts, wantsToSitOn }) => {
    ensure(!!g.source?.trim(), "record which official document these guidelines come from");
    ensure(
      g.passMarkPct > 0 && g.passMarkPct <= 100 && g.maxAttempts >= 1,
      "invalid guideline values",
    );
    const sorted = [...attempts].sort((a, b) => a.on.localeCompare(b.on));
    const reasons: string[] = [];
    const passedAttempt = sorted.find(
      (a) =>
        (a.theoryPct === undefined || a.theoryPct >= g.passMarkPct) &&
        (g.practicalPassMarkPct === undefined ||
          (a.practicalPct ?? -1) >= g.practicalPassMarkPct) &&
        (!g.requiresBothParts || (a.theoryPct !== undefined && a.practicalPct !== undefined)) &&
        (g.minPracticalHours === undefined || (a.practicalHours ?? 0) >= g.minPracticalHours),
    );
    if (passedAttempt)
      return {
        mayAttempt: false,
        reasons: [`already passed on ${passedAttempt.on}`],
        attemptNo: sorted.length,
        passed: true,
        nextEligibleOn: null,
      };
    if (sorted.length >= g.maxAttempts) reasons.push(`maximum of ${g.maxAttempts} attempts used`);
    const last = sorted[sorted.length - 1];
    let next: string | null = null;
    if (last) {
      next = new Date(Date.parse(last.on) + g.retakeWaitDays * 86400000).toISOString().slice(0, 10);
      if (wantsToSitOn < next)
        reasons.push(`retake not allowed before ${next} (${g.retakeWaitDays}-day wait)`);
    }
    return {
      mayAttempt: !reasons.length,
      reasons,
      attemptNo: sorted.length + 1,
      passed: false,
      nextEligibleOn: reasons.length && sorted.length >= g.maxAttempts ? null : next,
    };
  },
);
