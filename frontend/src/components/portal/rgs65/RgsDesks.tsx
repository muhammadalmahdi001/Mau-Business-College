// A65 RGS — Registrar actions desk. Routes are listed in RgsPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AwardingBodyPanel,
  BulkEnrolPanel,
  EnrolPanel,
  RecordArchivePanel,
  WithdrawPanel,
} from "./RgsPanels";

export function RegistrarActionsDesk() {
  const [tab, setTab] = usePersistedTab("a65-rgs", "enrol");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Registrar actions"
        intro="Enrol or withdraw learners, find record changes and set awarding bodies."
      />
      <Tabs
        tabs={[
          { id: "enrol", label: "Enrol one" },
          { id: "bulk", label: "Enrol many" },
          { id: "wd", label: "Withdraw" },
          { id: "arch", label: "Record archive" },
          { id: "body", label: "Awarding body" },
        ]}
        value={tab}
        onChange={setTab}
        label="Registrar sections"
      />
      <TabPanel id={tab}>
        {tab === "enrol" && <EnrolPanel />}
        {tab === "bulk" && <BulkEnrolPanel />}
        {tab === "wd" && <WithdrawPanel />}
        {tab === "arch" && <RecordArchivePanel />}
        {tab === "body" && <AwardingBodyPanel />}
      </TabPanel>
    </div>
  );
}
