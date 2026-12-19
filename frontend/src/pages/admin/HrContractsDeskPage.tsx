// B2 — Contracts and renewals (admin).
import PortalShell from "../../components/portal/PortalShell";
import HrContractsDeskScreen from "../../components/portal/b2hr/HrContractsDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function HrContractsDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <HrContractsDeskScreen />
    </PortalShell>
  );
}
