// A60 EXTN018 — future languages: plan a language, record how much of the text is translated, and move it from planned to in progress, beta and live once enough is done.
// Real routes (under /registry-extn44): GET|POST /locales, POST /locales/seed, PUT /locales/:code/coverage {baseKeys, translated}, PUT /locales/:code/status {status}.
import { useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Figure, FigureRow, Meter } from "../ui56";
import { Field } from "../ui56";
import { Banner, Hint, Toggle, num, str } from "../ui57";
import { Go, ItemList, pick } from "../ui59";
import { Aside, FormCard, Select, State, listIn, sortBy } from "../ui60";

const B = "/registry-extn44";
const STATUS = [
  { id: "planned", label: "Planned" },
  { id: "in_progress", label: "In progress" },
  { id: "beta", label: "Beta (needs 60% translated)" },
  { id: "live", label: "Live (needs 95% translated)" },
];

function Coverage({ code, onDone }: { code: string; onDone: () => void }) {
  const act = useAction(onDone);
  const [base, setBase] = useState("");
  const [tr, setTr] = useState("");
  const baseKeys = base
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const translated: Record<string, string> = {};
  for (const line of tr.split(/\r?\n/)) {
    const i = line.indexOf("=");
    if (i > 0 && line.slice(i + 1).trim())
      translated[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const done = baseKeys.filter((k) => translated[k]).length;
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-sm font-medium">Count how much is translated</p>
      <Field
        label="All the texts that need translating (one key per line)"
        value={base}
        onChange={setBase}
        area
        rows={4}
      />
      <Field
        label="Translations so far (key = translation, one per line)"
        value={tr}
        onChange={setTr}
        area
        rows={4}
      />
      <p className="text-sm">
        {baseKeys.length
          ? `${done} of ${baseKeys.length} translated (${Math.round((done / baseKeys.length) * 100)}%).`
          : "Paste the keys to see the percentage."}
      </p>
      <Go
        onClick={() =>
          act.run(
            `${B}/locales/${encodeURIComponent(code)}/coverage`,
            "PUT",
            { baseKeys, translated },
            "Coverage updated.",
          )
        }
        busy={act.busy}
        disabled={!baseKeys.length}
      >
        Save coverage
      </Go>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

function Row({ l, onChanged }: { l: Record<string, unknown>; onChanged: () => void }) {
  const act = useAction(onChanged);
  const [status, setStatus] = useState(str(l.status, "planned"));
  const [open, setOpen] = useState(false);
  const cov = num(l.coverage);
  const need = status === "live" ? 95 : status === "beta" ? 60 : 0;
  return (
    <div className="space-y-2">
      <Meter
        value={cov}
        max={100}
        label={`${cov} percent translated`}
        tone={cov >= 95 ? "ok" : cov >= 60 ? "warn" : "neutral"}
      />
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[14rem]">
          <Select label="Stage" value={status} onChange={setStatus} options={STATUS} />
        </div>
        <Go
          onClick={() =>
            act.run(
              `${B}/locales/${encodeURIComponent(pick(l, "code"))}/status`,
              "PUT",
              { status },
              "Stage changed.",
            )
          }
          busy={act.busy}
          disabled={status === str(l.status)}
        >
          Change stage
        </Go>
        <Go quiet onClick={() => setOpen(!open)}>
          {open ? "Close" : "Update coverage"}
        </Go>
      </div>
      {need > cov && status !== str(l.status) && (
        <Banner tone="warn">
          This stage needs {need}% translated. Now {cov}%.
        </Banner>
      )}
      <Notice msg={act.msg} err={act.err} />
      {open && <Coverage code={pick(l, "code")} onDone={onChanged} />}
    </div>
  );
}

export default function LocalesPanel() {
  const q = useGet<unknown>(`${B}/locales`);
  const act = useAction(q.reload);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [rtl, setRtl] = useState(false);
  const [currency, setCurrency] = useState("");
  const rows = sortBy(listIn(q.data), "name");
  const live = rows.filter((r) => pick(r, "status") === "live").length;
  const codeOk = /^[a-z]{2,3}(-[A-Z]{2})?$/.test(code.trim());
  return (
    <div className="space-y-4">
      <Aside>
        This is the planning list for languages the college may add. A language becomes available to
        people only when it reaches the live stage here and is also switched on under Language and
        wording on the platform desk.
      </Aside>
      <FigureRow>
        <Figure label="Languages planned" value={rows.length} />
        <Figure label="Live" value={live} tone="ok" />
        <Figure
          label="In progress"
          value={rows.filter((r) => ["in_progress", "beta"].includes(pick(r, "status"))).length}
        />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No languages are planned yet."
              title={(r) => `${pick(r, "name")} (${pick(r, "code")})`}
              status={(r) => pick(r, "status")}
              meta={(r) => [
                { k: "Direction", v: r.rtl === true ? "Right to left" : "Left to right" },
                { k: "Currency", v: pick(r, "currency") || "—" },
                { k: "Translated", v: `${num(r.coverage)}%` },
              ]}
              body={(r) => <Row l={r} onChanged={q.reload} />}
            />
          )}
        </Loaded>
        <div className="space-y-4">
          <FormCard
            title="Plan a language"
            submit="Add language"
            busy={act.busy}
            disabled={!codeOk || name.trim().length < 2}
            msg={act.msg}
            err={act.err}
            onSubmit={async () => {
              const ok = await act.run(
                `${B}/locales`,
                "POST",
                {
                  code: code.trim(),
                  name: name.trim(),
                  rtl,
                  ...(currency.trim() ? { currency: currency.trim().toUpperCase() } : {}),
                },
                "Language added to the plan.",
              );
              if (ok) {
                setCode("");
                setName("");
                setCurrency("");
              }
            }}
          >
            <Field
              label="Code"
              value={code}
              onChange={setCode}
              required
              max={6}
              hint="Like sw or pt-BR."
            />
            <Field label="Name" value={name} onChange={setName} required max={60} />
            <Field
              label="Currency"
              value={currency}
              onChange={setCurrency}
              max={3}
              hint="Three letters, optional."
            />
            <Toggle label="Reads right to left" on={rtl} onChange={setRtl} />
          </FormCard>
          <div className="space-y-2 border border-line bg-white p-4">
            <p className="text-sm font-medium">Add the usual candidates</p>
            <p className="text-xs text-ink/60">
              Adds a ready list of widely used languages as planned. Ones already there are skipped.
            </p>
            <Go
              quiet
              onClick={() =>
                act.run(`${B}/locales/seed`, "POST", undefined, "Candidate languages added.")
              }
              busy={act.busy}
            >
              Add candidates
            </Go>
          </div>
          <State tone="neutral">Beta needs 60% translated and live needs 95%.</State>
          <Hint>Statuses can only move when the translated share is high enough.</Hint>
        </div>
      </div>
    </div>
  );
}
