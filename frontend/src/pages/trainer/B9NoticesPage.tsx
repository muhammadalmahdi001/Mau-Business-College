// B9 — Staff notices for trainers.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b9/NoticesScreen";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function B9TrainerNoticesPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <Screen />
    </PortalShell>
  );
}
