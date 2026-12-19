// A58 — Message studio: the trainer portal page for the shared MessageStudio screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import MessageStudio from "../../components/portal/MessageStudio";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerMessageStudio() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="Message studio"
        intro="Write to the learners of your courses, to one person, or from a template; schedule messages and post urgent course notices."
      />
      <div className="mt-4">
        <PortalSection title="Messages">
          <MessageStudio />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
