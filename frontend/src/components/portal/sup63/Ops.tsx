// A63 SUP — keeping the support service healthy: how long attachments are kept, and the numbers behind the service.
// Real routes (under /registry-sup37): GET|POST /attachment-retention, POST /attachment-retention/sweep, GET /analytics, GET /analytics.csv.
import { useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { downloadFrom } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Meter } from "../ui56";
import { Banner, asArr, num, rec, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard } from "../ui60";
import { AutoTable, FactList } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { S } from "./supRoutes";

export function RetentionPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(S.retention, [n]);
  const [normal, setNormal] = useState("");
  const [conf, setConf] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  const sweep = useResult<unknown>();
  const o = rec(q.data);
  const a = whole(normal);
  const b = whole(conf);
  const problem =
    a === null || b === null
      ? "Enter both numbers of days."
      : a < 30 || a > 3650
        ? "Normal attachments are kept 30 to 3650 days."
        : b < a
          ? "Confidential attachments are kept at least as long as normal ones."
          : b > 3650
            ? "At most 3650 days."
            : "";
  const sw = rec(sweep.data);
  return (
    <div className="space-y-4">
      <Banner>
        Files attached to support requests may hold private papers. Keep them as long as needed, and
        no longer.
      </Banner>
      <Section title="How long attachments are kept now">
        <Loaded q={q}>
          {() => (
            <div className="space-y-2">
              <Stats>
                <Stat label="Normal" value={`${num(o.normalDays)} days`} />
                <Stat label="Confidential" value={`${num(o.confidentialDays)} days`} />
                <Stat label="Files held" value={num(o.files ?? o.total)} />
                <Stat
                  label="Past their time"
                  value={num(o.expired ?? o.due)}
                  tone={num(o.expired ?? o.due) ? "warn" : "ok"}
                />
              </Stats>
              <FactList
                data={o}
                skip={["normalDays", "confidentialDays", "files", "total", "expired", "due"]}
              />
            </div>
          )}
        </Loaded>
      </Section>
      <FormCard
        title="Change the times"
        submit="Save the times"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              S.setRetention,
              "POST",
              { normalDays: a, confidentialDays: b },
              "Times saved.",
            )
          ) {
            setNormal("");
            setConf("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <NumBox
          label="Normal attachments"
          value={normal}
          onChange={setNormal}
          min={30}
          max={3650}
          suffix="days"
        />
        <NumBox
          label="Confidential attachments"
          value={conf}
          onChange={setConf}
          min={30}
          max={3650}
          suffix="days"
        />
      </FormCard>
      <Section
        title="Clear out old attachments"
        note="First see what would be deleted. Then run it for real. Deleted files cannot be brought back."
      >
        <div className="flex flex-wrap gap-2">
          <Go busy={sweep.busy} onClick={() => void sweep.run(S.sweep, "POST", { dryRun: true })}>
            See what would be deleted
          </Go>
          <Go
            quiet
            busy={sweep.busy}
            disabled={sweep.data === null || rec(sweep.data).dryRun === false}
            onClick={async () => {
              if (await confirmAction("Delete these attachments for good?"))
                void sweep.run(S.sweep, "POST", { dryRun: false });
            }}
          >
            Delete them now
          </Go>
        </div>
        {sweep.data === null && (
          <p className="text-xs text-ink/60">
            “Delete them now” is off until you have looked at the preview.
          </p>
        )}
        {sweep.err && (
          <p role="alert" className="text-sm text-red-700">
            {sweep.err}
          </p>
        )}
        {sweep.data !== null && (
          <div className="space-y-2">
            <Banner tone={sw.dryRun === false ? "ok" : "warn"}>
              {sw.dryRun === false
                ? `Deleted ${num(sw.deleted ?? sw.count)} file${num(sw.deleted ?? sw.count) === 1 ? "" : "s"}.`
                : `${num(sw.wouldDelete ?? sw.count)} file${num(sw.wouldDelete ?? sw.count) === 1 ? "" : "s"} would be deleted.`}
            </Banner>
            <ResultView data={sw} />
          </div>
        )}
      </Section>
    </div>
  );
}

export function AnalyticsPanel() {
  const [days, setDays] = useState("30");
  const q = useGet<unknown>(`${S.analytics}?days=${whole(days) ?? 30}`, [days]);
  const [err, setErr] = useState("");
  const o = rec(q.data);
  const byCat = asArr<Rec>(o.byCategory ?? o.categories);
  const byTeam = asArr<Rec>(o.byTeam ?? o.teams);
  const trend = asArr<Rec>(o.byDay ?? o.daily);
  const resolvedPct = num(o.resolvedPct ?? o.resolutionRate);
  return (
    <div className="space-y-4">
      <Section
        title="How the support service is doing"
        action={
          <Go
            quiet
            onClick={() =>
              void downloadFrom(
                `${S.analyticsCsv}?days=${whole(days) ?? 30}`,
                `support-analytics-${whole(days) ?? 30}d.csv`,
              ).catch((e) => setErr((e as Error).message))
            }
          >
            Download as a spreadsheet
          </Go>
        }
      >
        <NumBox label="Look back" value={days} onChange={setDays} min={1} max={365} suffix="days" />
        {err && (
          <p role="alert" className="text-sm text-red-700">
            {err}
          </p>
        )}
        <Loaded q={q}>
          {() => (
            <div className="space-y-3">
              <Stats>
                <Stat label="Requests" value={num(o.total ?? o.tickets)} />
                <Stat label="Solved" value={num(o.resolved)} />
                <Stat
                  label="Still open"
                  value={num(o.open)}
                  tone={num(o.open) > 50 ? "warn" : "neutral"}
                />
                <Stat
                  label="Typical first reply"
                  value={
                    o.medianFirstResponseHours !== undefined
                      ? `${Math.round(num(o.medianFirstResponseHours) * 10) / 10} h`
                      : "—"
                  }
                />
                <Stat
                  label="Typical time to solve"
                  value={
                    o.medianResolutionHours !== undefined
                      ? `${Math.round(num(o.medianResolutionHours) * 10) / 10} h`
                      : "—"
                  }
                />
                <Stat label="Chats handed to people" value={num(o.chatHandovers)} />
              </Stats>
              {resolvedPct > 0 && (
                <Meter
                  value={Math.round(resolvedPct)}
                  label={`${Math.round(resolvedPct)}% solved`}
                  tone={resolvedPct < 60 ? "danger" : resolvedPct < 85 ? "warn" : "ok"}
                />
              )}
              {byCat.length > 0 && <AutoTable rows={byCat} caption="By kind of request" max={10} />}
              {byTeam.length > 0 && <AutoTable rows={byTeam} caption="By team" max={10} />}
              {trend.length > 0 && <AutoTable rows={trend} caption="Day by day" max={14} />}
              <FactList
                data={o}
                skip={[
                  "total",
                  "tickets",
                  "resolved",
                  "open",
                  "medianFirstResponseHours",
                  "medianResolutionHours",
                  "chatHandovers",
                  "resolvedPct",
                  "resolutionRate",
                  "byCategory",
                  "categories",
                  "byTeam",
                  "teams",
                  "byDay",
                  "daily",
                ]}
              />
            </div>
          )}
        </Loaded>
      </Section>
    </div>
  );
}
