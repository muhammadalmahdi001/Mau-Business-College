// A65 — Competency records (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { TrainerCompetencyRecordDesk } from "../../components/portal/cmy65/CmyDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerCompetencyRecordsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TrainerCompetencyRecordDesk />
    </PortalShell>
  );
}
