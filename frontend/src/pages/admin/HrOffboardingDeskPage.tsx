// B2 — Offboarding (admin).
import PortalShell from "../../components/portal/PortalShell";
import HrOffboardingDeskScreen from "../../components/portal/b2hr/HrOffboardingDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function HrOffboardingDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <HrOffboardingDeskScreen />
    </PortalShell>
  );
}
