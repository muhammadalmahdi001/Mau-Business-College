// B3 — Approval chain integrity (admin).
import PortalShell from "../../components/portal/PortalShell";
import ChainIntegrityScreen from "../../components/portal/b3workflow/ChainIntegrityScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3ChainIntegrityPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ChainIntegrityScreen />
    </PortalShell>
  );
}
