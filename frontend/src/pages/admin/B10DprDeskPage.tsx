// B10 — B10DprDeskPage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b10/DprDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B10DprDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <Screen />
    </PortalShell>
  );
}
