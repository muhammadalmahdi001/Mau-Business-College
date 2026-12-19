// A63 GAM — the game-features desks. Replace the generated pages gamification-ops and gamification-ops-more.
// Real routes: every route under /registry-gam41 listed in the headers of the panel files in this folder.
import { TabPanel, Tabs } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AnalyticsPanel,
  ChallengesPanel,
  ConfigPanel,
  EligibleNow,
  FlagsPanel,
  MilestonesPanel,
  RulesPanel,
} from "./Staff";
import { AccessPanel, BadgesPanel, BoardPanel, GoalsPanel, PersonalPanel } from "./Learner";

const STAFF = [
  { id: "config", label: "Switches" },
  { id: "rules", label: "Points" },
  { id: "challenges", label: "Challenges" },
  { id: "milestones", label: "Milestones" },
  { id: "flags", label: "Points that look wrong" },
  { id: "badges", label: "Who qualifies" },
  { id: "analytics", label: "Is it helping?" },
];

export function StaffGamificationDesk() {
  const [tab, setTab] = usePersistedTab("a63-gam-staff", "config");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Points, challenges and badges"
        intro="Decide what is worth rewarding, keep it fair and check that the game helps people learn."
      />
      <Tabs tabs={STAFF} value={tab} onChange={setTab} label="Game sections" />
      <TabPanel id={tab}>
        {tab === "config" && <ConfigPanel />}
        {tab === "rules" && <RulesPanel />}
        {tab === "challenges" && <ChallengesPanel />}
        {tab === "milestones" && <MilestonesPanel />}
        {tab === "flags" && <FlagsPanel />}
        {tab === "badges" && <EligibleNow />}
        {tab === "analytics" && <AnalyticsPanel />}
      </TabPanel>
    </div>
  );
}

const LEARNER = [
  { id: "goals", label: "My goals" },
  { id: "badges", label: "Badges and good news" },
  { id: "me", label: "My own progress" },
  { id: "board", label: "Leaderboards" },
  { id: "how", label: "How much I want" },
];

export function LearnerGamificationDesk() {
  const [tab, setTab] = usePersistedTab("a63-gam-learner", "goals");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My progress"
        intro="Set goals, see which badges are close and choose how much of the game you want to see."
      />
      <Tabs tabs={LEARNER} value={tab} onChange={setTab} label="My progress sections" />
      <TabPanel id={tab}>
        {tab === "goals" && <GoalsPanel />}
        {tab === "badges" && <BadgesPanel />}
        {tab === "me" && <PersonalPanel />}
        {tab === "board" && <BoardPanel />}
        {tab === "how" && <AccessPanel />}
      </TabPanel>
    </div>
  );
}
