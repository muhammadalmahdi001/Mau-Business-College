// A62 TST039 — trainers carry out the acceptance scenarios written for their role and record the result (/registry-tst46/user-acceptance).
import PortalShell from "../../components/portal/PortalShell";
import AcceptancePanel from "../../components/portal/testing/AcceptancePanel";
import { PageHeader } from "../../components/portal/ui57";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAcceptanceTesting() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <div className="space-y-4">
        <PageHeader
          title="Try the system and tell us how it went"
          intro="Follow each scenario written for trainers, then say whether it worked. This is how the college decides whether a release is ready."
        />
        <AcceptancePanel staff={false} />
      </div>
    </PortalShell>
  );
}
