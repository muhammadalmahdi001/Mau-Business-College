// B2 — Correction requests (admin).
import PortalShell from "../../components/portal/PortalShell";
import AdmissionsCorrectionsScreen from "../../components/portal/b2applicant/AdmissionsCorrectionsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdmissionsCorrectionsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdmissionsCorrectionsScreen />
    </PortalShell>
  );
}
