// A65 SEC — Security and Privacy desk. Routes are listed in the header of SecPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AccessReviewsPanel,
  AuditRetentionPanel,
  ProtectedFieldsPanel,
  ServiceTokenPanel,
} from "./SecPanels";

export function SecurityPrivacyDesk() {
  const [tab, setTab] = usePersistedTab("a65-sec", "fields");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Security and privacy"
        intro="Protected ID numbers, how long audit logs are kept, periodic access reviews and service tokens."
      />
      <Tabs
        tabs={[
          { id: "fields", label: "Protected numbers" },
          { id: "audit", label: "Audit log retention" },
          { id: "reviews", label: "Access reviews" },
          { id: "token", label: "Service tokens" },
        ]}
        value={tab}
        onChange={setTab}
        label="Security sections"
      />
      <TabPanel id={tab}>
        {tab === "fields" && <ProtectedFieldsPanel canReveal />}
        {tab === "audit" && <AuditRetentionPanel canPurge />}
        {tab === "reviews" && <AccessReviewsPanel canOpen />}
        {tab === "token" && <ServiceTokenPanel />}
      </TabPanel>
    </div>
  );
}
