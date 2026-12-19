// A58 — My files: the admin portal page for the shared FileManager screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import FileManager from "../../components/portal/FileManager";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminMyFiles() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="My files"
        intro="Your own files: find, describe, organise, restore and archive."
      />
      <div className="mt-4">
        <PortalSection title="Files">
          <FileManager />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
