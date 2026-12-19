// A65 RSH — Research office. Real routes (under /research): GET /grants, PATCH /grants/:id/decide, POST /conferences, GET /conferences,
// PATCH /conference-submissions/:id/status, GET /projects, PATCH /mentorships/:id/complete, GET /mentorships/project/:projectId, POST /mentorships.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly } from "../ui56";
import { Banner, Empty, Segmented, num, str } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { FormCard, Select } from "../ui60";
import { Choose1, dayIso, nice } from "../ui61";
import { Section } from "../ui62";
import { R5 } from "./rshRoutes";
import { Status, rowsOf } from "./RshWork";

export function GrantDecisionsPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(R5.getGrants, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [show, setShow] = useState("applied");
  const rows = rowsOf(q.data, "items", "grants");
  const shown = rows.filter((g) =>
    show === "all"
      ? true
      : show === "applied"
        ? !["awarded", "rejected", "completed"].includes(str(g.status))
        : str(g.status) === show,
  );
  const total = shown.reduce((s, g) => s + num(g.amount), 0);
  return (
    <div className="space-y-3">
      <Status act={act} />
      <Segmented
        name="rsh-grant"
        value={show}
        onChange={setShow}
        options={[
          { id: "applied", label: "Waiting for a decision" },
          { id: "awarded", label: "Awarded" },
          { id: "rejected", label: "Rejected" },
          { id: "completed", label: "Completed" },
          { id: "all", label: "All" },
        ]}
      />
      <p className="text-sm text-ink/70">
        {shown.length} grants · {total.toLocaleString()} in total
      </p>
      <Loaded q={q}>
        {() =>
          shown.length === 0 ? (
            <Empty>No grant in this view.</Empty>
          ) : (
            <ul className="space-y-2">
              {shown.map((g) => {
                const st = str(g.status) || "applied";
                return (
                  <li key={str(g.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="font-medium">{str(g.funder)}</span> ·{" "}
                        {num(g.amount).toLocaleString()}
                        <span className="block text-xs text-ink/60">
                          {str((g.project as { title?: string } | undefined)?.title)} · applied{" "}
                          {dayOnly(str(g.appliedAt))}
                        </span>
                      </span>
                      <StatusPill status={nice(st)} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {st === "applied" && (
                        <>
                          <TwoStep
                            label="Award"
                            sure="Yes, award this grant"
                            onYes={() =>
                              void act.run(
                                R5.patchGrantsDecide(str(g.id)),
                                "PATCH",
                                { status: "awarded" },
                                "Grant awarded.",
                              )
                            }
                          />
                          <TwoStep
                            label="Reject"
                            sure="Yes, reject it"
                            danger
                            onYes={() =>
                              void act.run(
                                R5.patchGrantsDecide(str(g.id)),
                                "PATCH",
                                { status: "rejected" },
                                "Grant rejected.",
                              )
                            }
                          />
                        </>
                      )}
                      {st === "awarded" && (
                        <TwoStep
                          label="Mark as completed"
                          sure="Yes, it is completed"
                          onYes={() =>
                            void act.run(
                              R5.patchGrantsDecide(str(g.id)),
                              "PATCH",
                              { status: "completed" },
                              "Grant completed.",
                            )
                          }
                        />
                      )}
                    </div>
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

export function ConferenceOfficePanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(R5.getConferences, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [f, setF] = useState({ name: "", location: "", start: "", end: "", deadline: "", url: "" });
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const urlBad = f.url.trim() !== "" && !/^https?:\/\/\S+\.\S+/.test(f.url.trim());
  const problem =
    f.name.trim().length < 2
      ? "Name the conference (2+ letters)."
      : !f.start
        ? "Choose the start date."
        : !f.end
          ? "Choose the end date."
          : f.end < f.start
            ? "The end date is before the start date."
            : f.deadline && f.deadline > f.start
              ? "The submission deadline should be before the conference starts."
              : urlBad
                ? "The link must start with http:// or https://."
                : "";
  const rows = rowsOf(q.data, "items", "conferences");
  const [subId, setSubId] = useState("");
  const [subStatus, setSubStatus] = useState("accepted");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No conference yet.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {rows.map((c) => (
                <li key={str(c.id)} className="rounded border border-line bg-white p-2">
                  <span className="font-medium">{str(c.name)}</span> · {str(c.location)} ·{" "}
                  {dayOnly(str(c.startDate))} to {dayOnly(str(c.endDate))}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Add a conference"
        submit="Add conference"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          const body: Record<string, unknown> = {
            name: f.name.trim(),
            startDate: dayIso(f.start),
            endDate: dayIso(f.end),
          };
          if (f.location.trim()) body.location = f.location.trim();
          if (f.deadline) body.submissionDeadline = dayIso(f.deadline);
          if (f.url.trim()) body.url = f.url.trim();
          if (await act.run(R5.postConferences, "POST", body, "Conference added."))
            setF({ name: "", location: "", start: "", end: "", deadline: "", url: "" });
        }}
      >
        {problem && <p className="text-xs text-ink/60">Adding is off because: {problem}</p>}
        <Field label="Name" value={f.name} onChange={set("name")} max={200} />
        <Field label="Place" value={f.location} onChange={set("location")} />
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label="Starts" type="date" value={f.start} onChange={set("start")} />
          <Field label="Ends" type="date" value={f.end} onChange={set("end")} />
          <Field label="Papers due" type="date" value={f.deadline} onChange={set("deadline")} />
        </div>
        <Field label="Website (optional)" value={f.url} onChange={set("url")} />
      </FormCard>
      <Section title="Update the result of a paper you just received">
        <Banner>
          The system does not list papers yet, so a result can only be set from the paper’s
          reference code given by the researcher’s confirmation message.
        </Banner>
        <Field label="Paper reference code" value={subId} onChange={setSubId} />
        <Select
          label="Result"
          value={subStatus}
          onChange={setSubStatus}
          options={[
            { id: "submitted", label: "Submitted" },
            { id: "accepted", label: "Accepted" },
            { id: "rejected", label: "Rejected" },
            { id: "presented", label: "Presented" },
          ]}
        />
        {!subId.trim() && (
          <p className="text-xs text-ink/60">Saving is off until you enter the reference code.</p>
        )}
        <TwoStep
          label="Save the result"
          sure="Yes, save it"
          disabled={!subId.trim()}
          onYes={() =>
            void act.run(
              R5.patchConferenceSubmissionsStatus(subId.trim()),
              "PATCH",
              { status: subStatus },
              "Result saved.",
            )
          }
        />
      </Section>
    </div>
  );
}

export function MentorshipPanel() {
  const all = useGet<unknown>(R5.getProjects);
  const dir = useDirectory();
  const projects = rowsOf(all.data, "items", "projects").map((p) => ({
    id: str(p.id),
    label: str(p.title),
  }));
  const [pid, setPid] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(pid ? R5.getMentorshipsProject(pid) : null, [pid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [mentor, setMentor] = useState("");
  const [focus, setFocus] = useState("");
  const rows = rowsOf(q.data, "items", "mentorships");
  const problem = !pid ? "Choose the project." : !mentor ? "Choose the mentor." : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={all}>
        {() => (
          <Choose1
            label="Project"
            value={pid}
            onChange={setPid}
            options={projects}
            none="Choose a project…"
            wide
          />
        )}
      </Loaded>
      {pid && (
        <>
          <Loaded q={q}>
            {() =>
              rows.length === 0 ? (
                <Empty>This project has no mentor yet.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((m) => {
                    const done = str(m.status) === "completed";
                    return (
                      <li
                        key={str(m.id)}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                      >
                        <span>
                          {dir.people.find((p) => p.id === str(m.mentorUserId))?.label ?? "Mentor"}{" "}
                          · {str(m.focusArea) || "General guidance"}
                          <span className="block text-xs text-ink/60">
                            Started {dayOnly(str(m.startedAt))}
                            {str(m.endedAt) && ` · ended ${dayOnly(str(m.endedAt))}`}
                          </span>
                        </span>
                        {done ? (
                          <StatusPill status={"Completed"} />
                        ) : (
                          <TwoStep
                            label="End this mentorship"
                            sure="Yes, it is complete"
                            onYes={() =>
                              void act.run(
                                R5.patchMentorshipsComplete(str(m.id)),
                                "PATCH",
                                {},
                                "Mentorship completed.",
                              )
                            }
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              )
            }
          </Loaded>
          <FormCard
            title="Assign a mentor"
            submit="Assign"
            busy={act.busy}
            disabled={!!problem}
            onSubmit={async () => {
              if (
                await act.run(
                  R5.postMentorships,
                  "POST",
                  { projectId: pid, mentorUserId: mentor, focusArea: focus.trim() || undefined },
                  "Mentor assigned.",
                )
              ) {
                setMentor("");
                setFocus("");
              }
            }}
          >
            {problem && <p className="text-xs text-ink/60">Assigning is off because: {problem}</p>}
            <PersonPicker
              labelText="Mentor"
              value={mentor}
              onChange={setMentor}
              people={dir.people}
              ok={dir.ok}
              roles={["TRAINER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"]}
            />
            <Field label="What they will help with" value={focus} onChange={setFocus} max={200} />
          </FormCard>
        </>
      )}
    </div>
  );
}
