// B2 — My leave (trainer).
import PortalShell from "../../components/portal/PortalShell";
import StaffLeaveScreen from "../../components/portal/b2hr/StaffLeaveScreen";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerStaffLeavePage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <StaffLeaveScreen />
    </PortalShell>
  );
}
