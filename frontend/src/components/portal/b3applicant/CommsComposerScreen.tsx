// B3 ADS-011 — write a message once, preview who gets it by e-mail, SMS or portal, send, and retry failures.
// Routes called: GET /registry-b3-applicant/staff/comms/{templates,campaigns,campaigns/:id/deliveries}, /staff/checklists; POST /staff/comms/{templates,preview,send}, /templates/:id/retire, /deliveries/:id/retry
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when, words } from "../ui51";
import { Card, Check, Field, TwoStep } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { apiFetch } from "../../../lib/api";

const BASE = "/registry-b3-applicant";
const TOPICS = [
  { id: "status_updates", label: "Application updates" },
  { id: "offers", label: "Offers" },
  { id: "reminders", label: "Reminders" },
  { id: "support", label: "Support replies" },
];
const STATUSES = ["SUBMITTED", "UNDER_REVIEW", "WAITLISTED", "ADMITTED", "REJECTED", "REGISTERED"];
type Template = { id: string; name: string; topic: string; subject: string; body: string };
type Campaign = {
  id: string;
  name: string;
  topic: string;
  subject: string;
  recipients: number;
  delivered: number;
  failed: number;
  skipped: number;
  by: string;
  at: string;
};
type Delivery = {
  id: string;
  name: string;
  reference: string;
  channel: string;
  status: string;
  reason: string | null;
  attempts: number;
  canRetry: boolean;
};
type Preview = {
  recipients: number;
  email: number;
  sms: number;
  portalOnly: number;
  tooMany: boolean;
  limit: number;
  sample: string[];
};

export default function CommsComposerScreen() {
  const [tab, setTab] = useState("write");
  const templates = useGet<Template[]>(`${BASE}/staff/comms/templates`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Applicant messages"
        intro="Write to a group of applicants. Each person gets the message in their portal, plus e-mail and SMS if they have agreed to those. Use {{name}}, {{reference}}, {{programme}} and {{college}} to personalise."
      />
      <Tabs
        label="Messages"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "write", label: "Write and send" },
          { id: "templates", label: "Templates" },
          { id: "sent", label: "Sent and failures" },
        ]}
      />
      {tab === "write" && (
        <TabPanel id="write">
          <Compose templates={templates} />
        </TabPanel>
      )}
      {tab === "templates" && (
        <TabPanel id="templates">
          <Templates q={templates} />
        </TabPanel>
      )}
      {tab === "sent" && (
        <TabPanel id="sent">
          <Sent />
        </TabPanel>
      )}
    </div>
  );
}

function Compose({
  templates,
}: {
  templates: { data: Template[] | null; err: string; busy: boolean; reload: () => void };
}) {
  const programmes = useGet<{ id: string; name: string }[]>(`${BASE}/staff/checklists`);
  const [tpl, setTpl] = useState("");
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("status_updates");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [programmeId, setProgrammeId] = useState("");
  const [statuses, setStatuses] = useState<string[]>(["SUBMITTED", "UNDER_REVIEW"]);
  const [pv, setPv] = useState<Preview | null>(null);
  const [err, setErr] = useState("");
  const audience = { ...(programmeId ? { programmeId } : {}), statuses };
  const send = useAction(() => {
    setPv(null);
    setSubject("");
    setBody("");
    setName("");
  });
  const saveTpl = useAction(templates.reload);
  const useTpl = (id: string) => {
    setTpl(id);
    const t = templates.data?.find((x) => x.id === id);
    if (t) {
      setTopic(t.topic);
      setSubject(t.subject);
      setBody(t.body);
      setName(t.name);
    }
  };
  const preview = async () => {
    setErr("");
    try {
      setPv(
        await apiFetch<Preview>(`${BASE}/staff/comms/preview`, {
          method: "POST",
          body: JSON.stringify({ audience, topic }),
        }),
      );
    } catch (e) {
      setPv(null);
      setErr((e as Error).message || "Could not work out who would receive this.");
    }
  };
  const why = !name.trim()
    ? "Give the campaign a name."
    : !subject.trim()
      ? "Add a subject."
      : body.trim().length < 10
        ? "Write the message."
        : statuses.length === 0
          ? "Choose who receives it."
          : "";
  return (
    <Card title="Compose">
      <div className="space-y-3">
        <Loaded q={templates}>
          {(t) =>
            t.length > 0 ? (
              <SelectField
                label="Start from a template"
                value={tpl}
                onChange={useTpl}
                blank="Write from scratch"
                options={t.map((x) => ({ id: x.id, label: x.name }))}
              />
            ) : (
              <Hint>No templates yet. Save one from this form.</Hint>
            )
          }
        </Loaded>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Campaign name (for your records)"
            value={name}
            onChange={setName}
            max={120}
          />
          <SelectField
            label="About"
            value={topic}
            onChange={setTopic}
            options={TOPICS}
            hint="People can turn off topics in their preferences."
          />
        </div>
        <Field label="Subject" value={subject} onChange={setSubject} max={160} />
        <Field
          label="Message"
          value={body}
          onChange={setBody}
          area
          rows={7}
          max={2000}
          hint="SMS copies are shortened to about 320 characters."
        />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Who receives it</legend>
          <Loaded q={programmes}>
            {(p) => (
              <SelectField
                label="Programme"
                value={programmeId}
                onChange={setProgrammeId}
                blank="All programmes"
                options={p.map((x) => ({ id: x.id, label: x.name }))}
              />
            )}
          </Loaded>
          <div className="grid gap-1 sm:grid-cols-2">
            {STATUSES.map((s) => (
              <Check
                key={s}
                label={words(s.toLowerCase())}
                checked={statuses.includes(s)}
                onChange={(v) => setStatuses((a) => (v ? [...a, s] : a.filter((x) => x !== s)))}
              />
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <ActionButton
            kind="plain"
            disabled={statuses.length === 0}
            why="Choose at least one status."
            onClick={() => void preview()}
          >
            Who will get this?
          </ActionButton>
          <ActionButton
            kind="plain"
            busy={saveTpl.busy}
            disabled={!name.trim() || !subject.trim() || body.trim().length < 10}
            why="Fill in name, subject and message first."
            onClick={() =>
              void saveTpl.run(
                `${BASE}/staff/comms/templates`,
                "POST",
                { id: tpl || undefined, name, topic, subject, body },
                "Template saved.",
              )
            }
          >
            {tpl ? "Update template" : "Save as template"}
          </ActionButton>
        </div>
        {pv &&
          (pv.tooMany ? (
            <Banner tone="danger" title="Too many people">
              This would reach more than {pv.limit} applicants. Narrow it by programme or status.
            </Banner>
          ) : (
            <Banner
              tone="neutral"
              title={`${pv.recipients} applicant${pv.recipients === 1 ? "" : "s"}`}
            >
              {pv.email} by e-mail · {pv.sms} by SMS · {pv.portalOnly} portal only
              {pv.sample.length ? ` · for example ${pv.sample.join(", ")}` : ""}
            </Banner>
          ))}
        {pv && !pv.tooMany && pv.recipients > 0 && (
          <TwoStep
            label={`Send to ${pv.recipients}`}
            sure="Yes, send now"
            disabled={!!why}
            onYes={() =>
              void send.run(
                `${BASE}/staff/comms/send`,
                "POST",
                { name, topic, subject, body, audience },
                "Sent. See the results on the Sent tab.",
              )
            }
          />
        )}
        {why && <Hint>{why}</Hint>}
        <Notice msg={send.msg || saveTpl.msg} err={send.err || saveTpl.err || err} />
      </div>
    </Card>
  );
}

function Templates({
  q,
}: {
  q: { data: Template[] | null; err: string; busy: boolean; reload: () => void };
}) {
  const retire = useAction(q.reload);
  return (
    <Loaded q={q} empty={<Empty>No templates yet.</Empty>}>
      {(rows) => (
        <>
          {rows.length === 0 ? (
            <Empty>No templates yet. Save one from the Write tab.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((t) => (
                <li key={t.id}>
                  <Card title={t.name}>
                    <p className="text-sm">
                      <ToneBadge
                        text={TOPICS.find((x) => x.id === t.topic)?.label ?? t.topic}
                        tone="neutral"
                      />{" "}
                      {t.subject}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-ink/80">{t.body}</p>
                    <div className="mt-2">
                      <TwoStep
                        label="Retire template"
                        sure="Yes, retire it"
                        danger
                        onYes={() =>
                          void retire.run(
                            `${BASE}/staff/comms/templates/${t.id}/retire`,
                            "POST",
                            undefined,
                            "Template retired.",
                          )
                        }
                      />
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          )}
          <Notice msg={retire.msg} err={retire.err} />
        </>
      )}
    </Loaded>
  );
}

function Sent() {
  const q = useGet<Campaign[]>(`${BASE}/staff/comms/campaigns`);
  const [open, setOpen] = useState("");
  return (
    <Loaded q={q} empty={<Empty>Nothing has been sent.</Empty>}>
      {(rows) =>
        rows.length === 0 ? (
          <Empty>Nothing has been sent.</Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((c) => (
              <li key={c.id}>
                <Card title={c.name}>
                  <p className="text-sm">
                    {c.subject} · {when(c.at)} · by {c.by}
                  </p>
                  <p className="text-sm">
                    <ToneBadge text={`${c.delivered} delivered`} tone="ok" />{" "}
                    {c.failed > 0 && <ToneBadge text={`${c.failed} failed`} tone="danger" />}{" "}
                    {c.skipped > 0 && (
                      <ToneBadge text={`${c.skipped} portal only`} tone="neutral" />
                    )}{" "}
                    of {c.recipients}
                  </p>
                  <ActionButton kind="plain" onClick={() => setOpen(open === c.id ? "" : c.id)}>
                    {open === c.id ? "Hide deliveries" : "Show deliveries"}
                  </ActionButton>
                  {open === c.id && <Deliveries id={c.id} onDone={q.reload} />}
                </Card>
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

function Deliveries({ id, onDone }: { id: string; onDone: () => void }) {
  const [only, setOnly] = useState("failed");
  const q = useGet<Delivery[]>(
    `${BASE}/staff/comms/campaigns/${id}/deliveries${only ? `?status=${only}` : ""}`,
    [id, only],
  );
  const retry = useAction(() => {
    q.reload();
    onDone();
  });
  return (
    <div className="mt-3 space-y-2 border-t pt-3">
      <SelectField
        label="Show"
        value={only}
        onChange={setOnly}
        options={[
          { id: "failed", label: "Failed only" },
          { id: "", label: "All deliveries" },
        ]}
      />
      <Loaded q={q} empty={<Empty>Nothing here.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Nothing here.</Empty>
          ) : (
            <DataTable
              caption="Deliveries"
              rows={rows}
              rowKey={(r) => r.id}
              columns={[
                {
                  key: "n",
                  head: "Applicant",
                  cell: (r) => `${r.name} (${r.reference})`,
                  sort: (r) => r.name,
                },
                { key: "c", head: "Channel", cell: (r) => r.channel.toUpperCase() },
                {
                  key: "s",
                  head: "Result",
                  cell: (r) => (
                    <span>
                      <ToneBadge
                        text={words(r.status)}
                        tone={
                          r.status === "failed"
                            ? "danger"
                            : r.status === "sent" || r.status === "delivered"
                              ? "ok"
                              : "neutral"
                        }
                      />
                      {r.reason ? (
                        <span className="block text-xs text-ink/65">{r.reason}</span>
                      ) : null}
                    </span>
                  ),
                },
                { key: "a", head: "Tries", cell: (r) => r.attempts, align: "right" },
                {
                  key: "r",
                  head: "",
                  cell: (r) =>
                    r.canRetry ? (
                      <ActionButton
                        kind="plain"
                        busy={retry.busy}
                        onClick={() =>
                          void retry.run(
                            `${BASE}/staff/comms/deliveries/${r.id}/retry`,
                            "POST",
                            undefined,
                            "Tried again.",
                          )
                        }
                      >
                        Retry
                      </ActionButton>
                    ) : null,
                },
              ]}
            />
          )
        }
      </Loaded>
      <Notice msg={retry.msg} err={retry.err} />
    </div>
  );
}
