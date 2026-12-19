// B3 — HR data minimisation (admin).
import PortalShell from "../../components/portal/PortalShell";
import MinimisationScreen from "../../components/portal/b3hr/MinimisationScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3MinimisationPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <MinimisationScreen />
    </PortalShell>
  );
}
