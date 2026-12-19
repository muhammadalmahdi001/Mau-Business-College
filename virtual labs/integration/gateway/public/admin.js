// Platform administration console (INT-147): every admin API of the gateway reachable without curl. Uses the VBL token already in
// sessionStorage; the gateway decides what the signed-in role may see (institution admins see their institution; platform admins everything).
const $ = (id) => document.getElementById(id),
  API = "/api/v1/integration",
  tok = () => {
    try {
      return sessionStorage.getItem("vbl.token");
    } catch {
      return null;
    }
  };
let grant = null,
  grantUntil = 0; // step-up grant lives in memory only, never in storage
async function j0(path, opts = {}) {
  const r = await fetch(API + path, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${tok()}`,
      ...(grant && Date.now() < grantUntil ? { "X-Mau-Stepup": grant } : {}),
      ...(opts.headers || {}),
    },
  });
  let b = null;
  try {
    b = await r.json();
  } catch {
    /* empty */
  }
  return { ok: r.ok, status: r.status, body: b };
}
// INT-208: when the gateway answers step_up_required, ask for the password again, then retry the very same request once
const askStep = () =>
  new Promise((ok) => {
    $("stepCard").hidden = false;
    $("stEmail").focus();
    const done = (v) => {
      $("stepCard").hidden = true;
      $("stPass").value = "";
      $("stCode").value = "";
      ok(v);
    };
    $("stGo").onclick = async () => {
      const body = { email: $("stEmail").value.trim(), password: $("stPass").value };
      if ($("stCode").value) body.code = $("stCode").value.trim();
      const r = await j0("/auth/step-up", { method: "POST", body: JSON.stringify(body) });
      if (r.ok) {
        grant = r.body.grant;
        grantUntil = Date.now() + (r.body.ttl_sec - 5) * 1000;
        done(true);
      } else $("stMsg").textContent = "Those credentials were not accepted.";
    };
    $("stCancel").onclick = () => done(false);
  });
async function j(path, opts = {}) {
  let r = await j0(path, opts);
  if (r.status === 403 && r.body && r.body.code === "step_up_required" && (await askStep()))
    r = await j0(path, opts);
  return r;
}
const li = (t, c) => {
  const e = document.createElement("li");
  e.textContent = t;
  if (c) e.className = c;
  return e;
};
const fill = (id, items, empty) => $(id).replaceChildren(...(items.length ? items : [li(empty)]));
const say = (t) => {
  $("msg").textContent = t || "";
};
async function load() {
  if (!tok()) {
    say("Sign in on the platform home first.");
    return;
  }
  const me = await j("/me");
  if (!me.ok) {
    say("Your session has ended. Sign in again.");
    return;
  }
  const root = me.body.role === "platform_admin";
  const [svc, dl, ids] = await Promise.all([j("/services"), j("/dead-letters"), j("/identities")]);
  if (!dl.ok) {
    say("Administrator role required.");
    return;
  }
  if (svc.ok)
    fill(
      "health",
      Object.entries(svc.body.services).map(([n, s]) =>
        li(
          `${n.toUpperCase()}: ${s.state}${s.latency_ms != null ? ` (${s.latency_ms} ms)` : ""}`,
          s.state === "up" ? "up" : "down",
        ),
      ),
      "",
    );
  $("bus").textContent =
    `${dl.body.stats.events} events, ${dl.body.stats.pending} pending, ${dl.body.stats.delivered} delivered, ${dl.body.stats.dead} dead`;
  fill(
    "dead",
    dl.body.items.map((d) => {
      const e = li(
        `${d.event_id} → ${d.subscription} (${d.attempts} attempts, ${d.last_error || "no detail"}) `,
      );
      const b = document.createElement("button");
      b.type = "button";
      b.className = "secondary";
      b.textContent = "Requeue";
      b.addEventListener("click", async () => {
        const r = await j(`/dead-letters/${d.id}/requeue`, { method: "POST" });
        say(r.ok ? "Requeued." : "Could not requeue.");
        load();
      });
      e.append(b);
      return e;
    }),
    "No dead letters.",
  );
  if (ids.ok)
    fill(
      "ids",
      ids.body.items.map((i) =>
        li(
          `${i.display_name || i.unified_id} · ${i.role} · ${i.institution_code} · ${i.account_status}`,
          i.account_status === "active" ? "" : "warn",
        ),
      ),
      "No identities yet.",
    );
  for (const id of ["pubRun", "pubRec", "pubBack", "pollRun", "cursorSet"]) $(id).disabled = !root;
  if (!root) {
    $("pub").textContent =
      $("poll").textContent =
      $("sec").textContent =
        "Platform administrator only.";
    $("subs").replaceChildren(li("Platform administrator only."));
    return;
  }
  const [subs, pub, poll, sec] = await Promise.all([
    j("/subscriptions"),
    j("/publishers/vbl"),
    j("/poller/vtl"),
    j("/secrets/inspect"),
  ]);
  if (subs.ok)
    fill(
      "subs",
      subs.body.items.map((s) =>
        li(`${s.name} → ${s.url} [${s.types.join(", ")}]${s.active ? "" : " (inactive)"}`),
      ),
      "No subscriptions.",
    );
  if (pub.ok)
    $("pub").textContent =
      `${pub.body.accounts_configured} service account(s); timer ${pub.body.enabled ? "on" : "off"}; published ${pub.body.stats.published_results} results, ${pub.body.stats.published_evidence} evidence references; ${pub.body.stats.errors} errors`;
  if (poll.ok)
    $("poll").textContent =
      `cursor ${poll.body.cursor}; ${poll.body.consecutive_failures} consecutive failures; ${poll.body.stats.relayed} relayed, ${poll.body.stats.stored} stored`;
  if (sec.ok)
    $("sec").textContent =
      `${sec.body.encryption_enabled ? "Encryption on" : "ENCRYPTION OFF: secrets are stored in plaintext"}. Plaintext values: ${Object.values(sec.body.tables).reduce((n, t) => n + t.plaintext, 0)}.`;
}
$("verify").addEventListener("click", async () => {
  const r = await j("/audit/verify");
  $("verifyOut").textContent = r.ok
    ? r.body.ok
      ? `Chain intact (${r.body.entries ?? ""} entries)`
      : "CHAIN BROKEN"
    : "Platform administrator only.";
});
const act = (btn, path, method, out) =>
  $(btn).addEventListener("click", async () => {
    $(btn).disabled = true;
    const r = await j(path, { method });
    $(out).textContent = JSON.stringify(r.body, null, 2).slice(0, 2000);
    $(btn).disabled = false;
    load();
  });
act("pubRun", "/publishers/vbl/run", "POST", "pubOut");
act("pubRec", "/publishers/vbl/reconcile", "GET", "pubOut");
act("pubBack", "/publishers/vbl/backfill", "POST", "pubOut");
$("pollRun").addEventListener("click", async () => {
  const r = await j("/poller/vtl/run", { method: "POST" });
  say(r.ok ? "Polled." : "VTL feed not reachable.");
  load();
});
$("cursorSet").addEventListener("click", async () => {
  const r = await j("/poller/vtl/cursor", {
    method: "PUT",
    body: JSON.stringify({ cursor: Number($("cursor").value) }),
  });
  say(r.ok ? `Cursor set to ${r.body.cursor}.` : "Invalid cursor.");
  load();
});
$("revGo").addEventListener("click", async () => {
  const r = await j("/sessions/revoke", {
    method: "POST",
    body: JSON.stringify({ unified_id: $("revId").value.trim() }),
  });
  $("revOut").textContent = r.ok
    ? `Ended ${r.body.revoked} session(s).`
    : (r.body && r.body.error) || "Not allowed.";
  loadSessions();
});
async function loadSessions() {
  const r = await j("/sessions");
  if (r.ok)
    fill(
      "sess",
      r.body.items.map((x) =>
        li(
          `${x.unified_id} · ${x.lab} · ${x.sessions} session(s) · until ${new Date(x.last_expiry).toLocaleTimeString()}`,
        ),
      ),
      "No active sessions.",
    );
}
$("reloadGo").addEventListener("click", async () => {
  const r = await j("/admin/reload", { method: "POST", body: "{}" });
  $("reloadOut").textContent = r.ok
    ? `Reloaded. Changed: ${r.body.changed.join(", ") || "nothing"}${r.body.restart_required.length ? `. Needs a restart: ${r.body.restart_required.join(", ")}` : ""}`
    : (r.body && r.body.error) || "Not allowed.";
});
$("auditExport").addEventListener("click", async () => {
  const r = await j("/audit/export");
  if (!r.ok) {
    $("auditOut").textContent = (r.body && r.body.error) || "Not allowed.";
    return;
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(r.body)], { type: "application/json" })),
    a = document.createElement("a");
  a.href = url;
  a.download = `mau-audit-${r.body.first_seq}-${r.body.last_seq}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  $("auditOut").textContent =
    `Exported ${r.body.count} entries, signed with key ${r.body.signature.key_id}. Verify offline with tools/ops/audit-export.mjs verify.`;
});
$("auditArchive").addEventListener("click", async () => {
  const r = await j("/audit/archive", {
    method: "POST",
    body: JSON.stringify({ older_than_days: 90 }),
  });
  $("auditOut").textContent = r.ok
    ? JSON.stringify(r.body)
    : (r.body && r.body.error) || "Not allowed.";
});
$("auditVerifyArc").addEventListener("click", async () => {
  const r = await j("/audit/archive");
  $("auditOut").textContent = r.ok
    ? r.body.ok
      ? `Archives intact: ${r.body.segments} segment(s), ${r.body.rows} entries.`
      : `PROBLEMS: ${r.body.problems.join("; ")}`
    : (r.body && r.body.error) || "Not allowed.";
});
$("subExport").addEventListener("click", async () => {
  const r = await j(`/subjects/${encodeURIComponent($("subId").value.trim())}/export`);
  $("subOut").textContent = r.ok
    ? `${r.body.records.length} records, ${r.body.events.length} events, ${r.body.audit.length} audit lines. Integrity ${r.body.integrity_sha256.slice(0, 16)}…`
    : (r.body && r.body.error) || "Not allowed.";
});
$("subErase").addEventListener("click", async () => {
  if (
    !confirm(
      "Erase this person's direct identifiers and end their sessions? This cannot be undone.",
    )
  )
    return;
  const r = await j(`/subjects/${encodeURIComponent($("subId").value.trim())}/erase`, {
    method: "POST",
    body: JSON.stringify({ reason: "administrator request" }),
  });
  $("subOut").textContent = r.ok
    ? `Erased. ${r.body.sessions_revoked} session(s) ended, ${r.body.records_redacted} record(s) redacted.`
    : (r.body && r.body.error) || "Not allowed.";
  load();
});
load().then(loadSessions);
