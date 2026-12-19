// B4 — Processor contract checks (admin).
import PortalShell from "../../components/portal/PortalShell";
import ContractChecksScreen from "../../components/portal/b4dpr/ContractChecksScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B4ContractChecksPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ContractChecksScreen />
    </PortalShell>
  );
}
