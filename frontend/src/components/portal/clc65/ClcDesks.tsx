// A65 CLC — Course lifecycle desk. Routes are listed in the header of ClcPanels.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  ArchivePanel,
  CourseTeamPanel,
  DuplicatePanel,
  HistoryPanel,
  ReuseContentPanel,
} from "./ClcPanels";

export function CourseLifecycleDesk() {
  const [tab, setTab] = usePersistedTab("a65-clc", "team");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Course lifecycle"
        intro="Copy, archive and hand over courses, see who changed what, and reuse lessons between courses."
      />
      <Tabs
        tabs={[
          { id: "team", label: "Teachers and owner" },
          { id: "copy", label: "Copy a course" },
          { id: "reuse", label: "Reuse lessons" },
          { id: "hist", label: "History" },
          { id: "arch", label: "Archive and restore" },
        ]}
        value={tab}
        onChange={setTab}
        label="Lifecycle sections"
      />
      <TabPanel id={tab}>
        {tab === "team" && <CourseTeamPanel />}
        {tab === "copy" && <DuplicatePanel />}
        {tab === "reuse" && <ReuseContentPanel />}
        {tab === "hist" && <HistoryPanel />}
        {tab === "arch" && <ArchivePanel />}
      </TabPanel>
    </div>
  );
}
