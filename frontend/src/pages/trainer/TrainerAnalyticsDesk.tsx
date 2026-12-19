// A65 — Learning analytics (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { AnalyticsTrainerDesk } from "../../components/portal/ana65/AnaDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAnalyticsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <AnalyticsTrainerDesk />
    </PortalShell>
  );
}
