// A65 — My reading (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { MyReadingDesk } from "../../components/portal/lbx65/LbxDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerMyReadingDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <MyReadingDesk />
    </PortalShell>
  );
}
