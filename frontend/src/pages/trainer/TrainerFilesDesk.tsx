// A64 — Files and Library (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { FilTrainerDesk } from "../../components/portal/fil64/FilDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerFilesDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <FilTrainerDesk />
    </PortalShell>
  );
}
