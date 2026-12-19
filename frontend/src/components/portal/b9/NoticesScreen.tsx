// B9 TRO-016/018 — staff notices with read receipts.
// Routes called: GET /registry-b9-desk/notices, /notices/:id/reach; POST /notices, /notices/:id/read
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet, when, words } from "../ui51";
import { Card } from "../ui56";
import { Empty, PageHeader } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { Pill, TextArea, TextBox, toLocalIso } from "./b9ui";

const BASE = "/registry-b9-desk";
type N = {
  id: string;
  title: string;
  body: string;
  audience: string;
  department: string | null;
  role: string | null;
  pinned: boolean;
  author: string;
  createdAt: string;
  read: boolean;
  mine: boolean;
};
type Reach = { audience: number; readCount: number; readers: { name: string; readAt: string }[] };
const ROLES = [
  "TRAINER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "REGISTRAR",
  "HR_OFFICER",
  "QA_OFFICER",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ICT_ADMIN",
].map((r) => ({ id: r, label: words(r.toLowerCase()) }));

function Item({ n, reload }: { n: N; reload: () => void }) {
  const [show, setShow] = useState(false);
  const act = useAction(reload);
  const reach = useGet<Reach>(show ? `${BASE}/notices/${n.id}/reach` : null);
  return (
    <li className={`border p-3 ${n.read ? "border-line bg-white" : "border-navy bg-navy/5"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">
            {n.pinned ? "📌 " : ""}
            {n.title}
          </p>
          <p className="text-xs text-ink/65">
            {n.author} · {when(n.createdAt)} ·{" "}
            {n.audience === "all_staff"
              ? "All staff"
              : n.audience === "department"
                ? n.department
                : words(n.role)}
          </p>
        </div>
        {!n.read && !n.mine && (
          <ActionButton
            onClick={() =>
              void act.run(`${BASE}/notices/${n.id}/read`, "POST", {}, "Marked as read.")
            }
            busy={act.busy}
          >
            Mark as read
          </ActionButton>
        )}
        {n.read && <Pill text="Read" tone="ok" />}
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm">{n.body}</p>
      {n.mine && (
        <div className="mt-2">
          <button
            type="button"
            className="min-h-[44px] text-sm text-navy underline"
            onClick={() => setShow(!show)}
          >
            {show ? "Hide readers" : "Who has read this?"}
          </button>
          {show && (
            <Loaded q={reach}>
              {(r) => (
                <div className="text-sm">
                  <p>
                    {r.readCount} of {r.audience} have read it.
                  </p>
                  <ul className="list-disc pl-5">
                    {r.readers.map((x, i) => (
                      <li key={i}>
                        {x.name} · {when(x.readAt)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Loaded>
          )}
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
    </li>
  );
}

export default function NoticesScreen() {
  const [tab, setTab] = useState("read");
  const q = useGet<N[]>(`${BASE}/notices`);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [aud, setAud] = useState("all_staff");
  const [dept, setDept] = useState("");
  const [role, setRole] = useState("");
  const [exp, setExp] = useState("");
  const act = useAction(() => {
    setTitle("");
    setBody("");
    q.reload();
  });
  const post = () =>
    void act.run(
      `${BASE}/notices`,
      "POST",
      {
        title,
        body,
        audience: aud,
        department: dept || undefined,
        role: role || undefined,
        expiresAt: exp ? toLocalIso(exp) : null,
      },
      "Notice posted.",
    );
  const bad =
    title.trim().length < 3
      ? "Add a title."
      : body.trim().length < 10
        ? "Write the notice (10+ characters)."
        : aud === "role" && !role
          ? "Choose the role."
          : "";
  return (
    <div className="space-y-4">
      <PageHeader
        title="Staff notices"
        intro="Announcements to staff. Authors can see who has read theirs."
      />
      <Tabs
        label="Notices"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "read", label: "Notices for me" },
          { id: "post", label: "Post a notice" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "read" && (
          <Loaded q={q} empty={<Empty>No notices.</Empty>}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>No notices.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((n) => (
                    <Item key={n.id} n={n} reload={q.reload} />
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
        {tab === "post" && (
          <Card title="New notice">
            <div className="space-y-3">
              <TextBox label="Title" value={title} onChange={setTitle} />
              <TextArea label="Message" value={body} onChange={setBody} />
              <SelectField
                label="Who is it for?"
                value={aud}
                onChange={setAud}
                options={[
                  { id: "all_staff", label: "All staff" },
                  { id: "department", label: "One department" },
                  { id: "role", label: "One role" },
                ]}
              />
              {aud === "department" && (
                <TextBox
                  label="Department"
                  hint="Heads of department post to their own department automatically."
                  value={dept}
                  onChange={setDept}
                />
              )}
              {aud === "role" && (
                <SelectField
                  label="Role"
                  value={role}
                  onChange={setRole}
                  blank="Choose…"
                  options={ROLES}
                />
              )}
              <TextBox
                label="Expires (optional)"
                type="datetime-local"
                value={exp}
                onChange={setExp}
              />
              <ActionButton onClick={post} disabled={!!bad} why={bad} busy={act.busy}>
                Post notice
              </ActionButton>
              <Notice msg={act.msg} err={act.err} />
            </div>
          </Card>
        )}
      </TabPanel>
    </div>
  );
}
