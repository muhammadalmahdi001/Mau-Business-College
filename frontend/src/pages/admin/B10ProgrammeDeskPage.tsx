// B10 — B10ProgrammeDeskPage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b10/ProgrammeDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B10ProgrammeDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <Screen />
    </PortalShell>
  );
}
