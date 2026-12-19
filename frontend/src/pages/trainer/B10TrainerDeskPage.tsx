// B10 — B10TrainerDeskPage.
import PortalShell from "../../components/portal/PortalShell";
import Screen from "../../components/portal/b10/TrainerDeskScreen";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function B10TrainerDeskPage() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <Screen />
    </PortalShell>
  );
}
