// A65 PTH — Learning-path desks. Routes are listed in PthStaff.tsx and PthLearner.tsx.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { CertificateCheckPanel, PathStaffPanel } from "./PthStaff";
import { LessonOrderPanel, PathAssistPanel } from "./PthLearner";

export function PathRulesDesk() {
  const [tab, setTab] = usePersistedTab("a65-pth", "rules");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Path rules and certificates"
        intro="Restore path versions, set competency gates and diagnostics, and verify or revoke certificates."
      />
      <Tabs
        tabs={[
          { id: "rules", label: "Path rules" },
          { id: "cert", label: "Certificates" },
        ]}
        value={tab}
        onChange={setTab}
        label="Path sections"
      />
      <TabPanel id={tab}>
        {tab === "rules" && <PathStaffPanel />}
        {tab === "cert" && <CertificateCheckPanel canRevoke />}
      </TabPanel>
    </div>
  );
}
export function MyPathHelpDesk() {
  const [tab, setTab] = usePersistedTab("a65-pthl", "path");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My path"
        intro="What you already know, the help set for you, and the order of lessons."
      />
      <Tabs
        tabs={[
          { id: "path", label: "My learning path" },
          { id: "order", label: "Lesson order" },
          { id: "cert", label: "Check a certificate" },
        ]}
        value={tab}
        onChange={setTab}
        label="Path sections"
      />
      <TabPanel id={tab}>
        {tab === "path" && <PathAssistPanel />}
        {tab === "order" && <LessonOrderPanel />}
        {tab === "cert" && <CertificateCheckPanel canRevoke={false} />}
      </TabPanel>
    </div>
  );
}
