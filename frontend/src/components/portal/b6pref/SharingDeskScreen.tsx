// B6 EMP-011 data-sharing notices and authorisation (staff side).
// Routes called: GET /registry-b6-pref/sharing/options, /sharing/notices, /sharing/pending-acknowledgements, /sharing/placements;
// POST /sharing/notices, /sharing/notices/:id/publish|discard, /sharing/placements/:id/authorise, /sharing/authorisations/:id/revoke
import { useState } from "react";
import { Loaded, Tabs, TabPanel, useGet, day, when } from "../ui51";
import { Card, Field, Figure, FigureRow, TwoStep } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, DateBox } from "../b3shared";
import { Item, Ticks, dateOnly, useDo, ReasonAction } from "../b6shared/b6kit";

const BASE = "/registry-b6-pref";
type Cat = { id: string; label: string; why: string; needsStarted?: boolean };
type Opts = {
  categories: Cat[];
  neverShared: string[];
  canDraft: boolean;
  canApprove: boolean;
  canAuthorise: boolean;
};
type Notice = {
  id: string;
  version: number;
  title: string;
  body: string;
  categories: Cat[];
  status: string;
  createdBy: string;
  approvedBy: string;
  publishedAt: string | null;
  acknowledgedBy: number;
};
type Pl = {
  id: string;
  student: string;
  studentNumber: string;
  employer: string;
  status: string;
  startDate: string;
  endDate: string;
  employerAccepted: boolean;
  shared: string[];
  activeAuthId: string | null;
  defaultExpiry: string;
};

export default function SharingDeskScreen() {
  const opts = useGet<Opts>(`${BASE}/sharing/options`);
  const [tab, setTab] = useState("authorise");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Employer data sharing"
        intro="Employers see a trainee's details only for the categories listed in the current notice, only after they accept it, and only until the date you set."
      />
      <Loaded q={opts}>
        {(o) => (
          <>
            <Tabs
              label="Data sharing"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "authorise", label: "Placements" },
                { id: "notices", label: "Notices" },
                { id: "pending", label: "Employers yet to accept" },
              ]}
            />
            <TabPanel id={tab}>
              {tab === "authorise" ? (
                <Placements o={o} />
              ) : tab === "notices" ? (
                <Notices o={o} />
              ) : (
                <Pending />
              )}
            </TabPanel>
          </>
        )}
      </Loaded>
    </div>
  );
}
function Pending() {
  const q = useGet<{
    notice: { version: number } | null;
    items: { id: string; name: string; sector: string | null; openPlacements: number }[];
  }>(`${BASE}/sharing/pending-acknowledgements`);
  return (
    <Loaded q={q}>
      {(d) =>
        !d.notice ? (
          <Banner tone="warn">No notice is published yet. Publish one under Notices.</Banner>
        ) : d.items.length === 0 ? (
          <Banner tone="ok">Every employer has accepted version {d.notice.version}.</Banner>
        ) : (
          <DataTable
            caption={`Employers who have not accepted version ${d.notice.version}`}
            rows={d.items}
            rowKey={(e) => e.id}
            columns={[
              { key: "n", head: "Employer", cell: (e) => e.name, sort: (e) => e.name },
              { key: "s", head: "Sector", cell: (e) => e.sector ?? "—" },
              {
                key: "p",
                head: "Open placements",
                cell: (e) => e.openPlacements,
                align: "right",
                sort: (e) => e.openPlacements,
              },
            ]}
            initialSort={{ key: "p", dir: -1 }}
          />
        )
      }
    </Loaded>
  );
}
function Notices({ o }: { o: Opts }) {
  const q = useGet<{ items: Notice[]; employers: number }>(`${BASE}/sharing/notices`);
  const act = useDo(q.reload);
  const [nw, setNw] = useState(false);
  return (
    <div className="space-y-3">
      {act.view}
      {o.canDraft && (
        <div className="flex justify-end">
          <ActionButton kind="plain" onClick={() => setNw(!nw)}>
            {nw ? "Close" : "Draft a new version"}
          </ActionButton>
        </div>
      )}
      {nw && (
        <Draft
          o={o}
          onDone={() => {
            setNw(false);
            q.reload();
          }}
        />
      )}
      <Loaded q={q}>
        {(d) => (
          <>
            {d.items.length === 0 && <Empty>No notice yet. Draft the first version.</Empty>}
            {d.items.map((n) => (
              <Item
                key={n.id}
                title={`Version ${n.version}: ${n.title}`}
                sub={`Drafted by ${n.createdBy}${n.approvedBy ? ` · published by ${n.approvedBy} on ${day(n.publishedAt)}` : ""}`}
                badges={
                  <>
                    <ToneBadge
                      text={
                        n.status === "published"
                          ? "Current"
                          : n.status[0].toUpperCase() + n.status.slice(1)
                      }
                      tone={
                        n.status === "published" ? "ok" : n.status === "draft" ? "warn" : "neutral"
                      }
                    />
                    {n.status === "published" && (
                      <ToneBadge
                        text={`${n.acknowledgedBy} of ${d.employers} accepted`}
                        tone="neutral"
                      />
                    )}
                  </>
                }
                actions={
                  n.status === "draft" ? (
                    <>
                      {o.canApprove && (
                        <TwoStep
                          label="Publish"
                          sure="Yes, publish and tell employers"
                          onYes={() =>
                            void act.run(
                              `${BASE}/sharing/notices/${n.id}/publish`,
                              "POST",
                              {},
                              "Published. Employers were notified.",
                            )
                          }
                        />
                      )}
                      {o.canDraft && (
                        <TwoStep
                          danger
                          label="Discard"
                          sure="Yes, discard"
                          onYes={() =>
                            void act.run(
                              `${BASE}/sharing/notices/${n.id}/discard`,
                              "POST",
                              {},
                              "Discarded.",
                            )
                          }
                        />
                      )}
                    </>
                  ) : undefined
                }
              >
                <p className="whitespace-pre-wrap">{n.body}</p>
                <ul className="list-disc pl-5">
                  {n.categories.map((c) => (
                    <li key={c.id}>
                      <strong>{c.label}</strong>: {c.why}
                    </li>
                  ))}
                </ul>
              </Item>
            ))}
          </>
        )}
      </Loaded>
    </div>
  );
}
function Draft({ o, onDone }: { o: Opts; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [why, setWhy] = useState<Record<string, string>>({});
  const act = useDo(onDone);
  const cats = o.categories.filter((c) => picked.includes(c.id));
  const problem =
    title.trim().length < 8
      ? "Give it a title of at least 8 characters."
      : body.trim().length < 200
        ? `Explain what is shared, why, for how long and the person's rights, in at least 200 characters (${body.trim().length} so far).`
        : !cats.length
          ? "Choose at least one category."
          : cats.some((c) => (why[c.id] ?? c.why).trim().length < 10)
            ? "Say why each category is shared."
            : "";
  return (
    <Card title="Draft a notice">
      {act.view}
      <Field label="Title" value={title} onChange={setTitle} max={200} />
      <Field label="Notice text" area rows={7} value={body} onChange={setBody} max={8000} />
      <Ticks
        label="What may the college show an employer?"
        options={o.categories.map((c) => ({
          id: c.id,
          label: c.label,
          hint: c.needsStarted ? "Only once the placement has started." : undefined,
        }))}
        value={picked}
        onChange={setPicked}
      />
      {cats.map((c) => (
        <Field
          key={c.id}
          label={`Why "${c.label}" is shared`}
          value={why[c.id] ?? c.why}
          onChange={(v) => setWhy({ ...why, [c.id]: v })}
        />
      ))}
      <Banner title="Never shared, whatever the notice says">{o.neverShared.join("; ")}.</Banner>
      <ActionButton
        busy={act.busy}
        disabled={!!problem}
        why={problem}
        onClick={() =>
          void act.run(
            `${BASE}/sharing/notices`,
            "POST",
            {
              title,
              body,
              categories: cats.map((c) => ({ id: c.id, label: c.label, why: why[c.id] ?? c.why })),
            },
            "Draft saved. Someone else must publish it.",
          )
        }
      >
        Save draft
      </ActionButton>
    </Card>
  );
}
function Placements({ o }: { o: Opts }) {
  const q = useGet<{
    notice: { id: string; version: number; categories: Cat[] } | null;
    items: Pl[];
  }>(`${BASE}/sharing/placements`);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <Loaded q={q}>
      {(d) => {
        const cur = d.items.find((p) => p.id === sel);
        const cols: Column<Pl>[] = [
          {
            key: "s",
            head: "Trainee",
            cell: (p) => (
              <button
                type="button"
                className="min-h-[44px] text-left underline"
                onClick={() => setSel(sel === p.id ? null : p.id)}
              >
                {p.student}
                <br />
                <span className="text-xs no-underline">{p.studentNumber}</span>
              </button>
            ),
            sort: (p) => p.student,
          },
          { key: "e", head: "Employer", cell: (p) => p.employer, sort: (p) => p.employer },
          { key: "d", head: "Placement", cell: (p) => `${day(p.startDate)} to ${day(p.endDate)}` },
          {
            key: "a",
            head: "Employer accepted notice",
            cell: (p) => (
              <ToneBadge
                text={p.employerAccepted ? "Yes" : "Not yet"}
                tone={p.employerAccepted ? "ok" : "warn"}
              />
            ),
          },
          {
            key: "h",
            head: "Sharing now",
            cell: (p) => (p.shared.length ? p.shared.join(", ") : "Nothing"),
          },
        ];
        return (
          <div className="space-y-3">
            {!d.notice && (
              <Banner tone="warn">No notice is published, so nothing can be shared yet.</Banner>
            )}
            <FigureRow>
              <Figure label="Placements" value={d.items.length} />
              <Figure
                label="Sharing something"
                value={d.items.filter((p) => p.shared.length).length}
              />
              <Figure
                label="Employer has not accepted"
                value={d.items.filter((p) => !p.employerAccepted).length}
                tone="warn"
              />
            </FigureRow>
            <DataTable
              caption="Placements"
              columns={cols}
              rows={d.items}
              rowKey={(p) => p.id}
              empty="No placements."
            />
            {cur && d.notice && (
              <Authorise
                key={cur.id}
                p={cur}
                cats={d.notice.categories}
                canAuthorise={o.canAuthorise}
                onDone={q.reload}
              />
            )}
          </div>
        );
      }}
    </Loaded>
  );
}
function Authorise({
  p,
  cats,
  canAuthorise,
  onDone,
}: {
  p: Pl;
  cats: Cat[];
  canAuthorise: boolean;
  onDone: () => void;
}) {
  const [picked, setPicked] = useState<string[]>(["contact"]);
  const [until, setUntil] = useState(p.defaultExpiry.slice(0, 10));
  const act = useDo(onDone);
  const why = !canAuthorise
    ? "Only the attachment officer can authorise sharing."
    : !p.employerAccepted
      ? "The employer must accept the current notice first."
      : !picked.length
        ? "Choose at least one category."
        : "";
  return (
    <Item
      title={`Share ${p.student}'s details with ${p.employer}`}
      sub={`Placement ${day(p.startDate)} to ${day(p.endDate)} · ${p.status}`}
    >
      {act.view}
      <Ticks
        label="Categories"
        options={cats.map((c) => ({ id: c.id, label: c.label, hint: c.why }))}
        value={picked}
        onChange={setPicked}
      />
      <DateBox
        label="Sharing ends on"
        value={until}
        onChange={setUntil}
        hint="At most 30 days after the placement ends."
      />
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/sharing/placements/${p.id}/authorise`,
              "POST",
              { categories: picked, expiresAt: dateOnly(until) },
              "Sharing authorised.",
            )
          }
        >
          Authorise sharing
        </ActionButton>
        {p.activeAuthId && canAuthorise && (
          <ReasonAction
            label="Withdraw current sharing"
            placeholder="Why is sharing being withdrawn?"
            busy={act.busy}
            onGo={(r) =>
              void act.run(
                `${BASE}/sharing/authorisations/${p.activeAuthId}/revoke`,
                "POST",
                { reason: r },
                "Withdrawn.",
              )
            }
          />
        )}
      </div>
      <Hint>
        Last updated {when(new Date().toISOString())}. The employer sees only these categories, and
        only for their assigned trainees.
      </Hint>
    </Item>
  );
}
