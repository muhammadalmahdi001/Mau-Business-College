// A62 TST — the Testing and Quality Control desk: all twenty-nine test packs in one place.
// Replaces the generated pages tst45-more and tst46-more. Real routes: every route under /registry-tst45 and /registry-tst46 (see packRoutes.ts and PackTools.tsx).
import { useState } from "react";
import { TabPanel, Tabs } from "../ui51";
import { Banner, PageHeader } from "../ui57";
import { Select } from "../ui60";
import AcceptancePanel from "./AcceptancePanel";
import {
  AuditVerify,
  DrillJudge,
  JourneyCheck,
  LoadJudge,
  RoleMatrix,
  SourceScan,
  Timings,
} from "./PackTools";
import { PackDetails, PackFindings, PackRuns, PackStatus, RecordRun, SelfCheck } from "./PackParts";
import TestingOverview from "./TestingOverview";
import { GROUPS, PACKS, packOf, type Pack } from "./packs";

const TABS = [
  { id: "overview", label: "All packs" },
  { id: "pack", label: "One pack" },
  { id: "acceptance", label: "User acceptance" },
];
const PACK_TABS = [
  { id: "now", label: "Status and checks" },
  { id: "tool", label: "Pack tool" },
  { id: "history", label: "History and recording" },
  { id: "findings", label: "Findings" },
  { id: "about", label: "What it checks" },
];

function Tool({ pack }: { pack: Pack }) {
  switch (pack.tool) {
    case "routes":
      return <JourneyCheck />;
    case "scan-a11y":
      return <SourceScan kind="accessibility" />;
    case "scan-security":
      return <SourceScan kind="security" />;
    case "load":
      return <LoadJudge />;
    case "drill":
      return <DrillJudge />;
    case "timings":
      return <Timings />;
    case "matrix":
      return <RoleMatrix />;
    case "audit":
      return <AuditVerify />;
    case "acceptance":
      return <AcceptancePanel staff={true} />;
    default:
      return (
        <p className="text-sm text-ink/60">
          This pack has no extra tool. Use the self-check, or record a run from your test tool.
        </p>
      );
  }
}

function PackWorkspace({ pack }: { pack: Pack }) {
  const [tab, setTab] = useState("now");
  const [bump, setBump] = useState(0);
  const again = () => setBump((n) => n + 1);
  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-display text-xl">
          {pack.title} <span className="text-sm text-ink/50">{pack.code}</span>
        </h3>
        <p className="text-sm text-ink/75">{pack.about}</p>
        {pack.needs && <p className="mt-1 text-xs text-ink/60">A full run needs {pack.needs}.</p>}
      </div>
      <Tabs
        tabs={pack.tool ? PACK_TABS : PACK_TABS.filter((t) => t.id !== "tool")}
        value={tab}
        onChange={setTab}
        label={`${pack.title} sections`}
      />
      <TabPanel id={tab}>
        {tab === "now" && (
          <>
            <PackStatus pack={pack} bump={bump} />
            <SelfCheck pack={pack} onDone={again} />
          </>
        )}
        {tab === "tool" && <Tool pack={pack} />}
        {tab === "history" && (
          <>
            <PackRuns pack={pack} bump={bump} />
            <RecordRun pack={pack} onDone={again} />
          </>
        )}
        {tab === "findings" && <PackFindings pack={pack} bump={bump} />}
        {tab === "about" && <PackDetails pack={pack} />}
      </TabPanel>
    </div>
  );
}

export default function TestingDesk() {
  const [tab, setTab] = useState("overview");
  const [code, setCode] = useState("");
  const pack = packOf(code);
  const opts = GROUPS.flatMap((g) =>
    PACKS.filter((p) => p.group === g.id).map((p) => ({
      id: p.code,
      label: `${g.label} · ${p.title}`,
    })),
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Testing and quality control"
        intro="Twenty-nine test packs, one place. See which are passing, run the quick checks on the server, scan source files, judge load and recovery runs, and record results from your test tools."
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Testing desk sections" />
      <TabPanel id={tab}>
        {tab === "overview" && (
          <TestingOverview
            onOpen={(p) => {
              setCode(p.code);
              setTab("pack");
            }}
          />
        )}
        {tab === "pack" && (
          <>
            <Select
              label="Test pack"
              value={code}
              onChange={setCode}
              options={opts}
              none="Choose a test pack"
            />
            {pack ? (
              <PackWorkspace key={pack.code} pack={pack} />
            ) : (
              <Banner tone="neutral">Choose a pack above, or open one from “All packs”.</Banner>
            )}
          </>
        )}
        {tab === "acceptance" && <AcceptancePanel staff={true} />}
      </TabPanel>
    </div>
  );
}
