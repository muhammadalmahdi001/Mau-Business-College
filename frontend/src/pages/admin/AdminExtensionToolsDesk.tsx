// A65 — Extension tools (admin).
import PortalShell from "../../components/portal/PortalShell";
import { ExtensionToolsDesk } from "../../components/portal/ext65/ExtDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminExtensionToolsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExtensionToolsDesk />
    </PortalShell>
  );
}
