import { html, raw } from "./html.js";
import { pageHeader, table, notice, field, badge, statusBadge, empty } from "./components.js";
import { companyHref } from "./layout.js";
import { label, dateTime } from "./format.js";
import { onSubmit, saveBlob } from "./dom.js";
import { qrSvg } from "./qr.js";
import { devicesPanel, wireDevices } from "./view-batch46.js";

const enc = encodeURIComponent;

// The address an authenticator app reads from the QR code (RFC 6238 key URI). The secret must be base32.
export function otpauthUri({ issuer = "Virtual Business Lab", account, secret }) {
  const key = String(secret || "")
    .replace(/\s+/g, "")
    .toUpperCase();
  if (!/^[A-Z2-7]+=*$/.test(key)) throw new Error("The setup key is not valid.");
  return `otpauth://totp/${enc(issuer)}:${enc(account)}?secret=${key}&issuer=${enc(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export async function security(ctx) {
  const { api, me, query } = ctx;
  const [devices, current] = await Promise.all([
    api.get("/security/devices").catch(() => []),
    api.get("/auth/me"),
  ]);
  const mfa = current.mfa || {};
  return {
    title: "Account and security",
    nav: "security",
    body: html`${pageHeader("Account and security", { sub: `Signed in as ${label(me.role)}` })}
      ${mfa.limited_session || query.enrol
        ? notice(
            "warn",
            "Your institution requires two-step sign-in. Set it up below, then sign in again with a code.",
          )
        : ""}
      <section class="panel" aria-labelledby="h-mfa">
        <h2 id="h-mfa">
          Two-step sign-in ${mfa.enabled ? badge("on", "good") : badge("off", "muted")}
        </h2>
        <div id="mfa-area">
          ${mfa.enabled
            ? html`<p>
                  Your account asks for a code from your authenticator app every time you sign in.
                </p>
                <form id="mfa-off" class="stack" novalidate>
                  ${field({
                    id: "off-code",
                    name: "code",
                    label: "Current code",
                    attrs: ' inputmode="numeric" autocomplete="one-time-code"',
                    required: true,
                    hint: "Enter a code to turn two-step sign-in off.",
                  })} <button class="btn" type="submit">Turn off</button>
                </form>`
            : html`<p>Add a second step so a stolen password is not enough to open your account.</p>
                <button class="btn btn-primary" id="mfa-start" type="button">
                  Set up two-step sign-in
                </button>`}
        </div>
      </section>
      <section class="panel" aria-labelledby="h-idn">
        <h2 id="h-idn">Linked institution account</h2>
        <p>
          Link your college's own account so you can sign in with it. Your password keeps working.
        </p>
        <p><a class="btn" href="#/security/identities">Linked sign-in</a></p>
      </section>
      ${devicesPanel(devices)}
      <section class="panel" aria-labelledby="h-perm">
        <h2 id="h-perm">What your role can do</h2>
        <ul class="chips">
          ${(me.permissions || []).map((p) => html`<li>${p}</li>`)}
        </ul>
      </section>
      <section class="panel">
        <p>
          <a class="btn" href="#/password">Change password</a>
          <button class="btn" id="sign-out" type="button">Sign out</button>
        </p>
      </section>`,
    mount(root) {
      root.querySelector("#sign-out")?.addEventListener("click", () => ctx.session.signOut());
      wireDevices(root, api, ctx); // FE-AUTH-11: trust and sign out a device
      const start = root.querySelector("#mfa-start");
      start?.addEventListener("click", async () => {
        start.disabled = true;
        try {
          const e = await api.post("/auth/mfa/enroll");
          let qr = "";
          try {
            qr = qrSvg(otpauthUri({ account: me.user_id.slice(0, 8), secret: e.secret }), {
              scale: 5,
              label: "QR code for your authenticator app. The setup key below does the same job.",
            });
          } catch {
            /* the typed key still works */
          }
          root.querySelector("#mfa-area").innerHTML = html`${qr
              ? html`<p>Scan this code with your authenticator app:</p>
                  <div class="qr">${raw(qr)}</div>
                  <p>
                    Cannot scan it? In the app choose <strong>Enter a setup key</strong> and type
                    this key:
                  </p>`
              : html`<p>
                  In your authenticator app choose <strong>Enter a setup key</strong> and type this
                  key:
                </p>`}
            <p class="secret" id="mfa-secret">${e.secret}</p>
            <p class="hint">
              Account name: ${me.user_id.slice(0, 8)} &middot; type: time-based, 6 digits, 30
              seconds.
            </p>
            <form id="mfa-confirm" class="stack" novalidate>
              ${field({
                id: "code",
                label: "Code from the app",
                required: true,
                attrs: ' inputmode="numeric" autocomplete="one-time-code"',
              })} <button class="btn btn-primary" type="submit">Confirm and turn on</button>
            </form>`.toString();
          onSubmit(root, "#mfa-confirm", async (d) => {
            await api.post("/auth/mfa/confirm", { code: (d.code || "").trim() });
            root.querySelector("#mfa-area").innerHTML = notice(
              "success",
              "Two-step sign-in is on. Sign in again with a code to continue.",
            ).toString();
            setTimeout(() => ctx.session.signOut(), 1800);
          });
        } catch (err) {
          start.disabled = false;
          root
            .querySelector("#mfa-area")
            .insertAdjacentHTML(
              "afterbegin",
              notice("error", err.detail || "Could not start setup.").toString(),
            );
        }
      });
      onSubmit(root, "#mfa-off", async (d) => {
        await api.post("/auth/mfa/disable", { code: (d.code || "").trim() });
        ctx.nav("#/security");
        ctx.refresh();
      });
    },
  };
}

export async function exportsPage(ctx) {
  const { api, company: c } = ctx;
  const cat = await api.get("/print/catalogue").catch(() => []);
  const docs = cat.filter((d) => d.scope === "company");
  const files = [
    ["journals.csv", "Journal entries (CSV)", "journals"],
    ["chart.csv", "Chart of accounts (CSV)", "chart"],
    ["hr-roster.csv", "Staff roster (CSV)", "hr-roster"],
  ];
  return {
    title: "Exports and printouts",
    company: c,
    tab: "exports",
    body: html`${pageHeader("Exports and printouts")}
      <div id="exp-msg" aria-live="polite"></div>
      <section class="panel" aria-labelledby="h-csv">
        <h2 id="h-csv">Data files</h2>
        <ul class="plain">
          ${files.map(
            ([f, t, k]) =>
              html`<li>
                <button class="btn" type="button" data-file="${f}" data-key="${k}">Download</button>
                ${t}
              </li>`,
          )}
        </ul>
      </section>
      <section class="panel" aria-labelledby="h-pdf">
        <h2 id="h-pdf">Printable documents</h2>
        <p class="hint">
          Each PDF carries a verification code. Anyone with the paper copy can check it against the
          live record.
        </p>
        ${docs.length
          ? html`<ul class="plain doc-list">
              ${docs.map(
                (d) =>
                  html`<li>
                    <button class="btn btn-quiet" type="button" data-doc="${d.name}">
                      Open PDF
                    </button>
                    ${d.title}${d.params?.length
                      ? html` <span class="muted">(${d.params.join(", ")})</span>`
                      : ""}
                  </li>`,
              )}
            </ul>`
          : empty("No printable documents", "The catalogue could not be loaded.")}
      </section>`,
    mount(root) {
      const msg = (n) => {
        root.querySelector("#exp-msg").innerHTML = n.toString();
      };
      root.addEventListener("click", async (ev) => {
        const b = ev.target.closest("button");
        if (!b) return;
        b.disabled = true;
        try {
          if (b.dataset.file) {
            const blob = await api.blob(`/export/${enc(c.id)}/${b.dataset.file}`);
            saveBlob(blob, `${c.name}-${b.dataset.file}`.replace(/[^\w.-]+/g, "_"));
          } else if (b.dataset.doc) {
            const res = await api.request("POST", `/print/${enc(b.dataset.doc)}`, {
              body: {},
              query: { company_id: c.id },
              raw: true,
            });
            saveBlob(await res.blob(), `${b.dataset.doc}.pdf`);
          }
          msg(notice("success", "Download started."));
        } catch (err) {
          msg(
            notice(
              "error",
              err.status === 422
                ? `This document needs more detail than this screen can give yet: ${err.detail}`
                : err.detail || "Download failed.",
            ),
          );
        } finally {
          b.disabled = false;
        }
      });
    },
  };
}

export async function about(ctx) {
  const v = await ctx.api.request("GET", "/versions", { auth: false }).catch(() => null);
  return {
    title: "About this Lab",
    nav: "about",
    body: html`${pageHeader("About this Lab")}
      <section class="panel">
        <p>
          The Virtual Business Lab is a simulated company for practising business management and
          accountancy. Everything here is practice: no real money moves.
        </p>
        <p>
          Accounting figures come from the same ledger the assessors use. Assessment decisions are
          always made by a person, never by software.
        </p>
      </section>
      <section class="panel">
        <h2>Under the hood</h2>
        <p>
          API version ${v?.current || v?.current_version || "unknown"}.
          <a href="/api/v1/docs">Read the API reference</a>.
        </p>
      </section>`,
  };
}
