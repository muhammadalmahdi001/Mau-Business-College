// A66 — Learning paths (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { StaffPathDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerPathViewerDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <StaffPathDesk66 />
    </PortalShell>
  );
}
