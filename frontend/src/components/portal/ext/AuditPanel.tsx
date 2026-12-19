// A60 EXTN020 — the extension audit trail: what happened to which extension and who did it, with a summary and a download. The trail is append-only; nothing here can delete a line.
// Real routes (under /registry-extn44): GET /audit?key=&action=&limit=, GET /audit/summary?days=, GET /audit/table?key=&format=csv.
import { useState } from "react";
import { Loaded, useGet } from "../ui51";
import { Chip, Figure, FigureRow, useCall } from "../ui56";
import { BarList } from "../ui56";
import { Banner, DataTable, asArr, num, rec, saveCsv, str, type Rec } from "../ui57";
import { Go, pick, stampOf } from "../ui59";
import { Aside, Block, Select, listIn } from "../ui60";

const B = "/registry-extn44";
const WORDS: Record<string, string> = {
  "extn.integration.status": "Changed the state of a connection",
  "extn.integration.remove": "Removed a connection",
  registered: "Registered",
  reviewed: "Security review",
  approved: "Approved",
  installed: "Installed",
  disabled: "Switched off",
  enabled: "Switched on",
  removed: "Removed",
  upgraded: "Upgraded",
  config: "Changed settings",
  permissions: "Changed permissions",
};
const say = (a: string) => WORDS[a] ?? a.replace(/^extn\./, "").replace(/[._-]+/g, " ");
const detailText = (d: unknown) => {
  const o = rec(d);
  const bits = Object.entries(o)
    .filter(([, v]) => v !== null && typeof v !== "object" && v !== "")
    .slice(0, 4)
    .map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v)}`);
  return bits.join(" · ");
};

export default function AuditPanel() {
  const [days, setDays] = useState("30");
  const [key, setKey] = useState("");
  const [action, setAction] = useState("");
  const sum = useGet<Rec>(`${B}/audit/summary?days=${encodeURIComponent(days)}`);
  const exts = useGet<unknown>(`${B}/extensions`);
  const q = useGet<unknown>(
    `${B}/audit?limit=200${key ? `&key=${encodeURIComponent(key)}` : ""}${action ? `&action=${encodeURIComponent(action)}` : ""}`,
  );
  const dl = useCall<unknown>();
  const rows = listIn(q.data);
  const by = asArr<Rec>(sum.data, "byAction");
  const download = () =>
    saveCsv(
      `extension-audit${key ? `-${key}` : ""}.csv`,
      ["When", "Extension", "Action", "By", "Details"],
      rows.map((r) => [
        str(r.at),
        pick(r, "key"),
        pick(r, "action"),
        pick(r, "by"),
        detailText(r.detail),
      ]),
    );
  return (
    <div className="space-y-4">
      <Aside>
        The audit trail is append-only. It records every registration, review, approval, install,
        setting change and removal so that nobody can say later what was or was not done.
      </Aside>
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="Summary for"
          value={days}
          onChange={setDays}
          options={[
            { id: "7", label: "7 days" },
            { id: "30", label: "30 days" },
            { id: "90", label: "90 days" },
            { id: "365", label: "A year" },
          ]}
        />
        <Select
          label="Extension"
          value={key}
          onChange={setKey}
          none="All extensions"
          options={listIn(exts.data).map((e) => ({
            id: pick(e, "key"),
            label: pick(e, "name") || pick(e, "key"),
          }))}
        />
        <Select
          label="Action"
          value={action}
          onChange={setAction}
          none="All actions"
          options={by.map((b) => ({ id: pick(b, "action"), label: say(pick(b, "action")) }))}
        />
        <Go quiet onClick={download} disabled={!rows.length}>
          Download as a spreadsheet
        </Go>
      </div>
      <Loaded q={sum}>
        {() => (
          <>
            <FigureRow>
              <Figure label="Events" value={num(sum.data?.events)} />
              <Figure label="Extensions involved" value={num(sum.data?.extensions)} />
              <Figure label="Kinds of action" value={by.length} />
            </FigureRow>
            <Block title="What happened most">
              <BarList
                items={by
                  .slice(0, 8)
                  .map((b) => ({ label: say(pick(b, "action")), value: num(b.count) }))}
                empty="Nothing happened in this period."
              />
            </Block>
          </>
        )}
      </Loaded>
      {dl.err && <Banner tone="danger">{dl.err}</Banner>}
      <Block title="Events" hint="Newest first, up to 200.">
        <Loaded q={q}>
          {() => (
            <DataTable
              caption="Extension audit trail"
              rows={rows}
              rowKey={(r, i) => pick(r, "id") || String(i)}
              pageSize={12}
              empty="No events match."
              columns={[
                { key: "at", head: "When", cell: (r) => stampOf(r.at), sort: (r) => str(r.at) },
                {
                  key: "k",
                  head: "Extension",
                  cell: (r) => pick(r, "key"),
                  sort: (r) => pick(r, "key"),
                },
                {
                  key: "a",
                  head: "What",
                  cell: (r) => say(pick(r, "action")),
                  sort: (r) => pick(r, "action"),
                },
                {
                  key: "b",
                  head: "By",
                  cell: (r) => pick(r, "by") || "system",
                  sort: (r) => pick(r, "by"),
                },
                {
                  key: "d",
                  head: "Details",
                  cell: (r) => (
                    <span className="text-xs text-ink/70">{detailText(r.detail) || "—"}</span>
                  ),
                },
              ]}
            />
          )}
        </Loaded>
      </Block>
      <div className="flex gap-2" aria-hidden="true">
        <Chip on={false}>Append-only</Chip>
      </div>
    </div>
  );
}
