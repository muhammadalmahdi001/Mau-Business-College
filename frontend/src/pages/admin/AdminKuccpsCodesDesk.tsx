// A65 — KUCCPS codes (admin).
import PortalShell from "../../components/portal/PortalShell";
import { KuccpsCodesDesk } from "../../components/portal/mfk65/MfkDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminKuccpsCodesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <KuccpsCodesDesk />
    </PortalShell>
  );
}
