// B3 — Admission trends (admin).
import PortalShell from "../../components/portal/PortalShell";
import ExecTrendsScreen from "../../components/portal/b3executive/ExecTrendsScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3ExecTrendsPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExecTrendsScreen />
    </PortalShell>
  );
}
