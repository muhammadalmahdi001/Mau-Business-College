// A64 — Simulation Labs (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { SimTrainerDesk } from "../../components/portal/sim64/SimDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerSimulationLabs() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <SimTrainerDesk />
    </PortalShell>
  );
}
