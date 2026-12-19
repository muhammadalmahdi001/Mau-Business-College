// A62 CNT — the lesson authoring studio for trainers (/registry-cnt43).
import PortalShell from "../../components/portal/PortalShell";
import AuthoringStudio from "../../components/portal/authoring/AuthoringStudio";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAuthoringStudio() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <AuthoringStudio admin={false} storeKey="trainer" />
    </PortalShell>
  );
}
