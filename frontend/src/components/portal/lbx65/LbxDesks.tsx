// A65 LBX — desks for the library and course extras.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  FederatedSearchPanel,
  GrantAccessPanel,
  LibraryUsagePanel,
  MyReadingListsPanel,
} from "./LbxLibrary";
import {
  CourseComparePanel,
  CourseTopicsPanel,
  ForumFollowPanel,
  StudentGradebookPanel,
  TemplateCleanupPanel,
} from "./LbxCourse";

export function LibraryStaffDesk() {
  const [tab, setTab] = usePersistedTab("a65-lbx-staff", "usage");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Library management"
        intro="See how the library is used, give access to restricted resources, and search every connected collection."
      />
      <Tabs
        tabs={[
          { id: "usage", label: "Use of the library" },
          { id: "grant", label: "Restricted access" },
          { id: "search", label: "Search everywhere" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "usage" && <LibraryUsagePanel />}
        {tab === "grant" && <GrantAccessPanel />}
        {tab === "search" && <FederatedSearchPanel />}
      </TabPanel>
    </div>
  );
}
export function MyReadingDesk() {
  const [tab, setTab] = usePersistedTab("a65-lbx-me", "lists");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My reading"
        intro="Your reading lists and saved resources, and a search across every collection."
      />
      <Tabs
        tabs={[
          { id: "lists", label: "Lists and saved" },
          { id: "search", label: "Search everywhere" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "lists" && <MyReadingListsPanel />}
        {tab === "search" && <FederatedSearchPanel />}
      </TabPanel>
    </div>
  );
}
export function CourseExtrasTrainerDesk() {
  const [tab, setTab] = usePersistedTab("a65-lbx-trn", "student");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Course extras"
        intro="One learner's marks, your courses side by side, topics in a course, forums, and lesson templates."
      />
      <Tabs
        tabs={[
          { id: "student", label: "A learner's marks" },
          { id: "compare", label: "Compare my courses" },
          { id: "topics", label: "Topics" },
          { id: "forums", label: "Forums" },
          { id: "tpl", label: "Templates" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "student" && <StudentGradebookPanel />}
        {tab === "compare" && <CourseComparePanel />}
        {tab === "topics" && <CourseTopicsPanel />}
        {tab === "forums" && <ForumFollowPanel />}
        {tab === "tpl" && <TemplateCleanupPanel />}
      </TabPanel>
    </div>
  );
}
export function CourseExtrasStudentDesk() {
  const [tab, setTab] = usePersistedTab("a65-lbx-stu", "marks");
  return (
    <div className="space-y-4">
      <PageHeader
        title="My course extras"
        intro="Your marks for a course, its topics, and the forums you follow."
      />
      <Tabs
        tabs={[
          { id: "marks", label: "My marks" },
          { id: "topics", label: "Topics" },
          { id: "forums", label: "Forums" },
        ]}
        value={tab}
        onChange={setTab}
        label="Sections"
      />
      <TabPanel id={tab}>
        {tab === "marks" && <StudentGradebookPanel own />}
        {tab === "topics" && <CourseTopicsPanel />}
        {tab === "forums" && <ForumFollowPanel />}
      </TabPanel>
    </div>
  );
}
