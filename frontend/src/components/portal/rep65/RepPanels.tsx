// A65 REP — Regulator returns, learning-activity records, report subscriptions, search insights. Real routes: GET /regulatory-reports/tveta/trainer-credentials,
// GET /regulatory-reports/tveta/programme-enrolment, GET /regulatory-reports/knqa/qualification-outcomes, GET /regulatory-reports/templates, GET /regulatory-reports/batches,
// GET /xapi/statements/mine, GET /xapi/statements/about/:objectId, GET /xapi/export, GET /xapi/summary,
// GET /reports/, POST /reports/subscriptions, DELETE /reports/subscriptions/:id, GET /reports/subscriptions/mine, GET /search/analytics.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, downloadFrom, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, Choose1, nice, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { RR } from "./regulatory-reportsRoutes";
import { XP } from "./xapiRoutes";
import { RP } from "./reportsRoutes";
import { SE } from "./searchRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);

const RETURNS = [
  {
    id: "trainers",
    regulator: "TVETA",
    title: "Trainer credentials",
    about: "Each trainer's licence number, expiry and whether it is valid, missing or expired.",
    path: RR.getTvetaTrainerCredentials,
    file: "tveta-trainer-credentials.csv",
  },
  {
    id: "programmes",
    regulator: "TVETA",
    title: "Programmes and enrolment",
    about: "Each programme with its level, awarding body and current headcount.",
    path: RR.getTvetaProgrammeEnrolment,
    file: "tveta-programme-enrolment.csv",
  },
  {
    id: "outcomes",
    regulator: "KNQA",
    title: "Qualification outcomes",
    about: "Each programme's graduated and active learners.",
    path: RR.getKnqaQualificationOutcomes,
    file: "knqa-qualification-outcomes.csv",
  },
];

export function RegulatorReturnsPanel() {
  const [n, setN] = useState(0);
  const batches = useGet<unknown>(RR.getBatches, [n]);
  const tpl = useGet<unknown>(RR.getTemplates);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const rows = rowsOf(batches.data);
  const last = rec(rec(tpl.data).lastGenerated);
  const get = async (r: (typeof RETURNS)[number]) => {
    setBusy(r.id);
    setErr("");
    try {
      await downloadFrom(r.path, r.file);
      setN((x) => x + 1);
    } catch (e) {
      setErr((e as Error).message || "The file could not be made.");
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="space-y-4">
      <Banner>
        Each download is a fresh file built from today's records, and is logged below as a return
        you generated.
      </Banner>
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      <ul className="grid gap-3 md:grid-cols-3">
        {RETURNS.map((r) => (
          <li key={r.id} className="rounded border border-line bg-white p-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-medium">{r.title}</span>
              <StatusPill status={r.regulator} />
            </div>
            <p className="my-2 text-xs text-ink/70">{r.about}</p>
            {str(last[`${r.regulator}:${r.id}`]) && (
              <p className="text-xs text-ink/60">
                Last made {stamp(str(last[`${r.regulator}:${r.id}`]))}
              </p>
            )}
            <Go busy={busy === r.id} onClick={() => void get(r)}>
              Download as a spreadsheet
            </Go>
          </li>
        ))}
      </ul>
      <Section title="Returns generated so far">
        <Loaded q={batches}>
          {() =>
            rows.length === 0 ? (
              <Empty>No return has been generated yet.</Empty>
            ) : (
              <ul className="space-y-1 text-xs">
                {rows.map((b) => (
                  <li key={str(b.id)} className="rounded border border-line bg-white p-2">
                    {str(b.regulator)} · {nice(str(b.reportType))} · {num(b.recordCount)} rows ·{" "}
                    {stamp(str(b.createdAt))} · {str(rec(b.generatedBy).email)}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function MyActivityPanel() {
  const q = useGet<unknown>(XP.getStatementsMine);
  const rows = rowsOf(q.data);
  return (
    <Loaded q={q}>
      {() =>
        rows.length === 0 ? (
          <Empty>No learning activity has been recorded for you yet.</Empty>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-ink/60">
              The latest {rows.length} things your learning tools recorded about you.
            </p>
            <ul className="space-y-1 text-sm">
              {rows.map((s) => (
                <li
                  key={str(s.id)}
                  className="flex flex-wrap justify-between gap-2 rounded border border-line bg-white p-2"
                >
                  <span>
                    {nice(str(s.verb).split("/").pop() ?? "")} · {str(s.objectName ?? s.objectId)}
                  </span>
                  <span className="text-xs text-ink/60">{stamp(str(s.recordedAt))}</span>
                </li>
              ))}
            </ul>
          </div>
        )
      }
    </Loaded>
  );
}

export function ContentActivityPanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const q = useGet<unknown>(course ? XP.getStatementsAbout(`course:${course}`) : null, [course]);
  const rows = rowsOf(q.data);
  const verbs = new Map<string, number>();
  for (const s of rows)
    verbs.set(
      str(s.verb).split("/").pop() ?? "",
      (verbs.get(str(s.verb).split("/").pop() ?? "") ?? 0) + 1,
    );
  return (
    <div className="space-y-3">
      <Choose1
        label="Course"
        value={course}
        onChange={setCourse}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {course && (
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>Nothing has been recorded about this course yet.</Empty>
            ) : (
              <div className="space-y-2">
                <Tally
                  items={[
                    { k: "Records", v: rows.length },
                    ...[...verbs.entries()].slice(0, 4).map(([k, v]) => ({ k: nice(k), v })),
                  ]}
                />
                <AutoTable
                  rows={rows}
                  caption="Learning activity about this course"
                  only={["verb", "objectId", "recordedAt"]}
                />
              </div>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

export function ActivityExportPanel() {
  const sum = useGet<unknown>(XP.getSummary);
  const [f, setF] = useState({ since: "", until: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const s = rec(sum.data);
  const bad =
    f.since && f.until && f.until < f.since ? "The end date is before the start date." : "";
  const byVerb = Object.entries(rec(s.byVerb));
  return (
    <div className="space-y-4">
      <Loaded q={sum}>
        {() => (
          <div className="space-y-2">
            <Tally
              items={[
                { k: "Records, last 30 days", v: num(s.totalStatements) },
                ...byVerb
                  .slice(0, 4)
                  .map(([k, v]) => ({ k: nice(k.split("/").pop() ?? k), v: num(v) })),
              ]}
            />
          </div>
        )}
      </Loaded>
      <FormCard
        title="Send learning records to another system"
        submit="Download the records"
        busy={busy}
        disabled={!!bad}
        onSubmit={async () => {
          setBusy(true);
          setErr("");
          try {
            const qs = [
              f.since && `since=${new Date(f.since).toISOString()}`,
              f.until && `until=${new Date(`${f.until}T23:59:59`).toISOString()}`,
            ]
              .filter(Boolean)
              .join("&");
            await downloadFrom(`${XP.getExport}${qs ? `?${qs}` : ""}`, "learning-records.json");
          } catch (e) {
            setErr((e as Error).message || "The export did not work.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="text-xs text-ink/60">
          The file follows the standard xAPI format so a learning record store can read it. Learners
          appear only by account number.
        </p>
        {err && (
          <p role="alert" className="text-xs text-red-700">
            {err}
          </p>
        )}
        {bad && <p className="text-xs text-ink/60">Downloading is off because: {bad}</p>}
        <Field
          label="From (optional)"
          type="date"
          value={f.since}
          onChange={(v) => setF({ ...f, since: v })}
        />
        <Field
          label="Until (optional)"
          type="date"
          value={f.until}
          onChange={(v) => setF({ ...f, until: v })}
        />
      </FormCard>
    </div>
  );
}

export function ReportSubscriptionsPanel() {
  const [n, setN] = useState(0);
  const reports = useGet<unknown>(RP.getRoot);
  const mine = useGet<unknown>(RP.getSubscriptionsMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [f, setF] = useState({ reportId: "", frequency: "weekly" });
  const rs = rowsOf(reports.data);
  const ms = rowsOf(mine.data);
  const bad = !f.reportId ? "Choose the report." : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Reports sent to me">
        <Loaded q={mine}>
          {() =>
            ms.length === 0 ? (
              <Empty>You are not subscribed to any report.</Empty>
            ) : (
              <ul className="space-y-2 text-sm">
                {ms.map((m) => (
                  <li
                    key={str(m.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3"
                  >
                    <span>
                      {str(rec(m.report).name)}{" "}
                      <span className="text-xs text-ink/60">
                        {nice(str(m.frequency))}
                        {str(m.lastSentAt) ? ` · last sent ${dayOnly(str(m.lastSentAt))}` : ""}
                      </span>
                    </span>
                    <TwoStep
                      label="Stop sending"
                      sure="Yes, stop"
                      danger
                      onYes={() =>
                        void act.run(
                          RP.deleteSubscriptions(str(m.id)),
                          "DELETE",
                          undefined,
                          "Subscription ended.",
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Get a report regularly"
        submit="Subscribe"
        busy={act.busy}
        disabled={!!bad}
        onSubmit={async () => {
          await act.run(
            RP.postSubscriptions,
            "POST",
            f,
            "Subscribed. Choosing the same report again changes how often it comes.",
          );
        }}
      >
        {bad && <p className="text-xs text-ink/60">Subscribing is off because: {bad}</p>}
        <Loaded q={reports}>
          {() => (
            <Choose1
              label="Report"
              value={f.reportId}
              onChange={(v) => setF({ ...f, reportId: v })}
              options={rs.map((r) => ({ id: str(r.id), label: str(r.name) }))}
              none="Choose a report…"
              wide
            />
          )}
        </Loaded>
        <Select
          label="How often"
          value={f.frequency}
          onChange={(v) => setF({ ...f, frequency: v })}
          options={[
            { id: "daily", label: "Every day" },
            { id: "weekly", label: "Every week" },
            { id: "monthly", label: "Every month" },
          ]}
        />
      </FormCard>
    </div>
  );
}

export function SearchInsightsPanel() {
  const [days, setDays] = useState("30");
  const q = useGet<unknown>(`${SE.getAnalytics}?days=${days}`, [days]);
  const d = rec(q.data);
  return (
    <div className="space-y-3">
      <Segmented
        name="rep-days"
        value={days}
        onChange={setDays}
        options={[
          { id: "7", label: "7 days" },
          { id: "30", label: "30 days" },
          { id: "90", label: "90 days" },
        ]}
      />
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            <Tally items={[{ k: "Searches", v: num(d.total) }]} />
            <div className="grid gap-4 md:grid-cols-2">
              <Section title="What people search for most">
                {rowsOf(d.topTerms).length === 0 ? (
                  <Empty>No searches in this period.</Empty>
                ) : (
                  <AutoTable rows={rowsOf(d.topTerms)} caption="Top searches" />
                )}
              </Section>
              <Section title="Searches that found nothing">
                {rowsOf(d.zeroResultTerms).length === 0 ? (
                  <Empty>Every search found something.</Empty>
                ) : (
                  <AutoTable rows={rowsOf(d.zeroResultTerms)} caption="Searches with no result" />
                )}
              </Section>
            </div>
          </div>
        )}
      </Loaded>
    </div>
  );
}
