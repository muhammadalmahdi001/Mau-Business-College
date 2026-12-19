// A60 EXTN017 — notification wording: change the subject and message of each automatic notification per language, see it with sample details filled in, and go back to the standard wording.
// Real routes (under /registry-extn44): GET /notification-events, GET /notification-templates, PUT /notification-templates/:event {locale, subject, body},
// POST /notification-templates/:event/preview {locale, vars}, DELETE /notification-templates/:event?locale=.
import { useEffect, useMemo, useRef, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import { Banner, Hint, asArr, str, type Rec } from "../ui57";
import { Go, pick, stampOf } from "../ui59";
import { Aside, Block, Select, State, listIn } from "../ui60";

const B = "/registry-extn44";
const EVENT_WORDS: Record<string, string> = {
  assignment_due: "An assignment is due",
  grade_released: "A grade was released",
  enrolment_confirmed: "Enrolment confirmed",
  session_reminder: "Live session reminder",
  discussion_reply: "Someone replied in a discussion",
  account_welcome: "Welcome to a new account",
};
const SAMPLES: Record<string, string> = {
  name: "Amina",
  course: "Introduction to Welding",
  title: "Joint inspection",
  dueDate: "Friday 12 June",
  score: "78",
  startDate: "Monday 3 May",
  time: "10:00",
  link: "https://college.example/live",
  topic: "Safety on site",
  author: "Mr Otieno",
  loginUrl: "https://college.example/login",
};
const words = (e: string) => EVENT_WORDS[e] ?? e.replace(/_/g, " ");

export default function NotificationTemplatesPanel() {
  const events = useGet<unknown>(`${B}/notification-events`);
  const list = useGet<unknown>(`${B}/notification-templates`);
  const locales = useGet<unknown>("/registry-lms38/locales");
  const act = useAction(list.reload);
  const prev = useCall<Rec>();
  const [event, setEvent] = useState("");
  const [locale, setLocale] = useState("en");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const area = useRef<HTMLTextAreaElement | null>(null);
  const evs = listIn(events.data).map((e) => ({
    event: pick(e, "event"),
    placeholders: asArr<string>(e, "placeholders").map(String),
  }));
  const saved = listIn(list.data);
  const cur = evs.find((e) => e.event === event);
  const mine = saved.find((r) => pick(r, "event") === event && pick(r, "locale") === locale);
  useEffect(() => {
    setSubject(pick(mine ?? {}, "subject"));
    setBody(pick(mine ?? {}, "body"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event, locale, list.data]);
  const used = useMemo(
    () => Array.from(`${subject} ${body}`.matchAll(/\{\{\s*(\w+)\s*\}\}/g)).map((m) => m[1]),
    [subject, body],
  );
  const unknown = cur ? Array.from(new Set(used.filter((u) => !cur.placeholders.includes(u)))) : [];
  const problems: string[] = [];
  if (subject.trim().length < 3 || subject.length > 150)
    problems.push("The subject needs 3 to 150 characters.");
  if (body.trim().length < 10 || body.length > 5000)
    problems.push("The message needs 10 to 5000 characters.");
  for (const u of unknown) problems.push(`{{${u}}} is not available for this notification.`);
  if (/<script|javascript:/i.test(subject + body)) problems.push("Scripts are not allowed.");
  const vars = useMemo(
    () => Object.fromEntries((cur?.placeholders ?? []).map((p) => [p, SAMPLES[p] ?? p])),
    [cur],
  );
  const insert = (p: string) => {
    const el = area.current;
    const token = `{{${p}}}`;
    if (!el) return setBody(body + token);
    const s = el.selectionStart ?? body.length;
    const e = el.selectionEnd ?? body.length;
    setBody(body.slice(0, s) + token + body.slice(e));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + token.length, s + token.length);
    });
  };
  const codes = listIn(locales.data).map((l) => ({
    id: pick(l, "code"),
    label: pick(l, "name", "code"),
  }));
  return (
    <div className="space-y-4">
      <Aside>
        Each notification has standard wording. Write your own to change it for one language. Put{" "}
        {"{{name}}"}-style placeholders where the real details should go.
      </Aside>
      <FigureRow>
        <Figure label="Notifications" value={evs.length} />
        <Figure label="With your own wording" value={saved.length} />
      </FigureRow>
      <Loaded q={events}>
        {() => (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a notification">
            {evs.map((e) => (
              <Chip
                key={e.event}
                on={event === e.event}
                onClick={() => setEvent(e.event)}
                count={saved.filter((r) => pick(r, "event") === e.event).length || undefined}
              >
                {words(e.event)}
              </Chip>
            ))}
          </div>
        )}
      </Loaded>
      {!event ? (
        <p className="text-sm text-ink/60">Choose a notification above.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Block title={words(event)}>
            <Select
              label="Language"
              value={locale}
              onChange={setLocale}
              options={codes.length ? codes : [{ id: "en", label: "English" }]}
            />
            <State tone={mine ? "ok" : "neutral"}>
              {mine
                ? `Your wording, saved ${stampOf(mine.updatedAt)}`
                : "Using the standard wording"}
            </State>
            <Field label="Subject" value={subject} onChange={setSubject} max={150} required />
            <div>
              <label htmlFor="a60-nt-body" className="block text-sm font-medium">
                Message
              </label>
              <textarea
                id="a60-nt-body"
                ref={area}
                className="input mt-1 w-full"
                rows={8}
                maxLength={5000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>
            <div>
              <p className="text-xs text-ink/60">Insert a detail:</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {(cur?.placeholders ?? []).map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="border border-line bg-white px-2 py-1 text-xs hover:border-navy"
                    onClick={() => insert(p)}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
            {problems.length > 0 && <Banner tone="warn">{problems[0]}</Banner>}
            <div className="flex flex-wrap items-center gap-3">
              <Go
                onClick={() =>
                  act.run(
                    `${B}/notification-templates/${encodeURIComponent(event)}`,
                    "PUT",
                    { locale, subject: subject.trim(), body },
                    "Wording saved.",
                  )
                }
                busy={act.busy}
                disabled={problems.length > 0}
              >
                Save wording
              </Go>
              <Go
                quiet
                busy={prev.busy}
                disabled={problems.length > 0 && unknown.length > 0}
                onClick={() =>
                  prev.call(
                    `${B}/notification-templates/${encodeURIComponent(event)}/preview`,
                    "POST",
                    { locale, vars },
                  )
                }
              >
                Preview
              </Go>
              {mine && (
                <TwoStep
                  label="Back to standard"
                  sure="Yes, restore"
                  onYes={() =>
                    act.run(
                      `${B}/notification-templates/${encodeURIComponent(event)}?locale=${encodeURIComponent(locale)}`,
                      "DELETE",
                      undefined,
                      "Back to the standard wording.",
                    )
                  }
                />
              )}
            </div>
            <Notice msg={act.msg} err={act.err} />
          </Block>
          <Block
            title="What people will see"
            hint="Sample details are filled in. Saved wording is previewed, not what is in the boxes."
          >
            {prev.err && <Banner tone="danger">{prev.err}</Banner>}
            {prev.data ? (
              <div className="space-y-2 border border-line bg-white p-4">
                <p className="text-xs uppercase tracking-wide text-ink/55">
                  {str(prev.data.source) === "custom" ? "Your wording" : "Standard wording"}
                </p>
                <p className="font-medium">{str(prev.data.subject)}</p>
                <p className="whitespace-pre-wrap text-sm">{str(prev.data.body)}</p>
              </div>
            ) : (
              <p className="text-sm text-ink/60">Press Preview to see it.</p>
            )}
            <Hint>
              Sample:{" "}
              {Object.entries(vars)
                .map(([k, v]) => `${k} = ${v}`)
                .join(" · ")}
            </Hint>
          </Block>
        </div>
      )}
    </div>
  );
}
