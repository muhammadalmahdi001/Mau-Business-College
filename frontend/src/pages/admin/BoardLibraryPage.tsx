// B2 — Board library (admin).
import PortalShell from "../../components/portal/PortalShell";
import BoardLibraryScreen from "../../components/portal/b2governance/BoardLibraryScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function BoardLibraryPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <BoardLibraryScreen />
    </PortalShell>
  );
}
