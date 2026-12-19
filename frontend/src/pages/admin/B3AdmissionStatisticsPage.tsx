// B3 — Admission statistics (admin).
import PortalShell from "../../components/portal/PortalShell";
import AdmissionStatisticsScreen from "../../components/portal/b3applicant/AdmissionStatisticsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3AdmissionStatisticsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdmissionStatisticsScreen />
    </PortalShell>
  );
}
