// A64 VBL — shared pieces for the Virtual Business Lab screens: choosing a unit, and reading a unit's assessments, outcomes and rubric criteria.
// Real routes used here (under /integration/v1): GET /lookups/units, GET /lookups/units/:unitId, GET /my-units.
import { useMemo } from "react";
import { useGet } from "../ui51";
import { Banner, asArr, rec, str, type Rec } from "../ui57";
import { Choose1, type Opt } from "../ui61";
import { V } from "./vblRoutes";

export type UnitOpt = Opt & { code: string; title: string };

function toUnits(rows: Rec[]): UnitOpt[] {
  return rows
    .map((u) => {
      const code = str(u.code);
      const title = str(u.title ?? u.name);
      return {
        id: str(u.id ?? u.unitId),
        code,
        title,
        label: `${code ? `${code} · ` : ""}${title || "Unit"}`,
      };
    })
    .filter((u) => u.id)
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function useAdminUnits() {
  const q = useGet<unknown>(V.getLookupsUnits);
  const units = useMemo(
    () => toUnits(Array.isArray(q.data) ? (q.data as Rec[]) : asArr<Rec>(q.data, "units", "items")),
    [q.data],
  );
  return { units, busy: q.busy, err: q.err };
}

export function useMyUnits() {
  const q = useGet<unknown>(V.getMyUnits);
  const units = useMemo(
    () => toUnits(Array.isArray(q.data) ? (q.data as Rec[]) : asArr<Rec>(q.data, "units", "items")),
    [q.data],
  );
  return { units, busy: q.busy, err: q.err };
}

export function UnitPick({
  units,
  busy,
  err,
  value,
  onChange,
  label = "Which unit?",
}: {
  units: UnitOpt[];
  busy: boolean;
  err: string;
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  if (err) return <Banner tone="danger">Units could not be loaded: {err}</Banner>;
  return (
    <Choose1
      label={label}
      value={value}
      onChange={onChange}
      options={units}
      none={busy ? "Loading units…" : units.length ? "Choose a unit…" : "No units available"}
      wide
    />
  );
}

export type Criterion = { name: string };

export function useUnitDetail(unitId: string) {
  const q = useGet<unknown>(unitId ? V.getLookupsUnitsByUnitid(unitId) : null, [unitId]);
  const d = rec(q.data);
  const assessments = asArr<Rec>(d.assessments).map((a) => {
    const criteria = asArr<unknown>(rec(a.rubric).criteria).map((c) =>
      typeof c === "string" ? c : str(rec(c).name ?? rec(c).title ?? rec(c).criterion),
    );
    return {
      id: str(a.id),
      title: str(a.title),
      totalMarks: Number(a.totalMarks ?? 0),
      criteria: criteria.filter(Boolean),
    };
  });
  const outcomes = asArr<Rec>(d.learningOutcomes ?? d.outcomes).map((o) => ({
    id: str(o.id),
    code: str(o.code),
    description: str(o.description),
  }));
  return { assessments, outcomes, busy: q.busy, err: q.err, reload: q.reload };
}
