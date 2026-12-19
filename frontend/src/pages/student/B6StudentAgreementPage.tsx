// B6 — Attachment agreement (student).
import PortalShell from "../../components/portal/PortalShell";
import AgreementSignScreen from "../../components/portal/b6att/AgreementSignScreen";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function B6StudentAgreementPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <AgreementSignScreen />
    </PortalShell>
  );
}
