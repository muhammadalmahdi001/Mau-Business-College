// A63 — Honest Assessment (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { IntegrityTeachDesk } from "../../components/portal/int63/IntegrityDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerHonestAssessmentDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <IntegrityTeachDesk />
    </PortalShell>
  );
}
