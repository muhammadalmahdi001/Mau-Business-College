#!/usr/bin/env node
// Build-time adjustment (Render images only). The delivered integration tree stays untouched in the repository; the two
// images apply these edits to their own copy so the Technology Lab workbench (learner portal, Terminal, NETLAB, AILAB) is
// reachable. Every anchor is asserted: if upstream text ever changes, the image build FAILS instead of silently skipping.
//   node workbench.mjs <integration-dir> [gateway] [shell]
//     gateway: allow the workbench API families and serve the learner portal / AILAB / NETLAB UIs through the gateway
//     shell:   add the "Technology workbench" tile to the labs home page
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [root, ...parts] = process.argv.slice(2);
if (!root) { console.error('usage: workbench.mjs <integration-dir> [gateway] [shell]'); process.exit(2); }
const edit = (file, pairs) => {
  const p = join(root, file); let s = readFileSync(p, 'utf8');
  for (const [name, old, neu, done] of pairs) {
    if (s.includes(done)) continue;                                   // already applied: idempotent
    if (!s.includes(old)) { console.error(`workbench patch: anchor "${name}" not found in ${file}`); process.exit(1); }
    s = s.replace(old, neu);
  }
  writeFileSync(p, s); console.log(`patched ${file}`);
};

if (parts.includes('gateway')) {
  edit('gateway/vtl-ui.mjs', [
    ['const', "const ID = /^[A-Z]+-\\d+$/;", "const ID = /^[A-Z]+-\\d+$/;\n/** API families of the learner portal and the workbench services. Developer and sign-in endpoints (/auth/*, /portal/*, /autopilot/*) stay refused. */\nconst WORKBENCH = /^\\/(learner|terminal|ailab|netlab)(\\/|$)/;", 'const WORKBENCH ='],
    ['guard', "    return { status: 403, error: 'This is not available through the lab.' };\n  }",
      "    if (WORKBENCH.test(p)) return null;      // the learner portal, Terminal, NETLAB and AILAB: the lab authenticates and authorises every one of these calls itself\n    return { status: 403, error: 'This is not available through the lab.' };\n  }", 'WORKBENCH.test(p)'],
  ]);
  edit('gateway/gateway.mjs', [
    ['route', "        if (vtlUi.serve(req, res, path.slice(cfg.vtl.base.length))) return;",
      "        if (/^\\/vtl\\/(learner|ailab\\/ui|netlab\\/ui)(\\/|$)/.test(path)) return proxy(req, res, 'vtl', req.url, { injectShell: true });      // the learner portal and the AILAB / NETLAB consoles come from the lab itself (signed in with the same unified token)\n        if (vtlUi.serve(req, res, path.slice(cfg.vtl.base.length))) return;",
      "(learner|ailab\\/ui|netlab\\/ui)"],
  ]);
}
if (parts.includes('shell')) {
  edit('gateway/public/index.html', [
    ['tile', '<span class="pill" id="pillVtl"></span></a>\n',
      '<span class="pill" id="pillVtl"></span></a>\n        <a id="tileWb" class="tile" href="/vtl/learner/"><h2 data-i18n="tile.wb.title">Technology workbench</h2><p data-i18n="tile.wb.text">Terminal and code workspace, network lab (NETLAB) and AI lab (AILAB).</p><span class="pill" id="pillWb"></span></a>\n', 'id="tileWb"'],
  ]);
  edit('gateway/public/platform.js', [
    ['tiles', "['vtl', 'tileVtl', 'pillVtl']]) {", "['vtl', 'tileVtl', 'pillVtl'], ['vtl', 'tileWb', 'pillWb']]) {", "'tileWb', 'pillWb'"],
  ]);
  const p = join(root, 'gateway/public/i18n.js'); let s = readFileSync(p, 'utf8');
  if (!s.includes("'tile.wb.title'")) {
    const adds = ["'tile.wb.title': 'Technology workbench', 'tile.wb.text': 'Terminal and code workspace, network lab (NETLAB) and AI lab (AILAB).', ",
                  "'tile.wb.title': 'Kituo cha teknolojia', 'tile.wb.text': 'Terminali na nafasi ya msimbo, maabara ya mtandao (NETLAB) na maabara ya AI (AILAB). ', "];
    const chunks = s.split("'tile.vtl.text':");
    if (chunks.length !== 3) { console.error('workbench patch: expected two tile.vtl.text entries in i18n.js'); process.exit(1); }
    s = chunks[0] + adds[0] + "'tile.vtl.text':" + chunks[1] + adds[1] + "'tile.vtl.text':" + chunks[2];
    writeFileSync(p, s); console.log('patched gateway/public/i18n.js');
  }
}
