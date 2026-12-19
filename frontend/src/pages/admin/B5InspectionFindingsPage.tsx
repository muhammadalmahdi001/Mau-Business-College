// B5 — Inspection findings (admin).
import PortalShell from "../../components/portal/PortalShell";
import InspectionFindingsScreen from "../../components/portal/b5rin/InspectionFindingsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B5InspectionFindingsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <InspectionFindingsScreen />
    </PortalShell>
  );
}
