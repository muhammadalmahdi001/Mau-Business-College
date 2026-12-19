// A62 DEV — checking the API from outside: sign-in and permission audits, probes against a running server, and contract checks.
// Real routes (under /registry-dev44): GET /api-tests/auth, POST /api-tests/auth/probe, GET /api-tests/authorization, POST /api-tests/authorization/role-matrix,
// GET /api-tests/contract, GET /api-tests/contract/schemas, POST /api-tests/contract/validate.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field } from "../ui56";
import { Banner, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard, RowGrid, Select } from "../ui60";
import { TextFile } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { Report } from "./parts";

const B = "/registry-dev44";
const urlOk = (u: string) => /^https?:\/\/[^\s/]+(:\d+)?(\/\S*)?$/.test(u.trim());

function Verdict({ d }: { d: Rec }) {
  const failed = asArr<Rec>(d.failures ?? d.problems ?? d.failed);
  const total = num(d.total ?? d.checked ?? d.probes);
  return (
    <div className="space-y-2">
      <Stats>
        <Stat label="Checked" value={total} />
        <Stat label="Passed" value={num(d.passed, Math.max(0, total - failed.length))} tone="ok" />
        <Stat
          label="Problems"
          value={failed.length || num(d.failed)}
          tone={failed.length ? "danger" : "ok"}
        />
      </Stats>
      {failed.length > 0 && (
        <Banner tone="danger" title="These need fixing">
          <ul className="list-disc pl-5">
            {failed.map((f, i) => (
              <li key={i}>
                {typeof f === "string"
                  ? f
                  : `${str(f.route ?? f.name ?? f.path)} — ${str(f.message ?? f.detail ?? f.reason)}`}
              </li>
            ))}
          </ul>
        </Banner>
      )}
      {failed.length === 0 && total > 0 && (
        <Banner tone="ok" title="No problems found">
          Every check passed.
        </Banner>
      )}
    </div>
  );
}

export function AuthTestsPanel() {
  const [base, setBase] = useState("");
  const [limit, setLimit] = useState("40");
  const r = useResult<unknown>();
  const l = whole(limit);
  return (
    <div className="space-y-4">
      <Report
        title="Sign-in rules audit"
        note="Reads the code to check that every protected route asks for a signed-in user, and that tokens are handled safely."
        path={`${B}/api-tests/auth`}
      />
      <FormCard
        title="Try the sign-in rules against a running server"
        note="Sends real requests without a token to a test server and checks each is refused. Use a test server, never the live one."
        submit="Run the probe"
        busy={r.busy}
        err={r.err}
        disabled={!urlOk(base) || l === null || l < 1 || l > 500}
        onSubmit={() =>
          void r.run(`${B}/api-tests/auth/probe`, "POST", { baseUrl: base.trim(), limit: l })
        }
      >
        <Field
          label="Server address"
          value={base}
          onChange={setBase}
          max={200}
          hint="For example http://localhost:4000"
        />
        <NumBox label="Most routes to try" value={limit} onChange={setLimit} min={1} max={500} />
        {base && !urlOk(base) && (
          <p className="text-xs text-red-700">The address should start with http:// or https://.</p>
        )}
        {r.data !== null && <Verdict d={rec(r.data)} />}
      </FormCard>
    </div>
  );
}

export function PermissionTestsPanel() {
  const [base, setBase] = useState("");
  const [limit, setLimit] = useState("60");
  const [rows, setRows] = useState<Record<string, string>[]>([
    { role: "STUDENT", token: "" },
    { role: "TRAINER", token: "" },
  ]);
  const r = useResult<unknown>();
  const l = whole(limit);
  const tokens = Object.fromEntries(
    rows.filter((x) => x.role.trim() && x.token.trim()).map((x) => [x.role.trim(), x.token.trim()]),
  );
  return (
    <div className="space-y-4">
      <Report
        title="Permission rules audit"
        note="Reads the code and lists routes whose role guard looks missing or too wide."
        path={`${B}/api-tests/authorization`}
      />
      <FormCard
        title="Try each role against a running server"
        note="Paste a sign-in token for each role. Every route is tried as each role and the result is compared with what the route allows. Tokens are used for this one request and not kept."
        submit="Run the role check"
        busy={r.busy}
        err={r.err}
        disabled={!urlOk(base) || Object.keys(tokens).length < 2 || l === null || l < 1 || l > 500}
        onSubmit={() =>
          void r.run(`${B}/api-tests/authorization/role-matrix`, "POST", {
            baseUrl: base.trim(),
            tokens,
            limit: l,
          })
        }
      >
        <Field label="Server address" value={base} onChange={setBase} max={200} />
        <RowGrid
          label="Tokens"
          columns={[
            { key: "role", head: "Role" },
            { key: "token", head: "Sign-in token", placeholder: "Paste a token" },
          ]}
          rows={rows}
          onChange={setRows}
          blank={{ role: "", token: "" }}
          max={20}
          addLabel="Add a role"
        />
        <NumBox label="Most routes to try" value={limit} onChange={setLimit} min={1} max={500} />
        <p className="text-xs text-ink/60">
          {Object.keys(tokens).length < 2
            ? "Give at least two roles a token."
            : `${Object.keys(tokens).length} roles ready.`}
        </p>
        {r.data !== null && <Verdict d={rec(r.data)} />}
        {r.data !== null && (
          <ResultView
            data={r.data}
            skip={["failures", "problems", "failed", "total", "passed", "checked"]}
          />
        )}
      </FormCard>
    </div>
  );
}

export function ContractPanel() {
  const schemas = useGet<unknown>(`${B}/api-tests/contract/schemas`);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const act = useAction();
  const r = useResult<unknown>();
  let parsed: unknown = undefined;
  let parseErr = "";
  if (text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      parseErr = (e as Error).message;
    }
  }
  const list = asArr<unknown>(rec(schemas.data).schemas ?? schemas.data).map((s) =>
    typeof s === "string" ? s : str(rec(s).name ?? rec(s).id),
  );
  void act;
  const d = rec(r.data);
  return (
    <div className="space-y-4">
      <Report
        title="Contract check"
        note="Compares the routes in the code with the published API contract and lists differences."
        path={`${B}/api-tests/contract`}
      />
      <FormCard
        title="Does this body match a schema?"
        note="Choose a schema and paste an example request body. You are told which fields are wrong."
        submit="Validate"
        busy={r.busy}
        err={r.err}
        disabled={!name || !text.trim() || !!parseErr}
        onSubmit={() =>
          void r.run(`${B}/api-tests/contract/validate`, "POST", { schema: name, body: parsed })
        }
      >
        <Loaded q={schemas}>
          {() => (
            <Select
              label="Schema"
              value={name}
              onChange={setName}
              options={list.filter(Boolean).map((s) => ({ id: s, label: words(s) }))}
              none="Choose a schema"
            />
          )}
        </Loaded>
        <TextFile label="Load a body from a file" accept=".json" onText={(t) => setText(t)} />
        <Field label="Body" area rows={8} value={text} onChange={setText} max={20000} />
        {parseErr && <p className="text-xs text-red-700">That is not valid JSON: {parseErr}</p>}
        {r.data !== null &&
          (d.valid === true || d.ok === true ? (
            <Banner tone="ok" title="The body matches">
              Every field is as the schema expects.
            </Banner>
          ) : (
            <Banner tone="danger" title="The body does not match">
              <ul className="list-disc pl-5">
                {asArr<unknown>(d.errors ?? d.problems ?? d.issues).map((x, i) => (
                  <li key={i}>
                    {typeof x === "string" ? x : `${str(rec(x).path)} — ${str(rec(x).message)}`}
                  </li>
                ))}
              </ul>
            </Banner>
          ))}
      </FormCard>
      <Go quiet onClick={schemas.reload}>
        Reload the schema list
      </Go>
      <Section title="What the schemas look like">
        <ResultView data={schemas.data} caption="Schemas" />
      </Section>
    </div>
  );
}
