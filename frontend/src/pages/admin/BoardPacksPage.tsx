// B2 — Board packs (admin).
import PortalShell from "../../components/portal/PortalShell";
import BoardPacksScreen from "../../components/portal/b2governance/BoardPacksScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function BoardPacksPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <BoardPacksScreen />
    </PortalShell>
  );
}
