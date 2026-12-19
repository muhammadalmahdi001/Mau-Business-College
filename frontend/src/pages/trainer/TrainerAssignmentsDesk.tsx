// A64 — Assignments and Marking (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { StaffAssignmentsDesk } from "../../components/portal/asn64/StaffDesk";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAssignmentsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <StaffAssignmentsDesk />
    </PortalShell>
  );
}
