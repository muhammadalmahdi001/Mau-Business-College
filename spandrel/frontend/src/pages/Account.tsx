import { useEffect, useState } from "react";
import { api } from "../api/client";
import { useAction, useAsync, useTitle } from "../lib/hooks";
import { fmtDateTime, fmtRel, saveText } from "../lib/format";
import { LANGUAGES, PERMISSION_LABEL, ROLE_LABEL } from "../lib/labels";
import { useSession } from "../state/session";
import { useToast } from "../state/toast";
import {
  AsyncView,
  Badge,
  Button,
  Card,
  Empty,
  KV,
  PageHead,
  Segmented,
  Select,
  Switch,
  Table,
  TextArea,
  TextInput,
  useConfirm,
} from "../ui/kit";

function Preferences() {
  const { me, refresh } = useSession();
  const toast = useToast();
  const p = me?.preferences || {};
  const [tone, setTone] = useState(p.tone || "friendly");
  const [detail, setDetail] = useState(p.detail_level || "detailed");
  const [lang, setLang] = useState(p.preferred_language || "en");
  const [mem, setMem] = useState(p.memory_enabled !== false);
  useEffect(() => {
    setTone(p.tone || "friendly");
    setDetail(p.detail_level || "detailed");
    setLang(p.preferred_language || "en");
    setMem(p.memory_enabled !== false); /* eslint-disable-next-line */
  }, [me?.user_id]);
  const save = useAction(
    async () => {
      await api.put("/me/preferences", {
        preferences: { tone, detail_level: detail, preferred_language: lang, memory_enabled: mem },
      });
      toast.ok("Preferences saved");
      refresh();
    },
    { onError: toast.fail },
  );
  return (
    <Card
      title="How Spandrel talks to you"
      sub="These shape the assistant, the tutor and summaries wherever you use them."
    >
      <div className="col gap" style={{ maxWidth: 520 }}>
        <div>
          <div className="field-label">Tone</div>
          <Segmented
            value={tone}
            onChange={setTone}
            options={[
              { value: "friendly", label: "Friendly" },
              { value: "formal", label: "Formal" },
            ]}
          />
        </div>
        <div>
          <div className="field-label">Level of detail</div>
          <Segmented
            value={detail}
            onChange={setDetail}
            options={[
              { value: "brief", label: "Brief" },
              { value: "simple", label: "Plain and simple" },
              { value: "detailed", label: "Detailed" },
            ]}
          />
        </div>
        <Select
          label="Preferred language"
          value={lang}
          onChange={setLang}
          options={LANGUAGES.map(([v, l]) => ({ value: v, label: l }))}
        />
        <Switch
          checked={mem}
          onChange={setMem}
          label="Let the assistant remember useful things about me between conversations"
        />
        <div>
          <Button variant="primary" loading={save.busy} onClick={() => save.run()}>
            Save preferences
          </Button>
        </div>
      </div>
    </Card>
  );
}

function Sessions() {
  const s = useAsync(() => api.get<any[]>("/sessions"), []);
  const toast = useToast();
  const confirm = useConfirm();
  const close = useAction(
    async (id: string) => {
      if (
        !(await confirm({
          title: "End this session?",
          body: "The device using it will be signed out.",
          confirm: "End session",
        }))
      )
        return;
      await api.del(`/sessions/${id}`);
      toast.ok("Session ended");
      s.reload();
    },
    { onError: toast.fail },
  );
  return (
    <Card title="Where you are signed in" sub="End any session you do not recognise.">
      <AsyncView state={s}>
        {(rows) => (
          <Table
            rows={rows}
            rowKey={(r) => r.id}
            cols={[
              {
                key: "c",
                head: "Channel",
                render: (r) => (
                  <b>
                    {(
                      { web: "Web browser", mobile: "Mobile app", portal: "College portal", api: "Integration" } as any
                    )[r.channel] || r.channel}
                  </b>
                ),
              },
              { key: "a", head: "Started", render: (r) => fmtDateTime(r.created_at) },
              { key: "l", head: "Last active", render: (r) => fmtRel(r.last_active) },
              { key: "e", head: "Expires", render: (r) => fmtDateTime(r.expires_at) },
              {
                key: "x",
                head: "",
                render: (r) => (
                  <Button size="xs" variant="ghost" onClick={() => close.run(r.id)}>
                    End
                  </Button>
                ),
              },
            ]}
            empty="No active sessions."
          />
        )}
      </AsyncView>
    </Card>
  );
}

function Memory() {
  const m = useAsync(() => api.get<any>("/chat/memory"), []);
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [k, setK] = useState("");
  const [v, setV] = useState("");
  const add = useAction(
    async () => {
      await api.put("/chat/memory", { scope: "user", key: k.trim(), value: v.trim() });
      toast.ok("Remembered");
      setK("");
      setV("");
      m.reload();
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async (id: string) => {
      await api.del(`/chat/memory/${id}`);
      m.reload();
    },
    { onError: toast.fail },
  );
  const erase = useAction(
    async () => {
      if (
        !(await confirm({
          title: "Forget everything?",
          body: "Everything the assistant has remembered about you is permanently deleted.",
          confirm: "Forget everything",
          danger: true,
        }))
      )
        return;
      const r: any = await api.del("/chat/memory");
      toast.ok(`${r?.deleted ?? 0} items forgotten`);
      m.reload();
    },
    { onError: toast.fail },
  );
  const exp = useAction(
    async () =>
      saveText(
        JSON.stringify(await api.get("/chat/memory/export"), null, 2),
        "my-assistant-memory.json",
        "application/json",
      ),
    { onError: toast.fail },
  );
  const mine: any[] = m.data?.user || [];
  const inst: any[] = m.data?.institutional || [];
  return (
    <div className="col gap-lg">
      <Card
        title="What the assistant remembers about you"
        sub="You decide. Delete any item, or everything."
        actions={
          <div className="row gap-sm">
            <Button size="sm" onClick={() => exp.run()}>
              Download
            </Button>
            <Button size="sm" variant="danger" disabled={!mine.length} onClick={() => erase.run()}>
              Forget everything
            </Button>
          </div>
        }
      >
        <AsyncView state={m}>
          {() =>
            mine.length ? (
              <div className="list">
                {mine.map((x) => (
                  <div key={x.id} className="list-item">
                    <div>
                      <b>{x.key}</b>
                      <div className="muted">{x.value}</div>
                    </div>
                    <Button size="xs" variant="ghost" onClick={() => del.run(x.id)}>
                      Forget
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <Empty title="Nothing remembered yet">
                Tell the assistant things like “I teach second-year accounting” and it can remember them for later.
              </Empty>
            )
          }
        </AsyncView>
        <div className="divider-label">Add something yourself</div>
        <div className="grid g2">
          <TextInput label="Topic" value={k} onChange={(e) => setK(e.target.value)} placeholder="Course I teach" />
          <TextInput
            label="What to remember"
            value={v}
            onChange={(e) => setV(e.target.value)}
            placeholder="Second-year financial accounting"
          />
        </div>
        <div className="mt">
          <Button loading={add.busy} disabled={!k.trim() || !v.trim()} onClick={() => add.run()}>
            Remember this
          </Button>
        </div>
      </Card>
      <Card
        title="College knowledge the assistant keeps in mind"
        sub={
          can("memory.institutional.write")
            ? "Shared with everyone. You may edit these."
            : "Shared with everyone. Read only for your role."
        }
      >
        {inst.length ? (
          <div className="list">
            {inst.map((x) => (
              <div key={x.id} className="list-item">
                <div>
                  <b>{x.key}</b>
                  <div className="muted">{x.value}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty title="No shared items" />
        )}
      </Card>
    </div>
  );
}

export default function Account() {
  useTitle("My account");
  const { me, can } = useSession();
  const [tab, setTab] = useState("prefs");
  return (
    <div className="page">
      <PageHead
        eyebrow="Account"
        title={me?.name || me?.display_name || "My account"}
        lead={`${ROLE_LABEL[me?.role || ""] || me?.role} · ${me?.tenant_id === "mau-business-college" ? "MAU Business College" : me?.tenant_id}`}
      />
      <div className="col gap-lg">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "prefs", label: "Preferences" },
            ...(can("chat.use") ? [{ value: "memory", label: "Memory" }] : []),
            { value: "sessions", label: "Sessions" },
            { value: "access", label: "My access" },
          ]}
        />
        {tab === "prefs" && <Preferences />}
        {tab === "memory" && <Memory />}
        {tab === "sessions" && <Sessions />}
        {tab === "access" && (
          <Card title="What your role allows" sub="Granted by the college portal">
            <div className="row wrap gap-sm">
              {(me?.permissions || []).map((p) => (
                <Badge key={p}>{PERMISSION_LABEL[p] || p}</Badge>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
