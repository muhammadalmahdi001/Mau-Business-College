// A63 — Getting Started (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { TrainerOnboardingBody } from "../../components/portal/onb63/OnboardingDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerOnboardingDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TrainerOnboardingBody />
    </PortalShell>
  );
}
