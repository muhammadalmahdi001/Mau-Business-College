// A63 — Speed, Capacity and Uptime (admin).
import PortalShell from "../../components/portal/PortalShell";
import ReliabilityDesk from "../../components/portal/perf63/ReliabilityDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminReliabilityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <ReliabilityDesk />
    </PortalShell>
  );
}
