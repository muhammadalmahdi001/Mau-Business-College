// B2 — Intake capacity (admin).
import PortalShell from "../../components/portal/PortalShell";
import AdmissionsCapacityScreen from "../../components/portal/b2applicant/AdmissionsCapacityScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdmissionsCapacityPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdmissionsCapacityScreen />
    </PortalShell>
  );
}
