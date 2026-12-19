// A64 MOB — Mobile Learning and Offline Support desks. Replaces the generated pages mob43, mob43-more, mob44 and mob44-more.
// Real routes: every route of /registry-mob43 and /registry-mob44 listed in the headers of the panel files in this folder.
import { Tabs, TabPanel } from "../ui51";
import { PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import {
  CompatOpsPanel,
  DeviceOpsPanel,
  ImagesPanel,
  InstallPanel,
  ReleasesPanel,
  UsagePanel,
} from "./AppPanels";
import { OutlinePanel, QuickSubmitPanel, QuizListPanel, ResourcesPanel } from "./CoursePanels";
import {
  DownloadsPanel,
  ExpiryPanel,
  MyDevicesPanel,
  OfflineAssessmentsPanel,
  OutboxPanel,
  SyncPanel,
} from "./OfflinePanels";
import { CompatibilityPanel, LocalDataPanel, ThisDevicePanel } from "./SecurityPanels";
import { AgendaPanel, InboxPanel, PushPanel, TodayPanel } from "./TodayPanels";
import { EvidencePanel, QuizRecoveryPanel, UploadsPanel } from "./TransferPanels";

const LEARNER_TABS = [
  { id: "today", label: "Today" },
  { id: "agenda", label: "Calendar" },
  { id: "inbox", label: "Messages" },
  { id: "push", label: "Alerts" },
  { id: "outline", label: "Course outline" },
  { id: "resources", label: "Resources" },
  { id: "quizzes", label: "Quizzes" },
  { id: "handin", label: "Quick hand-in" },
  { id: "downloads", label: "Save for offline" },
  { id: "progress", label: "Offline progress" },
  { id: "sync", label: "Sync" },
  { id: "expiry", label: "When it runs out" },
  { id: "offassess", label: "Offline assessments" },
  { id: "uploads", label: "Uploads" },
  { id: "photos", label: "Photo evidence" },
  { id: "recover", label: "Quiz recovery" },
  { id: "device", label: "This device" },
  { id: "stored", label: "Stored data" },
  { id: "devices", label: "My devices" },
  { id: "browser", label: "Browser check" },
  { id: "install", label: "Install the app" },
];

export function LearnerMobileDesk() {
  const [tab, setTab] = usePersistedTab("a64-mobile-desk", "today");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Phone and offline learning"
        intro="Learn on a phone or without a signal: today’s view, alerts, saving courses to your device, resumable uploads, photo evidence and keeping the device safe."
      />
      <Tabs tabs={LEARNER_TABS} value={tab} onChange={setTab} label="Phone and offline sections" />
      <TabPanel id={tab}>
        {tab === "today" && <TodayPanel />}
        {tab === "agenda" && <AgendaPanel />}
        {tab === "inbox" && <InboxPanel />}
        {tab === "push" && <PushPanel />}
        {tab === "outline" && <OutlinePanel />}
        {tab === "resources" && <ResourcesPanel />}
        {tab === "quizzes" && <QuizListPanel />}
        {tab === "handin" && <QuickSubmitPanel />}
        {tab === "downloads" && <DownloadsPanel />}
        {tab === "progress" && <OutboxPanel />}
        {tab === "sync" && <SyncPanel />}
        {tab === "expiry" && <ExpiryPanel />}
        {tab === "offassess" && <OfflineAssessmentsPanel />}
        {tab === "uploads" && <UploadsPanel />}
        {tab === "photos" && <EvidencePanel />}
        {tab === "recover" && <QuizRecoveryPanel />}
        {tab === "device" && <ThisDevicePanel />}
        {tab === "stored" && <LocalDataPanel />}
        {tab === "devices" && <MyDevicesPanel />}
        {tab === "browser" && <CompatibilityPanel />}
        {tab === "install" && <InstallPanel />}
      </TabPanel>
    </div>
  );
}

const TOOL_TABS = [
  { id: "images", label: "Smaller pictures" },
  { id: "device", label: "This device" },
  { id: "stored", label: "Stored data" },
  { id: "browser", label: "Browser check" },
  { id: "install", label: "Install the app" },
];

export function StaffMobileTools() {
  const [tab, setTab] = usePersistedTab("a64-mobile-tools", "images");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Mobile tools"
        intro="Prepare pictures for slow connections and look after the device you teach from."
      />
      <Tabs tabs={TOOL_TABS} value={tab} onChange={setTab} label="Mobile tool sections" />
      <TabPanel id={tab}>
        {tab === "images" && <ImagesPanel />}
        {tab === "device" && <ThisDevicePanel />}
        {tab === "stored" && <LocalDataPanel />}
        {tab === "browser" && <CompatibilityPanel />}
        {tab === "install" && <InstallPanel />}
      </TabPanel>
    </div>
  );
}

const OPS_TABS = [
  { id: "releases", label: "App releases" },
  { id: "devices", label: "Wipes and expiry" },
  { id: "compat", label: "Device support" },
  { id: "usage", label: "Usage" },
  { id: "images", label: "Smaller pictures" },
];

export function MobileOpsDesk() {
  const [tab, setTab] = usePersistedTab("a64-mobile-ops", "releases");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Mobile app operations"
        intro="Release new versions, chase overdue device wipes, see which phones MAU Business College does not work on, and watch how the app is used."
      />
      <Tabs tabs={OPS_TABS} value={tab} onChange={setTab} label="Mobile operations sections" />
      <TabPanel id={tab}>
        {tab === "releases" && <ReleasesPanel />}
        {tab === "devices" && <DeviceOpsPanel />}
        {tab === "compat" && <CompatOpsPanel />}
        {tab === "usage" && <UsagePanel />}
        {tab === "images" && <ImagesPanel />}
      </TabPanel>
    </div>
  );
}
