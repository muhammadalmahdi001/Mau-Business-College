// A65 — AI oversight (admin).
import PortalShell from "../../components/portal/PortalShell";
import { AiAdminDesk } from "../../components/portal/ai65/AiDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminAiOversightDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AiAdminDesk />
    </PortalShell>
  );
}
