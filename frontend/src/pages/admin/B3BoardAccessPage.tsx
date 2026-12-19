// B3 — Board access (admin).
import PortalShell from "../../components/portal/PortalShell";
import BoardAccessScreen from "../../components/portal/b3governance/BoardAccessScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3BoardAccessPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <BoardAccessScreen />
    </PortalShell>
  );
}
