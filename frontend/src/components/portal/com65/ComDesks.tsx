// A65 COM — Messages and alerts desk. Routes are listed in the header of ComPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  CommAuditPanel,
  CourseAlertsPanel,
  DirectMessagePanel,
  SuppressionsPanel,
} from "./ComPanels";

export function MessagesAlertsDesk({ admin }: { admin: boolean }) {
  const [tab, setTab] = usePersistedTab(admin ? "a65-com-admin" : "a65-com-trainer", "msg");
  const tabs = [
    { id: "msg", label: "Message a person" },
    { id: "alerts", label: "Course alerts" },
    ...(admin
      ? [
          { id: "audit", label: "Audit log" },
          { id: "blocked", label: "Blocked addresses" },
        ]
      : []),
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Messages and alerts"
        intro="Send a message and see whether it arrived, alert a course, and review what has been sent."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Message sections" />
      <TabPanel id={tab}>
        {tab === "msg" && <DirectMessagePanel />}
        {tab === "alerts" && <CourseAlertsPanel />}
        {tab === "audit" && <CommAuditPanel />}
        {tab === "blocked" && <SuppressionsPanel />}
      </TabPanel>
    </div>
  );
}
export const MessagesAlertsAdminDesk = () => <MessagesAlertsDesk admin />;
export const MessagesAlertsTrainerDesk = () => <MessagesAlertsDesk admin={false} />;
