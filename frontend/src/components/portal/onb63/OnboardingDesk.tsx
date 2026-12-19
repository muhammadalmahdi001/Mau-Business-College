// A63 ONB — the getting-started and help desks. Replace the generated pages onboarding-help and onboarding-help-more.
// Real routes: every route under /registry-onb39 that is listed in the headers of the panel files in this folder.
import { useState } from "react";
import { TabPanel, Tabs } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { ChecklistLibrary, StalledPanel } from "./Checklists";
import { GuidanceLibrary, GuideLibrary, TutorialOverview } from "./Guides";
import { AudiencePanel, TroubleshootingPanel, WeakSpotsPanel } from "./Help";
import { GUIDES, TUTORIALS } from "./onbRoutes";

const LEARNER_TABS = [
  { id: "start", label: "Getting started" },
  { id: "tutorials", label: "Short tutorials" },
  { id: "rules", label: "Rules to read" },
  { id: "fix", label: "Fix a problem" },
];

export function LearnerOnboardingDesk() {
  const [tab, setTab] = usePersistedTab("a63-onb-learner", "start");
  const [open, setOpen] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Getting started"
        intro="Everything you need in your first weeks: a checklist to follow, short tutorials, the rules to read and help when something goes wrong."
      />
      <Tabs tabs={LEARNER_TABS} value={tab} onChange={setTab} label="Getting started sections" />
      <TabPanel id={tab}>
        {tab === "start" && <ChecklistLibrary audiences={["student"]} edit={false} />}
        {tab === "tutorials" &&
          (open ? (
            <div className="space-y-3">
              <button
                type="button"
                className="min-h-[44px] text-sm underline"
                onClick={() => setOpen("")}
              >
                Back to all tutorials
              </button>
              <GuideLibrary guides={TUTORIALS.filter((t) => t.id === open)} showStats={false} />
            </div>
          ) : (
            <TutorialOverview guides={TUTORIALS} go={setOpen} />
          ))}
        {tab === "rules" && <GuidanceLibrary staff={false} />}
        {tab === "fix" && <TroubleshootingPanel />}
      </TabPanel>
    </div>
  );
}

const TRAINER_TABS = [
  { id: "start", label: "Getting started" },
  { id: "design", label: "Design guides" },
  { id: "tutorials", label: "What learners are shown" },
  { id: "rules", label: "Rules to read" },
  { id: "fix", label: "Fix a problem" },
];

export function TrainerOnboardingBody() {
  const [tab, setTab] = usePersistedTab("a63-onb-trainer", "start");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Getting started as a trainer"
        intro="Your checklist, the guides for designing courses and assessments, and the tutorials your learners are given."
      />
      <Tabs
        tabs={TRAINER_TABS}
        value={tab}
        onChange={setTab}
        label="Trainer getting started sections"
      />
      <TabPanel id={tab}>
        {tab === "start" && <ChecklistLibrary audiences={["trainer"]} edit={false} />}
        {tab === "design" && (
          <GuideLibrary guides={GUIDES.filter((g) => g.id !== "ops")} showStats={false} />
        )}
        {tab === "tutorials" && <GuideLibrary guides={TUTORIALS} showStats={false} />}
        {tab === "rules" && <GuidanceLibrary staff={false} />}
        {tab === "fix" && <TroubleshootingPanel />}
      </TabPanel>
    </div>
  );
}

const STAFF_TABS = [
  { id: "start", label: "My checklist" },
  { id: "templates", label: "Checklists for everyone" },
  { id: "stalled", label: "Who is stuck" },
  { id: "guides", label: "Staff guides" },
  { id: "tutorials", label: "Learner tutorials" },
  { id: "rules", label: "Rules and acknowledgements" },
  { id: "help", label: "Help pages" },
];

export function StaffOnboardingDesk() {
  const [tab, setTab] = usePersistedTab("a63-onb-staff", "start");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Onboarding and help"
        intro="Shape what new learners, trainers and administrators are shown, see who is stuck, and check that the rules have been read."
      />
      <Tabs tabs={STAFF_TABS} value={tab} onChange={setTab} label="Onboarding sections" />
      <TabPanel id={tab}>
        {tab === "start" && <ChecklistLibrary audiences={["administrator"]} edit={false} />}
        {tab === "templates" && (
          <ChecklistLibrary audiences={["student", "trainer", "administrator"]} edit />
        )}
        {tab === "stalled" && <StalledPanel />}
        {tab === "guides" && <GuideLibrary guides={GUIDES} showStats />}
        {tab === "tutorials" && <GuideLibrary guides={TUTORIALS} showStats />}
        {tab === "rules" && <GuidanceLibrary staff />}
        {tab === "help" && (
          <div className="space-y-6">
            <WeakSpotsPanel />
            <AudiencePanel />
            <TroubleshootingPanel />
          </div>
        )}
      </TabPanel>
    </div>
  );
}
