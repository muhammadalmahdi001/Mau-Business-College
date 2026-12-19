// B3 BRD-020 — who has opened and downloaded a published board pack, and who has not looked yet.
// Routes called: GET /registry-b3-governance/board-access/packs, /board-access/packs/:id
import { useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Card, Figure, FigureRow, Meter } from "../ui56";
import { Banner, DataTable, Empty, PageHeader } from "../ui57";
import { SelectField } from "../b3shared";

const BASE = "/registry-b3-governance";
type Summary = {
  pack: { title: string; version: number; status: string };
  expected: number;
  opened: number;
  coveragePct: number;
  notOpened: string[];
  readers: {
    name: string;
    views: number;
    downloads: number;
    documents: number;
    lastAt: string | null;
  }[];
  untouched: string[];
};

export default function BoardAccessScreen() {
  const packs = useGet<{ id: string; label: string }[]>(`${BASE}/board-access/packs`);
  const [id, setId] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Board pack access history"
        intro="See whether board members have opened a pack and taken copies of its documents, so the chair knows who still needs a reminder."
      />
      <Loaded q={packs} empty={<Empty>No pack has been published.</Empty>}>
        {(p) =>
          p.length === 0 ? (
            <Empty>No pack has been published.</Empty>
          ) : (
            <SelectField
              label="Board pack"
              value={id}
              onChange={setId}
              blank="Choose a pack…"
              options={p}
            />
          )
        }
      </Loaded>
      {id && <Detail key={id} id={id} />}
    </div>
  );
}

function Detail({ id }: { id: string }) {
  const q = useGet<Summary>(`${BASE}/board-access/packs/${id}`, [id]);
  return (
    <Loaded q={q}>
      {(s) => (
        <>
          <FigureRow>
            <Figure label="Board members" value={s.expected} />
            <Figure label="Have opened it" value={s.opened} tone="ok" />
            <Figure label="Coverage" value={`${s.coveragePct}%`} />
          </FigureRow>
          <Meter
            label={`${s.opened} of ${s.expected} have opened the pack`}
            value={s.coveragePct}
          />
          {s.notOpened.length > 0 ? (
            <Banner tone="warn" title="Not opened yet">
              {s.notOpened.join(", ")}
            </Banner>
          ) : (
            <Banner tone="ok" title="Everyone has opened it">
              Every board member has looked at this pack.
            </Banner>
          )}
          <Card title="Readers">
            <DataTable
              caption="Pack readers"
              rows={s.readers}
              rowKey={(r) => r.name}
              empty="Nobody has opened it."
              columns={[
                { key: "n", head: "Reader", cell: (r) => r.name, sort: (r) => r.name },
                {
                  key: "v",
                  head: "Openings",
                  cell: (r) => r.views,
                  align: "right",
                  sort: (r) => r.views,
                },
                {
                  key: "d",
                  head: "Downloads",
                  cell: (r) => r.downloads,
                  align: "right",
                  sort: (r) => r.downloads,
                },
                { key: "c", head: "Different documents", cell: (r) => r.documents, align: "right" },
                {
                  key: "l",
                  head: "Last seen",
                  cell: (r) => (r.lastAt ? when(r.lastAt) : "—"),
                  sort: (r) => r.lastAt ?? "",
                },
              ]}
            />
          </Card>
          {s.untouched.length > 0 && (
            <Card title="Documents nobody has downloaded">
              <ul className="list-disc pl-5 text-sm">
                {s.untouched.map((u) => (
                  <li key={u}>{u}</li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </Loaded>
  );
}
