// A65 — Library workbench (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { LibraryTrainerDesk } from "../../components/portal/lib65/LibDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerLibraryWorkbench() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <LibraryTrainerDesk />
    </PortalShell>
  );
}
