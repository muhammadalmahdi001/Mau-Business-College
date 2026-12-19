// A61 — any trainer can report a security incident and follow what happens to it (SEC, /registry-sec/incidents).
import PortalShell from "../../components/portal/PortalShell";
import SecurityDesk from "../../components/portal/security61/SecurityDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerReportIncident() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <SecurityDesk manage={false} />
    </PortalShell>
  );
}
