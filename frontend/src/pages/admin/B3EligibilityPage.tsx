// B3 — Eligibility check (admin).
import PortalShell from "../../components/portal/PortalShell";
import EligibilityScreen from "../../components/portal/b3applicant/EligibilityScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3EligibilityPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <EligibilityScreen />
    </PortalShell>
  );
}
