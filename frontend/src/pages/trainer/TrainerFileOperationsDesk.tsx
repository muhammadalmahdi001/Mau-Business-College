// A65 — File operations (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { FileOperationsDeskTrainer } from "../../components/portal/fil65/FilDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerFileOperationsDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <FileOperationsDeskTrainer />
    </PortalShell>
  );
}
