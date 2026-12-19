// A64 — Simulation Labs (admin).
import PortalShell from "../../components/portal/PortalShell";
import { SimAdminDesk } from "../../components/portal/sim64/SimDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminSimulationLabs() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <SimAdminDesk />
    </PortalShell>
  );
}
