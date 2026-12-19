// B10 — B10RegistryControlPage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b10/RegistryControlScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B10RegistryControlPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <Screen />
    </PortalShell>
  );
}
