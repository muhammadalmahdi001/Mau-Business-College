// A62 DEV — what the system is built from: dependencies, the software bill of materials, licences, secrets in code, code quality and static security.
// Real routes (under /registry-dev44): GET /dependencies, GET /dependencies/list, GET /dependencies/table, GET /sbom, POST /sbom/verify, GET /licences, GET /licences/table,
// GET /secret-scan, GET /secret-scan/table, GET /code-quality, GET /code-quality/table, GET /static-security, GET /static-security/table.
import { useState } from "react";
import { apiFetchBlob } from "../../../lib/api";
import { Loaded, useGet } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard } from "../ui60";
import { AutoTable, TextFile } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { FormatPick, useDownload, type Fmt } from "./parts";

const B = "/registry-dev44";

function NotDeployed({ d }: { d: Rec }) {
  return d.available === false ? (
    <Banner tone="warn" title="Not available in this deployment">
      {str(d.note, "The source files this check reads are not shipped with the server.")}
    </Banner>
  ) : null;
}

export function DependenciesPanel() {
  const [q, setQ] = useState("");
  const [scope, setScope] = useState("direct");
  const [go, setGo] = useState({ q: "", scope: "direct" });
  const sum = useGet<unknown>(`${B}/dependencies`);
  const list = useGet<unknown>(
    `${B}/dependencies/list?q=${encodeURIComponent(go.q)}&scope=${go.scope}&limit=100`,
    [go.q, go.scope],
  );
  const [fmt, setFmt] = useState<Fmt>("csv");
  const dl = useDownload();
  const rows = asArr<Rec>(rec(list.data).rows ?? rec(list.data).dependencies);
  return (
    <div className="space-y-4">
      <Section title="Summary">
        <Loaded q={sum}>
          {(d) => (
            <>
              <NotDeployed d={rec(d)} />
              <ResultView data={d} />
            </>
          )}
        </Loaded>
      </Section>
      <Section title="Find a dependency">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Name contains" value={q} onChange={setQ} max={60} />
          <Segmented
            name="Which"
            value={scope}
            onChange={setScope}
            options={[
              { id: "direct", label: "Ones we chose" },
              { id: "prod", label: "Used when running" },
              { id: "dev", label: "Used for building" },
            ]}
          />
          <Go onClick={() => setGo({ q: q.trim(), scope })}>Search</Go>
        </div>
        <Loaded q={list}>
          {() =>
            rows.length ? (
              <AutoTable
                caption="Dependencies"
                rows={rows}
                only={["name", "version", "license", "scope"]}
                max={5}
              />
            ) : (
              <p className="text-sm text-ink/60">Nothing matched.</p>
            )
          }
        </Loaded>
      </Section>
      <Section title="Download the full list">
        <FormatPick value={fmt} onChange={setFmt} />
        <Go
          busy={dl.busy}
          onClick={() =>
            void dl.run(
              () => apiFetchBlob(`${B}/dependencies/table?format=${fmt}`),
              `dependencies.${fmt}`,
            )
          }
        >
          Download
        </Go>
        {dl.note}
      </Section>
    </div>
  );
}

export function SbomPanel() {
  const [dev, setDev] = useState(false);
  const [go, setGo] = useState(false);
  const q = useGet<unknown>(go ? `${B}/sbom?dev=${dev ? 1 : 0}` : null, [go, dev]);
  const dl = useDownload();
  const [text, setText] = useState("");
  const ver = useResult<unknown>();
  let bom: unknown;
  let bad = "";
  if (text.trim()) {
    try {
      bom = JSON.parse(text);
    } catch (e) {
      bad = (e as Error).message;
    }
  }
  const v = rec(ver.data);
  return (
    <div className="space-y-4">
      <Section
        title="Software bill of materials"
        note="A standard list (CycloneDX) of every component in the build, to give to auditors or customers."
      >
        <Check
          label="Include build-time tools"
          checked={dev}
          onChange={(x) => {
            setDev(x);
            setGo(false);
          }}
        />
        <div className="flex flex-wrap gap-3">
          <Go onClick={() => setGo(true)}>Preview it</Go>
          <Go
            quiet
            busy={dl.busy}
            onClick={() =>
              void dl.run(
                () => apiFetchBlob(`${B}/sbom?dev=${dev ? 1 : 0}&download=1`),
                "sbom.cdx.json",
              )
            }
          >
            Download the file
          </Go>
        </div>
        {dl.note}
        {go && (
          <Loaded q={q}>
            {(d) => <ResultView data={d} caption="Components" max={6} skip={["bom"]} />}
          </Loaded>
        )}
      </Section>
      <FormCard
        title="Check a bill of materials someone sent you"
        note="Confirms it is a well-formed CycloneDX file and that every component has a name, version and identifier."
        submit="Check it"
        busy={ver.busy}
        err={ver.err}
        disabled={!text.trim() || !!bad}
        onSubmit={() => void ver.run(`${B}/sbom/verify`, "POST", { bom })}
      >
        <TextFile label="Choose the file" accept=".json" onText={(t) => setText(t)} />
        {bad && <p className="text-xs text-red-700">That is not valid JSON: {bad}</p>}
        {ver.data !== null &&
          (v.valid === true || v.ok === true ? (
            <Banner tone="ok" title="This bill of materials is well formed">
              Every component is complete.
            </Banner>
          ) : (
            <Banner tone="danger" title="This bill of materials has problems">
              <ul className="list-disc pl-5">
                {asArr<unknown>(v.problems ?? v.errors).map((p, i) => (
                  <li key={i}>{typeof p === "string" ? p : str(rec(p).message)}</li>
                ))}
              </ul>
            </Banner>
          ))}
      </FormCard>
    </div>
  );
}

function Scan({
  title,
  note,
  path,
  tablePath,
  fallback,
  children,
}: {
  title: string;
  note: string;
  path: string;
  tablePath: (f: Fmt) => string;
  fallback: string;
  children?: React.ReactNode;
}) {
  const q = useGet<unknown>(path, [path]);
  const [fmt, setFmt] = useState<Fmt>("csv");
  const dl = useDownload();
  const d = rec(q.data);
  const found = asArr<Rec>(d.findings ?? d.rows ?? d.files ?? d.packages);
  return (
    <Section
      title={title}
      note={note}
      action={
        <Go quiet onClick={q.reload}>
          Run again
        </Go>
      }
    >
      {children}
      <Loaded q={q}>
        {() => (
          <>
            <NotDeployed d={d} />
            <Stats>
              <Stat
                label="Found"
                value={found.length || num(d.total ?? d.count)}
                tone={found.length ? "warn" : "ok"}
              />
            </Stats>
            {found.length ? (
              <AutoTable caption={title} rows={found} max={6} />
            ) : (
              <ResultView data={q.data} max={6} />
            )}
          </>
        )}
      </Loaded>
      <div className="space-y-2 border-t border-line pt-2">
        <FormatPick value={fmt} onChange={setFmt} />
        <Go
          quiet
          busy={dl.busy}
          onClick={() => void dl.run(() => apiFetchBlob(tablePath(fmt)), `${fallback}.${fmt}`)}
        >
          Download as a table
        </Go>
        {dl.note}
      </div>
    </Section>
  );
}

export function LicencesPanel() {
  return (
    <Scan
      title="Licences of what we use"
      note="Flags any component whose licence might not allow how the college uses it."
      path={`${B}/licences`}
      tablePath={(f) => `${B}/licences/table?format=${f}`}
      fallback="licences"
    />
  );
}

export function SecretsPanel() {
  const [path, setPath] = useState("");
  const [go, setGo] = useState("");
  return (
    <div className="space-y-3">
      <Banner tone="neutral" title="Passwords and keys in code">
        This looks for text that resembles a password, key or token written into files. Found values
        are never shown in full.
      </Banner>
      <Section title="Narrow the search (optional)">
        <div className="flex flex-wrap items-end gap-3">
          <Field
            label="Only look in this folder"
            value={path}
            onChange={setPath}
            max={200}
            hint="For example src/lib. Leave empty to look everywhere."
          />
          <Go onClick={() => setGo(path.trim())}>Look here</Go>
        </div>
      </Section>
      <Scan
        key={go}
        title="Possible secrets"
        note="Each finding names a file and line, not the secret itself."
        path={`${B}/secret-scan?path=${encodeURIComponent(go)}`}
        tablePath={(f) => `${B}/secret-scan/table?format=${f}`}
        fallback="secret-scan"
      />
    </div>
  );
}

export function QualityPanel() {
  const [path, setPath] = useState("");
  const [top, setTop] = useState("20");
  const [go, setGo] = useState({ path: "", top: 20 });
  const t = whole(top);
  return (
    <div className="space-y-3">
      <Section title="Where to look">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Folder (optional)" value={path} onChange={setPath} max={200} />
          <NumBox
            label="Show the worst"
            value={top}
            onChange={setTop}
            min={1}
            max={200}
            suffix="files"
          />
          <Go
            disabled={t === null || t < 1 || t > 200}
            onClick={() => setGo({ path: path.trim(), top: t ?? 20 })}
          >
            Measure
          </Go>
        </div>
      </Section>
      <Scan
        key={`${go.path}-${go.top}`}
        title="Code quality"
        note="The longest and most tangled files: the best places to start tidying."
        path={`${B}/code-quality?path=${encodeURIComponent(go.path)}&top=${go.top}`}
        tablePath={(f) => `${B}/code-quality/table?format=${f}`}
        fallback="code-quality"
      />
    </div>
  );
}

export function StaticSecurityPanel() {
  const [min, setMin] = useState("low");
  return (
    <div className="space-y-3">
      <Section title="How serious">
        <Segmented
          name="Show from"
          value={min}
          onChange={setMin}
          options={[
            { id: "low", label: "Everything" },
            { id: "medium", label: "Medium and above" },
            { id: "high", label: "Only serious" },
          ]}
        />
      </Section>
      <Scan
        key={min}
        title="Static security review"
        note="Risky code patterns in the server source: built SQL, unchecked input, weak hashing."
        path={`${B}/static-security?min=${min}`}
        tablePath={(f) => `${B}/static-security/table?format=${f}`}
        fallback="static-security"
      />
    </div>
  );
}
