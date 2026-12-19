// B9 — B9RequestsPage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b9/RequestsScreen";
import { useCurrentUserName } from "../../lib/api";
import { alumniLinks as links } from "./alumniLinks";

export default function B9RequestsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Alumni portal" links={links} userName={userName}>
      <Screen role="alumni" />
    </PortalShell>
  );
}
