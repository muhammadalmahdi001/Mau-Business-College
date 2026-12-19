#!/usr/bin/env node
// Secrets-at-rest maintenance for the gateway database (INT-128). Stop the gateway first (or run against a copy).
//   MAU_INTEGRATION_DB=data/integration/integration.db MAU_SECRETS_KEY=<new key> node tools/ops/secrets.mjs seal
//        seal every plaintext secret under MAU_SECRETS_KEY
//   ... MAU_SECRETS_KEY_OLD=<old key> MAU_SECRETS_KEY=<new key> node tools/ops/secrets.mjs rotate
//        re-seal everything under the new key (atomic: all or nothing)
//   ... node tools/ops/secrets.mjs inspect       counts of sealed vs plaintext values (never prints a secret)
import { Store } from "../../integration/identity-mapping/store.mjs";
import { SecretBox, rotate, inspect } from "../../integration/secrets/secretbox.mjs";
const E = process.env,
  cmd = process.argv[2],
  db = E.MAU_INTEGRATION_DB || "data/integration/integration.db";
const need = (k) => {
  if (!E[k] || E[k].length < 32) {
    console.error(`${k} must be set (32+ characters)`);
    process.exit(2);
  }
  return E[k];
};
const store = new Store(db);
try {
  if (cmd === "inspect") console.log(JSON.stringify(inspect(store), null, 2));
  else if (cmd === "seal")
    console.log(
      JSON.stringify(
        rotate(
          store,
          new SecretBox(E.MAU_SECRETS_KEY_OLD || null),
          new SecretBox(need("MAU_SECRETS_KEY")),
        ),
      ),
    );
  else if (cmd === "rotate")
    console.log(
      JSON.stringify(
        rotate(
          store,
          new SecretBox(need("MAU_SECRETS_KEY_OLD")),
          new SecretBox(need("MAU_SECRETS_KEY")),
        ),
      ),
    );
  else {
    console.error("usage: secrets.mjs seal | rotate | inspect");
    process.exit(2);
  }
} catch (e) {
  console.error(`failed, nothing changed: ${e.message}`);
  process.exit(1);
} finally {
  store.close();
}
