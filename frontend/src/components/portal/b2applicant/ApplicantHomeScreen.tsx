// B2 APP-001 / APP-002 — applicant home: application status, next step and timeline.
// Routes called: GET /registry-b2-applicant/me/dashboard, GET /registry-b2-applicant/me/applications/:id/timeline
import { Link } from "react-router-dom";
import { Loaded, useGet, when } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { STATUS_WORDS, statusTone, type AppCard, type Step } from "./applicantShared";

const BASE = "/registry-b2-applicant";
type Event = { id: string; kind: string; title: string; detail: string | null; createdAt: string };
type Timeline = { refNumber: string; programme: string; status: string; events: Event[] };

const SCREEN_LINK: Record<string, { to: string; label: string }> = {
  documents: { to: "/applicant/documents", label: "Go to my documents" },
  info: { to: "/applicant/info-requests", label: "Answer the requests" },
  offer: { to: "/applicant/offer", label: "Open my offer" },
  decision: { to: "/applicant/appeal", label: "Read my decision" },
  appeal: { to: "/applicant/appeal", label: "See my appeal" },
};

const MARK: Record<Step["state"], string> = { done: "✓", current: "●", todo: "○", blocked: "–" };
const TXT: Record<Step["state"], string> = {
  done: "Done",
  current: "Now",
  todo: "Later",
  blocked: "On hold",
};

export default function ApplicantHomeScreen() {
  const dash = useGet<{ applications: AppCard[]; total: number }>(`${BASE}/me/dashboard`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="My application"
        intro="Where your application stands and the one thing to do next."
      />
      <Loaded q={dash} empty={<Empty>You have no application yet.</Empty>}>
        {(d) =>
          d.applications.length === 0 ? (
            <Empty>You have no application yet. Apply from the Admissions page.</Empty>
          ) : (
            <div className="space-y-6">
              {d.applications.map((a) => (
                <ApplicationCard key={a.id} app={a} />
              ))}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}

function ApplicationCard({ app }: { app: AppCard }) {
  const link = SCREEN_LINK[app.next.screen];
  const tl = useGet<Timeline>(`${BASE}/me/applications/${app.id}/timeline`);
  return (
    <section
      aria-label={`Application ${app.refNumber}`}
      className="space-y-3 border border-line bg-white p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg">{app.programme}</h2>
          <p className="text-xs text-ink/65">
            {app.level} · reference {app.refNumber}
          </p>
        </div>
        <ToneBadge
          text={app.closed ? "Closed" : (STATUS_WORDS[app.status] ?? app.status)}
          tone={app.closed ? "neutral" : statusTone(app.status)}
        />
      </div>
      <Banner
        tone={app.next.screen === "none" ? "neutral" : "warn"}
        title={app.next.title}
        action={
          link ? (
            <Link
              to={link.to}
              className="inline-flex min-h-[44px] items-center bg-navy px-4 text-sm text-white"
            >
              {link.label}
            </Link>
          ) : undefined
        }
      >
        {app.next.detail}
      </Banner>
      <FigureRow>
        <Figure label="Documents accepted" value={app.documents.accepted} tone="ok" />
        <Figure
          label="Documents missing"
          value={app.documents.missing}
          tone={app.documents.missing ? "warn" : "ok"}
        />
        <Figure
          label="To replace"
          value={app.documents.needsReplacement}
          tone={app.documents.needsReplacement ? "danger" : "ok"}
        />
        <Figure
          label="Unread messages"
          value={app.unreadMessages}
          tone={app.unreadMessages ? "warn" : "neutral"}
        />
      </FigureRow>
      <ol className="grid gap-2 sm:grid-cols-3" aria-label="Application steps">
        {app.steps.map((s) => (
          <li
            key={s.id}
            className={`border p-3 text-sm ${s.state === "current" ? "border-navy bg-navy/5" : "border-line"}`}
          >
            <p className="font-medium">
              <span aria-hidden="true">{MARK[s.state]} </span>
              {s.label}
            </p>
            <p className="text-xs text-ink/65">
              {TXT[s.state]}
              {s.note ? ` · ${s.note}` : ""}
            </p>
          </li>
        ))}
      </ol>
      <Card title="What has happened">
        <Loaded q={tl} empty={<Empty>Nothing yet.</Empty>}>
          {(t) => (
            <ul className="divide-y divide-line text-sm">
              {t.events.map((e) => (
                <li key={e.id} className="py-2">
                  <p className="font-medium">{e.title}</p>
                  {e.detail && <p className="text-ink/75">{e.detail}</p>}
                  <p className="text-xs text-ink/55">{when(e.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </Card>
    </section>
  );
}
