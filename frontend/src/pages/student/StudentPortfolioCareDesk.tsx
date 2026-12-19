// A65 — Portfolio access and archive (student).
import PortalShell from "../../components/portal/PortalShell";
import { PortfolioCareLearnerDesk } from "../../components/portal/port65/PortDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentPortfolioCareDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PortfolioCareLearnerDesk />
    </PortalShell>
  );
}
