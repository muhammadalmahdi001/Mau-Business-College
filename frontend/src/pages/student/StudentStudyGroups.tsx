// A55 — study groups and group work: your groups, finding or starting a study group for a course, and the shared space for each (task board, chat, documents, ideas).
// Real routes: GET /me/courses, /registry-col44/groups/mine, /courses/:id/study-groups (GET, POST), /groups/:id/join. Group tools live in components/portal/GroupWorkspace.tsx.
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import GroupWorkspace from "../../components/portal/GroupWorkspace";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, Row, useAction, useGet } from "../../components/portal/ui51";
import { Pick } from "../../components/portal/ui52";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const B = "/registry-col44";
type Mine = {
  id: string;
  name: string;
  kind: string;
  courseId: string;
  status: string;
  role?: string;
};
type Found = {
  id: string;
  name: string;
  description: string | null;
  members: number;
  spaces: number;
  joined: boolean;
};

function Discover({ courseId, onChanged }: { courseId: string; onChanged: () => void }) {
  const q = useGet<Found[]>(`${B}/courses/${courseId}/study-groups`, [courseId]);
  const act = useAction(() => {
    q.reload();
    onChanged();
  });
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [max, setMax] = useState("6");
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3">
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {(d) =>
          d.length ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {d.map((g) => (
                <li key={g.id} className="border border-line p-3 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium">{g.name}</span>
                    {g.joined && <Badge tone="ok">joined</Badge>}
                  </div>
                  {g.description && <p className="mt-1 text-ink/70">{g.description}</p>}
                  <p className="mt-1 text-xs text-ink/60">
                    {g.members} member(s) · {g.spaces} place(s) left
                  </p>
                  {!g.joined && (
                    <button
                      type="button"
                      className="mt-2 text-navy underline disabled:opacity-50"
                      disabled={act.busy || g.spaces < 1}
                      onClick={() =>
                        act.run(
                          `${B}/groups/${g.id}/join`,
                          "POST",
                          undefined,
                          `You joined ${g.name}.`,
                        )
                      }
                    >
                      Join this group
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No open study groups for this course"
              hint="Start one and invite classmates to join."
            />
          )
        }
      </Loaded>
      {open ? (
        <form
          className="max-w-md space-y-2 border border-line p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                `${B}/courses/${courseId}/study-groups`,
                "POST",
                {
                  name: name.trim(),
                  ...(desc.trim() ? { description: desc.trim() } : {}),
                  maxMembers: Number(max) || 6,
                },
                "Group created — you are its first member.",
              )
            ) {
              setOpen(false);
              setName("");
              setDesc("");
            }
          }}
        >
          <Row label="Group name">
            {(id) => (
              <input
                id={id}
                className="input w-full"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Row>
          <Row label="What will you study?" hint="Optional">
            {(id) => (
              <input
                id={id}
                className="input w-full"
                maxLength={500}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
              />
            )}
          </Row>
          <Row label="Largest size">
            {(id) => (
              <input
                id={id}
                type="number"
                min={2}
                max={20}
                className="input w-24"
                value={max}
                onChange={(e) => setMax(e.target.value)}
              />
            )}
          </Row>
          <div className="flex gap-3">
            <button className="btn-primary disabled:opacity-50" disabled={act.busy || !name.trim()}>
              Create group
            </button>
            <button type="button" className="text-sm underline" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
          Start a study group
        </button>
      )}
    </div>
  );
}

function GuidelinesBanner({ courseId }: { courseId: string }) {
  const q = useGet<{
    required: boolean;
    guidelineId?: string;
    title?: string;
    body?: string;
    version?: number;
    status?: string;
  }>(`${B}/courses/${courseId}/guidelines/status`, [courseId]);
  const act = useAction(() => q.reload());
  const [open, setOpen] = useState(false);
  const g = q.data;
  if (!g || !g.required || g.status === "current") return null;
  return (
    <div
      role="region"
      aria-label="Community guidelines"
      className="mb-4 border-2 border-navy p-3 text-sm"
    >
      <p className="font-medium">Please read and accept the community guidelines</p>
      <p className="mt-1 text-ink/70">
        You need to accept them before you can post in this course's discussions.{" "}
        {g.status === "outdated" ? "They have changed since you last accepted." : ""}
      </p>
      <button
        type="button"
        className="mt-2 text-navy underline"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Hide" : "Read"} {g.title ?? "the guidelines"}
      </button>
      {open && (
        <p className="mt-2 whitespace-pre-wrap border-l-2 border-line pl-3 text-ink/80">{g.body}</p>
      )}
      <Notice msg={act.msg} err={act.err} />
      <div className="mt-2">
        <button
          type="button"
          className="btn-primary disabled:opacity-50"
          disabled={act.busy || !g.guidelineId}
          onClick={() =>
            act.run(
              `${B}/guidelines/${g.guidelineId}/acknowledge`,
              "POST",
              undefined,
              "Thank you — you can now post.",
            )
          }
        >
          I have read and accept them
        </button>
      </div>
    </div>
  );
}

export default function StudentStudyGroups() {
  const userName = useCurrentUserName();
  const [sp, setSp] = useSearchParams();
  const courses = useGet<{ courseId: string; title: string }[]>("/me/courses");
  const courseId = sp.get("course") ?? courses.data?.[0]?.courseId ?? "";
  const mine = useGet<Mine[]>(courseId ? `${B}/groups/mine?courseId=${courseId}` : null, [
    courseId,
  ]);
  const active = (mine.data ?? []).filter((g) => g.status !== "archived");
  const groupId = sp.get("group") ?? active[0]?.id ?? "";
  const pick = (g: string) => setSp({ course: courseId, ...(g ? { group: g } : {}) });
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Study groups and group work</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Work together: share tasks, talk, keep documents in one place and brainstorm. Groups your
        trainer sets up for assignments show here too.
      </p>
      <div className="mt-4">
        <Loaded q={courses}>
          {(cs) =>
            !cs.length ? (
              <EmptyState
                title="No courses yet"
                hint="Once you are on a class list, you can join study groups for it."
              />
            ) : (
              <PortalSection title="Your groups">
                <div className="max-w-sm">
                  <Pick
                    label="Course"
                    value={courseId}
                    onChange={(v) => setSp({ course: v })}
                    options={cs.map((c) => ({ id: c.courseId, label: c.title }))}
                    none="Choose…"
                  />
                </div>
                <div className="mt-3">
                  <Loaded q={mine}>
                    {() =>
                      active.length ? (
                        <ul className="flex flex-wrap gap-2">
                          {active.map((g) => (
                            <li key={g.id}>
                              <button
                                type="button"
                                aria-pressed={g.id === groupId}
                                onClick={() => pick(g.id)}
                                className={`border px-3 py-1 text-sm ${g.id === groupId ? "border-navy bg-navy text-white" : "border-line"}`}
                              >
                                {g.name}
                                <span className="ml-1 text-xs opacity-70">({g.kind})</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-ink/70">
                          You are not in a group for this course yet. Join or start one below.
                        </p>
                      )
                    }
                  </Loaded>
                </div>
              </PortalSection>
            )
          }
        </Loaded>
      </div>
      {courseId && (
        <div className="mt-4">
          <GuidelinesBanner courseId={courseId} />
        </div>
      )}
      {groupId && active.some((g) => g.id === groupId) && (
        <div className="mt-4">
          <PortalSection title={active.find((g) => g.id === groupId)?.name ?? "Group"}>
            <GroupWorkspace
              key={groupId}
              groupId={groupId}
              onLeft={() => {
                mine.reload();
                pick("");
              }}
            />
          </PortalSection>
        </div>
      )}
      {courseId && (
        <div className="mt-4">
          <PortalSection title="Find a study group">
            <Discover courseId={courseId} onChanged={mine.reload} />
          </PortalSection>
        </div>
      )}
      <RelatedTools area="studentGroups" />
    </PortalShell>
  );
}
