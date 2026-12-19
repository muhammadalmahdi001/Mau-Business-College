// A64 — Simulation Labs (student).
import PortalShell from "../../components/portal/PortalShell";
import { SimLearnerDesk } from "../../components/portal/sim64/SimDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentSimulationLabs() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <SimLearnerDesk />
    </PortalShell>
  );
}
