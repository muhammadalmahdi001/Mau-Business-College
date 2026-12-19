// A66 — Office desks (finance, stores, assets, events, audit, role permissions). Real routes called here:
//   GET  /finance/invoices        invoices with their payments (to pick the payment to refund)
//   POST /finance/refunds         ask for a refund against one payment
//   GET  /inventory/items         stock lines, low stock flagged
//   GET  /inventory/items/:id/transactions   movements of one stock line
//   GET  /procurement/assets      asset register
//   POST /procurement/assets      add an asset
//   GET  /community/events        coming events
//   POST /community/events        publish an event (registrar, super admin)
//   GET  /audit/                  audit trail
//   GET  /role-permissions/       what each role may do
import { useMemo, useState } from "react";
import { Loaded, Tabs, TabPanel, day, toIso, useAction, useGet, when } from "../ui51";
import { Field } from "../ui56";
import { Banner, PageHeader, bool, money, num, str, type Rec } from "../ui57";
import { Go, ItemList, Panel } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable } from "../ui61";
import { Strip, countOf, nameFrom, newestFirst, rowsFrom, toNumber } from "./kit66";

const FIN = "/finance";
const INV = "/inventory";
const PRO = "/procurement";
const COM = "/community";
const AUD = "/audit";
const ROLES = "/role-permissions";

const rec0 = (d: unknown): Rec =>
  d && typeof d === "object" && !Array.isArray(d) ? (d as Rec) : {};

/* ---------------------------------------------------------------- refunds */

type PayOpt = { id: string; label: string; paid: number; student: string };

function RefundPanel() {
  const q = useGet<unknown>(`${FIN}/invoices`);
  const [paymentId, setPaymentId] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [search, setSearch] = useState("");
  const act = useAction(q.reload);

  const pays = useMemo<PayOpt[]>(() => {
    const out: PayOpt[] = [];
    for (const inv of rowsFrom(q.data, "invoices", "items")) {
      const student =
        nameFrom(rec0(inv.student), "fullName", "name") || nameFrom(inv, "studentName", "student");
      for (const p of rowsFrom(inv.payments)) {
        if (!str(p.id)) continue;
        const amt = num(p.amount);
        out.push({
          id: str(p.id),
          paid: amt,
          student,
          label: `${student || "Student"} · ${money(amt)} · ${nameFrom(p, "method", "channel") || "payment"} · ${day(str(p.receivedAt) || str(p.createdAt) || str(p.paidAt))}`,
        });
      }
    }
    return out;
  }, [q.data]);

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (s ? pays.filter((p) => p.label.toLowerCase().includes(s)) : pays).slice(0, 40);
  }, [pays, search]);
  const chosen = pays.find((p) => p.id === paymentId);
  const amt = toNumber(amount);
  const why = !paymentId
    ? "Choose the payment to refund."
    : amt === null || amt <= 0
      ? "Enter an amount above zero."
      : chosen && amt > chosen.paid
        ? `The refund cannot be more than the ${money(chosen.paid)} that was paid.`
        : reason.trim().length < 5
          ? "Say why in at least five characters."
          : "";

  const submit = async () => {
    const ok = await act.run(
      `${FIN}/refunds`,
      "POST",
      { paymentId, amount: amt, reason: reason.trim() },
      "Refund requested. It waits for approval.",
    );
    if (ok) {
      setAmount("");
      setReason("");
      setPaymentId("");
    }
  };

  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-4">
          <Strip
            items={[
              { k: "Payments you can refund", v: pays.length },
              { k: "Total paid", v: money(pays.reduce((n, p) => n + p.paid, 0)) },
            ]}
          />
          <FormCard
            title="Request a refund"
            submit="Request refund"
            onSubmit={submit}
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!why}
          >
            <Field
              label="Find a payment"
              value={search}
              onChange={setSearch}
              placeholder="Type a student's name or an amount"
            />
            <Select
              label="Payment"
              value={paymentId}
              onChange={(v) => {
                setPaymentId(v);
                const p = pays.find((x) => x.id === v);
                if (p && !amount) setAmount(String(p.paid));
              }}
              none="Choose a payment…"
              options={shown.map((p) => ({ id: p.id, label: p.label }))}
            />
            <Field
              label="Amount to refund"
              value={amount}
              onChange={setAmount}
              type="number"
              hint="Up to the amount paid."
            />
            <Field label="Reason" value={reason} onChange={setReason} area rows={3} required />
            {why && <p className="text-xs text-ink/60">Request is off: {why}</p>}
          </FormCard>
        </div>
      )}
    </Loaded>
  );
}

/* -------------------------------------------------------------- inventory */

function StockPanel() {
  const items = useGet<unknown>(`${INV}/items`);
  const [open, setOpen] = useState("");
  const moves = useGet<unknown>(open ? `${INV}/items/${open}/transactions` : null);
  const rows = useMemo(() => rowsFrom(items.data, "items"), [items.data]);
  const low = rows.filter((r) => bool(r.lowStock));
  const list = useMemo(
    () => newestFirst(rowsFrom(moves.data, "transactions", "items"), "recordedAt", "createdAt"),
    [moves.data],
  );
  const current = rows.find((r) => str(r.id) === open);
  return (
    <div className="space-y-4">
      <Loaded q={items}>
        {() => (
          <>
            <Strip
              items={[
                { k: "Stock lines", v: rows.length },
                { k: "Low on stock", v: low.length, tone: low.length ? "warn" : "ok" },
                { k: "Units on hand", v: rows.reduce((n, r) => n + num(r.quantityOnHand), 0) },
              ]}
            />
            <ItemList
              rows={rows}
              empty="No stock lines yet."
              title={(r) => nameFrom(r, "name") || "Item"}
              status={(r) => (bool(r.lowStock) ? "low" : "ok")}
              tone={(r) => (bool(r.lowStock) ? "warn" : undefined)}
              meta={(r) => [
                { k: "On hand", v: `${num(r.quantityOnHand)} ${nameFrom(r, "unit")}`.trim() },
                { k: "Reorder at", v: String(num(r.reorderLevel)) },
                { k: "Where", v: nameFrom(r, "location") },
                { k: "Category", v: nameFrom(r, "category") },
              ]}
              actions={(r) => (
                <Go quiet onClick={() => setOpen(open === str(r.id) ? "" : str(r.id))}>
                  {open === str(r.id) ? "Hide movements" : "Show movements"}
                </Go>
              )}
            />
          </>
        )}
      </Loaded>
      {open && (
        <Panel
          title={`Movements of ${nameFrom(current ?? {}, "name") || "this item"}`}
          note="Newest first. Receipts add stock, issues take it out."
        >
          <Loaded q={moves}>
            {() => (
              <ItemList
                rows={list}
                empty="No stock has moved for this item."
                title={(r) =>
                  `${nameFrom(r, "type") || "Movement"} of ${Math.abs(num(r.quantity))}`
                }
                status={(r) => nameFrom(r, "type")}
                meta={(r) => [
                  { k: "When", v: when(str(r.recordedAt) || str(r.createdAt)) },
                  { k: "Note", v: nameFrom(r, "note", "reason", "reference") },
                ]}
              />
            )}
          </Loaded>
        </Panel>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- assets */

const ASSET_KINDS = [
  { id: "ict", label: "Computers and ICT" },
  { id: "furniture", label: "Furniture" },
  { id: "vehicle", label: "Vehicles" },
  { id: "equipment", label: "Equipment" },
  { id: "other", label: "Other" },
];

function AssetPanel() {
  const q = useGet<unknown>(`${PRO}/assets`);
  const rows = useMemo(() => rowsFrom(q.data, "assets", "items"), [q.data]);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("ict");
  const [serial, setSerial] = useState("");
  const [location, setLocation] = useState("");
  const [bought, setBought] = useState("");
  const [value, setValue] = useState("");
  const act = useAction(q.reload);
  const v = toNumber(value);
  const clash =
    serial.trim() &&
    rows.some((r) => nameFrom(r, "serialNumber").toLowerCase() === serial.trim().toLowerCase());
  const why =
    name.trim().length < 2
      ? "Name the asset (two letters or more)."
      : !bought
        ? "Choose the date it was acquired."
        : v === null || v <= 0
          ? "Enter its value above zero."
          : clash
            ? "An asset with this serial number is already listed."
            : "";
  const add = async () => {
    const ok = await act.run(
      `${PRO}/assets`,
      "POST",
      {
        name: name.trim(),
        category,
        serialNumber: serial.trim() || undefined,
        location: location.trim() || undefined,
        acquiredAt: toIso(bought),
        value: v,
      },
      "Asset added to the register.",
    );
    if (ok) {
      setName("");
      setSerial("");
      setLocation("");
      setBought("");
      setValue("");
    }
  };
  const byKind = ASSET_KINDS.map((k) => ({
    ...k,
    n: rows.filter((r) => nameFrom(r, "category") === k.id).length,
  }));
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <>
            <Strip
              items={[
                { k: "Assets", v: rows.length },
                { k: "Total value", v: money(rows.reduce((n, r) => n + num(r.value), 0)) },
                ...byKind
                  .filter((k) => k.n > 0)
                  .slice(0, 2)
                  .map((k) => ({ k: k.label, v: k.n })),
              ]}
            />
            <AutoTable
              rows={rows}
              caption="Asset register"
              only={["name", "category", "serialNumber", "location", "acquiredAt", "value"]}
              heads={{ serialNumber: "Serial number", acquiredAt: "Acquired" }}
              empty="No assets are registered."
            />
          </>
        )}
      </Loaded>
      <FormCard
        title="Add an asset"
        submit="Add asset"
        onSubmit={add}
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!why}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" value={name} onChange={setName} required />
          <Select label="Kind" value={category} onChange={setCategory} options={ASSET_KINDS} />
          <Field
            label="Serial number"
            value={serial}
            onChange={setSerial}
            hint="Optional. Must be unique."
          />
          <Field label="Where it is kept" value={location} onChange={setLocation} />
          <Field label="Date acquired" value={bought} onChange={setBought} type="date" required />
          <Field label="Value (KES)" value={value} onChange={setValue} type="number" required />
        </div>
        {why && <p className="text-xs text-ink/60">Add is off: {why}</p>}
      </FormCard>
    </div>
  );
}

/* ----------------------------------------------------------------- events */

function EventsPanel({ canPublish }: { canPublish: boolean }) {
  const q = useGet<unknown>(`${COM}/events`);
  const rows = useMemo(() => rowsFrom(q.data, "events", "items"), [q.data]);
  const [title, setTitle] = useState("");
  const [about, setAbout] = useState("");
  const [starts, setStarts] = useState("");
  const [where, setWhere] = useState("");
  const act = useAction(q.reload);
  const past = starts && new Date(starts).getTime() < Date.now();
  const why =
    title.trim().length < 2
      ? "Give the event a title."
      : !starts
        ? "Choose when it starts."
        : past
          ? "That time has already passed."
          : "";
  const publish = async () => {
    const ok = await act.run(
      `${COM}/events`,
      "POST",
      {
        title: title.trim(),
        description: about.trim() || undefined,
        startsAt: toIso(starts),
        location: where.trim() || undefined,
      },
      "Event published.",
    );
    if (ok) {
      setTitle("");
      setAbout("");
      setStarts("");
      setWhere("");
    }
  };
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No events are coming up."
            title={(r) => nameFrom(r, "title") || "Event"}
            meta={(r) => [
              { k: "Starts", v: when(str(r.startsAt)) },
              { k: "Where", v: nameFrom(r, "location") },
              { k: "About", v: nameFrom(r, "description") },
            ]}
          />
        )}
      </Loaded>
      {canPublish ? (
        <FormCard
          title="Publish an event"
          submit="Publish event"
          onSubmit={publish}
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!why}
        >
          <Field label="Title" value={title} onChange={setTitle} required />
          <Field label="What it is about" value={about} onChange={setAbout} area rows={3} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Starts"
              value={starts}
              onChange={setStarts}
              type="datetime-local"
              required
            />
            <Field label="Where" value={where} onChange={setWhere} />
          </div>
          {why && <p className="text-xs text-ink/60">Publish is off: {why}</p>}
        </FormCard>
      ) : (
        <Banner tone="neutral">Events are published by the registrar.</Banner>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ audit */

function AuditPanel() {
  const q = useGet<unknown>(`${AUD}/`);
  const [text, setText] = useState("");
  const rows = useMemo(
    () => newestFirst(rowsFrom(q.data, "entries", "items", "logs"), "createdAt", "at", "timestamp"),
    [q.data],
  );
  const shown = useMemo(() => {
    const s = text.trim().toLowerCase();
    return (s ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(s)) : rows).slice(
      0,
      200,
    );
  }, [rows, text]);
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-3">
          <Field
            label="Search the trail"
            value={text}
            onChange={setText}
            placeholder="A name, an action or a record"
          />
          <p className="text-xs text-ink/60">
            Showing {countOf(shown.length, "entry", "entries")} of {rows.length}. Newest first.
          </p>
          <AutoTable rows={shown} caption="Audit trail" max={6} empty="Nothing matches." />
        </div>
      )}
    </Loaded>
  );
}

/* ------------------------------------------------------------ permissions */

function PermissionPanel() {
  const q = useGet<unknown>(`${ROLES}/`);
  const [role, setRole] = useState("");
  const d = rec0(q.data);
  const roles = useMemo(() => {
    const raw = d.roles ?? d.matrix ?? d;
    if (Array.isArray(raw)) return raw.map((r) => rec0(r));
    return Object.entries(rec0(raw)).map(
      ([k, v]) => ({ role: k, ...(Array.isArray(v) ? { permissions: v } : rec0(v)) }) as Rec,
    );
  }, [d]);
  const chosen = roles.find((r) => nameFrom(r, "role", "name") === role);
  const perms = chosen
    ? Array.isArray(chosen.permissions)
      ? (chosen.permissions as unknown[]).map(String)
      : Object.keys(rec0(chosen.permissions))
    : [];
  return (
    <Loaded q={q}>
      {() => (
        <div className="space-y-3">
          <Select
            label="Role"
            value={role}
            onChange={setRole}
            none="Choose a role…"
            options={roles
              .map((r) => ({
                id: nameFrom(r, "role", "name"),
                label: nameFrom(r, "role", "name").replace(/_/g, " ").toLowerCase(),
              }))
              .filter((o) => o.id)}
          />
          {chosen ? (
            <Panel title={`${role.replace(/_/g, " ").toLowerCase()} may…`}>
              {perms.length === 0 ? (
                <p className="text-sm text-ink/60">No permissions are listed for this role.</p>
              ) : (
                <ul className="grid gap-1 text-sm sm:grid-cols-2">
                  {perms.map((p) => (
                    <li key={p} className="border border-line bg-white px-2 py-1">
                      {p.replace(/[_:.]+/g, " ")}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          ) : (
            <p className="text-sm text-ink/60">Choose a role to see what it may do.</p>
          )}
        </div>
      )}
    </Loaded>
  );
}

/* ------------------------------------------------------------------ desks */

export function FinanceOfficeDesk66() {
  const [tab, setTab] = useState("refund");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Finance and stores desk"
        intro="Request refunds, watch stock and keep the asset register."
      />
      <Tabs
        label="Finance sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "refund", label: "Refunds" },
          { id: "stock", label: "Stock" },
          { id: "assets", label: "Assets" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "refund" ? <RefundPanel /> : tab === "stock" ? <StockPanel /> : <AssetPanel />}
      </TabPanel>
    </div>
  );
}

export function EventsDesk66({ canPublish }: { canPublish: boolean }) {
  return (
    <div className="space-y-4">
      <PageHeader title="Campus events" intro="What is coming up on campus." />
      <EventsPanel canPublish={canPublish} />
    </div>
  );
}

export function AuditDesk66() {
  const [tab, setTab] = useState("trail");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Audit and permissions"
        intro="Read the audit trail and check what each role may do."
      />
      <Tabs
        label="Audit sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "trail", label: "Audit trail" },
          { id: "roles", label: "Role permissions" },
        ]}
      />
      <TabPanel id={tab}>{tab === "trail" ? <AuditPanel /> : <PermissionPanel />}</TabPanel>
    </div>
  );
}
