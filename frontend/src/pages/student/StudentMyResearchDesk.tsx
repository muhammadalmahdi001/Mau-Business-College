// A65 — My research (student).
import PortalShell from "../../components/portal/PortalShell";
import { ResearcherDesk } from "../../components/portal/rsh65/RshDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyResearchDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <ResearcherDesk />
    </PortalShell>
  );
}
