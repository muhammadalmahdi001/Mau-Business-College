// A58 IAM — the account security centre, one component used by the student, trainer and admin portals.
// Real routes (under /registry-iam): GET /email/status, POST /email/request, GET /phone/status, POST /phone/request|/phone/confirm,
// GET /mfa/status, POST /mfa/setup|/mfa/confirm|/mfa/disable|/mfa/recovery-codes, GET /sessions/mine, POST /sessions/:id/end|/sessions/end-others,
// GET|POST /login-notices, POST /login-notices/test, GET|POST /visibility, GET /password-policy. Also GET /security-events/mine for recent sign-ins.
// Replaces generated forms for IAM013, IAM014, IAM018, IAM022, IAM039 and IAM045 (the self-service parts).
import { useState } from "react";
import { Link } from "react-router-dom";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet, when } from "./ui51";
import { Card, Field, Figure, FigureRow, Meter, SubHead, TwoStep, plural, useCall } from "./ui56";
import {
  Banner,
  Cols,
  Empty,
  Hint,
  KeyValue,
  Segmented,
  Steps,
  Toggle,
  asArr,
  bool,
  first,
  num,
  rec,
  str,
  type Rec,
  usePersisted,
} from "./ui57";
import {
  CodeInput,
  CopyButton,
  Dot,
  Explain,
  Secret,
  Timeline,
  classesIn,
  passwordProblems,
  type PasswordRules,
} from "./ui58";

const B = "/registry-iam";
const TABS = [
  { id: "overview", label: "Overview" },
  { id: "verify", label: "Verify e-mail and phone" },
  { id: "twostep", label: "Two-step sign-in" },
  { id: "devices", label: "Devices and sessions" },
  { id: "alerts", label: "Sign-in alerts" },
  { id: "visibility", label: "Who sees my profile" },
  { id: "password", label: "Password" },
];

/* ---------- overview ---------- */
function OverviewTab({ go }: { go: (t: string) => void }) {
  const email = useGet<Rec>(`${B}/email/status`);
  const phone = useGet<Rec>(`${B}/phone/status`);
  const mfa = useGet<Rec>(`${B}/mfa/status`);
  const sess = useGet<unknown>(`${B}/sessions/mine`);
  const notices = useGet<Rec>(`${B}/login-notices`);
  const e = rec(email.data);
  const p = rec(phone.data);
  const m = rec(mfa.data);
  const n = rec(notices.data);
  const sessions = asArr<Rec>(sess.data, "sessions", "items");
  const checks = [
    { id: "email", label: "E-mail address verified", ok: bool(e.verified), tab: "verify" },
    { id: "phone", label: "Mobile number verified", ok: bool(p.verified), tab: "verify" },
    { id: "mfa", label: "Two-step sign-in is on", ok: bool(m.enabled), tab: "twostep" },
    {
      id: "alerts",
      label: "I am told about new sign-ins",
      ok: bool(n.onNewDevice) || bool(n.onEveryLogin),
      tab: "alerts",
    },
    {
      id: "sessions",
      label: "Few devices signed in",
      ok: sessions.length > 0 && sessions.length <= 3,
      tab: "devices",
    },
  ];
  const done = checks.filter((c) => c.ok).length;
  const tone = done >= 4 ? "ok" : done >= 2 ? "warn" : "danger";
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure
          label="Protection"
          value={`${done} of ${checks.length}`}
          tone={tone}
          hint="Checks passed"
        />
        <Figure
          label="E-mail"
          value={bool(e.verified) ? "Verified" : "Not verified"}
          tone={bool(e.verified) ? "ok" : "warn"}
          hint={first(e.email)}
        />
        <Figure
          label="Two-step sign-in"
          value={bool(m.enabled) ? "On" : "Off"}
          tone={bool(m.enabled) ? "ok" : "warn"}
          hint={bool(m.enabled) ? `${num(m.recoveryCodesLeft)} recovery codes left` : "Recommended"}
        />
        <Figure label="Signed in on" value={plural(sessions.length, "device")} />
      </FigureRow>
      <Meter value={done} max={checks.length} label="Account protection" tone={tone} />
      <Card title="What to do next">
        <ul className="divide-y divide-line">
          {checks.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <Dot tone={c.ok ? "ok" : "warn"} text={c.label} />
              {!c.ok && (
                <button
                  type="button"
                  className="text-sm text-navy underline"
                  onClick={() => go(c.tab)}
                >
                  Fix this
                </button>
              )}
            </li>
          ))}
        </ul>
      </Card>
      {bool(e.required) && !bool(e.verified) && (
        <Banner tone="warn" title="Your college asks every account to verify its e-mail">
          Some tools may be limited until you do.
        </Banner>
      )}
      <Explain title="Why this matters">
        Your account holds your results, fees and personal details. Two-step sign-in and a verified
        phone mean a stolen password alone is not enough to get in.
      </Explain>
    </div>
  );
}

/* ---------- verify ---------- */
function EmailBox() {
  const q = useGet<Rec>(`${B}/email/status`);
  const send = useCall<Rec>();
  const e = rec(q.data);
  return (
    <Card title="E-mail address" tone={bool(e.verified) ? "ok" : "warn"}>
      <Loaded q={q}>
        {() => (
          <div className="space-y-2 text-sm">
            <KeyValue
              items={[
                { k: "Address", v: first(e.email, "—") },
                { k: "Status", v: bool(e.verified) ? "Verified" : "Not verified yet" },
                ...(bool(e.verified) ? [{ k: "Verified", v: when(str(e.verifiedAt)) }] : []),
              ]}
            />
            {!bool(e.verified) && (
              <>
                <p>We send a link to this address. It stays valid for 48 hours.</p>
                <button
                  className="btn-primary disabled:opacity-50"
                  disabled={send.busy}
                  onClick={async () => {
                    const r = await send.call(`${B}/email/request`, "POST");
                    if (r) q.reload();
                  }}
                >
                  {send.busy ? "Sending…" : "Send me the link"}
                </button>
                {send.data && bool(rec(send.data).sent) && (
                  <p role="status" className="text-green-800">
                    Sent. Open the message and tap the link, then come back and refresh.
                  </p>
                )}
                {send.err && (
                  <p role="alert" className="text-red-700">
                    {send.err}
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </Loaded>
    </Card>
  );
}

function PhoneBox() {
  const q = useGet<Rec>(`${B}/phone/status`);
  const ask = useCall<Rec>();
  const check = useAction(() => q.reload());
  const [code, setCode] = useState("");
  const p = rec(q.data);
  const sent = ask.data && bool(rec(ask.data).sent);
  return (
    <Card title="Mobile number" tone={bool(p.verified) ? "ok" : "warn"}>
      <Loaded q={q}>
        {() => (
          <div className="space-y-3 text-sm">
            <KeyValue
              items={[
                { k: "Number", v: first(p.phone, "none on your profile") },
                { k: "Status", v: bool(p.verified) ? "Verified" : "Not verified yet" },
              ]}
            />
            {!p.phone && (
              <Banner tone="warn">
                Add a Kenyan mobile number to your profile first, then come back.
              </Banner>
            )}
            {!bool(p.verified) && !!p.phone && (
              <>
                <button
                  className="btn-primary disabled:opacity-50"
                  disabled={ask.busy}
                  onClick={() => ask.call(`${B}/phone/request`, "POST")}
                >
                  {ask.busy ? "Sending…" : sent ? "Send a new code" : "Text me a code"}
                </button>
                {sent && (
                  <p role="status" className="text-green-800">
                    A code was sent to {first(rec(ask.data).to, "your phone")}. It works for{" "}
                    {num(rec(ask.data).expiresInMinutes, 10)} minutes.
                  </p>
                )}
                {ask.err && (
                  <p role="alert" className="text-red-700">
                    {ask.err}
                  </p>
                )}
                {sent && (
                  <form
                    className="space-y-2"
                    onSubmit={async (ev) => {
                      ev.preventDefault();
                      if (
                        await check.run(`${B}/phone/confirm`, "POST", { code }, "Number verified.")
                      )
                        setCode("");
                    }}
                  >
                    <CodeInput
                      labelText="Code from the text message"
                      value={code}
                      onChange={setCode}
                    />
                    <button
                      className="btn-primary disabled:opacity-50"
                      disabled={check.busy || code.length < 4}
                    >
                      Confirm number
                    </button>
                    <Notice msg={check.msg} err={check.err} />
                  </form>
                )}
              </>
            )}
          </div>
        )}
      </Loaded>
    </Card>
  );
}

function VerifyTab() {
  return (
    <Cols>
      <EmailBox />
      <PhoneBox />
    </Cols>
  );
}

/* ---------- two-step sign-in ---------- */
type Setup = { secret?: string; otpauthUrl?: string };

function RecoveryCodes({ codes }: { codes: string[] }) {
  const text = `Recovery codes for two-step sign-in\nEach code works once.\n\n${codes.join("\n")}\n`;
  const save = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="border border-gold/60 bg-gold/10 p-3 text-sm" role="status">
      <p className="font-medium">Keep these recovery codes somewhere safe</p>
      <p className="text-ink/75">
        Each works once if you lose your phone. They are shown only now and are not stored by this
        page.
      </p>
      <ul className="mt-2 grid gap-1 font-mono text-base sm:grid-cols-2">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="mt-2 flex gap-4">
        <CopyButton text={codes.join("\n")} labelText="Copy all" />
        <button type="button" className="text-xs underline" onClick={save}>
          Save as a text file
        </button>
      </div>
    </div>
  );
}

function TwoStepTab() {
  const status = useGet<Rec>(`${B}/mfa/status`);
  const begin = useCall<Setup>();
  const confirm = useCall<Rec>();
  const off = useAction(() => status.reload());
  const regen = useCall<Rec>();
  const [code, setCode] = useState("");
  const [offCode, setOffCode] = useState("");
  const [regenCode, setRegenCode] = useState("");
  const s = rec(status.data);
  const on = bool(s.enabled);
  const setup = begin.data;
  const codes = asArr<string>(rec(confirm.data).recoveryCodes);
  const fresh = asArr<string>(rec(regen.data).recoveryCodes);
  const stage = on ? 3 : setup ? 1 : 0;
  return (
    <div className="space-y-4">
      <Loaded q={status}>
        {() => (
          <>
            <Banner
              tone={on ? "ok" : "warn"}
              title={on ? "Two-step sign-in is on" : "Two-step sign-in is off"}
            >
              {on
                ? `Turned on ${when(str(s.since))}. ${num(s.recoveryCodesLeft)} recovery codes left.`
                : "Turn it on so a password alone cannot open your account."}
            </Banner>
            <Steps
              items={[
                {
                  id: "1",
                  title: "Start set-up",
                  note: "We make a secret key for your account.",
                  state: stage > 0 ? "done" : "current",
                },
                {
                  id: "2",
                  title: "Add it to an authenticator app",
                  note: "Any app that makes 6-digit codes works.",
                  state: stage > 1 ? "done" : stage === 1 ? "current" : "locked",
                },
                {
                  id: "3",
                  title: "Confirm with a code",
                  note: "This turns two-step sign-in on and gives you recovery codes.",
                  state: stage >= 3 ? "done" : "locked",
                },
              ]}
            />
          </>
        )}
      </Loaded>

      {!on && !setup && (
        <div>
          <button
            className="btn-primary disabled:opacity-50"
            disabled={begin.busy}
            onClick={() => begin.call(`${B}/mfa/setup`, "POST")}
          >
            {begin.busy ? "Starting…" : "Start set-up"}
          </button>
          {begin.err && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {begin.err}
            </p>
          )}
        </div>
      )}

      {!on && setup && (
        <Card title="Add the key to your authenticator app">
          <div className="space-y-3">
            <p className="text-sm">
              Open your authenticator app, choose “enter a setup key” and type the key below. Choose
              a time-based key. If you are on a phone with the app installed, the link opens it
              directly.
            </p>
            <Secret value={str(setup.secret)} labelText="Setup key" />
            {setup.otpauthUrl && (
              <p className="text-sm">
                <a className="underline" href={setup.otpauthUrl}>
                  Open in my authenticator app
                </a>
              </p>
            )}
            <Hint>
              For your safety this page does not draw a QR picture: that would send your secret key
              to a website outside the college.
            </Hint>
            <form
              className="space-y-2"
              onSubmit={async (ev) => {
                ev.preventDefault();
                const r = await confirm.call(`${B}/mfa/confirm`, "POST", { code });
                if (r) {
                  setCode("");
                  status.reload();
                }
              }}
            >
              <CodeInput
                labelText="Code shown in the app now"
                value={code}
                onChange={setCode}
                hint="The code changes every 30 seconds. Check your phone's clock is set automatically."
              />
              <button
                className="btn-primary disabled:opacity-50"
                disabled={confirm.busy || code.length < 6}
              >
                {confirm.busy ? "Checking…" : "Turn on two-step sign-in"}
              </button>
              {confirm.err && (
                <p role="alert" className="text-sm text-red-700">
                  {confirm.err}
                </p>
              )}
            </form>
          </div>
        </Card>
      )}

      {codes.length > 0 && <RecoveryCodes codes={codes} />}

      {on && (
        <Cols>
          <Card title="Get new recovery codes">
            <form
              className="space-y-2"
              onSubmit={async (ev) => {
                ev.preventDefault();
                const r = await regen.call(`${B}/mfa/recovery-codes`, "POST", { code: regenCode });
                if (r) {
                  setRegenCode("");
                  status.reload();
                }
              }}
            >
              <p className="text-sm">The old codes stop working as soon as you make new ones.</p>
              <CodeInput
                labelText="Code from your authenticator app"
                value={regenCode}
                onChange={setRegenCode}
              />
              <button
                className="btn-primary disabled:opacity-50"
                disabled={regen.busy || regenCode.length < 6}
              >
                Make new codes
              </button>
              {regen.err && (
                <p role="alert" className="text-sm text-red-700">
                  {regen.err}
                </p>
              )}
            </form>
            {fresh.length > 0 && (
              <div className="mt-3">
                <RecoveryCodes codes={fresh} />
              </div>
            )}
          </Card>
          <Card title="Turn two-step sign-in off" tone="danger">
            <form
              className="space-y-2"
              onSubmit={async (ev) => {
                ev.preventDefault();
                if (
                  await off.run(
                    `${B}/mfa/disable`,
                    "POST",
                    { code: offCode },
                    "Two-step sign-in is off.",
                  )
                )
                  setOffCode("");
              }}
            >
              <p className="text-sm">
                This makes your account easier to break into. Enter a current code, or one of your
                recovery codes, to confirm it is you.
              </p>
              <Field
                label="Authenticator or recovery code"
                value={offCode}
                onChange={setOffCode}
                max={20}
                required
              />
              <TwoStep
                danger
                label="Turn it off"
                sure="Yes, turn it off"
                disabled={off.busy || offCode.length < 6}
                onYes={() =>
                  off.run(`${B}/mfa/disable`, "POST", { code: offCode }, "Two-step sign-in is off.")
                }
              />
              <Notice msg={off.msg} err={off.err} />
            </form>
          </Card>
        </Cols>
      )}
    </div>
  );
}

/* ---------- devices and sessions ---------- */
const FLAG: Record<string, string> = {
  new_device: "New device",
  new_network: "New network",
  after_failures: "After failed attempts",
  rapid_network_change: "Fast network change",
};
const KIND: Record<string, string> = {
  login_success: "Signed in",
  login_failed: "Failed sign-in",
  password_changed: "Password changed",
  password_reset: "Password reset",
  sessions_revoked: "Signed out everywhere",
};

function DevicesTab() {
  const sess = useGet<unknown>(`${B}/sessions/mine`);
  const events = useGet<Rec>("/security-events/mine");
  const act = useAction(() => sess.reload());
  const rows = asArr<Rec>(sess.data, "sessions", "items");
  const recent = asArr<Rec>(events.data, "recent");
  const others = rows.filter((r) => !bool(r.current)).length;
  return (
    <div className="space-y-4">
      <SubHead
        title="Where you are signed in"
        hint="If you do not recognise a device, end it and change your password."
        action={
          others > 0 ? (
            <TwoStep
              danger
              label={`Sign out the other ${plural(others, "device")}`}
              sure="Yes, sign them out"
              disabled={act.busy}
              onYes={() =>
                act.run(
                  `${B}/sessions/end-others`,
                  "POST",
                  undefined,
                  "Other devices were signed out.",
                )
              }
            />
          ) : undefined
        }
      />
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={sess} empty={<Empty>No active sessions.</Empty>}>
        {() =>
          rows.length === 0 ? (
            <Empty>No active sessions.</Empty>
          ) : (
            <ul className="divide-y divide-line border border-line bg-white">
              {rows.map((r) => (
                <li
                  key={str(r.id)}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {first(r.device, "Unknown device")}
                      {bool(r.current) && (
                        <span className="ml-2 text-xs text-forest">this device</span>
                      )}
                    </p>
                    <p className="text-xs text-ink/60">
                      Network {first(r.ip, "unknown")} · signed in {when(str(r.signedInAt))} · last
                      active {when(str(r.lastSeenAt))}
                    </p>
                  </div>
                  {!bool(r.current) && (
                    <TwoStep
                      danger
                      label="End this session"
                      sure="Yes, end it"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/sessions/${encodeURIComponent(str(r.id))}/end`,
                          "POST",
                          undefined,
                          "Session ended.",
                        )
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <SubHead
        title="Recent account activity"
        hint="Sign-ins, failed attempts and password changes."
      />
      <Loaded q={events}>
        {() => (
          <Timeline
            empty="No recent activity recorded."
            items={recent.slice(0, 15).map((r, i) => {
              const flags = asArr<string>(r.flags);
              const bad = str(r.kind) === "login_failed" || flags.includes("after_failures");
              return {
                id: str(r.id, String(i)),
                at: str(r.at),
                title: KIND[str(r.kind)] ?? str(r.kind),
                tone: bad ? "danger" : flags.length ? "warn" : "ok",
                note: (
                  <>
                    {first(r.device, "unknown device")} · {first(r.ip, "unknown network")}
                    {flags.length > 0 && ` · ${flags.map((f) => FLAG[f] ?? f).join(", ")}`}
                  </>
                ),
              };
            })}
          />
        )}
      </Loaded>
    </div>
  );
}

/* ---------- alerts ---------- */
function AlertsTab() {
  const q = useGet<Rec>(`${B}/login-notices`);
  const save = useAction(() => q.reload());
  const test = useAction();
  const s = rec(q.data);
  const set = (k: string, v: boolean) =>
    save.run(`${B}/login-notices`, "POST", { [k]: v }, "Saved.");
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <Card title="Tell me when">
            <div className="space-y-4">
              <Toggle
                label="A new device or network signs in"
                hint="Recommended. We e-mail you and show a notice in the portal."
                on={bool(s.onNewDevice)}
                onChange={(v) => set("onNewDevice", v)}
                disabled={save.busy}
              />
              <Toggle
                label="Anyone signs in, every time"
                hint="Useful if you share a computer. Can be a lot of messages."
                on={bool(s.onEveryLogin)}
                onChange={(v) => set("onEveryLogin", v)}
                disabled={save.busy}
              />
              <Toggle
                label="Someone fails to sign in several times"
                hint="A warning that someone may be guessing your password."
                on={bool(s.onFailedAttempts)}
                onChange={(v) => set("onFailedAttempts", v)}
                disabled={save.busy}
              />
              <Notice msg={save.msg} err={save.err} />
            </div>
          </Card>
        )}
      </Loaded>
      <Card title="Check that alerts reach me">
        <p className="text-sm">
          We send a sample sign-in alert to your e-mail and your portal notices.
        </p>
        <button
          className="btn-primary mt-2 disabled:opacity-50"
          disabled={test.busy}
          onClick={() =>
            test.run(
              `${B}/login-notices/test`,
              "POST",
              undefined,
              "Sample sent. Look in your inbox.",
            )
          }
        >
          Send a sample alert
        </button>
        <div className="mt-2">
          <Notice msg={test.msg} err={test.err} />
        </div>
      </Card>
    </div>
  );
}

/* ---------- profile visibility ---------- */
const LEVELS = [
  { id: "everyone", label: "Everyone at the college" },
  { id: "my_courses", label: "People in my courses" },
  { id: "staff", label: "Staff only" },
  { id: "private", label: "Only me" },
] as const;
type Level = (typeof LEVELS)[number]["id"];
type Vis = {
  level: Level;
  showEmail: boolean;
  showPhone: boolean;
  showPhoto: boolean;
  showLastSeen: boolean;
};

/** The same rule the server applies, used here only to preview what each kind of viewer would see. */
function seen(v: Vis, who: "classmate" | "stranger" | "staff") {
  if (who === "staff")
    return { name: true, role: true, email: true, phone: true, photo: v.showPhoto, lastSeen: true };
  const allowed = v.level === "everyone" || (v.level === "my_courses" && who === "classmate");
  if (!allowed)
    return {
      name: v.level !== "private",
      role: false,
      email: false,
      phone: false,
      photo: false,
      lastSeen: false,
    };
  return {
    name: true,
    role: true,
    email: v.showEmail,
    phone: v.showPhone,
    photo: v.showPhoto,
    lastSeen: v.showLastSeen,
  };
}

function VisibilityTab() {
  const q = useGet<Rec>(`${B}/visibility`);
  const save = useAction(() => q.reload());
  const d = rec(q.data);
  const v: Vis = {
    level: (LEVELS.find((l) => l.id === str(d.level))?.id ?? "my_courses") as Level,
    showEmail: bool(d.showEmail),
    showPhone: bool(d.showPhone),
    showPhoto: d.showPhoto === undefined ? true : bool(d.showPhoto),
    showLastSeen: bool(d.showLastSeen),
  };
  const put = (patch: Partial<Vis>) => save.run(`${B}/visibility`, "POST", patch, "Saved.");
  const rows: { k: keyof ReturnType<typeof seen>; l: string }[] = [
    { k: "name", l: "Name" },
    { k: "role", l: "Role" },
    { k: "email", l: "E-mail" },
    { k: "phone", l: "Phone" },
    { k: "photo", l: "Photo" },
    { k: "lastSeen", l: "Last seen" },
  ];
  const who = [
    { id: "classmate" as const, l: "A classmate" },
    { id: "stranger" as const, l: "Someone else" },
    { id: "staff" as const, l: "College staff" },
  ];
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <Cols>
            <Card title="Who can open my profile">
              <div className="space-y-4">
                <Segmented
                  name="Profile visibility"
                  value={v.level}
                  onChange={(l) => put({ level: l })}
                  options={LEVELS.map((l) => ({ id: l.id, label: l.label }))}
                />
                <Toggle
                  label="Show my e-mail"
                  on={v.showEmail}
                  onChange={(x) => put({ showEmail: x })}
                  disabled={save.busy}
                />
                <Toggle
                  label="Show my phone number"
                  on={v.showPhone}
                  onChange={(x) => put({ showPhone: x })}
                  disabled={save.busy}
                />
                <Toggle
                  label="Show my photo"
                  on={v.showPhoto}
                  onChange={(x) => put({ showPhoto: x })}
                  disabled={save.busy}
                />
                <Toggle
                  label="Show when I was last online"
                  on={v.showLastSeen}
                  onChange={(x) => put({ showLastSeen: x })}
                  disabled={save.busy}
                />
                <Notice msg={save.msg} err={save.err} />
              </div>
            </Card>
            <Card title="What others would see">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[320px] border-collapse text-sm">
                  <caption className="sr-only">
                    What each kind of viewer would see of your profile
                  </caption>
                  <thead>
                    <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink/55">
                      <th scope="col" className="py-1.5 font-medium" />
                      {who.map((w) => (
                        <th key={w.id} scope="col" className="px-2 py-1.5 text-center font-medium">
                          {w.l}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.k} className="border-b border-line/70">
                        <th scope="row" className="py-1.5 text-left font-normal">
                          {r.l}
                        </th>
                        {who.map((w) => (
                          <td key={w.id} className="px-2 py-1.5 text-center">
                            {seen(v, w.id)[r.k] ? (
                              <span className="text-forest" aria-label="visible">
                                ✓
                              </span>
                            ) : (
                              <span className="text-ink/40" aria-label="hidden">
                                —
                              </span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Hint>Staff who need your details for their work can always see them.</Hint>
            </Card>
          </Cols>
        )}
      </Loaded>
    </div>
  );
}

/* ---------- password ---------- */
function PasswordTab() {
  const q = useGet<Rec>(`${B}/password-policy`);
  const [pw, setPw] = useState("");
  const d = rec(q.data);
  const rules: PasswordRules = {
    minLength: num(d.minLength, 10),
    minClasses: num(d.minClasses, 3),
    maxAgeDays: num(d.maxAgeDays, 0),
    blockReuse: num(d.blockReuse, 1),
  };
  const problems = passwordProblems(pw, rules);
  const score = Math.min(
    100,
    Math.round(
      (Math.min(pw.length, rules.minLength + 6) / (rules.minLength + 6)) * 60 + classesIn(pw) * 10,
    ),
  );
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <Cols>
            <Card title="The college password rules">
              <KeyValue
                items={[
                  { k: "Shortest allowed", v: `${rules.minLength} characters` },
                  { k: "Kinds of character", v: `At least ${rules.minClasses} of 4` },
                  {
                    k: "Change every",
                    v: rules.maxAgeDays ? `${rules.maxAgeDays} days` : "No fixed limit",
                  },
                  { k: "Cannot repeat your last", v: plural(rules.blockReuse, "password") },
                ]}
              />
              <p className="mt-3 text-sm">
                <Link className="underline" to="/change-password">
                  Change my password
                </Link>
              </p>
            </Card>
            <Card title="Try a password idea">
              <p className="text-xs text-ink/60">
                This check runs in your browser only. Nothing you type here is sent or saved. Do not
                type your real password.
              </p>
              <Field label="A sample to test" value={pw} onChange={setPw} type="text" max={80} />
              <div className="mt-2">
                <Meter
                  value={score}
                  label="Strength"
                  tone={problems.length === 0 && pw ? "ok" : pw ? "warn" : "neutral"}
                />
              </div>
              {pw && (
                <ul className="mt-2 list-disc pl-5 text-sm">
                  {problems.length === 0 ? (
                    <li className="text-green-800">Meets the college rules.</li>
                  ) : (
                    problems.map((p) => <li key={p}>{p}</li>)
                  )}
                </ul>
              )}
              <p className="mt-2 text-xs text-ink/60">
                A few random words joined together are easy to remember and hard to guess.
              </p>
            </Card>
          </Cols>
        )}
      </Loaded>
    </div>
  );
}

export default function SecurityCentre() {
  const [tab, setTab] = usePersisted("a58.security.tab", "overview");
  return (
    <div>
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Account security sections" />
      <TabPanel id={tab}>
        {tab === "overview" && <OverviewTab go={setTab} />}
        {tab === "verify" && <VerifyTab />}
        {tab === "twostep" && <TwoStepTab />}
        {tab === "devices" && <DevicesTab />}
        {tab === "alerts" && <AlertsTab />}
        {tab === "visibility" && <VisibilityTab />}
        {tab === "password" && <PasswordTab />}
      </TabPanel>
    </div>
  );
}
