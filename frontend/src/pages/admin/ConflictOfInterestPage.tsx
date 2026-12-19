// B2 — Conflicts of interest (admin).
import PortalShell from "../../components/portal/PortalShell";
import ConflictOfInterestScreen from "../../components/portal/b2governance/ConflictOfInterestScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function ConflictOfInterestPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ConflictOfInterestScreen />
    </PortalShell>
  );
}
