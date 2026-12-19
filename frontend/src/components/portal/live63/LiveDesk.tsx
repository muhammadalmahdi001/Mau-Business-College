// A63 LIVE — the live-class control room. Replaces the generated page live-ops.
// Real routes: every route under /registry-live43 listed in the headers of the panel files in this folder.
import { useState } from "react";
import { TabPanel, Tabs } from "../ui51";
import { Banner, PageHeader } from "../ui57";
import { usePersistedTab } from "../authoring/tabs";
import { AudioPanel, PermissionsPanel, ProvidersPanel, SessionPick } from "./Room";
import {
  CalendarPanel,
  CaptionsPanel,
  CoursePanel,
  ParticipationPanel,
  RecordingPanel,
  SeriesPanel,
} from "./After";

const CLASS_TABS = [
  { id: "people", label: "Who may do what" },
  { id: "audio", label: "Phone and audio" },
  { id: "captions", label: "Captions and transcript" },
  { id: "recording", label: "Recording" },
  { id: "took", label: "Who took part" },
  { id: "series", label: "Repeating classes" },
  { id: "cal", label: "Calendar" },
];

export function LiveControlRoom({ admin = false }: { admin?: boolean }) {
  const [tab, setTab] = usePersistedTab("a63-live-control", "people");
  const [id, setId] = useState("");
  const tabs = [
    ...CLASS_TABS,
    { id: "course", label: "Across a course" },
    ...(admin ? [{ id: "providers", label: "Video service" }] : []),
  ];
  const needsClass = tab !== "course" && tab !== "providers";
  return (
    <div className="space-y-4">
      <PageHeader
        title="Live class control room"
        intro="Run a class smoothly: choose who may speak, share and draw, make it reachable without video, add captions, decide about the recording and see who struggled."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Live class sections" />
      {needsClass && <SessionPick value={id} onChange={setId} />}
      <TabPanel id={tab}>
        {needsClass && !id && <Banner>Choose a class above to continue.</Banner>}
        {needsClass && id && tab === "people" && <PermissionsPanel key={id} id={id} />}
        {needsClass && id && tab === "audio" && <AudioPanel key={id} id={id} />}
        {needsClass && id && tab === "captions" && <CaptionsPanel key={id} id={id} />}
        {needsClass && id && tab === "recording" && <RecordingPanel key={id} id={id} />}
        {needsClass && id && tab === "took" && <ParticipationPanel key={id} id={id} />}
        {needsClass && id && tab === "series" && <SeriesPanel key={id} id={id} />}
        {needsClass && id && tab === "cal" && <CalendarPanel key={id} id={id} />}
        {tab === "course" && <CoursePanel />}
        {tab === "providers" && <ProvidersPanel />}
      </TabPanel>
    </div>
  );
}

export const AdminLiveControlRoom = () => <LiveControlRoom admin />;
