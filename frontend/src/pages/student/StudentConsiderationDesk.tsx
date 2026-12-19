// A64 — Special Consideration (student).
import PortalShell from "../../components/portal/PortalShell";
import { GradingLearnerDesk } from "../../components/portal/grd64/GrdDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentConsiderationDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <GradingLearnerDesk />
    </PortalShell>
  );
}
