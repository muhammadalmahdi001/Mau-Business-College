import { useEffect } from "react";
import type { Route } from "../router";
import { useNavigate } from "../router";
import { useT } from "../i18n/i18n";
import { PageSkeleton } from "../ui";
import { SubmitPage } from "../pages/submit";
import { PortfolioHubPage } from "./PortfolioHub";
import { CoveragePage, VerifierReportPage } from "./OversightPages";

/** Old and generated links use /portfolio/<evidence id>. They open that piece of evidence instead of a dead page. */
function PortfolioItemRedirect({ id }: { id: string }) {
  const go = useNavigate();
  const t = useT();
  useEffect(() => {
    go(`/evidence/${encodeURIComponent(id)}`, { replace: true });
  }, [id, go]);
  return (
    <div role="status" aria-live="polite">
      <PageSkeleton />
      <span className="poe-sr-only">{t("pf.redirect.opening")}</span>
    </div>
  );
}

export const ROUTES: Record<string, Route[]> = {
  verifier: [{ pattern: "/report", render: () => <VerifierReportPage /> }],
  admin: [{ pattern: "/coverage", render: () => <CoveragePage /> }],
  learner: [
    { pattern: "/portfolio", render: () => <PortfolioHubPage /> },
    { pattern: "/portfolio/submit", render: () => <SubmitPage /> },
    { pattern: "/portfolio/:id", render: (p) => <PortfolioItemRedirect id={p.id} /> },
  ],
};
export const TITLES: Record<string, string> = {};
