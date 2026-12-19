// B10 — B10RegistrationSlipPage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b10/RegistrationSlipScreen";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function B10RegistrationSlipPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <Screen />
    </PortalShell>
  );
}
