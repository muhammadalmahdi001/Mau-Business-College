// A61 SEC37 — how the service defends itself: secure connections, request forgery protection, cookie and content-security settings, request limits, abuse blocking, sign-in timeouts, denial-of-service limits, and the alert inbox.
// Real routes (under /registry-sec37): GET /transport, POST /https, GET|POST /csrf, GET /cookies, GET|POST /csp, GET|POST /rate-limit, GET /abuse, POST /abuse/switch|unblock,
// GET|POST /session-timeouts, GET|POST /dos, GET /alerts?status=, POST /alerts/:id/ack, POST /alerts/sweep.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Figure, FigureRow, TwoStep } from "../ui56";
import { NumberField, Toggle, clip, num, str } from "../ui57";
import { Go, ItemList, Panel, idOf, stampOf } from "../ui59";
import { Aside, FormCard, Select } from "../ui60";
import { FactList, Result, intOr, lines, rowsIn, tx } from "../ui61";

const B = "/registry-sec37";
const Note = ({ a }: { a: { err: string; msg: string } }) => (
  <>
    {a.err && (
      <p role="alert" className="text-sm text-red-700">
        {a.err}
      </p>
    )}
    {a.msg && (
      <p role="status" className="text-sm text-green-800">
        {a.msg}
      </p>
    )}
  </>
);

function Transport() {
  const t = useGet<unknown>(`${B}/transport`);
  const csrf = useGet<unknown>(`${B}/csrf`);
  const ck = useGet<unknown>(`${B}/cookies`);
  const csp = useGet<unknown>(`${B}/csp?days=7`);
  const [https, setHttps] = useState(true);
  const [hsts, setHsts] = useState("180");
  const [sub, setSub] = useState(true);
  const [pre, setPre] = useState(false);
  const [csrfOn, setCsrfOn] = useState(true);
  const [ro, setRo] = useState(false);
  const [conn, setConn] = useState("");
  const [img, setImg] = useState("");
  const act = useAction(() => {
    t.reload();
    csrf.reload();
    csp.reload();
  });
  const days = intOr(hsts);
  const bad =
    (https && (days === null || days < 0 || days > 730)) || (pre && (!sub || (days ?? 0) < 365));
  const cookies = rowsIn(ck.data, "cookies", "checks", "items");
  const violations = rowsIn(csp.data, "top", "violations", "directives");
  return (
    <div className="space-y-4">
      <Aside>
        These settings change how every visitor connects. Change one at a time and check the result.
        A wrong value can lock people out.
      </Aside>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="How secure is the connection now?">
          <Loaded q={t}>{(d) => <FactList data={d} />}</Loaded>
        </Panel>
        <Panel
          title="Cookie self-test"
          note="Checks that the sign-in cookie cannot be read by scripts and is only sent over secure connections."
        >
          <Loaded q={ck}>
            {(d) =>
              cookies.length ? (
                <ul className="space-y-1 text-sm">
                  {cookies.map((c, i) => (
                    <li
                      key={i}
                      className="flex items-center justify-between border border-line p-2"
                    >
                      <span>{tx(c, "name", "check", "label")}</span>
                      <Result
                        ok={c.ok === true || c.pass === true}
                        yes="Good"
                        no="Needs attention"
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <FactList data={d} />
              )
            }
          </Loaded>
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="Secure connections (HTTPS)"
          submit="Save"
          busy={act.busy}
          disabled={bad}
          onSubmit={() =>
            act.run(
              `${B}/https`,
              "POST",
              { enabled: https, hstsDays: days ?? 0, subdomains: sub, preload: pre },
              "Saved.",
            )
          }
        >
          <Toggle label="Require HTTPS" on={https} onChange={setHttps} />
          <NumberField
            label="Browsers remember to use HTTPS for"
            suffix="days"
            value={hsts}
            onChange={setHsts}
            min={0}
            max={730}
          />
          <Toggle label="Include every sub-domain" on={sub} onChange={setSub} />
          <Toggle
            label="Ask browsers to preload this rule"
            on={pre}
            onChange={setPre}
            hint="Hard to undo. Needs at least 365 days and sub-domains."
          />
          {bad && (
            <p className="text-xs text-red-700">
              {pre
                ? "Preloading needs sub-domains and at least 365 days."
                : "Choose 0 to 730 days."}
            </p>
          )}
        </FormCard>
        <div className="space-y-4">
          <FormCard
            title="Request forgery protection"
            submit="Save"
            busy={act.busy}
            onSubmit={() => act.run(`${B}/csrf`, "POST", { on: csrfOn }, "Saved.")}
          >
            <Toggle label="Protection is on" on={csrfOn} onChange={setCsrfOn} />
            <Loaded q={csrf}>{(d) => <FactList data={d} />}</Loaded>
          </FormCard>
          <FormCard
            title="Content security"
            submit="Save"
            busy={act.busy}
            onSubmit={() =>
              act.run(
                `${B}/csp`,
                "POST",
                { reportOnly: ro, extraConnect: lines(conn), extraImg: lines(img) },
                "Saved.",
              )
            }
          >
            <Toggle
              label="Report only (do not block)"
              on={ro}
              onChange={setRo}
              hint="Use this first when you add a source; blocked things are listed below."
            />
            <Field
              label="Extra sites the pages may call (one per line)"
              area
              rows={2}
              value={conn}
              onChange={setConn}
            />
            <Field
              label="Extra sites images may come from (one per line)"
              area
              rows={2}
              value={img}
              onChange={setImg}
            />
          </FormCard>
        </div>
      </div>
      <Panel title="What content security blocked in the last 7 days">
        <Loaded q={csp}>
          {() =>
            violations.length ? (
              <ul className="space-y-1 text-sm">
                {violations.map((v, i) => (
                  <li key={i} className="flex justify-between border border-line p-2">
                    <span>{clip(tx(v, "directive", "blocked", "uri"), 90)}</span>
                    <span className="tabular-nums">{num(v.count ?? v.n)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-forest">Nothing was blocked.</p>
            )
          }
        </Loaded>
        <Note a={act} />
      </Panel>
    </div>
  );
}

const CLASSES = [
  { id: "auth", label: "Signing in" },
  { id: "write", label: "Saving changes" },
  { id: "read", label: "Reading pages" },
  { id: "export", label: "Exports" },
  { id: "public", label: "Public pages" },
];
function Limits() {
  const rate = useGet<unknown>(`${B}/rate-limit`);
  const abuse = useGet<unknown>(`${B}/abuse`);
  const dos = useGet<unknown>(`${B}/dos`);
  const [enabled, setEnabled] = useState(true);
  const [lim, setLim] = useState<Record<string, { max: string; windowSec: string }>>({
    auth: { max: "10", windowSec: "60" },
    write: { max: "120", windowSec: "60" },
    read: { max: "600", windowSec: "60" },
    export: { max: "10", windowSec: "60" },
    public: { max: "120", windowSec: "60" },
  });
  const [on, setOn] = useState(true);
  const [key, setKey] = useState("");
  const [d, setD] = useState({
    maxInFlight: "200",
    headersTimeoutMs: "15000",
    requestTimeoutMs: "60000",
    keepAliveTimeoutMs: "5000",
    authBodyKb: "16",
    defaultBodyMb: "2",
  });
  const act = useAction(() => {
    rate.reload();
    abuse.reload();
    dos.reload();
  });
  const limitBody = Object.fromEntries(
    CLASSES.map((c) => [
      c.id,
      { max: intOr(lim[c.id].max), windowSec: intOr(lim[c.id].windowSec) },
    ]),
  );
  const limBad = CLASSES.some(
    (c) => (intOr(lim[c.id].max) ?? 0) < 1 || (intOr(lim[c.id].windowSec) ?? 0) < 1,
  );
  const dosBad =
    Object.values(d).some((v) => (intOr(v) ?? 0) < 1) ||
    (intOr(d.authBodyKb) ?? 0) > 256 ||
    (intOr(d.defaultBodyMb) ?? 0) > 25;
  const blocked = rowsIn(abuse.data, "blocked", "keys", "items");
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="How many requests are allowed"
          note="The most requests one visitor may make in a time window."
          submit="Save the limits"
          busy={act.busy}
          disabled={limBad}
          onSubmit={() =>
            act.run(`${B}/rate-limit`, "POST", { enabled, limits: limitBody }, "Limits saved.")
          }
        >
          <Toggle label="Limits are on" on={enabled} onChange={setEnabled} />
          {CLASSES.map((c) => (
            <div key={c.id} className="grid grid-cols-[1fr_6rem_6rem] items-end gap-2">
              <span className="pb-2 text-sm">{c.label}</span>
              <NumberField
                label="Requests"
                value={lim[c.id].max}
                onChange={(v) => setLim({ ...lim, [c.id]: { ...lim[c.id], max: v } })}
                min={1}
              />
              <NumberField
                label="Seconds"
                value={lim[c.id].windowSec}
                onChange={(v) => setLim({ ...lim, [c.id]: { ...lim[c.id], windowSec: v } })}
                min={1}
              />
            </div>
          ))}
          {limBad && <p className="text-xs text-red-700">Every value must be at least 1.</p>}
        </FormCard>
        <Panel title="Current use">
          <Loaded q={rate}>{(x) => <FactList data={x} />}</Loaded>
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Abuse blocking"
          note="A visitor who keeps breaking the limits is blocked for a while."
        >
          <Toggle label="Blocking is on" on={on} onChange={setOn} />
          <Go
            quiet
            busy={act.busy}
            onClick={() => act.run(`${B}/abuse/switch`, "POST", { on }, "Saved.")}
          >
            Save
          </Go>
          <Loaded q={abuse}>
            {() => (
              <>
                <FigureRow>
                  <Figure label="Blocked now" value={blocked.length} />
                </FigureRow>
                <ItemList
                  rows={blocked}
                  empty="Nobody is blocked."
                  title={(r) => tx(r, "key", "address", "ip")}
                  status={() => ""}
                  meta={(r) => [
                    { k: "Until", v: stampOf(r.until ?? r.blockedUntil) },
                    { k: "Hits", v: String(num(r.hits ?? r.count) || "") },
                  ]}
                  actions={(r) => (
                    <TwoStep
                      label="Unblock"
                      sure="Yes, unblock"
                      onYes={() =>
                        act.run(
                          `${B}/abuse/unblock`,
                          "POST",
                          { key: tx(r, "key", "address", "ip") },
                          "Unblocked.",
                        )
                      }
                    />
                  )}
                />
              </>
            )}
          </Loaded>
          <div className="flex items-end gap-2">
            <Field label="Unblock by address" value={key} onChange={setKey} max={80} />
            <Go
              quiet
              busy={act.busy}
              disabled={key.trim().length < 3}
              onClick={() =>
                act.run(`${B}/abuse/unblock`, "POST", { key: key.trim() }, "Unblocked.")
              }
            >
              Unblock
            </Go>
          </div>
        </Panel>
        <FormCard
          title="Flood protection"
          note="Limits on how many requests the server handles at once and how long it waits for slow ones."
          submit="Save"
          busy={act.busy}
          disabled={dosBad}
          onSubmit={() =>
            act.run(
              `${B}/dos`,
              "POST",
              Object.fromEntries(Object.entries(d).map(([k, v]) => [k, intOr(v)])),
              "Saved.",
            )
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField
              label="Requests at once"
              value={d.maxInFlight}
              onChange={(v) => setD({ ...d, maxInFlight: v })}
              min={1}
            />
            <NumberField
              label="Wait for headers (ms)"
              value={d.headersTimeoutMs}
              onChange={(v) => setD({ ...d, headersTimeoutMs: v })}
              min={1}
            />
            <NumberField
              label="Wait for a request (ms)"
              value={d.requestTimeoutMs}
              onChange={(v) => setD({ ...d, requestTimeoutMs: v })}
              min={1}
            />
            <NumberField
              label="Keep a connection (ms)"
              value={d.keepAliveTimeoutMs}
              onChange={(v) => setD({ ...d, keepAliveTimeoutMs: v })}
              min={1}
            />
            <NumberField
              label="Largest sign-in request (KB)"
              value={d.authBodyKb}
              onChange={(v) => setD({ ...d, authBodyKb: v })}
              min={1}
              max={256}
            />
            <NumberField
              label="Largest other request (MB)"
              value={d.defaultBodyMb}
              onChange={(v) => setD({ ...d, defaultBodyMb: v })}
              min={1}
              max={25}
            />
          </div>
          <Loaded q={dos}>{(x) => <FactList data={x} title="In force now" />}</Loaded>
        </FormCard>
      </div>
      <Note a={act} />
    </div>
  );
}

function Timeouts() {
  const q = useGet<unknown>(`${B}/session-timeouts`);
  const [t, setT] = useState({
    absoluteMinutes: "720",
    idleMinutes: "30",
    privilegedAbsoluteMinutes: "240",
  });
  const act = useAction(q.reload);
  const a = intOr(t.absoluteMinutes) ?? 0,
    i = intOr(t.idleMinutes) ?? 0,
    p = intOr(t.privilegedAbsoluteMinutes) ?? 0;
  const problem =
    i < 1 || a < 1 || p < 1
      ? "Every value must be at least 1 minute."
      : i > a
        ? "The idle time cannot be longer than the whole session."
        : p > a
          ? "Staff with extra powers should not get longer sessions than everyone else."
          : "";
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <FormCard
        title="Sign in timeouts"
        note="How long someone stays signed in."
        submit="Save"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={() =>
          act.run(
            `${B}/session-timeouts`,
            "POST",
            { absoluteMinutes: a, idleMinutes: i, privilegedAbsoluteMinutes: p },
            "Saved. It applies to new sign-ins.",
          )
        }
      >
        <NumberField
          label="Longest a session can last"
          suffix="minutes"
          value={t.absoluteMinutes}
          onChange={(v) => setT({ ...t, absoluteMinutes: v })}
          min={1}
        />
        <NumberField
          label="Signed out after no activity for"
          suffix="minutes"
          value={t.idleMinutes}
          onChange={(v) => setT({ ...t, idleMinutes: v })}
          min={1}
        />
        <NumberField
          label="Longest session for staff with extra powers"
          suffix="minutes"
          value={t.privilegedAbsoluteMinutes}
          onChange={(v) => setT({ ...t, privilegedAbsoluteMinutes: v })}
          min={1}
        />
        {problem && <p className="text-xs text-red-700">{problem}</p>}
      </FormCard>
      <Panel title="In force now">
        <Loaded q={q}>{(d) => <FactList data={d} />}</Loaded>
      </Panel>
    </div>
  );
}

function Alerts() {
  const [status, setStatus] = useState("open");
  const q = useGet<unknown>(`${B}/alerts?status=${status}`, [status]);
  const act = useAction(q.reload);
  const rows = rowsIn(q.data, "alerts", "items");
  return (
    <Panel
      title="Security alerts"
      action={
        <Go
          quiet
          busy={act.busy}
          onClick={() => act.run(`${B}/alerts/sweep`, "POST", undefined, "Checked for new alerts.")}
        >
          Check now
        </Go>
      }
    >
      <Select
        label="Show"
        value={status}
        onChange={setStatus}
        options={[
          { id: "open", label: "Open" },
          { id: "acknowledged", label: "Acknowledged" },
          { id: "closed", label: "Closed" },
        ]}
      />
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No alerts."
            tone={(r) =>
              str(r.severity) === "critical" || str(r.severity) === "high" ? "danger" : undefined
            }
            title={(r) => tx(r, "title", "kind", "rule")}
            status={(r) => tx(r, "severity")}
            meta={(r) => [
              { k: "What", v: clip(tx(r, "detail", "message"), 160) },
              { k: "Raised", v: stampOf(r.createdAt) },
              { k: "Seen by", v: tx(r, "ackedByName") },
            ]}
            actions={(r) =>
              str(r.status) !== "closed" && (
                <>
                  {str(r.status) === "open" && (
                    <Go
                      quiet
                      busy={act.busy}
                      onClick={() =>
                        act.run(
                          `${B}/alerts/${idOf(r)}/ack`,
                          "POST",
                          { close: false },
                          "Acknowledged.",
                        )
                      }
                    >
                      I have seen it
                    </Go>
                  )}
                  <Go
                    busy={act.busy}
                    onClick={() =>
                      act.run(`${B}/alerts/${idOf(r)}/ack`, "POST", { close: true }, "Closed.")
                    }
                  >
                    Close it
                  </Go>
                </>
              )
            }
          />
        )}
      </Loaded>
      <Note a={act} />
    </Panel>
  );
}

const PARTS = [
  { id: "transport", label: "Connections and content" },
  { id: "limits", label: "Limits and blocking" },
  { id: "timeouts", label: "Sign in timeouts" },
  { id: "alerts", label: "Alerts" },
];
export default function SecNetwork() {
  const [part, setPart] = useState("alerts");
  return (
    <div className="space-y-5">
      <Select label="Work on" value={part} onChange={setPart} options={PARTS} />
      {part === "transport" && <Transport />}
      {part === "limits" && <Limits />}
      {part === "timeouts" && <Timeouts />}
      {part === "alerts" && <Alerts />}
    </div>
  );
}
