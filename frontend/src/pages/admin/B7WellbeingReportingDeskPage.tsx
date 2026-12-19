// B7 — Wellbeing reporting (admin).
import PortalShell from "../../components/portal/PortalShell";
import WellbeingReportingDeskScreen from "../../components/portal/b7cnl/WellbeingReportingDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B7WellbeingReportingDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <WellbeingReportingDeskScreen />
    </PortalShell>
  );
}
