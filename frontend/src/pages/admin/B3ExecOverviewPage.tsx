// B3 — Executive overview (admin).
import PortalShell from "../../components/portal/PortalShell";
import ExecOverviewScreen from "../../components/portal/b3executive/ExecOverviewScreen";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function B3ExecOverviewPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ExecOverviewScreen />
    </PortalShell>
  );
}
