// B3 — Board reports (admin).
import PortalShell from "../../components/portal/PortalShell";
import BoardReportsScreen from "../../components/portal/b3governance/BoardReportsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3BoardReportsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <BoardReportsScreen />
    </PortalShell>
  );
}
