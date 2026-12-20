import type { ReactNode } from "react";
import { EmptyState } from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import { PageSkeleton } from "../ui";
import type { NoPortfolio, PortfolioOverview } from "./models";

/** Learner screens all read the learner's portfolio. When none exists yet, say so plainly instead of a "not found" page. */
export function LearnerGate({ children }: { children: ReactNode }) {
  const t = useT();
  const r = useResource<PortfolioOverview | NoPortfolio>("/portfolio/overview");
  if (!r.data && !r.error) return <PageSkeleton />;
  if (r.data && r.data.portfolio === null)
    return (
      <EmptyState
        illustration="portfolio"
        title={t("pf.none.title")}
        description={t("pf.none.body")}
      />
    );
  return <>{children}</>;
}
export const GATE_EXEMPT = new Set(["/profile", "/notifications", "/portfolio", "/portfolio/:id"]);
