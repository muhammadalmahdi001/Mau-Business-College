// B7 — Fee-based access policy (admin).
import PortalShell from "../../components/portal/PortalShell";
import FinanceAccessDeskScreen from "../../components/portal/b7tvc/FinanceAccessDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B7FinanceAccessDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <FinanceAccessDeskScreen />
    </PortalShell>
  );
}
