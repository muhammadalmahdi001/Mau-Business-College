// A66 — Embedded material (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { EmbedsDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerEmbedsDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <EmbedsDesk66 />
    </PortalShell>
  );
}
