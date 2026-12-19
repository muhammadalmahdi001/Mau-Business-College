// A65 — Course extras (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { CourseExtrasTrainerDesk } from "../../components/portal/lbx65/LbxDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerCourseExtrasDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <CourseExtrasTrainerDesk />
    </PortalShell>
  );
}
