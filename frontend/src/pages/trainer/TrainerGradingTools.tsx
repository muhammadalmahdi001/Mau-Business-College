// A64 — Marks and Results Tools (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { GradingTrainerDesk } from "../../components/portal/grd64/GrdDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerGradingTools() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <GradingTrainerDesk />
    </PortalShell>
  );
}
