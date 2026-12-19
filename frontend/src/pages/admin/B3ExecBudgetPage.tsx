// B3 — Budget utilisation (admin).
import PortalShell from "../../components/portal/PortalShell";
import ExecBudgetScreen from "../../components/portal/b3executive/ExecBudgetScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3ExecBudgetPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExecBudgetScreen />
    </PortalShell>
  );
}
