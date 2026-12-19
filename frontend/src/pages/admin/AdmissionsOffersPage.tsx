// B2 — Offers of admission (admin).
import PortalShell from "../../components/portal/PortalShell";
import AdmissionsOffersScreen from "../../components/portal/b2applicant/AdmissionsOffersScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdmissionsOffersPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <AdmissionsOffersScreen />
    </PortalShell>
  );
}
