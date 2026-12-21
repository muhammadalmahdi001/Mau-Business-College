// A65 LKU — Look-ups for staff. Real routes: GET /learning-analytics/mastery/:studentId, GET /learning-analytics/weakness/:studentId,
// GET /security-events/user/:id, GET /access-review/:userId/history, GET /registry-iam/profile/:id, GET /courses/:id/approvals,
// GET /curriculum/programmes/:id/history, GET /inventory/items, GET /inventory/items/:id/transactions,
// GET /results-approval/course/:courseId/status, GET /results-approval/:assessmentId, GET /role-permissions/, GET /role-permissions/check.
import { useState } from "react";
import { Loaded, useGet } from "../ui51";
import { StatusPill, stamp } from "../ui56";
import { Banner, Empty, asArr, num, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Tally } from "../ui59";
import { Select } from "../ui60";
import { AutoTable, Choose1, FactList, nice, useAssessmentOptions, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { StudentFinder } from "../enr64/enrShared";
import type { StudentRow } from "../enr64/enrShared";
import { useProgrammes } from "../cmp64/MapPanels";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);

export function LearnerInsightPanel() {
  const [stu, setStu] = useState<StudentRow | null>(null);
  const mastery = useGet<unknown>(stu ? `/learning-analytics/mastery/${stu.id}` : null, [stu?.id]);
  const weak = useGet<unknown>(stu ? `/learning-analytics/weakness/${stu.id}` : null, [stu?.id]);
  const m = rec(mastery.data),
    w = rec(weak.data);
  const units = rowsOf(m.byUnit),
    topics = rowsOf(w.weakTopics);
  return (
    <div className="space-y-4">
      <Banner>
        Opening a learner's analytics is recorded against your name. You only see learners you are
        allowed to support.
      </Banner>
      <StudentFinder value={stu} onChange={setStu} />
      {!stu ? (
        <Empty>Choose a learner to see how they are doing.</Empty>
      ) : (
        <>
          <Section title="Mastery in each unit">
            <Loaded q={mastery}>
              {() =>
                units.length === 0 ? (
                  <Empty>
                    No mastery has been measured for {str(m.studentName) || "this learner"} yet.
                  </Empty>
                ) : (
                  <AutoTable rows={units} caption="Mastery by unit" skip={["unitId"]} />
                )
              }
            </Loaded>
          </Section>
          <Section title="Topics that need more work">
            <Loaded q={weak}>
              {() =>
                topics.length === 0 ? (
                  <Empty>No weak topic stands out.</Empty>
                ) : (
                  <AutoTable rows={topics} caption="Weak topics" />
                )
              }
            </Loaded>
          </Section>
        </>
      )}
    </div>
  );
}

export function PersonActivityPanel() {
  const dir = useDirectory();
  const [user, setUser] = useState("");
  const sec = useGet<unknown>(user ? `/security-events/user/${user}` : null, [user]);
  const decisions = useGet<unknown>(user ? `/access-review/${user}/history` : null, [user]);
  const profile = useGet<unknown>(user ? `/registry-iam/profile/${user}` : null, [user]);
  const s = rec(sec.data);
  const events = rowsOf(sec.data, "events", "items", "recent");
  const ds = rowsOf(decisions.data);
  return (
    <div className="space-y-4">
      <PersonPicker
        labelText="Person"
        value={user}
        onChange={setUser}
        people={dir.people}
        ok={dir.ok}
      />
      {!user ? (
        <Empty>Choose a person to see their account record.</Empty>
      ) : (
        <>
          <Section title="Account profile">
            <Loaded q={profile}>{() => <FactList data={profile.data} />}</Loaded>
          </Section>
          <Section title="Sign in and security activity">
            <Loaded q={sec}>
              {() => (
                <div className="space-y-2">
                  {Object.entries(s).filter(([, v]) => typeof v === "number").length > 0 && (
                    <Tally
                      items={Object.entries(s)
                        .filter(([, v]) => typeof v === "number")
                        .map(([k, v]) => ({ k: nice(k), v: num(v) }))}
                    />
                  )}
                  {events.length === 0 ? (
                    <Empty>No recent activity is recorded.</Empty>
                  ) : (
                    <ul className="space-y-1 text-xs">
                      {events.map((e, i) => (
                        <li
                          key={str(e.id) || i}
                          className="rounded border border-line bg-white p-2"
                        >
                          {nice(str(e.kind ?? e.action ?? e.type))} · {str(e.ip ?? e.detail)} ·{" "}
                          {stamp(str(e.at ?? e.createdAt))}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </Loaded>
          </Section>
          <Section title="Access decisions about this person">
            <Loaded q={decisions}>
              {() =>
                ds.length === 0 ? (
                  <Empty>No access review has decided anything about them.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {ds.map((d, i) => (
                      <li key={str(d.id) || i} className="rounded border border-line bg-white p-2">
                        <StatusPill status={str(d.decision ?? d.status)} />{" "}
                        {str(d.reason ?? d.note)}{" "}
                        <span className="text-xs text-ink/60">
                          {stamp(str(d.decidedAt ?? d.createdAt))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Section>
        </>
      )}
    </div>
  );
}

export function RecordTrailPanel() {
  const courses = useCourseList();
  const progs = useProgrammes();
  const [course, setCourse] = useState("");
  const [prog, setProg] = useState("");
  const approvals = useGet<unknown>(course ? `/courses/${course}/approvals` : null, [course]);
  const history = useGet<unknown>(prog ? `/curriculum/programmes/${prog}/history` : null, [prog]);
  const ap = rowsOf(approvals.data),
    hs = rowsOf(history.data);
  return (
    <div className="space-y-5">
      <Section title="Approvals of a course">
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Choose a course…"
          wide
        />
        {course && (
          <Loaded q={approvals}>
            {() =>
              ap.length === 0 ? (
                <Empty>This course has not been through approval.</Empty>
              ) : (
                <ul className="mt-2 space-y-1 text-sm">
                  {ap.map((a) => (
                    <li key={str(a.id)} className="rounded border border-line bg-white p-2">
                      <StatusPill status={str(a.status)} /> {str(a.note ?? a.reason ?? a.comment)}{" "}
                      <span className="text-xs text-ink/60">{stamp(str(a.createdAt))}</span>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
      </Section>
      <Section title="Everything that changed in a programme">
        <Choose1
          label="Programme"
          value={prog}
          onChange={setProg}
          options={progs.options}
          none="Choose a programme…"
          wide
        />
        {prog && (
          <Loaded q={history}>
            {() =>
              hs.length === 0 ? (
                <Empty>No change is recorded.</Empty>
              ) : (
                <ul className="mt-2 space-y-1 text-xs">
                  {hs.map((h) => (
                    <li key={str(h.id)} className="rounded border border-line bg-white p-2">
                      {nice(str(h.action))} · {nice(str(h.entityType))} · {stamp(str(h.createdAt))}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
      </Section>
    </div>
  );
}

export function ApprovalStatusPanel() {
  const courses = useCourseList();
  const assess = useAssessmentOptions();
  const [course, setCourse] = useState("");
  const [aid, setAid] = useState("");
  const status = useGet<unknown>(course ? `/results-approval/course/${course}/status` : null, [
    course,
  ]);
  const chain = useGet<unknown>(aid ? `/results-approval/${aid}` : null, [aid]);
  const rows = rowsOf(status.data, "assessments", "items", "rows");
  const c = rec(chain.data);
  const steps = rowsOf(c.steps ?? c.stages ?? c.approvals);
  return (
    <div className="space-y-5">
      <Section title="Where each result set in a course has reached">
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Choose a course…"
          wide
        />
        {course && (
          <Loaded q={status}>
            {() =>
              rows.length === 0 ? (
                <Empty>No result set in this course is waiting for approval.</Empty>
              ) : (
                <AutoTable rows={rows} caption="Approval status" skip={["id", "assessmentId"]} />
              )
            }
          </Loaded>
        )}
      </Section>
      <Section title="The approval steps for one assessment">
        <Choose1
          label="Assessment"
          value={aid}
          onChange={setAid}
          options={assess.options}
          none="Choose an assessment…"
          wide
        />
        {aid && (
          <Loaded q={chain}>
            {() =>
              steps.length === 0 && Object.keys(c).length === 0 ? (
                <Empty>Nobody has started approval for this assessment.</Empty>
              ) : (
                <div className="mt-2 space-y-2">
                  <FactList data={c} skip={["steps", "stages", "approvals"]} />
                  {steps.length > 0 && <AutoTable rows={steps} caption="Steps" skip={["id"]} />}
                </div>
              )
            }
          </Loaded>
        )}
      </Section>
    </div>
  );
}

const ACTIONS = [
  { id: "", label: "Any action" },
  { id: "read", label: "Read" },
  { id: "create", label: "Create" },
  { id: "update", label: "Change" },
  { id: "delete", label: "Delete" },
];
export function RolePermissionsPanel() {
  const [role, setRole] = useState("");
  const [resource, setResource] = useState("");
  const [action, setAction] = useState("read");
  const qs = [
    role && `roleName=${encodeURIComponent(role)}`,
    resource && `resourceType=${encodeURIComponent(resource)}`,
  ]
    .filter(Boolean)
    .join("&");
  const q = useGet<unknown>(`/role-permissions/${qs ? `?${qs}` : ""}`, [qs]);
  const rows = rowsOf(q.data);
  const roles = [...new Set(rows.map((r) => str(r.roleName)))].sort();
  const kinds = [...new Set(rows.map((r) => str(r.resourceType)))].sort();
  const check = useGet<unknown>(
    resource && action
      ? `/role-permissions/check?resourceType=${encodeURIComponent(resource)}&action=${action}`
      : null,
    [resource, action],
  );
  return (
    <div className="space-y-4">
      <Banner>
        These are changes that were made to what a role may do, on top of the built-in rules.
      </Banner>
      <div className="grid gap-2 md:grid-cols-2">
        <Select
          label="Role"
          value={role}
          onChange={setRole}
          options={[
            { id: "", label: "Every role" },
            ...roles.map((r) => ({ id: r, label: nice(r) })),
          ]}
        />
        <Select
          label="Kind of record"
          value={resource}
          onChange={setResource}
          options={[
            { id: "", label: "Every kind" },
            ...kinds.map((r) => ({ id: r, label: nice(r) })),
          ]}
        />
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No change has been made; the built-in rules apply.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {rows.map((r) => (
                <li
                  key={str(r.id)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                >
                  <span>
                    {nice(str(r.roleName))} · {nice(str(r.action))} · {nice(str(r.resourceType))}
                  </span>
                  <StatusPill status={r.isGranted === false ? "Denied" : "Granted"} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {resource && (
        <Section title="Can I do this myself?">
          <Select label="Action" value={action} onChange={setAction} options={ACTIONS.slice(1)} />
          <Loaded q={check}>{() => <FactList data={check.data} />}</Loaded>
        </Section>
      )}
    </div>
  );
}
