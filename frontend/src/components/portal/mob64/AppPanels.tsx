// A64 MOB — installing MAU Business College as an app, keeping it up to date, shrinking images for slow connections, and the operations side (releases, wipes, expiry, compatibility, usage).
// Real routes (under /registry-mob43): GET /pwa/manifest.webmanifest, GET /pwa/offline.html, GET /pwa/checklist, GET /app/version, POST|GET /app/releases,
// POST /app/releases/:id/announce, POST /images/plan, GET /images/:id, POST /images/:id/generate.
// (under /registry-mob44): POST /analytics/track, GET /analytics/report, GET /analytics/funnel, GET /analytics/daily,
// GET /compatibility/matrix, GET /compatibility/gaps, GET /wipes/overdue, POST /offline/expiry-sweep.
import { useState } from "react";
import { uploadMedia } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, State } from "../ui60";
import { AutoTable, Choose1 } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { M43 } from "./mob43Routes";
import { M44 } from "./mob44Routes";
import { listFrom, platformName, sizeText } from "./mobShared";

const INSTALLED = "1.0.0";
const SEMVER = /^\d+\.\d+\.\d+$/;
const TRACK_KEY = "a64-share-usage";

export function InstallPanel() {
  const hasSw = "serviceWorker" in navigator;
  const checklist = useGet<unknown>(`${M43.getPwaChecklist}?sw=${hasSw ? 1 : 0}&manifest=1`);
  const version = useGet<unknown>(`${M43.getAppVersion}?installed=${INSTALLED}`);
  const track = useResult<Rec>();
  const [share, setShare] = useState(() => localStorage.getItem(TRACK_KEY) === "1");
  const c = rec(checklist.data);
  const checks = asArr<Rec>(c.checks ?? c.items);
  const v = rec(version.data);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches;
  return (
    <div className="space-y-4">
      <Banner>
        Add MAU Business College to your home screen to open it like an app, with its own icon, a page that still
        shows when you are offline, and alerts. On an iPhone use Share, then “Add to Home Screen”.
        On Android use the browser menu, then “Install app”.
      </Banner>
      <Stats>
        <Stat label="Opened as an app" value={standalone ? "Yes" : "In the browser"} />
        <Stat label="Version here" value={INSTALLED} />
        <Stat label="Newest version" value={str(v.latest ?? v.version, "—")} />
        <Stat
          label="Update"
          value={bool(v.updateAvailable ?? v.outdated) ? "Available" : "Up to date"}
          tone={bool(v.updateAvailable ?? v.outdated) ? "warn" : "ok"}
        />
      </Stats>
      <Loaded q={version}>
        {() => (
          <>
            {bool(v.forced ?? v.mustUpdate) && (
              <State tone="danger">This version is too old. Update now to keep using MAU Business College.</State>
            )}
            {str(v.notes) && (
              <Panel title="What is new">
                <p className="whitespace-pre-wrap text-sm">{str(v.notes)}</p>
              </Panel>
            )}
          </>
        )}
      </Loaded>
      <Section title="Is this ready to install?">
        <Loaded q={checklist}>
          {() =>
            checks.length === 0 ? (
              <ResultView data={checklist.data} caption="Install check" />
            ) : (
              <ul className="space-y-1 text-sm">
                {checks.map((k, i) => (
                  <li
                    key={i}
                    className="flex items-center justify-between gap-3 border-b border-line py-1"
                  >
                    <span>{str(k.label ?? k.name ?? k.key)}</span>
                    <StatusPill
                      status={bool(k.ok ?? k.pass ?? k.passed) ? "ok" : "needs attention"}
                    />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <div className="flex flex-wrap gap-3 text-sm">
          <a
            className="min-h-[44px] underline"
            href={`/api${M43.getPwaManifestWebmanifest}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            View the app description
          </a>
          <a
            className="min-h-[44px] underline"
            href={`/api${M43.getPwaOfflineHtml}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Preview the offline page
          </a>
        </div>
      </Section>
      <Section
        title="Help improve the app"
        note="Counts how often screens are used, such as “lesson opened”. Nothing about who you are is sent, and you can stop at any time."
      >
        <Check
          label="Share anonymous usage counts"
          checked={share}
          onChange={(on) => {
            setShare(on);
            localStorage.setItem(TRACK_KEY, on ? "1" : "0");
            if (on)
              void track.run(M44.postAnalyticsTrack, "POST", {
                event: "app_open",
                platform: platformName(),
                screen: "install",
              });
          }}
        />
        {track.data !== null && (
          <p role="status" className="text-sm text-green-800">
            Thank you. The count was recorded.
          </p>
        )}
        {track.err && <p className="text-sm text-ink/60">{track.err}</p>}
      </Section>
    </div>
  );
}

export function ReleasesPanel() {
  const list = useGet<unknown>(M43.getAppReleases);
  const act = useAction(list.reload);
  const [version, setVersion] = useState("");
  const [minV, setMinV] = useState("");
  const [notes, setNotes] = useState("");
  const [forced, setForced] = useState(false);
  const rows = listFrom(list.data, "items", "releases");
  const problem = !SEMVER.test(version)
    ? "Version looks like 1.4.0 (three numbers with dots)."
    : minV && !SEMVER.test(minV)
      ? "The oldest supported version also looks like 1.2.0."
      : notes.trim().length < 5
        ? "Say what changed (at least 5 letters)."
        : notes.length > 1000
          ? "Keep the notes under 1000 letters."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        Publish a new app version, say which old versions still work, and announce it to learners. A
        forced release stops older versions until they update, so use it only for security fixes.
      </Banner>
      <FormCard
        title="Publish a release"
        submit="Publish"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            M43.postAppReleases,
            "POST",
            { version, ...(minV ? { minSupported: minV } : {}), notes: notes.trim(), forced },
            "Release published.",
          );
          if (ok) {
            setVersion("");
            setMinV("");
            setNotes("");
            setForced(false);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Publishing is off because: {problem}</p>}
        <Field label="Version" value={version} onChange={setVersion} placeholder="1.4.0" />
        <Field
          label="Oldest version that still works (optional)"
          value={minV}
          onChange={setMinV}
          placeholder="1.2.0"
        />
        <Field label="What changed" value={notes} onChange={setNotes} area rows={4} max={1000} />
        <Check
          label="Force everyone to update"
          checked={forced}
          onChange={setForced}
          hint="Older versions are blocked until updated."
        />
      </FormCard>
      <Section title="Releases so far">
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No releases yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        Version {str(r.version)}
                        {bool(r.forced) && " (forced)"}
                      </span>
                      <span className="text-xs text-ink/60">
                        {stamp(str(r.createdAt ?? r.publishedAt))}
                      </span>
                    </div>
                    <p className="mt-1">{str(r.notes)}</p>
                    <p className="mt-1 text-xs text-ink/60">
                      {str(r.announcedAt)
                        ? `Announced ${stamp(str(r.announcedAt))}`
                        : "Not announced yet"}
                    </p>
                    {!str(r.announcedAt) && (
                      <TwoStep
                        label="Announce to learners"
                        sure="Yes, send it"
                        onYes={() =>
                          void act.run(
                            M43.postAppReleasesAnnounce(str(r.id)),
                            "POST",
                            undefined,
                            "Announcement sent.",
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
      </Section>
    </div>
  );
}

export function ImagesPanel() {
  const [file, setFile] = useState<File | null>(null);
  const [dims, setDims] = useState<{ width: number; height: number } | null>(null);
  const [slow, setSlow] = useState(false);
  const plan = useResult<Rec>();
  const asset = useResult<Rec>();
  const made = useResult<Rec>();
  const [assetId, setAssetId] = useState("");
  const [width, setWidth] = useState("640");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function choose(f: File | null) {
    setFile(f);
    setDims(null);
    plan.clear();
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      setDims({ width: bmp.width, height: bmp.height });
      bmp.close();
    } catch {
      setErr("That does not look like an image the browser can read.");
    }
  }

  const effective = slow ? "2g" : "4g";
  const w = Number(width);
  return (
    <div className="space-y-4">
      <Banner>
        Big pictures eat a learner’s data. See which sizes the server would make for a picture on a
        fast or slow connection, and create a smaller copy of an image you uploaded.
      </Banner>
      <Panel title="See the plan for a picture">
        <label className="block text-sm font-medium">
          Choose an image
          <input
            type="file"
            accept="image/*"
            className="mt-1 block min-h-[44px] w-full text-sm"
            onChange={(e) => void choose(e.target.files?.[0] ?? null)}
          />
        </label>
        {dims && (
          <p className="text-xs text-ink/70">
            {dims.width} × {dims.height} pixels · {file ? sizeText(file.size) : ""}
          </p>
        )}
        <Check label="Plan for a slow connection (2G)" checked={slow} onChange={setSlow} />
        <Go
          busy={plan.busy}
          disabled={!dims || !file}
          onClick={() =>
            dims &&
            file &&
            void plan.run(M43.postImagesPlan, "POST", {
              width: dims.width,
              height: dims.height,
              bytes: file.size,
              dpr: Math.min(4, Math.max(1, window.devicePixelRatio || 1)),
              saveData: slow,
              effective,
            })
          }
        >
          Show the plan
        </Go>
        {!dims && <p className="text-xs text-ink/60">Choose an image first.</p>}
        {plan.err && <State tone="danger">{plan.err}</State>}
        {plan.data && <ResultView data={plan.data} caption="Sizes the server would use" />}
      </Panel>
      <Panel
        title="Make a smaller copy"
        note="Uploads the picture, then asks the server for a copy at the width you pick."
      >
        <Go
          quiet
          busy={busy}
          disabled={!file}
          onClick={async () => {
            if (!file) return;
            setBusy(true);
            setErr("");
            try {
              const up = await uploadMedia(file, null);
              setAssetId(up.id);
              await asset.run(
                `${M43.getImages(up.id)}?dpr=1&effective=${effective}${slow ? "&saveData=1" : ""}`,
              );
            } catch (e) {
              setErr((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Upload and see its versions
        </Go>
        {asset.data && <ResultView data={asset.data} caption="Versions of this image" />}
        {assetId && (
          <FormCard
            title="Create a copy"
            submit="Create the copy"
            busy={made.busy}
            err={made.err}
            disabled={!Number.isInteger(w) || w < 120 || w > 2000}
            onSubmit={() => made.run(M43.postImagesGenerate(assetId), "POST", { width: w })}
          >
            <Field
              label="Width in pixels (120 to 2000)"
              value={width}
              onChange={(v) => setWidth(v.replace(/[^0-9]/g, ""))}
            />
          </FormCard>
        )}
        {made.data && <ResultView data={made.data} caption="New copy" />}
        {err && <State tone="danger">{err}</State>}
      </Panel>
    </div>
  );
}

export function DeviceOpsPanel() {
  const overdue = useGet<unknown>(M44.getWipesOverdue);
  const sweep = useResult<Rec>();
  const rows = listFrom(overdue.data, "items", "wipes");
  return (
    <div className="space-y-4">
      <Banner>
        Two safety jobs for the people who run MAU Business College: devices that were told to wipe their saved
        lessons but have not done it, and removing saved lessons that are past their time.
      </Banner>
      <Section
        title={`Wipes that are overdue (${rows.length})`}
        note="A wipe is overdue when the device has not confirmed it in the allowed time. Contact the learner or ask them to sign in on that device."
      >
        <Loaded q={overdue}>
          {() => (
            <AutoTable
              caption="Overdue wipes"
              rows={rows.map((r) => ({
                Learner: str(r.userName ?? r.email ?? r.userId).slice(0, 40),
                Device: str(r.deviceId).slice(0, 14),
                Asked: stamp(str(r.wipeRequestedAt ?? r.requestedAt)),
              }))}
              empty="No wipe is overdue."
            />
          )}
        </Loaded>
      </Section>
      <Section
        title="Remove expired saved lessons"
        note="Marks every saved lesson past its expiry as expired, so those devices must reconnect before opening them again."
      >
        <TwoStep
          label="Run the expiry sweep"
          sure="Yes, run it"
          onYes={() => void sweep.run(M44.postOfflineExpirySweep, "POST")}
        />
        {sweep.err && <State tone="danger">{sweep.err}</State>}
        {sweep.data && <ResultView data={sweep.data} caption="Sweep result" />}
      </Section>
    </div>
  );
}

type Days = "7" | "14" | "30";

export function CompatOpsPanel() {
  const [days, setDays] = useState<Days>("30");
  const matrix = useGet<unknown>(`${M44.getCompatibilityMatrix}?days=${days}`, [days]);
  const gaps = useGet<unknown>(`${M44.getCompatibilityGaps}?days=${days}`, [days]);
  const m = rec(matrix.data);
  const mrows = asArr<Rec>(m.rows ?? m.matrix ?? m.browsers);
  const grows = listFrom(gaps.data, "items", "gaps");
  return (
    <div className="space-y-4">
      <Segmented<Days>
        name="compat-days"
        value={days}
        onChange={setDays}
        options={[
          { id: "7", label: "7 days" },
          { id: "14", label: "14 days" },
          { id: "30", label: "30 days" },
        ]}
      />
      <Section title="Which browsers and phones are used">
        <Loaded q={matrix}>
          {() => (
            <div className="space-y-2">
              <Tally
                items={[
                  { k: "Devices checked", v: num(m.devices) },
                  { k: "Period", v: `${num(m.days, Number(days))} days` },
                ]}
              />
              {mrows.length ? (
                <AutoTable caption="Browser support" rows={mrows} />
              ) : (
                <ResultView data={matrix.data} caption="Support matrix" />
              )}
            </div>
          )}
        </Loaded>
      </Section>
      <Section
        title="What is missing most often"
        note="Features that unsupported devices lack. Fix or work around the top ones first."
      >
        <Loaded q={gaps}>
          {() => <AutoTable caption="Common gaps" rows={grows} empty="No gaps reported." />}
        </Loaded>
      </Section>
    </div>
  );
}

const EVENTS = [
  "app_open",
  "lesson_open",
  "lesson_complete",
  "quiz_start",
  "quiz_submit",
  "download_start",
  "download_done",
  "sync_ok",
  "sync_fail",
  "push_open",
  "search",
  "offline_open",
];

export function UsagePanel() {
  const [days, setDays] = useState<Days>("14");
  const [event, setEvent] = useState("lesson_open");
  const report = useGet<unknown>(`${M44.getAnalyticsReport}?days=${days}`, [days]);
  const funnel = useGet<unknown>(`${M44.getAnalyticsFunnel}?days=${days}`, [days]);
  const daily = useGet<unknown>(`${M44.getAnalyticsDaily}?event=${event}&days=${days}`, [
    days,
    event,
  ]);
  const frows = listFrom(funnel.data, "steps", "items");
  const drows = listFrom(daily.data, "days", "items", "rows");
  return (
    <div className="space-y-4">
      <Banner>
        How the mobile app is used, counted without any personal details. Learners can opt out, and
        those counts are never recorded.
      </Banner>
      <Segmented<Days>
        name="usage-days"
        value={days}
        onChange={setDays}
        options={[
          { id: "7", label: "7 days" },
          { id: "14", label: "14 days" },
          { id: "30", label: "30 days" },
        ]}
      />
      <Section title="What people do">
        <Loaded q={report}>
          {() => (
            <AutoTable
              caption="Events counted"
              rows={listFrom(report.data, "events", "rows", "items")}
              empty="Nothing counted in this period."
            />
          )}
        </Loaded>
      </Section>
      <Section title="From opening the app to finishing a lesson">
        <Loaded q={funnel}>
          {() =>
            frows.length ? (
              <AutoTable caption="Funnel" rows={frows} />
            ) : (
              <ResultView data={funnel.data} caption="Funnel" />
            )
          }
        </Loaded>
      </Section>
      <Section title="Day by day">
        <Choose1
          label="Which event?"
          value={event}
          onChange={setEvent}
          options={EVENTS.map((e) => ({ id: e, label: e.replace(/_/g, " ") }))}
        />
        <Loaded q={daily}>
          {() => <AutoTable caption="Per day" rows={drows} empty="No counts for this event." />}
        </Loaded>
      </Section>
      <Stats>
        <Stat label="Period" value={`${days} days`} />
        <Stat label="Event" value={event.replace(/_/g, " ")} />
      </Stats>
    </div>
  );
}
