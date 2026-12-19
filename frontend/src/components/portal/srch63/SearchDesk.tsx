// A63 SRCH — the search desks. Replace the generated pages search-ops and search-ops-more.
// Real routes: every route under /registry-srch41 listed in the headers of the panel files in this folder.
import { TabPanel, Tabs } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  AttributionPanel,
  GapsPanel,
  HealthPanel,
  IndexPanel,
  RelevancePanel,
  SynonymsPanel,
} from "./Admin";
import { FilterSearch, ForgivingSearch, GlossaryForm, KindSearch } from "./Find";

const FIND = [
  { id: "search", label: "Search" },
  { id: "filter", label: "Narrow down" },
  { id: "kind", label: "Look in one place" },
];

export function FindDesk() {
  const [tab, setTab] = usePersistedTab("a63-search-find", "search");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Find anything"
        intro="Search courses, lessons, assignments, discussions and the glossary. Spelling mistakes are forgiven."
      />
      <Tabs tabs={FIND} value={tab} onChange={setTab} label="Search sections" />
      <TabPanel id={tab}>
        {tab === "search" && <ForgivingSearch />}
        {tab === "filter" && <FilterSearch />}
        {tab === "kind" && <KindSearch />}
      </TabPanel>
    </div>
  );
}

const TRAINER = [...FIND, { id: "glossary", label: "Add a word to the glossary" }];

export function TrainerFindDesk() {
  const [tab, setTab] = usePersistedTab("a63-search-trainer", "search");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Find anything"
        intro="Search the whole system, and add the words of your subject to the glossary so learners find them."
      />
      <Tabs tabs={TRAINER} value={tab} onChange={setTab} label="Search sections for trainers" />
      <TabPanel id={tab}>
        {tab === "search" && <ForgivingSearch />}
        {tab === "filter" && <FilterSearch />}
        {tab === "kind" && <KindSearch />}
        {tab === "glossary" && <GlossaryForm />}
      </TabPanel>
    </div>
  );
}

const STAFF = [
  { id: "gaps", label: "What people cannot find" },
  { id: "synonyms", label: "Same-meaning words" },
  { id: "relevance", label: "What ranks first" },
  { id: "index", label: "The index" },
  { id: "health", label: "Health and privacy" },
  { id: "glossary", label: "Glossary" },
  { id: "ai", label: "AI answer sources" },
  { id: "try", label: "Try a search" },
];

export function StaffSearchDesk() {
  const [tab, setTab] = usePersistedTab("a63-search-staff", "gaps");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Search operations"
        intro="Make search find what people need: fix gaps, tune the ranking, keep the index fresh and make sure it never shows what it should not."
      />
      <Tabs tabs={STAFF} value={tab} onChange={setTab} label="Search operations sections" />
      <TabPanel id={tab}>
        {tab === "gaps" && <GapsPanel />}
        {tab === "synonyms" && <SynonymsPanel />}
        {tab === "relevance" && <RelevancePanel />}
        {tab === "index" && <IndexPanel />}
        {tab === "health" && <HealthPanel />}
        {tab === "glossary" && <GlossaryForm />}
        {tab === "ai" && <AttributionPanel />}
        {tab === "try" && <ForgivingSearch />}
      </TabPanel>
    </div>
  );
}
