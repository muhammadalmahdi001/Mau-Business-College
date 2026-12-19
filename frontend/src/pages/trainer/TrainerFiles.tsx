// A58 — My files: the trainer portal page for the shared FileManager screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import FileManager from "../../components/portal/FileManager";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerFiles() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="My files"
        intro="Find and describe your files, organise them in folders, check versions, share space limits and bring back deleted files."
      />
      <div className="mt-4">
        <PortalSection title="Files">
          <FileManager />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
