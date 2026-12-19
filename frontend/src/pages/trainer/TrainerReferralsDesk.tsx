// A65 — Referred to me (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { ReferralsOnlyDesk } from "../../components/portal/exd65/ExdDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerReferralsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <ReferralsOnlyDesk />
    </PortalShell>
  );
}
