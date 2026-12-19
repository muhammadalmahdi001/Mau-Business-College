// A64 — Certificates and Badges (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { CertificateTrainerDesk } from "../../components/portal/crt64/CrtDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerCertificateTools() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <CertificateTrainerDesk />
    </PortalShell>
  );
}
