// B3 — Board library (admin).
import PortalShell from "../../components/portal/PortalShell";
import BoardLibraryScreen from "../../components/portal/b3governance/BoardLibraryScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3BoardLibraryPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <BoardLibraryScreen />
    </PortalShell>
  );
}
