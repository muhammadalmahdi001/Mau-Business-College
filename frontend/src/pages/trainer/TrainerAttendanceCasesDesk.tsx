// A65 — Attendance disputes (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { AttendanceCasesDesk } from "../../components/portal/att65/AttDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAttendanceCasesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <AttendanceCasesDesk />
    </PortalShell>
  );
}
