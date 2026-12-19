// A64 — Attendance Tools (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { AttendanceTrainerDesk } from "../../components/portal/att64/AttDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAttendanceTools() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <AttendanceTrainerDesk />
    </PortalShell>
  );
}
