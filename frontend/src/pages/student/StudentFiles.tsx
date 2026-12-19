// A58 — My files: the student portal page for the shared FileManager screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import FileManager from "../../components/portal/FileManager";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentFiles() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PageHeader
        title="My files"
        intro="Find your files, organise them in folders, see how much space you use, bring back deleted files and see who opened them."
      />
      <div className="mt-4">
        <PortalSection title="Files">
          <FileManager />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
