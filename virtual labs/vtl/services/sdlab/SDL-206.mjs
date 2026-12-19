import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const RE = /^(\w+)(?:\(([\w./-]+)\))?(!)?: (.{1,100})$/m;
export default svc({
  id: "SDL-206",
  lab: "SDLAB",
  title: "Conventional Commits to semantic version bump & grouped changelog",
  summary:
    "Parses commit messages against the Conventional Commits grammar, decides the next semantic version (breaking change = major, feat = minor, fix/perf = patch, with the 0.x rule), groups a changelog by type and scope and lists commits that do not conform with the reason.",
  fields: [
    f("current", "text", "1.4.2"),
    f("commits", "json", [
      "feat(auth): add SSO token exchange",
      "fix(api): handle empty roster",
      "perf(db): cache unit lookups",
      "docs: update README",
      "feat(ui)!: replace topology canvas API",
      "fix stuff",
      "chore(deps): bump node to 22",
      "refactor(core): split store\n\nBREAKING CHANGE: store.put now clones values",
      "Feat: capital F is not allowed",
    ]),
  ],
  run(i) {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(i.current.trim());
    need(m, "current must be MAJOR.MINOR.PATCH");
    need(Array.isArray(i.commits) && i.commits.length, "commits[] required");
    let [maj, min, pat] = m.slice(1).map(Number);
    const groups = {},
      invalid = [];
    let level = 0;
    const TYPES = [
        "feat",
        "fix",
        "perf",
        "docs",
        "style",
        "refactor",
        "test",
        "build",
        "ci",
        "chore",
        "revert",
      ],
      TITLE = {
        feat: "Features",
        fix: "Bug fixes",
        perf: "Performance",
        docs: "Documentation",
        refactor: "Refactoring",
        build: "Build",
        ci: "CI",
        test: "Tests",
        style: "Style",
        chore: "Chores",
        revert: "Reverts",
      };
    for (const c of i.commits) {
      const x = RE.exec(String(c).split("\n")[0]);
      if (!x) {
        invalid.push({ commit: c, reason: "does not match type(scope): description" });
        continue;
      }
      const [, type, scope, bang, desc] = x;
      if (!TYPES.includes(type)) {
        invalid.push({ commit: c, reason: `unknown or non-lowercase type "${type}"` });
        continue;
      }
      const breaking = !!bang || /^BREAKING[ -]CHANGE: /m.test(String(c));
      level = Math.max(
        level,
        breaking ? 3 : type === "feat" ? 2 : type === "fix" || type === "perf" ? 1 : 0,
      );
      (groups[TITLE[type]] ||= []).push(
        `${scope ? `**${scope}:** ` : ""}${desc}${breaking ? " ⚠ BREAKING" : ""}`,
      );
    }
    const effective = maj === 0 && level === 3 ? 2 : level;
    if (effective === 3) {
      maj++;
      min = 0;
      pat = 0;
    } else if (effective === 2) {
      min++;
      pat = 0;
    } else if (effective === 1) pat++;
    return {
      current: i.current,
      next: `${maj}.${min}.${pat}`,
      bump: ["none", "patch", "minor", "major"][effective],
      reason:
        maj === 0 && level === 3
          ? "pre-1.0: breaking changes bump minor"
          : level === 0
            ? "no feat/fix/perf/breaking commits: no release needed"
            : `highest-impact commit level = ${["none", "patch", "minor", "major"][level]}`,
      changelog: groups,
      conformingCommits: i.commits.length - invalid.length,
      invalid,
    };
  },
});
