// A59 ONB — the trainer's help centre (see components/portal/HelpHub for the routes it uses).
import PortalShell from "../../components/portal/PortalShell";
import HelpHub from "../../components/portal/HelpHub";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerHelpCentre() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <HelpHub
        audience="trainer"
        title="Help centre"
        intro="Your getting-started checklist, course and assessment design guides, answers, fixes, videos and a way to reach the help team."
      />
    </PortalShell>
  );
}
