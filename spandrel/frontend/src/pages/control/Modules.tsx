import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useTitle } from "../../lib/hooks";
import { fmtDateTime, fmtRel } from "../../lib/format";
import { flagLabel, moduleName } from "../../lib/labels";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Drawer,
  Empty,
  Modal,
  NumberInput,
  PageHead,
  Progress,
  Stat,
  StatusBadge,
  Switch,
  Table,
  Tabs,
  TextArea,
} from "../../ui/kit";

/* A feature change is a decision, so it always shows what depends on it and asks for a reason. */
function ChangeFeature({
  feature,
  turnOn,
  onClose,
  onDone,
}: {
  feature: string;
  turnOn: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const deps = useAsync(() => api.get(`/adm/features/${feature}/dependents`), [feature], !turnOn);
  const [reason, setReason] = useState("");
  const [cascade, setCascade] = useState(false);
  const [rollout, setRollout] = useState<number | undefined>(100);
  const dependents: string[] = deps.data?.dependents || [];
  const blocked = !turnOn && dependents.length > 0 && !cascade;
  const go = useAction(
    async () => {
      if (turnOn) await api.post(`/adm/features/${feature}/activate`, { reason, rollout: (rollout ?? 100) / 100 });
      else await api.post(`/adm/features/${feature}/deactivate`, { reason, cascade });
      toast.ok(turnOn ? "Switched on" : cascade && dependents.length ? `Switched off, along with ${dependents.length} that depend on it` : "Switched off");
      onDone();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title={`${turnOn ? "Switch on" : "Switch off"} “${flagLabel(feature)}”`}
      sub={feature}
      size="narrow"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant={turnOn ? "primary" : "danger"} loading={go.busy} disabled={reason.trim().length < 8 || blocked} onClick={() => go.run()}>
            {turnOn ? "Switch on" : "Switch off"}
          </Button>
        </>
      }
    >
      <div className="col gap">
        {!turnOn && (
          <AsyncView state={deps}>
            {() =>
              dependents.length ? (
                <Alert kind="warn" title={`${dependents.length} other ${dependents.length === 1 ? "feature depends" : "features depend"} on this`}>
                  <div className="small mt-sm">{dependents.map(flagLabel).join(" · ")}</div>
                  <div className="mt-sm">
                    <Check checked={cascade} onChange={setCascade}>Switch those off too</Check>
                  </div>
                </Alert>
              ) : (
                <Alert kind="ok">Nothing else depends on this.</Alert>
              )
            }
          </AsyncView>
        )}
        {turnOn && (
          <NumberInput label="Share of people who get it" value={rollout} onChange={setRollout} min={1} max={100} hint="Start below 100 to try it on a small group first" />
        )}
        <TextArea label="Reason (kept in the audit trail)" value={reason} onChange={(e) => setReason(e.target.value)} hint="At least 8 characters" />
      </div>
    </Modal>
  );
}

function ModuleDrawer({ name, onClose, onChanged }: { name: string; onClose: () => void; onChanged: () => void }) {
  const m = useAsync(() => api.get(`/adm/modules/${name}`), [name]);
  const { can } = useSession();
  const [change, setChange] = useState<{ f: string; on: boolean } | null>(null);
  const admin = can("adm.admin");
  return (
    <Drawer title={moduleName(name)} onClose={onClose}>
      <AsyncView state={m}>
        {(d) => (
          <div className="col gap-lg">
            <div className="small muted">
              {d.kind} · {d.catalogue_features} features in the catalogue · {d.enabled} of {d.switches} switches on
              {d.depends_on.length ? ` · needs ${d.depends_on.map(moduleName).join(", ")}` : ""}
            </div>
            <div className="row wrap gap-sm">
              {d.capabilities.map((c: string) => (
                <Badge key={c} kind="mute">{c.replace(/_/g, " ")}</Badge>
              ))}
            </div>
            <Table
              compact
              rows={d.features}
              rowKey={(f: any) => f.feature}
              cols={[
                {
                  key: "f",
                  head: "Feature",
                  render: (f: any) => (
                    <div>
                      <b>{flagLabel(f.feature)}</b>
                      {f.needs?.length > 0 && <div className="muted small">needs {f.needs.map(flagLabel).join(", ")}</div>}
                    </div>
                  ),
                },
                {
                  key: "s",
                  head: "",
                  render: (f: any) =>
                    f.protected ? (
                      <Badge kind="mute">always on</Badge>
                    ) : admin ? (
                      <Switch checked={f.enabled} onChange={(v) => setChange({ f: f.feature, on: v })} />
                    ) : (
                      <StatusBadge status={f.enabled ? "on" : "off"} />
                    ),
                },
              ]}
            />
            {change && (
              <ChangeFeature
                feature={change.f}
                turnOn={change.on}
                onClose={() => setChange(null)}
                onDone={() => {
                  setChange(null);
                  m.reload();
                  onChanged();
                }}
              />
            )}
          </div>
        )}
      </AsyncView>
    </Drawer>
  );
}

function ModuleGrid() {
  const mods = useAsync(() => api.get("/adm/modules"), []);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <AsyncView state={mods}>
      {(d) => (
        <div className="col gap-lg">
          <div className="grid g4">
            <Stat label="Modules" value={d.summary.total} />
            <Stat label="Fully on" value={d.summary.on} kind="ok" />
            <Stat label="Partly on" value={d.summary.partial.length} kind={d.summary.partial.length ? "warn" : ""} detail={d.summary.partial.map(moduleName).join(", ") || undefined} />
            <Stat label="Off" value={d.summary.off.length} kind={d.summary.off.length ? "warn" : ""} detail={d.summary.off.map(moduleName).join(", ") || undefined} />
          </div>
          <div className="grid g3">
            {d.modules.map((m: any) => (
              <button key={m.name} className="tile" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => setOpen(m.name)}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row between">
                    <b>{moduleName(m.name)}</b>
                    <StatusBadge status={m.state} />
                  </div>
                  <div className="muted small mt-sm">{m.catalogue_features} features · {m.enabled}/{m.switches} switched on</div>
                  <div className="mt-sm">
                    <Progress value={m.enabled} max={m.switches || 1} kind={m.state === "on" ? "ok" : m.state === "off" ? "" : "warn"} />
                  </div>
                  {m.disabled.length > 0 && <div className="muted small mt-sm">Off: {m.disabled.slice(0, 3).map(flagLabel).join(", ")}{m.disabled.length > 3 ? ` +${m.disabled.length - 3}` : ""}</div>}
                </div>
              </button>
            ))}
          </div>
          {open && <ModuleDrawer name={open} onClose={() => setOpen(null)} onChanged={() => mods.reload()} />}
        </div>
      )}
    </AsyncView>
  );
}

function History() {
  const h = useAsync(() => api.get("/adm/features/history", { limit: 100 }), []);
  return (
    <AsyncView state={h}>
      {(d) =>
        d.history.length ? (
          <Card title="Every switch, newest first">
            <Table
              compact
              rows={d.history}
              rowKey={(r: any, i) => String(r.id ?? i)}
              cols={[
                { key: "t", head: "When", render: (r: any) => fmtDateTime(r.created_at) },
                { key: "f", head: "Feature", render: (r: any) => <b>{flagLabel(r.feature)}</b> },
                { key: "a", head: "Change", render: (r: any) => <StatusBadge status={r.action === "activate" || r.enabled ? "on" : "off"} label={r.action === "activate" || r.enabled ? "Switched on" : "Switched off"} /> },
                { key: "w", head: "By", render: (r: any) => r.actor_name || r.actor },
                { key: "r", head: "Reason", render: (r: any) => <span className="muted">{r.reason}</span> },
              ]}
            />
          </Card>
        ) : (
          <Empty title="No feature has been switched yet" />
        )
      }
    </AsyncView>
  );
}

export default function Modules() {
  useTitle("Modules and features");
  const [tab, setTab] = useState("modules");
  return (
    <div className="page">
      <PageHead
        eyebrow="Administration"
        title="Modules and features"
        lead="Switch parts of Spandrel on or off for the college. Spandrel shows what depends on a feature before you turn it off, and starts new features with a small group if you prefer."
      />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "modules", label: "Modules" }, { id: "history", label: "Change history" }]} />
      <div className="mt">{tab === "modules" ? <ModuleGrid /> : <History />}</div>
    </div>
  );
}
