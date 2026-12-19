// A62 PERF — the performance and scalability desk (/registry-perf40).
import PortalShell from "../../components/portal/PortalShell";
import PerformanceDesk from "../../components/portal/perf62/PerformanceDesk";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminPerformanceDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PerformanceDesk />
    </PortalShell>
  );
}
