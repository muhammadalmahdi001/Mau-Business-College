// B3 — Threshold history (admin).
import PortalShell from "../../components/portal/PortalShell";
import ThresholdHistoryScreen from "../../components/portal/b3workflow/ThresholdHistoryScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3ThresholdHistoryPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ThresholdHistoryScreen />
    </PortalShell>
  );
}
