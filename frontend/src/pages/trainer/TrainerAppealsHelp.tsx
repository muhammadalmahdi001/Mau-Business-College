// A64 — Grade Questions and Appeals (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { AppealsTrainerDesk } from "../../components/portal/apl64/AplDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAppealsHelp() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <AppealsTrainerDesk />
    </PortalShell>
  );
}
