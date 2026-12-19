// A64 — My Certificates (student).
import PortalShell from "../../components/portal/PortalShell";
import { CertificateLearnerDesk } from "../../components/portal/crt64/CrtDesks";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyCertificates() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <CertificateLearnerDesk />
    </PortalShell>
  );
}
