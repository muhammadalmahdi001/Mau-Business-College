// A65 — Media library (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { MediaLibraryDesk } from "../../components/portal/mfk65/MfkDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerMediaLibraryDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <MediaLibraryDesk />
    </PortalShell>
  );
}
