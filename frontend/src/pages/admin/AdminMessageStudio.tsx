// A58 — Message studio: the admin portal page for the shared MessageStudio screen.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import MessageStudio from "../../components/portal/MessageStudio";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminMessageStudio() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="Message studio"
        intro="Write to a course, a role or chosen people; schedule messages, use templates and follow large sends that wait for approval."
      />
      <div className="mt-4">
        <PortalSection title="Messages">
          <MessageStudio />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
