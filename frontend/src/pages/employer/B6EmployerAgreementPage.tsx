// B6 — Attachment agreements (employer).
import PortalShell from "../../components/portal/PortalShell";
import AgreementSignScreen from "../../components/portal/b6att/AgreementSignScreen";
import { useCurrentUserName } from "../../lib/api";
import { employerLinks as links } from "./employerLinks";

export default function B6EmployerAgreementPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Employer portal" links={links} userName={userName}>
      <AgreementSignScreen />
    </PortalShell>
  );
}
