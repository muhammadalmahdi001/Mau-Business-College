import Module from "node:module";

/** Interface components import style sheets; in a test there is no browser, so a style sheet becomes an empty module. */
const ext = (
  Module as unknown as { _extensions: Record<string, (m: { exports: unknown }) => void> }
)._extensions;
for (const e of [".css", ".woff2", ".woff"])
  ext[e] = (m) => {
    m.exports = {};
  };
