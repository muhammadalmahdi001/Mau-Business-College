// A65 — Course workbench (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { TrainerContentDesk } from "../../components/portal/cnt65/CntDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerCourseWorkbench() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TrainerContentDesk />
    </PortalShell>
  );
}
