// B2 — Raise a grievance (trainer).
import PortalShell from "../../components/portal/PortalShell";
import StaffGrievanceScreen from "../../components/portal/b2hr/StaffGrievanceScreen";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerStaffGrievancePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <StaffGrievanceScreen />
    </PortalShell>
  );
}
