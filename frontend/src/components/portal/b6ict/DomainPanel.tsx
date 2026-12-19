// Routes called: GET /registry-b6-ict/domains; POST /domains, /domains/check-all, /domains/:id/check, /domains/:id/retire
import { useState } from "react";
import { Loaded, useGet, day, when } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, ToneBadge } from "../ui57";
import { ActionButton, NumberBox } from "../b3shared";
import { Item, ReasonAction, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-ict";
type Dom = {
  id: string;
  host: string;
  port: number;
  purpose: string;
  active: boolean;
  warnDays: number;
  owner: string;
  level: string;
  note: string | null;
  last: {
    at: string;
    ok: boolean;
    protocol: string | null;
    issuer: string | null;
    validTo: string | null;
    daysLeft: number | null;
    hostMatches: boolean | null;
    error: string | null;
    stale: boolean;
  } | null;
  history: { at: string; ok: boolean; daysLeft: number | null }[];
};
type Board = {
  items: Dom[];
  canWork: boolean;
  tally: { total: number; failing: number; warning: number; unchecked: number; stale: number };
};
const tone = (l: string) =>
  (l === "fail" ? "danger" : l === "warn" ? "warn" : l === "ok" ? "ok" : "neutral") as
    | "danger"
    | "warn"
    | "ok"
    | "neutral";
const label = (l: string) =>
  l === "fail" ? "Problem" : l === "warn" ? "Renew soon" : l === "ok" ? "Healthy" : "Not checked";

export default function DomainPanel() {
  const q = useGet<Board>(`${BASE}/domains`);
  const act = useDo(q.reload);
  const [adding, setAdding] = useState(false);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {act.view}
          <FigureRow>
            <Figure label="Domains" value={d.tally.total} />
            <Figure
              label="With a problem"
              value={d.tally.failing}
              tone={d.tally.failing ? "danger" : undefined}
            />
            <Figure
              label="Renew soon"
              value={d.tally.warning}
              tone={d.tally.warning ? "warn" : undefined}
            />
            <Figure
              label="Check is old"
              value={d.tally.stale}
              hint={`${d.tally.unchecked} never checked`}
              tone={d.tally.stale ? "warn" : undefined}
            />
          </FigureRow>
          {d.canWork && (
            <div className="flex flex-wrap gap-3">
              <ActionButton kind={adding ? "plain" : "primary"} onClick={() => setAdding(!adding)}>
                {adding ? "Close" : "Add a domain"}
              </ActionButton>
              <ActionButton
                kind="plain"
                busy={act.busy}
                onClick={() =>
                  void act.run(`${BASE}/domains/check-all`, "POST", {}, "All domains checked.")
                }
              >
                Check every domain now
              </ActionButton>
            </div>
          )}
          {adding && (
            <Add
              done={() => {
                setAdding(false);
                q.reload();
              }}
            />
          )}
          {d.items.filter((x) => x.active).length === 0 && (
            <Empty>
              No domains are monitored yet. Add the college website, the portal and the mail domain.
            </Empty>
          )}
          {d.items
            .filter((x) => x.active)
            .map((x) => (
              <Item
                key={x.id}
                title={`${x.host}${x.port !== 443 ? `:${x.port}` : ""}`}
                sub={`${x.purpose} · owner ${x.owner}`}
                badges={
                  <>
                    <ToneBadge text={label(x.level)} tone={tone(x.level)} />
                    {x.last?.stale && <ToneBadge text="Check is old" tone="warn" />}
                  </>
                }
                actions={
                  d.canWork ? (
                    <>
                      <ActionButton
                        kind="plain"
                        busy={act.busy}
                        onClick={() =>
                          void act.run(`${BASE}/domains/${x.id}/check`, "POST", {}, "Checked.")
                        }
                      >
                        Check now
                      </ActionButton>
                      <ReasonAction
                        label="Stop monitoring"
                        min={10}
                        busy={act.busy}
                        onGo={(reason) =>
                          void act.run(
                            `${BASE}/domains/${x.id}/retire`,
                            "POST",
                            { reason },
                            "No longer monitored.",
                          )
                        }
                      />
                    </>
                  ) : undefined
                }
              >
                {x.last ? (
                  <>
                    <p>{x.note}</p>
                    <p className="text-xs text-ink/60">
                      {x.last.issuer ? `Issued by ${x.last.issuer}. ` : ""}
                      {x.last.validTo
                        ? `Valid until ${day(x.last.validTo)} (${x.last.daysLeft} days). `
                        : ""}
                      {x.last.protocol ?? ""} · checked {when(x.last.at)} · warns {x.warnDays} days
                      before expiry
                    </p>
                    {x.last.error && x.level === "fail" && (
                      <Banner tone="danger" title="What was found">
                        {x.last.error}
                      </Banner>
                    )}
                    <p className="text-xs text-ink/60">
                      Recent:{" "}
                      {x.history.map((h) => (h.ok ? `${h.daysLeft ?? "?"}d` : "✗")).join("  ")}
                    </p>
                  </>
                ) : (
                  <p className="text-ink/70">Never checked.</p>
                )}
              </Item>
            ))}
        </div>
      )}
    </Loaded>
  );
}
function Add({ done }: { done: () => void }) {
  const [f, setF] = useState({ host: "", port: "443", purpose: "", warn: "30" });
  const act = useDo(done);
  const why =
    !/^[a-z0-9.-]+$/i.test(f.host.trim()) || f.host.trim().length < 4
      ? "Enter a host name only, such as portal.mau.ac.ke."
      : f.purpose.trim().length < 8
        ? "Say what it is for (8 characters or more)."
        : "";
  return (
    <Card title="Add a domain">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-4">
        <Field
          label="Host name"
          value={f.host}
          onChange={(v) => setF({ ...f, host: v })}
          max={253}
        />
        <NumberBox
          label="Port"
          value={f.port}
          onChange={(v) => setF({ ...f, port: v })}
          min={1}
          max={65535}
        />
        <Field
          label="What it is for"
          value={f.purpose}
          onChange={(v) => setF({ ...f, purpose: v })}
          max={300}
        />
        <NumberBox
          label="Warn days before expiry"
          value={f.warn}
          onChange={(v) => setF({ ...f, warn: v })}
          min={7}
          max={90}
        />
      </div>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/domains`,
            "POST",
            {
              host: f.host.trim(),
              port: Number(f.port),
              purpose: f.purpose,
              warnDays: Number(f.warn),
            },
            "Added. Run a check to see its certificate.",
          )
        }
      >
        Add domain
      </ActionButton>
    </Card>
  );
}
