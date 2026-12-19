// B9 — B9RequestsPage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b9/RequestsScreen";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function B9RequestsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <Screen role="student" />
    </PortalShell>
  );
}
