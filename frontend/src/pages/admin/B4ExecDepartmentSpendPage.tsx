// B4 — Budget by department (admin).
import PortalShell from "../../components/portal/PortalShell";
import ExecDepartmentSpendScreen from "../../components/portal/b4executive/ExecDepartmentSpendScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B4ExecDepartmentSpendPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExecDepartmentSpendScreen />
    </PortalShell>
  );
}
