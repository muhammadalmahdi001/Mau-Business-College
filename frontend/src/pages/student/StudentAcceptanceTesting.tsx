// A62 TST039 — students carry out the acceptance scenarios written for their role and record the result (/registry-tst46/user-acceptance).
import PortalShell from "../../components/portal/PortalShell";
import AcceptancePanel from "../../components/portal/testing/AcceptancePanel";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

export default function StudentAcceptanceTesting() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <div className="space-y-4">
        <PageHeader
          title="Help us test"
          intro="Follow each scenario written for students, then say whether it worked. Your honest results help the college fix problems before a release."
        />
        <AcceptancePanel staff={false} />
      </div>
    </PortalShell>
  );
}
