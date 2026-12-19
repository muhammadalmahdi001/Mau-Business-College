// A65 LIB — Library-wide settings and mapping: how references are written, which learning outcomes the library covers, and signing in to partner library services.
// Real routes (under /registry-lib): GET|POST /citation-style, GET /outcome-map/unit/:id, GET /outcome-map/outcome/:id, POST /outcome-map, POST /outcome-map/remove, POST /sso/ticket, POST /sso/verify.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { StatusPill, TwoStep } from "../ui56";
import { Banner, Empty, asArr, bool, num, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, useCourseList, useUnitOptions } from "../ui61";
import { Section, useResult } from "../ui62";
import { CopyButton } from "../ui58";
import { L } from "./libRoutes";
import { ResourceFinder, type Found } from "./LibResource";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const STYLES = [
  { id: "apa", label: "APA" },
  { id: "mla", label: "MLA" },
  { id: "harvard", label: "Harvard" },
];

export function CitationStylePanel() {
  const cfg = useGet<unknown>(L.getCitationStyle);
  const act = useAction(cfg.reload);
  const courses = useCourseList();
  const [style, setStyle] = useState("apa");
  const [courseId, setCourseId] = useState("");
  const rows = rowsOf(cfg.data, "items", "styles", "config");
  const nameOfCourse = (id: string) => courses.options.find((c) => c.id === id)?.label ?? id;
  return (
    <div className="space-y-4">
      <Banner>
        Every reference the library prints follows one style. Set a college default, and a different
        style for any course that needs it.
      </Banner>
      <Section title="Current choices">
        <Loaded q={cfg}>
          {() =>
            rows.length === 0 ? (
              <Empty>No style has been set; the built-in default applies.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((r, i) => (
                  <li
                    key={str(r.id) || i}
                    className="flex justify-between rounded border border-line bg-white p-2"
                  >
                    <span>
                      {str(r.courseId) ? nameOfCourse(str(r.courseId)) : "Whole college (default)"}
                    </span>
                    <b>{str(r.style).toUpperCase()}</b>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Set a style"
        submit="Save the style"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        onSubmit={() =>
          act.run(
            L.postCitationStyle,
            "POST",
            { style, courseId: courseId || null },
            "Style saved.",
          )
        }
      >
        <Select label="Style" value={style} onChange={setStyle} options={STYLES} />
        <Select
          label="Applies to"
          value={courseId}
          onChange={setCourseId}
          none="The whole college"
          options={courses.options}
        />
      </FormCard>
    </div>
  );
}

export function OutcomeCoveragePanel() {
  const units = useUnitOptions();
  const [unitId, setUnitId] = useState("");
  const [n, setN] = useState(0);
  const cov = useGet<unknown>(unitId ? L.getOutcomeMapUnit(unitId) : null, [unitId, n]);
  const [outcomeId, setOutcomeId] = useState("");
  const linked = useGet<unknown>(outcomeId ? L.getOutcomeMapOutcome(outcomeId) : null, [
    outcomeId,
    n,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const [res, setRes] = useState<Found | null>(null);
  const [strength, setStrength] = useState("supporting");
  const rows = rowsOf(cov.data, "items", "outcomes");
  const covered = rows.filter(
    (r) => num(r.resources ?? r.count ?? r.resourceCount) > 0 || bool(r.covered),
  ).length;
  const attached = rowsOf(linked.data, "items", "resources");
  return (
    <div className="space-y-4">
      <Banner>
        Link library resources to the learning outcomes they help with, so trainers can see which
        outcomes have no reading at all.
      </Banner>
      <Choose1
        label="Unit"
        value={unitId}
        onChange={(v) => {
          setUnitId(v);
          setOutcomeId("");
        }}
        options={units.options}
        none={units.busy ? "Loading…" : "Choose a unit…"}
        wide
      />
      {unitId && (
        <Loaded q={cov}>
          {() =>
            rows.length === 0 ? (
              <Empty>This unit has no learning outcomes yet.</Empty>
            ) : (
              <>
                <Tally
                  items={[
                    { k: "Outcomes", v: rows.length },
                    {
                      k: "With resources",
                      v: covered,
                      tone: covered === rows.length ? "ok" : "warn",
                    },
                    {
                      k: "With none",
                      v: rows.length - covered,
                      tone: rows.length - covered ? "warn" : "ok",
                    },
                  ]}
                />
                <ul className="space-y-2">
                  {rows.map((o) => {
                    const k = num(o.resources ?? o.count ?? o.resourceCount);
                    return (
                      <li key={str(o.id) || str(o.outcomeId)}>
                        <button
                          type="button"
                          aria-pressed={outcomeId === (str(o.id) || str(o.outcomeId))}
                          onClick={() => setOutcomeId(str(o.id) || str(o.outcomeId))}
                          className={`min-h-[44px] w-full rounded border p-3 text-left text-sm ${outcomeId === (str(o.id) || str(o.outcomeId)) ? "border-forest bg-sand" : "border-line bg-white"}`}
                        >
                          <span className="font-medium">{str(o.code)}</span> {str(o.description)}
                          <span className="ml-2 text-xs">
                            {k > 0 ? (
                              `${k} resource${k === 1 ? "" : "s"}`
                            ) : (
                              <span className="text-gold-dark">no resources</span>
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )
          }
        </Loaded>
      )}
      {outcomeId && (
        <Panel title="Resources linked to the chosen outcome">
          <Loaded q={linked}>
            {() =>
              attached.length === 0 ? (
                <Empty>Nothing is linked yet.</Empty>
              ) : (
                <ul className="space-y-2">
                  {attached.map((r) => (
                    <li
                      key={str(r.id) || str(r.resourceId)}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2 text-sm"
                    >
                      <span>
                        {str(r.title) || str(r.resourceId)}{" "}
                        {str(r.strength) && <StatusPill status={str(r.strength)} />}
                      </span>
                      <TwoStep
                        label="Unlink"
                        sure="Yes, unlink"
                        danger
                        onYes={() =>
                          void act.run(
                            L.postOutcomeMapRemove,
                            "POST",
                            { resourceId: str(r.id) || str(r.resourceId), outcomeId },
                            "Unlinked.",
                          )
                        }
                      />
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
          <FormCard
            title="Link another resource"
            submit="Link it"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!res}
            onSubmit={async () => {
              if (
                await act.run(
                  L.postOutcomeMap,
                  "POST",
                  { resourceId: res?.id, outcomeId, strength },
                  "Linked.",
                )
              )
                setRes(null);
            }}
          >
            <ResourceFinder value={res} onChange={setRes} />
            <Select
              label="How strongly it supports the outcome"
              value={strength}
              onChange={setStrength}
              options={[
                { id: "core", label: "Core reading" },
                { id: "supporting", label: "Supporting" },
                { id: "extension", label: "Extension" },
              ]}
            />
          </FormCard>
        </Panel>
      )}
    </div>
  );
}

export function PartnerSignOnPanel() {
  const t = useResult<Rec>();
  const v = useResult<Rec>();
  const [ticket, setTicket] = useState("");
  return (
    <div className="space-y-4">
      <Banner>
        Some library partners accept a short-lived sign-on ticket from the college so learners need
        no second password. A ticket lasts 5 minutes.
      </Banner>
      <Panel title="Get a sign-on ticket">
        <Go busy={t.busy} onClick={() => void t.run(L.postSsoTicket, "POST", {})}>
          Make a ticket
        </Go>
        {t.err && <Banner tone="danger">{t.err}</Banner>}
        {t.data && (
          <div className="space-y-2 text-sm">
            <p>Valid for {Math.round(num(t.data.expiresInSeconds) / 60)} minutes.</p>
            <code className="block break-all rounded bg-sand p-2 text-xs">
              {str(t.data.ticket)}
            </code>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={str(t.data.ticket)} labelText="Copy the ticket" />
              {str(t.data.launch) && (
                <a
                  className="inline-flex min-h-[44px] items-center underline"
                  href={`${str(t.data.launch)}${encodeURIComponent(str(t.data.ticket))}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open the partner site
                </a>
              )}
            </div>
          </div>
        )}
      </Panel>
      <Panel title="Check a ticket" note="For library staff testing a partner set-up.">
        <input
          aria-label="Ticket"
          value={ticket}
          onChange={(e) => setTicket(e.target.value)}
          className="block min-h-[44px] w-full rounded border border-line px-2 text-sm"
        />
        <Go
          busy={v.busy}
          disabled={ticket.trim().length < 10}
          onClick={() => void v.run(L.postSsoVerify, "POST", { ticket: ticket.trim() })}
        >
          Check it
        </Go>
        {v.err && (
          <Banner tone="danger" title="Not accepted">
            {v.err}
          </Banner>
        )}
        {v.data && (
          <Banner tone="ok" title="Ticket is valid">
            {Object.entries(v.data)
              .map(([k, x]) => `${k}: ${String(x)}`)
              .join(" · ")}
          </Banner>
        )}
      </Panel>
    </div>
  );
}
