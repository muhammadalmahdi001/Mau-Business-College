// B9 RIN-003/004/005/013/015 — regulator inspection desk. Managers open time-boxed, non-personal scopes; inspectors see only what the scope allows; every access is logged.
// Routes called: GET /registry-b9-audit/inspection/areas, /inspection/inspectors, /inspection/scopes, POST /inspection/scopes, /inspection/scopes/:id/revoke,
//   GET/POST /inspection/scopes/:id/evidence, GET /inspection/scopes/:id/evidence/:eid/open, /inspection/scopes/:id/policies, /inspection/scopes/:id/policies/:pid/open, /inspection/scopes/:id/log, /inspection/refused
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, day, useAction, useGet, when, words } from "../ui51";
import { Card } from "../ui56";
import { Empty, PageHeader } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Pill, TextArea, TextBox, statusTone } from "./b9ui";

const BASE = "/registry-b9-audit";
type Scope = {
  id: string;
  title: string;
  purpose: string;
  inspector: string;
  areas: string[];
  areaIds: string[];
  startsOn: string;
  endsOn: string;
  state: string;
};
type Area = { id: string; label: string; personal: boolean };
type EvRow = { id: string; title: string; area: string; description: string; url?: string };
type Pol = { id: string; title: string; category: string; version: number; summary: string };

function ScopeEvidence({ s, manager }: { s: Scope; manager: boolean }) {
  const ev = useGet<EvRow[]>(`${BASE}/inspection/scopes/${s.id}/evidence`);
  const pol = useGet<Pol[]>(
    s.areaIds.includes("policies") && !manager
      ? `${BASE}/inspection/scopes/${s.id}/policies`
      : null,
  );
  const [t, setT] = useState("");
  const [a, setA] = useState(s.areaIds.filter((x) => x !== "policies")[0] ?? "");
  const [u, setU] = useState("");
  const [d, setD] = useState("");
  const [opened, setOpened] = useState("");
  const act = useAction(() => {
    setT("");
    setU("");
    setD("");
    ev.reload();
  });
  const open = async (path: string) => {
    setOpened("");
    try {
      const r = await (
        await import("../../../lib/api")
      ).apiFetch<{ title: string; url: string }>(path);
      setOpened(`${r.title}: ${r.url}`);
    } catch (e) {
      setOpened(`Refused: ${(e as Error).message}`);
    }
  };
  return (
    <div className="space-y-3">
      {manager && (
        <Card title="Add a document to the index">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextBox label="Title" value={t} onChange={setT} />
            <SelectField
              label="Area"
              value={a}
              onChange={setA}
              options={s.areaIds.map((x) => ({ id: x, label: words(x) }))}
            />
            <TextBox
              label="Link to the document"
              value={u}
              onChange={setU}
              placeholder="https://…"
            />
            <TextBox label="Description" value={d} onChange={setD} />
          </div>
          <div className="mt-3">
            <ActionButton
              onClick={() =>
                void act.run(
                  `${BASE}/inspection/scopes/${s.id}/evidence`,
                  "POST",
                  { title: t, area: a, url: u, description: d },
                  "Added to the index.",
                )
              }
              disabled={t.trim().length < 3 || !/^https?:\/\//i.test(u)}
              why="Add a title and a link that starts with http(s)://."
              busy={act.busy}
            >
              Add
            </ActionButton>
          </div>
          <Notice msg={act.msg} err={act.err} />
        </Card>
      )}
      <section aria-label="Evidence index">
        <h4 className="mb-1 font-medium">Evidence index</h4>
        <Loaded q={ev} empty={<Empty>Nothing in the index.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>Nothing in the index yet.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((r) => (
                  <li
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-2"
                  >
                    <span>
                      <strong>{r.title}</strong> · {r.area}
                      {r.description ? ` · ${r.description}` : ""}
                    </span>
                    {!manager && (
                      <button
                        type="button"
                        className="min-h-[44px] px-2 text-navy underline"
                        onClick={() =>
                          void open(`${BASE}/inspection/scopes/${s.id}/evidence/${r.id}/open`)
                        }
                      >
                        Open {r.title}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </section>
      {!manager && s.areaIds.includes("policies") && (
        <section aria-label="Approved policies">
          <h4 className="mb-1 font-medium">Approved policies</h4>
          <Loaded q={pol} empty={<Empty>No published policies.</Empty>}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>No published policies.</Empty>
              ) : (
                <ul className="space-y-1 text-sm">
                  {rows.map((p) => (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-2"
                    >
                      <span>
                        <strong>{p.title}</strong> · v{p.version} · {words(p.category)}
                      </span>
                      <button
                        type="button"
                        className="min-h-[44px] px-2 text-navy underline"
                        onClick={() =>
                          void open(`${BASE}/inspection/scopes/${s.id}/policies/${p.id}/open`)
                        }
                      >
                        Open policy {p.title}
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </section>
      )}
      {opened && (
        <p role="status" className="break-all text-sm">
          {opened}
        </p>
      )}
    </div>
  );
}

function AccessLog({ id }: { id: string }) {
  const q = useGet<{ id: string; who: string; action: string; target: string; at: string }[]>(
    `${BASE}/inspection/scopes/${id}/log`,
  );
  return (
    <Loaded q={q} empty={<Empty>No access yet.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No access yet.</Empty>
        ) : (
          <ol className="space-y-1 text-sm" aria-label="Access log">
            {rows.map((r) => (
              <li key={r.id}>
                <span className="text-ink/60">{when(r.at)}</span> — {r.who}: {words(r.action)}
                {r.target ? ` (${r.target})` : ""}
              </li>
            ))}
          </ol>
        )
      }
    </Loaded>
  );
}

function Grant({ onDone }: { onDone: () => void }) {
  const areas = useGet<Area[]>(`${BASE}/inspection/areas`);
  const ins = useGet<{ id: string; name: string }[]>(`${BASE}/inspection/inspectors`);
  const [who, setWho] = useState("");
  const [title, setTitle] = useState("");
  const [purpose, setPurpose] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [s, setS] = useState("");
  const [e, setE] = useState("");
  const act = useAction(() => {
    setTitle("");
    setPurpose("");
    setPicked([]);
    onDone();
  });
  const bad = !who
    ? "Choose the inspector."
    : title.trim().length < 5
      ? "Add a title."
      : purpose.trim().length < 10
        ? "State the purpose."
        : !picked.length
          ? "Choose at least one area."
          : !s || !e
            ? "Set both dates."
            : "";
  return (
    <Card title="Open access for an inspector">
      <div className="space-y-3">
        <Loaded q={ins}>
          {(l) => (
            <SelectField
              label="Inspector"
              value={who}
              onChange={setWho}
              blank="Choose…"
              options={l.map((x) => ({ id: x.id, label: x.name }))}
            />
          )}
        </Loaded>
        <TextBox label="Title" value={title} onChange={setTitle} />
        <TextArea label="Purpose" value={purpose} onChange={setPurpose} rows={2} />
        <Loaded q={areas}>
          {(l) => (
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">Areas</legend>
              {l.map((a) => (
                <label key={a.id} className="flex min-h-[44px] items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    disabled={a.personal}
                    checked={picked.includes(a.id)}
                    onChange={(ev) =>
                      setPicked(
                        ev.target.checked ? [...picked, a.id] : picked.filter((x) => x !== a.id),
                      )
                    }
                  />{" "}
                  {a.label}
                  {a.personal && (
                    <span className="text-xs text-red-700"> (personal data — not allowed)</span>
                  )}
                </label>
              ))}
            </fieldset>
          )}
        </Loaded>
        <div className="grid gap-3 sm:grid-cols-2">
          <DateBox label="Access starts" value={s} onChange={setS} />
          <DateBox
            label="Access ends"
            value={e}
            onChange={setE}
            hint="At most 30 days after the start."
          />
        </div>
        <ActionButton
          onClick={() =>
            void act.run(
              `${BASE}/inspection/scopes`,
              "POST",
              { inspectorId: who, title, purpose, areas: picked, startsOn: s, endsOn: e },
              "Access opened.",
            )
          }
          disabled={!!bad}
          why={bad}
          busy={act.busy}
        >
          Open access
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

function Refused() {
  const q = useGet<{ id: string; who: string; target: string; at: string }[]>(
    `${BASE}/inspection/refused`,
  );
  return (
    <Loaded q={q} empty={<Empty>No refused attempts.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>No refused attempts.</Empty>
        ) : (
          <ul className="space-y-1 text-sm">
            {rows.map((r) => (
              <li key={r.id}>
                {when(r.at)} — {r.who} was refused: {r.target}
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

export default function InspectionDeskScreen({ inspector }: { inspector: boolean }) {
  const [tab, setTab] = useState("scopes");
  const [sel, setSel] = useState("");
  const q = useGet<Scope[]>(`${BASE}/inspection/scopes`);
  const act = useAction(q.reload);
  const tabs = inspector
    ? [{ id: "scopes", label: "My inspections" }]
    : [
        { id: "scopes", label: "Inspections" },
        { id: "grant", label: "Open access" },
        { id: "refused", label: "Refused attempts" },
      ];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Inspection desk"
        intro={
          inspector
            ? "The documents your inspection allows. Everything you open is recorded."
            : "Open time-boxed access for regulators, keep the evidence index, and see exactly what was opened."
        }
      />
      <Tabs label="Inspection desk" value={tab} onChange={setTab} tabs={tabs} />
      <TabPanel id={tab}>
        {tab === "grant" && (
          <Grant
            onDone={() => {
              q.reload();
              setTab("scopes");
            }}
          />
        )}
        {tab === "refused" && <Refused />}
        {tab === "scopes" && (
          <Loaded q={q} empty={<Empty>No inspections.</Empty>}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>No inspections.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((s) => (
                    <li key={s.id} className="border border-line bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium">{s.title}</p>
                          <p className="text-xs text-ink/65">
                            {s.inspector} · {day(s.startsOn)} to {day(s.endsOn)} ·{" "}
                            {s.areas.join(", ")}
                          </p>
                        </div>
                        <span className="flex items-center gap-2">
                          <Pill text={words(s.state)} tone={statusTone(s.state)} />
                          <button
                            type="button"
                            className="min-h-[44px] px-2 text-sm text-navy underline"
                            aria-expanded={sel === s.id}
                            onClick={() => setSel(sel === s.id ? "" : s.id)}
                          >
                            {sel === s.id ? "Close" : "Open"}
                          </button>
                          {!inspector && s.state === "active" && (
                            <ActionButton
                              kind="warn"
                              onClick={() =>
                                void act.run(
                                  `${BASE}/inspection/scopes/${s.id}/revoke`,
                                  "POST",
                                  {},
                                  "Access revoked.",
                                )
                              }
                              busy={act.busy}
                            >
                              Revoke
                            </ActionButton>
                          )}
                        </span>
                      </div>
                      {sel === s.id && (
                        <div className="mt-3 space-y-3 border-t border-line pt-3">
                          <ScopeEvidence s={s} manager={!inspector} />
                          {!inspector && (
                            <section aria-label="Access log">
                              <h4 className="mb-1 font-medium">Access log</h4>
                              <AccessLog id={s.id} />
                            </section>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
      </TabPanel>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}
