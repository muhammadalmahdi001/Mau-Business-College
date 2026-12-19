// B2 — My appraisal (trainer).
import PortalShell from "../../components/portal/PortalShell";
import StaffAppraisalScreen from "../../components/portal/b2hr/StaffAppraisalScreen";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerStaffAppraisalPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <StaffAppraisalScreen />
    </PortalShell>
  );
}
