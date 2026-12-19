// A63 INT — the academic-integrity desks. Replace the generated page integrity-ops.
// Real routes: every route under /registry-int45 listed in the headers of the panel files in this folder.
import { useState } from "react";
import { TabPanel, Tabs } from "../ui51";
import { Field } from "../ui56";
import { Banner, PageHeader } from "../ui57";
import { Go } from "../ui59";
import { Section } from "../ui62";
import { usePersistedTab } from "../authoring/tabs";
import { CaseWorkspace, CasesPanel } from "./Cases";
import { CourseCoveragePanel, ExposurePanel, MyPolicyViews, PolicyReachPanel } from "./Design";
import { FalsePositivePanel, OverduePanel, RepeatPanel, TrailPanel } from "./Process";
import { CitationPanel, MyRemediation, ReportsPanel } from "./Reports";

const OFFICE = [
  { id: "cases", label: "Cases" },
  { id: "flags", label: "Wrong flags" },
  { id: "repeat", label: "Repeat offences" },
  { id: "overdue", label: "Late make-good work" },
  { id: "trail", label: "Who opened what" },
  { id: "design", label: "Assessment statements" },
  { id: "exposure", label: "Question exposure" },
  { id: "policies", label: "Policy reach" },
  { id: "reports", label: "Reports" },
];

export function IntegrityOfficeDesk() {
  const [tab, setTab] = usePersistedTab("a63-int-office", "cases");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Academic integrity"
        intro="Handle cases fairly and in private, count wrong flags, follow repeat offences and make sure every assessment says what is allowed."
      />
      <Tabs tabs={OFFICE} value={tab} onChange={setTab} label="Integrity sections" />
      <TabPanel id={tab}>
        {tab === "cases" && <CasesPanel />}
        {tab === "flags" && <FalsePositivePanel />}
        {tab === "repeat" && <RepeatPanel />}
        {tab === "overdue" && <OverduePanel />}
        {tab === "trail" && <TrailPanel />}
        {tab === "design" && <CourseCoveragePanel />}
        {tab === "exposure" && <ExposurePanel />}
        {tab === "policies" && <PolicyReachPanel />}
        {tab === "reports" && <ReportsPanel />}
      </TabPanel>
    </div>
  );
}

const TEACH = [
  { id: "design", label: "Assessment statements" },
  { id: "exposure", label: "Question exposure" },
  { id: "cases", label: "Cases I handle" },
  { id: "flags", label: "Report a wrong flag" },
];

export function IntegrityTeachDesk() {
  const [tab, setTab] = usePersistedTab("a63-int-teach", "design");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Fair and honest assessment"
        intro="Say clearly what is allowed in each assessment, keep questions fresh, and raise concerns the right way."
      />
      <Tabs tabs={TEACH} value={tab} onChange={setTab} label="Integrity sections for trainers" />
      <TabPanel id={tab}>
        {tab === "design" && <CourseCoveragePanel />}
        {tab === "exposure" && <ExposurePanel />}
        {tab === "cases" && <CasesPanel />}
        {tab === "flags" && <FalsePositivePanel />}
      </TabPanel>
    </div>
  );
}

const LEARN = [
  { id: "explain", label: "Explain my side" },
  { id: "work", label: "Work to put it right" },
  { id: "refs", label: "Check my references" },
  { id: "read", label: "Policies I have read" },
];

export function IntegrityLearnerDesk() {
  const [tab, setTab] = usePersistedTab("a63-int-learner", "refs");
  const [num, setNum] = useState("");
  const [open, setOpen] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Honest work"
        intro="Check that your references are in order, see what you have been asked to do, and tell your side if a question has been raised about your work."
      />
      <Tabs tabs={LEARN} value={tab} onChange={setTab} label="Honest work sections" />
      <TabPanel id={tab}>
        {tab === "explain" &&
          (open ? (
            <CaseWorkspace id={open} learner onClose={() => setOpen("")} />
          ) : (
            <Section
              title="Open the case about my work"
              note="If someone has asked you to explain your work, your message gave a case number. Enter it here."
            >
              <Banner>You will only be able to open a case that is about you.</Banner>
              <Field label="Case number" value={num} onChange={setNum} max={40} />
              <Go disabled={!num.trim()} onClick={() => setOpen(num.trim())}>
                Open it
              </Go>
              {!num.trim() && (
                <span className="ml-2 text-xs text-ink/60">Type the case number first.</span>
              )}
            </Section>
          ))}
        {tab === "work" && <MyRemediation />}
        {tab === "refs" && <CitationPanel />}
        {tab === "read" && <MyPolicyViews />}
      </TabPanel>
    </div>
  );
}
