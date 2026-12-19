// A60 DATA033 — a student's own copy of their data (data portability), downloaded as a file.
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { MyDataPanel } from "../../components/portal/DataExchange";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentMyData() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <PageHeader
        title="My data"
        intro="Download a copy of the information the college holds about you."
      />
      <div className="mt-4">
        <PortalSection title="Download a copy">
          <MyDataPanel />
        </PortalSection>
      </div>
    </PortalShell>
  );
}
