// A58 — Privacy centre: the trainer portal page for the shared PrivacyCentre screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import PrivacyCentre from "../../components/portal/PrivacyCentre";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerPrivacyDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="Privacy centre"
        intro="See what the college collects and why, choose what it may do with your data, finish privacy training and report data incidents."
      />
      <div className="mt-4">
        <PortalSection title="Your data">
          <PrivacyCentre />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
