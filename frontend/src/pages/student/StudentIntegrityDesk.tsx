// A63 — Honest Work (student).
import PortalShell from "../../components/portal/PortalShell";
import { IntegrityLearnerDesk } from "../../components/portal/int63/IntegrityDesk";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentIntegrityDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <IntegrityLearnerDesk />
    </PortalShell>
  );
}
