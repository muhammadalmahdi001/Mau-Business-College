// A64 — Certificates and Badges Office (admin).
import PortalShell from "../../components/portal/PortalShell";
import { CertificateOfficeDesk } from "../../components/portal/crt64/CrtDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminCertificateOffice() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CertificateOfficeDesk />
    </PortalShell>
  );
}
