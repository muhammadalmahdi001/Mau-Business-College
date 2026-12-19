// A65 POL — Policy library, risk follow-up, requirements by category and the public compliance page. Real routes (under /compliance): GET|POST /policies, PATCH /policy-documents/:id,
// GET /risks, PATCH /risks/:id, GET / (requirements), GET /requirements/by-category/:category, GET /public-status.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, Choose1, nice } from "../ui61";
import { Section } from "../ui62";
import { C5 } from "./polRoutes";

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
const URL_OK = (u: string) => /^https?:\/\/\S+\.\S+/.test(u.trim());
const CATS = ["academic", "financial", "hr", "it", "safeguarding", "other"].map((c) => ({
  id: c,
  label: nice(c),
}));

export function PolicyLibraryPanel({ canEdit }: { canEdit: boolean }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(C5.getPolicies, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [cat, setCat] = useState("");
  const [f, setF] = useState({ title: "", category: "academic", url: "", date: "" });
  const [edit, setEdit] = useState<{ id: string; url: string } | null>(null);
  const rows = rowsOf(q.data, "items", "policies").filter((p) => !cat || str(p.category) === cat);
  const problem =
    f.title.trim().length < 2
      ? "Give the policy a title."
      : !URL_OK(f.url)
        ? "The link must start with http:// or https://."
        : "";
  const editBad = edit && !URL_OK(edit.url) ? "The link must start with http:// or https://." : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Segmented
        name="pol-cat"
        value={cat}
        onChange={setCat}
        options={[{ id: "", label: "All" }, ...CATS]}
      />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No policy in this group.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((p) => (
                <li key={str(p.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <a
                        className="font-medium text-brand underline"
                        href={str(p.documentUrl)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {str(p.title)}
                      </a>
                      <span className="block text-xs text-ink/60">
                        {nice(str(p.category))} · version {num(p.version) || 1}
                        {str(p.effectiveDate) &&
                          ` · in force from ${dayOnly(str(p.effectiveDate))}`}
                      </span>
                    </span>
                    {canEdit && edit?.id !== str(p.id) && (
                      <Go quiet onClick={() => setEdit({ id: str(p.id), url: str(p.documentUrl) })}>
                        Upload a new version
                      </Go>
                    )}
                  </div>
                  {canEdit && edit?.id === str(p.id) && (
                    <div className="mt-2 space-y-2">
                      <Field
                        label="Link to the new document"
                        value={edit.url}
                        onChange={(v) => setEdit({ ...edit, url: v })}
                      />
                      {editBad && (
                        <p className="text-xs text-ink/60">Saving is off because: {editBad}</p>
                      )}
                      <div className="flex gap-2">
                        <TwoStep
                          label="Replace the document"
                          sure="Yes, this becomes the new version"
                          disabled={!!editBad}
                          onYes={async () => {
                            if (
                              await act.run(
                                C5.patchPolicyDocuments(edit.id),
                                "PATCH",
                                { documentUrl: edit.url.trim() },
                                "New version saved.",
                              )
                            )
                              setEdit(null);
                          }}
                        />
                        <Go quiet onClick={() => setEdit(null)}>
                          Cancel
                        </Go>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {canEdit && (
        <FormCard
          title="Add a policy"
          submit="Add policy"
          busy={act.busy}
          disabled={!!problem}
          onSubmit={async () => {
            if (
              await act.run(
                C5.postPolicies,
                "POST",
                {
                  title: f.title.trim(),
                  category: f.category,
                  documentUrl: f.url.trim(),
                  effectiveDate: f.date ? new Date(`${f.date}T00:00:00`).toISOString() : undefined,
                },
                "Policy added.",
              )
            )
              setF({ title: "", category: "academic", url: "", date: "" });
          }}
        >
          {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
          <Field
            label="Title"
            value={f.title}
            onChange={(v) => setF({ ...f, title: v })}
            max={200}
          />
          <Select
            label="Area"
            value={f.category}
            onChange={(v) => setF({ ...f, category: v })}
            options={CATS}
          />
          <Field
            label="Link to the document"
            value={f.url}
            onChange={(v) => setF({ ...f, url: v })}
          />
          <Field
            label="In force from (optional)"
            type="date"
            value={f.date}
            onChange={(v) => setF({ ...f, date: v })}
          />
        </FormCard>
      )}
    </div>
  );
}

export function RiskFollowUpPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>("/compliance/risks", [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [show, setShow] = useState("open");
  const all = rowsOf(q.data, "items", "risks");
  const rows = all.filter((r) =>
    show === "all"
      ? true
      : show === "open"
        ? !["mitigated", "closed"].includes(str(r.status))
        : str(r.status) === show,
  );
  const score = (r: Rec) =>
    (({ low: 1, medium: 2, high: 3 })[str(r.likelihood)] ?? 1) *
    ({ low: 1, medium: 2, high: 3 }[str(r.impact)] ?? 1);
  return (
    <div className="space-y-3">
      <Status act={act} />
      <Segmented
        name="pol-risk"
        value={show}
        onChange={setShow}
        options={[
          { id: "open", label: "Still open" },
          { id: "mitigated", label: "Mitigated" },
          { id: "closed", label: "Closed" },
          { id: "all", label: "All" },
        ]}
      />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No risk in this view.</Empty>
          ) : (
            <ul className="space-y-2">
              {[...rows]
                .sort((a, b) => score(b) - score(a))
                .map((r) => {
                  const st = str(r.status) || "open";
                  return (
                    <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{str(r.title)}</span>
                        <span className="flex gap-1">
                          <StatusPill status={`${nice(str(r.likelihood))} chance`} />
                          <StatusPill status={`${nice(str(r.impact))} impact`} />
                          <StatusPill status={st} />
                        </span>
                      </div>
                      <p className="text-xs text-ink/70">{str(r.description)}</p>
                      {str(r.mitigation) && (
                        <p className="text-xs">How it is reduced: {str(r.mitigation)}</p>
                      )}
                      {!["mitigated", "closed"].includes(st) && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <TwoStep
                            label="Mark as mitigated"
                            sure="Yes, it is mitigated"
                            onYes={() =>
                              void act.run(
                                C5.patchRisks(str(r.id)),
                                "PATCH",
                                { status: "mitigated" },
                                "Marked as mitigated.",
                              )
                            }
                          />
                          <TwoStep
                            label="Close the risk"
                            sure="Yes, close it"
                            danger
                            onYes={() =>
                              void act.run(
                                C5.patchRisks(str(r.id)),
                                "PATCH",
                                { status: "closed" },
                                "Risk closed.",
                              )
                            }
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function RequirementsByCategoryPanel() {
  const all = useGet<unknown>("/compliance");
  const cats = [
    ...new Set(
      rowsOf(all.data, "items", "requirements")
        .map((r) => str(r.category))
        .filter(Boolean),
    ),
  ];
  const [cat, setCat] = useState("");
  const q = useGet<unknown>(cat ? C5.getRequirementsByCategory(encodeURIComponent(cat)) : null, [
    cat,
  ]);
  const rows = rowsOf(q.data, "items", "requirements");
  const by = (s: string) => rows.filter((r) => str(r.status) === s).length;
  return (
    <div className="space-y-3">
      <Choose1
        label="Group of requirements"
        value={cat}
        onChange={setCat}
        options={cats.map((c) => ({ id: c, label: nice(c) }))}
        none={cats.length ? "Choose a group…" : "No group yet"}
      />
      {cat && (
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>No requirement in this group.</Empty>
            ) : (
              <div className="space-y-2">
                <Tally
                  items={[
                    { k: "Met", v: by("met") + by("compliant"), tone: "ok" },
                    { k: "In progress", v: by("in_progress") },
                    { k: "Not met", v: by("not_met") + by("non_compliant"), tone: "warn" },
                  ]}
                />
                <AutoTable
                  rows={rows}
                  caption="Requirements"
                  skip={["id", "createdAt", "updatedAt", "evidence"]}
                />
              </div>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

export function PublicStatusPanel() {
  const q = useGet<unknown>(C5.getPublicStatus);
  const rows = rowsOf(q.data);
  return (
    <div className="space-y-3">
      <Banner>
        This is exactly what the public compliance page shows: only mandatory requirements, with
        their regulator and status.
      </Banner>
      <Section title="Shown to the public">
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>No mandatory requirement is published.</Empty>
            ) : (
              <AutoTable rows={rows} caption="Public compliance status" />
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}
