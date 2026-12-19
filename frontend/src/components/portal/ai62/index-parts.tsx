// A62 AI — "Check the material": the six checks on a course's lessons and questions, one after another.
import { useState } from "react";
import { Segmented } from "../ui57";
import {
  AccessibilityReviewPanel,
  CoveragePanel,
  DuplicatesPanel,
  MetadataPanel,
  QualityChecksPanel,
  TagsPanel,
} from "./AnalysisPanels";
import type { Scope } from "./parts";

const WHICH = [
  { id: "coverage", label: "Coverage" },
  { id: "quality", label: "Quality" },
  { id: "access", label: "Accessibility" },
  { id: "dupes", label: "Repeats" },
  { id: "meta", label: "Lesson details" },
  { id: "tags", label: "Tags" },
] as const;

export function AnalysisPanels({ s }: { s: Scope }) {
  const [w, setW] = useState<(typeof WHICH)[number]["id"]>("coverage");
  return (
    <div className="space-y-3">
      <Segmented
        name="Check"
        value={w}
        onChange={setW}
        options={WHICH.map((x) => ({ id: x.id, label: x.label }))}
      />
      {w === "coverage" && <CoveragePanel s={s} />}
      {w === "quality" && <QualityChecksPanel s={s} />}
      {w === "access" && <AccessibilityReviewPanel s={s} />}
      {w === "dupes" && <DuplicatesPanel s={s} />}
      {w === "meta" && <MetadataPanel s={s} />}
      {w === "tags" && <TagsPanel s={s} />}
    </div>
  );
}
