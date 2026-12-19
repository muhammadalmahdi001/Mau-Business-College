// B3 — Regulatory deadlines (admin).
import PortalShell from "../../components/portal/PortalShell";
import RegulatoryDeadlinesScreen from "../../components/portal/b3governance/RegulatoryDeadlinesScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3RegulatoryDeadlinesPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <RegulatoryDeadlinesScreen />
    </PortalShell>
  );
}
