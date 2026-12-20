import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useAsync, useTitle } from "../lib/hooks";
import { fmtRel } from "../lib/format";
import { ROLE_LABEL } from "../lib/labels";
import { useSession } from "../state/session";
import { Alert, AsyncView, Badge, Card, Empty, PageHead, Stat } from "../ui/kit";
import { I } from "../ui/icons";

const TILES = [
  {
    to: "/assistant",
    icon: I.chat,
    title: "Ask the assistant",
    body: "Questions answered from approved college knowledge, with sources you can open.",
    perm: "chat.use",
  },
  {
    to: "/knowledge",
    icon: I.book,
    title: "Search the knowledge base",
    body: "Policies, handbooks and guidance, with version history and approval.",
    perm: "knowledge.read",
  },
  {
    to: "/documents",
    icon: I.doc,
    title: "Work with a document",
    body: "Read, summarise, translate, extract and question any file you upload.",
    perm: "doc.use",
  },
  {
    to: "/learning",
    icon: I.cap,
    title: "Learn and teach",
    body: "Courses, a patient tutor, practice questions and mastery tracking.",
    perm: "edu.use",
  },
  {
    to: "/research",
    icon: I.flask,
    title: "Run a research project",
    body: "Proposals, literature, evidence, methods and a defensible write-up.",
    perm: "res.use",
  },
  {
    to: "/analysis",
    icon: I.chart,
    title: "Analyse data",
    body: "Upload a dataset and get statistics, charts, forecasts and reports.",
    perm: "ana.use",
  },
];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function Home() {
  useTitle("Home");
  const { me, can, canAny } = useSession();
  const convs = useAsync(() => api.get<any>("/chat/conversations"), [], can("chat.use"));
  const notes = useAsync(() => api.get<any[]>("/res/notifications"), [], can("res.use") || can("chat.use"));
  const courses = useAsync(() => api.get<any[]>("/edu/courses"), [], can("edu.use"));
  const projects = useAsync(() => api.get<any[]>("/res/projects"), [], can("res.use"));
  const datasets = useAsync(() => api.get<any[]>("/ana/datasets"), [], can("ana.use"));
  const docs = useAsync(() => api.get<any>("/doc/documents", { limit: 5 }), [], can("doc.use"));
  const first = (me?.name || me?.display_name || "").split(" ")[0];
  const recent: any[] = (convs.data?.conversations || []).slice(0, 5);
  const unread = (notes.data || []).filter((n) => !n.read_at && !n.read).length;
  return (
    <div className="page">
      <div className="hero-card mb">
        <img src="/logo-sm.png" alt="" />
        <div className="eyebrow row gap-sm">
          <span className="star" />
          {ROLE_LABEL[me?.role || ""] || "Welcome"}
        </div>
        <h1 style={{ marginTop: 8 }}>
          {greeting()}
          {first ? `, ${first}` : ""}.
        </h1>
        <p>Everything you need from MAU Business College's institutional intelligence, in one calm place.</p>
      </div>
      <div className="grid g4 mb">
        {can("edu.use") && <Stat label="Courses" value={courses.data?.length ?? "…"} detail="you can study or teach" />}
        {can("res.use") && <Stat label="Research projects" value={projects.data?.length ?? "…"} />}
        {can("ana.use") && <Stat label="Datasets" value={datasets.data?.length ?? "…"} />}
        {can("doc.use") && <Stat label="Documents" value={docs.data?.total ?? "…"} />}
        {can("chat.use") && (
          <Stat
            label="Conversations"
            value={convs.data ? (convs.data.conversations || []).length : "…"}
            detail={unread ? `${unread} unread notification${unread > 1 ? "s" : ""}` : undefined}
          />
        )}
      </div>
      <div className="grid g3 mb">
        {TILES.filter((t) => can(t.perm)).map((t) => (
          <Link key={t.to} to={t.to} className="tile">
            <span className="ic">
              <t.icon />
            </span>
            <div>
              <h4>{t.title}</h4>
              <div className="muted small">{t.body}</div>
            </div>
          </Link>
        ))}
      </div>
      {!canAny(...TILES.map((t) => t.perm)) && (
        <Alert kind="warn" title="No areas are open to your account yet">
          Ask a platform administrator to review your role.
        </Alert>
      )}
      <div className="grid g2">
        {can("chat.use") && (
          <Card
            title="Recent conversations"
            actions={
              <Link to="/assistant" className="small">
                Open the assistant
              </Link>
            }
          >
            <AsyncView state={convs}>
              {() =>
                recent.length ? (
                  <div className="list">
                    {recent.map((c) => (
                      <Link key={c.id} to={`/assistant/${c.id}`} className="list-item">
                        <div>
                          <b>{c.title || "Untitled conversation"}</b>
                          <div className="muted small">
                            {c.message_count} messages · {fmtRel(c.updated_at)}
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <Empty title="No conversations yet">Start one from the assistant.</Empty>
                )
              }
            </AsyncView>
          </Card>
        )}
        {can("edu.use") && (
          <Card
            title="Your courses"
            actions={
              <Link to="/learning" className="small">
                All courses
              </Link>
            }
          >
            <AsyncView state={courses}>
              {(c) =>
                c.length ? (
                  <div className="list">
                    {c.slice(0, 5).map((x) => (
                      <Link key={x.id} to={`/learning/${x.id}`} className="list-item">
                        <div>
                          <b>{x.title}</b>
                          <div className="muted small">
                            {x.code} · {x.programme || x.subject}
                          </div>
                        </div>
                        {x.my_role && <Badge>{x.my_role === "learner" ? "Learner" : "Trainer"}</Badge>}
                      </Link>
                    ))}
                  </div>
                ) : (
                  <Empty title="No courses yet" />
                )
              }
            </AsyncView>
          </Card>
        )}
        {can("res.use") && (
          <Card
            title="Research projects"
            actions={
              <Link to="/research" className="small">
                All projects
              </Link>
            }
          >
            <AsyncView state={projects}>
              {(p) =>
                p.length ? (
                  <div className="list">
                    {p.slice(0, 5).map((x) => (
                      <Link key={x.id} to={`/research/${x.id}`} className="list-item">
                        <div>
                          <b>{x.title}</b>
                          <div className="muted small">Updated {fmtRel(x.updated_at)}</div>
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <Empty title="No projects yet" />
                )
              }
            </AsyncView>
          </Card>
        )}
        {can("ana.use") && (
          <Card
            title="Datasets"
            actions={
              <Link to="/analysis" className="small">
                All datasets
              </Link>
            }
          >
            <AsyncView state={datasets}>
              {(d) =>
                d.length ? (
                  <div className="list">
                    {d.slice(0, 5).map((x) => (
                      <Link key={x.id} to={`/analysis/datasets/${x.id}`} className="list-item">
                        <div>
                          <b>{x.name}</b>
                          <div className="muted small">
                            {x.rows} rows · {x.columns} columns
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <Empty title="No datasets yet" />
                )
              }
            </AsyncView>
          </Card>
        )}
      </div>
    </div>
  );
}
