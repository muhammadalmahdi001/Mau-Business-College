import { html, raw } from "./html.js";
import { field, notice } from "./components.js";
import { onSubmit, showFormError } from "./dom.js";

export async function login(ctx) {
  const reason = ctx.query.reason;
  const M = typeof window !== "undefined" ? window.MAU : null;
  const form = html`
    <p class="sub">
      Practise running a company, keep your books and build evidence for your competencies.
    </p>
    ${reason === "reset"
      ? notice("info", "Your password was changed. Sign in with the new one.")
      : ""}
    ${reason === "expired" ? notice("info", "Your session ended. Sign in again to continue.") : ""}
    <form id="login-form" novalidate>
      ${field({
        id: "email",
        label: "Email",
        type: "email",
        required: true,
        attrs: ' autocomplete="username" autocapitalize="none" spellcheck="false"',
      })}
      ${field({
        id: "password",
        label: "Password",
        type: "password",
        required: true,
        attrs: ' autocomplete="current-password"',
      })}
      <div id="mfa-row" hidden>
        ${field({
          id: "code",
          label: "Authenticator code",
          hint: "The 6 digits from your authenticator app.",
          attrs: ' inputmode="numeric" autocomplete="one-time-code" maxlength="8"',
        })}
      </div>
      <button class="btn btn-primary" type="submit">Sign in</button>
    </form>
    <p><a href="#/forgot-password">Forgot your password?</a></p>
    <details id="oidc-box">
      <summary>Sign in with your institution's account</summary>
      <form id="oidc-form" novalidate>
        ${field({
          id: "inst",
          name: "institution_code",
          label: "Institution code",
          required: true,
          hint: "The short code your institution gave you.",
          attrs: ' autocapitalize="characters" autocomplete="organization" spellcheck="false"',
        })} <button class="btn" type="submit">Continue to my institution</button>
      </form>
    </details>
    <p class="hint">
      Opened the Lab from the MAU portal? Use the
      <strong>Launch Virtual Business Lab</strong> button there instead.
    </p>
  `;
  const body = M
    ? html`${raw(M.publicHeader())}
        <div class="mau-login">
          <section class="mau-login-photo" aria-hidden="true">
            <div>
              <p>Pick up where you left off.</p>
              <p>Your practice companies, books and evidence are all in your account.</p>
            </div>
          </section>
          <section class="mau-login-pane">
            <div class="mau-login-card">
              ${raw(M.logoImg())}
              <div class="mau-kicker">Student &amp; staff sign in</div>
              <h1 id="page-title" class="mau-h1" tabindex="-1">Welcome back</h1>
              ${form}
            </div>
          </section>
        </div>`
    : html`<div class="login">
        <div class="login-card">
          <h1 id="page-title" tabindex="-1">Sign in to the Virtual Business Lab</h1>
          ${form}
        </div>
      </div>`;
  return {
    title: "Sign in",
    bare: true,
    body,
    mount(root) {
      onSubmit(root, "#oidc-form", async (d) => {
        const code = (d.institution_code || "").trim();
        if (!code) throw new Error("Enter your institution code.");
        try {
          const r = await ctx.api.post("/auth/oidc/start", { institution_code: code });
          if (!r?.authorization_url)
            throw new Error("Your institution's sign-in did not give an address to go to.");
          location.assign(r.authorization_url);
        } catch (e) {
          if (e.status === 404 || e.status === 409)
            throw new Error(
              "Sign-in with an institution account is not set up for that code. Use your email and password.",
            );
          throw e;
        }
      });
      onSubmit(root, "#login-form", async (d, form) => {
        const needCode = !root.querySelector("#mfa-row").hidden;
        if (!d.email || !d.password) throw new Error("Enter your email and password.");
        try {
          const res = await ctx.session.signIn(d.email, d.password, needCode ? d.code : undefined);
          ctx.nav(res.limited ? "#/security?enrol=1" : ctx.query.next || "#/");
        } catch (e) {
          if (/MFA code required/i.test(e.detail || "")) {
            root.querySelector("#mfa-row").hidden = false;
            root.querySelector("#code").focus();
            showFormError(form, "Enter the code from your authenticator app to finish signing in.");
            return;
          }
          if (e.status === 401)
            throw new Error(
              e.detail === "account temporarily locked"
                ? "This account is locked for a few minutes after repeated failures. Try again shortly."
                : e.detail === "invalid MFA code"
                  ? "That code didn't work. Wait for the next one and try again."
                  : "Email or password is incorrect.",
            );
          if (e.status === 429)
            throw new Error("Too many attempts. Wait a minute, then try again.");
          throw e;
        }
      });
    },
  };
}
