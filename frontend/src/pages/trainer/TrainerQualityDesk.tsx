// A61 — the quality desk for trainers (QA, /registry-qa).
import PortalShell from "../../components/portal/PortalShell";
import QualityDesk from "../../components/portal/qa/QualityDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerQualityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <QualityDesk storeKey="trainer" manage={false} />
    </PortalShell>
  );
}
