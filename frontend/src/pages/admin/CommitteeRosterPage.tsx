// B2 — Committees (admin).
import PortalShell from "../../components/portal/PortalShell";
import CommitteeRosterScreen from "../../components/portal/b2governance/CommitteeRosterScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function CommitteeRosterPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CommitteeRosterScreen />
    </PortalShell>
  );
}
