// B3 — Record corrections (admin).
import PortalShell from "../../components/portal/PortalShell";
import CorrectionQueueScreen from "../../components/portal/b3hr/CorrectionQueueScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3CorrectionQueuePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CorrectionQueueScreen />
    </PortalShell>
  );
}
