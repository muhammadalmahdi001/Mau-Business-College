// A66 — Refunds, stock and assets (admin).
import PortalShell from "../../components/portal/PortalShell";
import { FinanceOfficeDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminFinanceStoresDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <FinanceOfficeDesk66 />
    </PortalShell>
  );
}
