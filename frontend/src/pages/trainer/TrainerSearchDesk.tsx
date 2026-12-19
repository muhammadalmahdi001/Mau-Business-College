// A63 — Search and Glossary (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { TrainerFindDesk } from "../../components/portal/srch63/SearchDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerSearchDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <TrainerFindDesk />
    </PortalShell>
  );
}
