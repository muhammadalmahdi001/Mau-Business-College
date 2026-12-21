// A64 MOB — keeping a phone or browser safe: register it, trust it, lock it, sign it out, check what it stores, wipe it if lost, and test it against what MAU Business College needs.
// Real routes (under /registry-mob44): POST|GET /devices, GET /devices/:id/status, PUT /devices/:id/trust, PUT /devices/:id/lock-timeout,
// POST /devices/:id/sign-out, GET /devices/:id/key-material, POST /devices/:id/local-audit, POST /devices/:id/wipe, GET /devices/:id/wipe-check,
// POST /devices/:id/wipe-confirm, GET /compatibility/requirements, POST /compatibility/probe.
import { useEffect, useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, State } from "../ui60";
import { AutoTable, FactList } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { M44 } from "./mob44Routes";
import { deviceId, listFrom, platformName } from "./mobShared";

const APP_VERSION = "1.0.0";
const SECRET_WORDS = /(key|secret|salt|token|material)/i;

export function ThisDevicePanel() {
  const id = deviceId();
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(M44.getDevices, [n]);
  const status = useGet<unknown>(M44.getDevicesStatus(id), [n]);
  const act = useAction(() => setN((x) => x + 1));
  const rows = listFrom(mine.data, "items", "devices");
  const here = rows.find((d) => str(d.deviceId) === id);
  const [lock, setLock] = useState("300");
  const lockN = whole(lock);
  const lockProblem =
    lockN === null || lockN < 30 || lockN > 1800 ? "The lock time is 30 to 1800 seconds." : "";
  const st = rec(status.data);
  useEffect(() => {
    if (here && here.lockTimeoutSeconds !== undefined)
      setLock(String(num(here.lockTimeoutSeconds)));
  }, [here]);
  return (
    <div className="space-y-4">
      <Banner>
        A registered device can be trusted, locked after a few minutes of no use, signed out from
        afar, and wiped if it is lost. This browser is registered as{" "}
        <strong>{id.slice(0, 14)}…</strong>.
      </Banner>
      <Stats>
        <Stat label="Registered" value={here ? "Yes" : "Not yet"} tone={here ? "ok" : "warn"} />
        <Stat label="Trusted" value={here ? (bool(here.trusted) ? "Yes" : "No") : "—"} />
        <Stat label="Platform" value={platformName()} />
        <Stat label="Last seen" value={here ? stamp(str(here.lastSeenAt)) : "—"} />
      </Stats>
      {!here && (
        <Panel title="Register this browser">
          <Go
            busy={act.busy}
            onClick={() =>
              void act.run(
                M44.postDevices,
                "POST",
                {
                  deviceId: id,
                  platform: platformName(),
                  appVersion: APP_VERSION,
                  flags: [],
                  osMajor: 0,
                },
                "This browser is registered.",
              )
            }
          >
            Register this browser
          </Go>
        </Panel>
      )}
      {here && (
        <>
          <Panel title="Is this device safe to use?">
            <Loaded q={status}>
              {() => (
                <div className="space-y-2">
                  <State
                    tone={bool(st.ok ?? st.compliant) || str(st.verdict) === "ok" ? "ok" : "warn"}
                  >
                    {str(st.message ?? st.summary) ||
                      (bool(st.ok ?? st.compliant)
                        ? "Nothing is wrong with this device."
                        : "See the details below.")}
                  </State>
                  <FactList data={st} skip={["deviceId", "message", "summary"]} />
                </div>
              )}
            </Loaded>
          </Panel>
          <Panel title="Trust">
            <Check
              label="I trust this device"
              checked={bool(here.trusted)}
              disabled={act.busy}
              hint="Trust only your own phone or computer. A trusted device stays signed in longer."
              onChange={(v) =>
                void act.run(
                  M44.putDevicesTrust(id),
                  "PUT",
                  { trusted: v },
                  v ? "Marked as trusted." : "No longer trusted.",
                )
              }
            />
          </Panel>
          <FormCard
            title="Lock after no use"
            submit="Save lock time"
            busy={act.busy}
            err={act.err}
            disabled={!!lockProblem}
            onSubmit={() =>
              act.run(M44.putDevicesLockTimeout(id), "PUT", { seconds: lockN }, "Lock time saved.")
            }
          >
            {lockProblem && (
              <p className="text-xs text-ink/60">Save is off because: {lockProblem}</p>
            )}
            <NumBox
              label="Lock after"
              value={lock}
              onChange={setLock}
              min={30}
              max={1800}
              suffix="seconds"
              hint="Shorter is safer on a shared device."
            />
          </FormCard>
          <Panel
            title="Sign out of this device"
            note="Ends your session on this device and removes saved sign-in."
          >
            <TwoStep
              label="Sign this device out"
              sure="Yes, sign it out"
              danger
              onYes={() =>
                void act.run(M44.postDevicesSignOut(id), "POST", {}, "This device is signed out.")
              }
            />
          </Panel>
          {act.msg && (
            <p role="status" className="text-sm text-green-800">
              {act.msg}
            </p>
          )}
          {act.err && <State tone="danger">{act.err}</State>}
        </>
      )}
      <Section title="All my devices">
        <Loaded q={mine}>
          {() => (
            <AutoTable
              caption="Devices"
              rows={rows.map((d) => ({
                Device: str(d.deviceId).slice(0, 14),
                Kind: str(d.platform),
                Trusted: bool(d.trusted) ? "Yes" : "No",
                State: bool(d.revoked) ? "Signed out" : "Active",
                "Last seen": stamp(str(d.lastSeenAt)),
              }))}
              empty="No device is registered yet."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

type Held = { name: string; encrypted: boolean; ageDays: number };

function whatThisBrowserHolds(): Held[] {
  const out: Held[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) out.push({ name: `local:${k}`.slice(0, 80), encrypted: false, ageDays: 0 });
    }
  } catch {
    /* storage unavailable */
  }
  return out.slice(0, 100);
}

export function LocalDataPanel() {
  const id = deviceId();
  const keyInfo = useResult<Rec>();
  const audit = useResult<Rec>();
  const [held, setHeld] = useState<Held[]>(() => whatThisBrowserHolds());
  const wipe = useGet<unknown>(M44.getDevicesWipeCheck(id));
  const act = useAction(wipe.reload);
  const w = rec(wipe.data);
  const state = str(w.state, "none");
  const wipeAsked = bool(w.wipe) || state === "requested";
  const [done, setDone] = useState("");

  async function wipeHere() {
    try {
      if ("caches" in window)
        for (const k of await caches.keys()) if (k.startsWith("a64-")) await caches.delete(k);
      for (const k of Object.keys(localStorage))
        if (k.startsWith("a64-")) localStorage.removeItem(k);
      await act.run(M44.postDevicesWipeConfirm(id), "POST", undefined, "Wipe confirmed.");
      setDone("Saved lessons, queued progress and device settings were removed from this browser.");
      setHeld(whatThisBrowserHolds());
    } catch (e) {
      setDone((e as Error).message);
    }
  }

  const safeKeys = Object.entries(rec(keyInfo.data)).filter(([k]) => !SECRET_WORDS.test(k));
  return (
    <div className="space-y-4">
      <Banner>
        Your device stores things for you: saved lessons, queued progress, settings. This tab shows
        what this browser holds, asks the server whether any of it is stored unsafely, and lets you
        remove it all if the device is lost or you are giving it away.
      </Banner>
      <Section title="What this browser is holding">
        <AutoTable
          caption="Stored items"
          rows={held.map((h) => ({ Item: h.name, Protected: h.encrypted ? "Yes" : "No" }))}
          empty="Nothing stored."
        />
        <div className="flex flex-wrap gap-2">
          <Go quiet onClick={() => setHeld(whatThisBrowserHolds())}>
            Look again
          </Go>
          <Go
            busy={audit.busy}
            onClick={() => void audit.run(M44.postDevicesLocalAudit(id), "POST", { items: held })}
          >
            Ask the server to check
          </Go>
        </div>
        {audit.err && <State tone="danger">{audit.err}</State>}
        {audit.data && <ResultView data={audit.data} caption="What the server found" />}
      </Section>
      <Section
        title="Protection settings"
        note="The server tells this device how stored data should be protected. Secret values are never shown on screen."
      >
        <Go
          quiet
          busy={keyInfo.busy}
          onClick={() => void keyInfo.run(M44.getDevicesKeyMaterial(id))}
        >
          Check my protection settings
        </Go>
        {keyInfo.err && <State tone="warn">{keyInfo.err}</State>}
        {keyInfo.data &&
          (safeKeys.length ? (
            <FactList data={Object.fromEntries(safeKeys)} />
          ) : (
            <p className="text-sm text-ink/70">Protection is set up. The values are kept hidden.</p>
          ))}
      </Section>
      <Section title="Lost this device?">
        <Loaded q={wipe}>
          {() => (
            <div className="space-y-3">
              <Tally
                items={[
                  {
                    k: "Wipe status",
                    v: state === "none" ? "No wipe asked for" : state,
                    tone: wipeAsked ? "warn" : "ok",
                  },
                ]}
              />
              {wipeAsked ? (
                <State tone="warn">
                  A wipe was asked for on this device. Confirm it to remove saved lessons and queued
                  progress.
                </State>
              ) : (
                <p className="text-sm text-ink/70">
                  Asking for a wipe tells the device to remove saved lessons the next time it
                  connects.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {!wipeAsked && (
                  <TwoStep
                    label="Ask for a wipe of this device"
                    sure="Yes, wipe it"
                    danger
                    onYes={() =>
                      void act.run(M44.postDevicesWipe(id), "POST", {}, "A wipe was asked for.")
                    }
                  />
                )}
                {wipeAsked && (
                  <Go
                    danger
                    busy={act.busy}
                    onClick={async () => {
                      if (await confirmAction("Remove everything saved on this browser by MAU Business College?"))
                        void wipeHere();
                    }}
                  >
                    Confirm the wipe now
                  </Go>
                )}
              </div>
              {act.err && <State tone="danger">{act.err}</State>}
              {(act.msg || done) && (
                <p role="status" className="text-sm text-green-800">
                  {done || act.msg}
                </p>
              )}
            </div>
          )}
        </Loaded>
      </Section>
    </div>
  );
}

function featureReport(): Record<string, boolean> {
  const w = window as unknown as Record<string, unknown>;
  const nav = navigator as unknown as Record<string, unknown>;
  const css = typeof CSS !== "undefined" && typeof CSS.supports === "function";
  return {
    serviceWorker: "serviceWorker" in navigator,
    indexedDB: "indexedDB" in window,
    fetch: typeof fetch === "function",
    cryptoSubtle: !!(window.crypto && window.crypto.subtle),
    localStorage: (() => {
      try {
        return typeof localStorage !== "undefined";
      } catch {
        return false;
      }
    })(),
    cssGrid: css && CSS.supports("display", "grid"),
    intersectionObserver: "IntersectionObserver" in window,
    webShare: typeof nav.share === "function",
    mediaDevices: !!navigator.mediaDevices,
    notifications: "Notification" in window,
    backgroundSync: "SyncManager" in w,
    wakeLock: "wakeLock" in navigator,
    clipboard: !!navigator.clipboard,
  };
}

export function CompatibilityPanel() {
  const req = useGet<unknown>(M44.getCompatibilityRequirements);
  const probe = useResult<Rec>();
  const features = featureReport();
  const r = rec(req.data);
  const required = asArr<unknown>(r.requiredFeatures).map(String);
  const optional = asArr<unknown>(r.optionalFeatures).map(String);
  const missing = required.filter((f) => !features[f]);
  return (
    <div className="space-y-4">
      <Banner>
        MAU Business College needs a few things from your browser. This checks yours. The result is sent without
        your name, only the browser type and which features it has, so we can keep older phones
        working.
      </Banner>
      <Loaded q={req}>
        {() => (
          <div className="space-y-3">
            <Panel title="What MAU Business College needs">
              <AutoTable
                caption="Required features"
                rows={required.map((f) => ({
                  Feature: f.replace(/([A-Z])/g, " $1").toLowerCase(),
                  "This browser": features[f] ? "Has it" : "Missing",
                }))}
              />
              <AutoTable
                caption="Nice to have"
                rows={optional.map((f) => ({
                  Feature: f.replace(/([A-Z])/g, " $1").toLowerCase(),
                  "This browser": features[f] ? "Has it" : "Missing",
                }))}
              />
              {asArr<Rec>(r.minimumBrowsers).length > 0 && (
                <AutoTable
                  caption="Oldest browsers that work"
                  rows={asArr<Rec>(r.minimumBrowsers)}
                />
              )}
            </Panel>
            {missing.length > 0 ? (
              <State tone="warn">
                This browser is missing {missing.join(", ")}. Some screens may not work. Try an
                up-to-date browser.
              </State>
            ) : (
              <State tone="ok">This browser has everything MAU Business College needs.</State>
            )}
            <Go
              busy={probe.busy}
              onClick={() => void probe.run(M44.postCompatibilityProbe, "POST", { features })}
            >
              Send the result to MAU Business College
            </Go>
            {probe.err && <State tone="warn">{probe.err}</State>}
            {probe.data && (
              <State tone={str(rec(probe.data).verdict) === "supported" ? "ok" : "warn"}>
                Verdict: {str(rec(probe.data).verdict, "recorded")}
                {str(rec(probe.data).browser) &&
                  ` (${str(rec(probe.data).browser)} ${str(rec(probe.data).major)})`}
              </State>
            )}
          </div>
        )}
      </Loaded>
      {!req.busy && !req.err && required.length === 0 && (
        <Empty>The server did not list required features.</Empty>
      )}
      <StatusPill status={missing.length ? "needs attention" : "ok"} />
    </div>
  );
}
