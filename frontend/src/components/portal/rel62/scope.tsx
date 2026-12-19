// A62 REL — choosing a release to work on.
// Real route (under /registry-rel41): GET /releases.
import { useMemo } from "react";
import { useGet } from "../ui51";
import { asArr, label as words, rec, str, type Rec } from "../ui57";
import { Select } from "../ui60";

export const B = "/registry-rel41";
export type ReleaseRow = {
  id: string;
  version: string;
  channel: string;
  state: string;
  summary: string;
  raw: Rec;
};

export function useReleases(deps: unknown[] = []) {
  const q = useGet<unknown>(`${B}/releases`, deps);
  const releases = useMemo<ReleaseRow[]>(
    () =>
      asArr<Rec>(rec(q.data).releases ?? q.data).map((r) => ({
        id: str(r.id),
        version: str(r.version),
        channel: str(r.channel),
        state: str(r.state ?? r.status),
        summary: str(r.summary),
        raw: r,
      })),
    [q.data],
  );
  return { releases, busy: q.busy && !q.data, err: q.err, reload: q.reload };
}

export function ReleaseSelect({
  value,
  onChange,
  releases,
  label = "Release",
  only,
}: {
  value: string;
  onChange: (v: string) => void;
  releases: ReleaseRow[];
  label?: string;
  only?: string[];
}) {
  const list = only ? releases.filter((r) => only.includes(r.state)) : releases;
  return (
    <Select
      label={label}
      value={value}
      onChange={onChange}
      options={list.map((r) => ({
        id: r.id,
        label: `${r.version} (${words(r.channel || "stable")}, ${words(r.state)})`,
      }))}
      none={list.length ? "Choose a release" : "No release to choose from"}
    />
  );
}
