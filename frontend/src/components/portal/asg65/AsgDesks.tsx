// A65 ASG — Assignment desks. Routes are listed in AsgPanels.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { ExtensionGrantPanel, HandInPanel, ReleasePanel, TextNotesPanel } from "./AsgPanels";

export function AssignmentReleaseDesk() {
  const [tab, setTab] = usePersistedTab("a65-asg", "rel");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Assignment release and notes"
        intro="Publish or restore an assignment, give one learner more time and comment on typed answers."
      />
      <Tabs
        tabs={[
          { id: "rel", label: "Publish or restore" },
          { id: "ext", label: "Give more time" },
          { id: "notes", label: "Notes on text" },
        ]}
        value={tab}
        onChange={setTab}
        label="Assignment sections"
      />
      <TabPanel id={tab}>
        {tab === "rel" && <ReleasePanel />}
        {tab === "ext" && <ExtensionGrantPanel />}
        {tab === "notes" && <TextNotesPanel />}
      </TabPanel>
    </div>
  );
}
export function AssignmentHandInDesk() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Hand in an assignment"
        intro="Type your answer and hand it in. You can send a new version until the deadline."
      />
      <HandInPanel />
    </div>
  );
}
