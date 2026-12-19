import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { signIn } from "../lib/session.mjs";
import { setBusy } from "../lib/dom.mjs";

export const title = "Sign in";

export async function render({ onSuccess }) {
  let users = [];
  let usersError = null;
  try {
    users = await api.users();
  } catch (e) {
    usersError = e.message;
  }
  const err = h("div", { class: "field-error", role: "alert" });
  const userSel = h(
    "select",
    { class: "select", id: "u", "aria-label": "Account" },
    users.map((u) => h("option", { value: u.id }, `${u.name} (${u.role})`)),
  );
  const pw = h("input", {
    class: "input",
    id: "p",
    type: "password",
    value: "",
    autocomplete: "current-password",
    placeholder: "Password",
  });
  const btn = h(
    "button",
    { class: "mau-btn block", type: "submit", style: { marginTop: "1.5rem" } },
    "Sign in",
  );
  const form = h(
    "form",
    {
      onSubmit: async (e) => {
        e.preventDefault();
        err.textContent = "";
        setBusy(btn, true, "Signing in…");
        try {
          await signIn(userSel.value, pw.value);
          await onSuccess();
        } catch (er) {
          err.textContent = er.message;
          pw.select();
          setBusy(btn, false);
        }
      },
    },
    h("div", { class: "field" }, h("label", { class: "label", for: "u" }, "Account"), userSel),
    h("div", { class: "field" }, h("label", { class: "label", for: "p" }, "Password"), pw, err),
    btn,
  );
  const M = window.MAU;
  const pu = (M ? M.portalUrl : "/").replace(/\/$/, "");
  const lnk = (href, text, cls) => h("a", { href: pu + href, class: cls }, text);
  const publicHeader = h(
    "div",
    null,
    h(
      "div",
      { class: "mau-strip" },
      h(
        "div",
        null,
        h("span", null, "Admissions: admissions@mau.ac.ke \u00B7 +254 700 000 000"),
        h(
          "span",
          null,
          lnk("/verify", "Verify a certificate"),
          lnk("/login", "Student & staff sign in"),
        ),
      ),
    ),
    h(
      "header",
      { class: "mau-pub" },
      h(
        "div",
        null,
        h(
          "a",
          { class: "mau-brandlink", href: pu + "/" },
          h("img", {
            class: "mau-logo",
            src: M ? M.logo : "mau-logo.png",
            alt: "MAU Business College logo",
          }),
          h("span", { class: "mau-brandname" }, "MAU Business College"),
        ),
        h(
          "nav",
          { "aria-label": "Main" },
          lnk("/programmes", "Programmes"),
          lnk("/how-to-apply", "How to apply"),
          lnk("/about", "About us"),
          lnk("/accreditation", "Accreditation"),
          lnk("/faqs", "FAQs"),
        ),
        h(
          "div",
          { class: "acts" },
          lnk("/login", "Sign in"),
          lnk("/apply", "Apply now", "mau-btn"),
        ),
      ),
    ),
  );
  return h(
    "div",
    { class: "login-shell" },
    publicHeader,
    h(
      "main",
      { class: "mau-login", id: "main" },
      h(
        "section",
        { class: "mau-login-photo", "aria-hidden": "true" },
        h(
          "div",
          null,
          h("p", null, "Practise the work before you do the work."),
          h(
            "p",
            null,
            "Hands-on simulators for networking, software, security, data and more. Every run is yours, private and repeatable.",
          ),
        ),
      ),
      h(
        "section",
        { class: "mau-login-pane" },
        h(
          "div",
          { class: "mau-login-card" },
          h("img", {
            class: "mau-logo",
            src: M ? M.logo : "mau-logo.png",
            alt: "MAU Business College logo",
          }),
          h("div", { class: "mau-kicker" }, "Student & staff sign in"),
          h("h1", { class: "mau-h1" }, "Welcome back"),
          usersError
            ? h(
                "div",
                { class: "callout bad" },
                h("strong", null, "Cannot reach the lab server"),
                usersError,
              )
            : form,
          h(
            "p",
            { class: "fine" },
            "Development accounts use the password ",
            h("code", null, "vtl-dev"),
            ". In the college deployment you arrive here already signed in through the portal.",
          ),
        ),
      ),
    ),
  );
}
