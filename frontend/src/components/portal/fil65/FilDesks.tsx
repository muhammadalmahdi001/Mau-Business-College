// A65 FIL — File management desk. Routes are listed in FilPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AccessLogPanel,
  BatchCheckPanel,
  BulkFilingPanel,
  CourseUsagePanel,
  ReplaceRetainPanel,
} from "./FilPanels";

export function FileOperationsDesk({ staff = true }: { staff?: boolean }) {
  const [tab, setTab] = usePersistedTab("a65-fil", "bulk");
  const tabs = [
    { id: "bulk", label: "Bulk filing and download" },
    { id: "check", label: "Check before upload" },
    ...(staff
      ? [
          { id: "rep", label: "Replace and retain" },
          { id: "log", label: "Access log" },
          { id: "use", label: "Course space" },
        ]
      : []),
  ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="File operations"
        intro="Organise many files at once, replace old versions, see who opened what and how much space a course uses."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="File sections" />
      <TabPanel id={tab}>
        {tab === "bulk" && <BulkFilingPanel />}
        {tab === "check" && <BatchCheckPanel />}
        {staff && tab === "rep" && <ReplaceRetainPanel />}
        {staff && tab === "log" && <AccessLogPanel />}
        {staff && tab === "use" && <CourseUsagePanel />}
      </TabPanel>
    </div>
  );
}
export const FileOperationsDeskTrainer = () => <FileOperationsDesk staff={false} />;
