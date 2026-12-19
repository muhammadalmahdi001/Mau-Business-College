// A64 — Virtual Business Lab (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { LabTrainerDesk } from "../../components/portal/vbl64/VblDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerLabDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <LabTrainerDesk />
    </PortalShell>
  );
}
