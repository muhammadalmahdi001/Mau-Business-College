// B2 — Record retention (admin).
import PortalShell from "../../components/portal/PortalShell";
import AdmissionsRetentionScreen from "../../components/portal/b2applicant/AdmissionsRetentionScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdmissionsRetentionPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdmissionsRetentionScreen />
    </PortalShell>
  );
}
