// B2 — Admissions overview (admin).
import PortalShell from "../../components/portal/PortalShell";
import AdmissionsOverviewScreen from "../../components/portal/b2applicant/AdmissionsOverviewScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdmissionsOverviewPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdmissionsOverviewScreen />
    </PortalShell>
  );
}
