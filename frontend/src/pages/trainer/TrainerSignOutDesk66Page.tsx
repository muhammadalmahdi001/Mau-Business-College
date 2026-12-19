// A66 — Sign out (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { SignOutDesk66 } from "../../components/portal/g66/Desks66";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerSignOutDesk66Page() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <SignOutDesk66 />
    </PortalShell>
  );
}
