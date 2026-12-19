// A66 — Assessment snapshots (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { SnapshotsDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerSnapshotsDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <SnapshotsDesk66 />
    </PortalShell>
  );
}
