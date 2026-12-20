import { defineService, ensure } from "../../core/service";
import type { PortfolioState } from "../../core/types";
export interface In {
  action: "close" | "reopen";
  state: PortfolioState;
  reason: string;
  openReviews?: number;
  unresolvedRemediation?: number;
  reopenCount?: number;
  maxReopens?: number;
}
export default defineService<In, { to: PortfolioState; reopenCount: number }>(
  {
    code: "POE-CORE-018",
    name: "Support portfolio closure and controlled reopening",
    roles: ["programme_coordinator", "registrar", "institution_admin"],
  },
  (i) => {
    ensure(i.reason?.trim().length >= 10, "reason of at least 10 characters required");
    if (i.action === "close") {
      ensure(i.state === "verified", "only verified portfolios can be closed (archived)");
      ensure(
        (i.openReviews ?? 0) === 0 && (i.unresolvedRemediation ?? 0) === 0,
        "open reviews or remediation block closure",
      );
      return { to: "archived", reopenCount: i.reopenCount ?? 0 };
    }
    ensure(i.state === "archived", "only archived portfolios can be reopened");
    const n = (i.reopenCount ?? 0) + 1;
    ensure(
      n <= (i.maxReopens ?? 2),
      "reopen limit reached; escalate to institutional administrator",
    );
    return { to: "active", reopenCount: n };
  },
);
