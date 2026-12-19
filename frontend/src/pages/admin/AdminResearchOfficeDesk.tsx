// A65 — Research office (admin).
import PortalShell from "../../components/portal/PortalShell";
import { ResearchOfficeDesk } from "../../components/portal/rsh65/RshDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminResearchOfficeDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ResearchOfficeDesk />
    </PortalShell>
  );
}
