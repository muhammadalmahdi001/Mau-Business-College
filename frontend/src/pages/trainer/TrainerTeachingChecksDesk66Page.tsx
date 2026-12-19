// A66 — Teaching checks (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { TeachingChecksDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerTeachingChecksDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TeachingChecksDesk66 />
    </PortalShell>
  );
}
