// B9 — B9NeedsPage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b9/NeedsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B9NeedsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <Screen />
    </PortalShell>
  );
}
