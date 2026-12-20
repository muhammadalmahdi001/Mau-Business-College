import { ReactNode, useState } from "react";
import { fmtNum, titleCase } from "../lib/format";
import { Badge, Button, Details } from "./kit";

const LEAD_KEYS = [
  "headline",
  "summary",
  "answer",
  "interpretation",
  "plain_language",
  "plain",
  "conclusion",
  "verdict",
  "recommendation",
  "explanation",
  "narrative",
];
const WARN_KEYS = ["caveats", "warnings", "limitations", "notes", "issues", "assumptions_to_check", "concerns"];
const HIDE_KEYS = new Set(["_id", "tenant_id"]);
const MONO_KEYS = /hash|fingerprint|sha256|^id$|_id$|run_id|digest/i;

function isPrim(v: any) {
  return v === null || ["string", "number", "boolean"].includes(typeof v);
}

function Prim({ k, v }: { k?: string; v: any }): JSX.Element {
  if (v === null || v === undefined) return <span className="muted">—</span>;
  if (typeof v === "boolean") return <Badge kind={v ? "ok" : "mute"}>{v ? "Yes" : "No"}</Badge>;
  if (typeof v === "number") {
    if (k && /(^|_)(pct|percent|rate|share)$/.test(k)) return <>{fmtNum(v, 1)}%</>;
    if (k && /(^|_)(p|p_value|pvalue)$/.test(k) && v < 0.001) return <>&lt; 0.001</>;
    if (k && /ts|_at$|^created|^updated/.test(k) && v > 1e9 && v < 4e9)
      return <>{new Date(v * 1000).toLocaleString("en-KE")}</>;
    return <>{fmtNum(v, 3)}</>;
  }
  const s = String(v);
  if (k && MONO_KEYS.test(k)) return <span className="hash">{s}</span>;
  if (s.startsWith("<svg")) return <div className="svgbox" dangerouslySetInnerHTML={{ __html: s }} />;
  return <>{s}</>;
}

function ObjTable({ rows, limit }: { rows: Record<string, any>[]; limit: number }) {
  const [all, setAll] = useState(false);
  const keySet = new Set<string>();
  rows.slice(0, 50).forEach((r) =>
    Object.keys(r).forEach((k) => {
      if (!HIDE_KEYS.has(k) && isPrim(r[k])) keySet.add(k);
    }),
  );
  const keys = Array.from(keySet).slice(0, 10);
  const shown = all ? rows : rows.slice(0, limit);
  return (
    <div>
      <div className="table-wrap">
        <table className="table compact">
          <thead>
            <tr>
              {keys.map((k) => (
                <th key={k}>{titleCase(k)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i}>
                {keys.map((k) => (
                  <td key={k} className={typeof r[k] === "number" ? "num" : ""}>
                    <Prim k={k} v={r[k]} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <Button size="xs" variant="ghost" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </Button>
      )}
    </div>
  );
}

export function Value({
  k,
  v,
  depth = 0,
  limit = 12,
}: {
  k?: string;
  v: any;
  depth?: number;
  limit?: number;
}): JSX.Element {
  if (isPrim(v) || v === undefined) return <Prim k={k} v={v} />;
  if (Array.isArray(v)) {
    if (!v.length) return <span className="muted">none</span>;
    if (v.every(isPrim)) {
      if (v.length > 30)
        return (
          <div className="small soft">
            {v.slice(0, 30).map(String).join(", ")} … (+{v.length - 30})
          </div>
        );
      return (
        <div className="chips">
          {v.map((x, i) => (
            <span key={i} className="tag">
              {x === null ? "—" : String(x)}
            </span>
          ))}
        </div>
      );
    }
    if (v.every((x) => x && typeof x === "object" && !Array.isArray(x))) {
      const flat = v.some((x) => Object.values(x).some(isPrim));
      if (flat) return <ObjTable rows={v} limit={limit} />;
    }
    return (
      <div className="col">
        {v.slice(0, limit).map((x, i) => (
          <div key={i} className="card flat tight">
            <Value v={x} depth={depth + 1} />
          </div>
        ))}
      </div>
    );
  }
  return <ObjectView data={v} depth={depth + 1} />;
}

export function ObjectView({ data, depth = 0 }: { data: Record<string, any>; depth?: number }): JSX.Element {
  const entries = Object.entries(data).filter(([k, v]) => !HIDE_KEYS.has(k) && v !== undefined);
  const lead = entries.filter(([k, v]) => LEAD_KEYS.includes(k) && typeof v === "string" && v);
  const warn = entries.filter(([k, v]) => WARN_KEYS.includes(k) && Array.isArray(v) && v.length && v.every(isPrim));
  const rest = entries.filter(([k]) => !lead.some(([l]) => l === k) && !warn.some(([w]) => w === k));
  const simple = rest.filter(([, v]) => isPrim(v) || (Array.isArray(v) && v.every(isPrim) && v.length <= 12));
  const complex = rest.filter(([k]) => !simple.some(([s]) => s === k));
  return (
    <div className="col" style={{ gap: 12 }}>
      {lead.map(([k, v]) => (
        <div key={k} className="prose" style={{ fontSize: depth === 0 ? 15.5 : 14 }}>
          <p>{String(v)}</p>
        </div>
      ))}
      {warn.map(([k, v]) => (
        <div key={k} className="alert warn">
          <div>
            <b>{titleCase(k)}</b>
            <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
              {(v as any[]).map((x, i) => (
                <li key={i}>{String(x)}</li>
              ))}
            </ul>
          </div>
        </div>
      ))}
      {simple.length > 0 && (
        <dl className="kv">
          {simple.map(([k, v]) => (
            <div key={k} style={{ display: "contents" }}>
              <dt>{titleCase(k)}</dt>
              <dd>
                <Value k={k} v={v} depth={depth} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {complex.map(([k, v]) =>
        depth >= 2 ? (
          <div key={k}>
            <div className="label mb">{titleCase(k)}</div>
            <Value k={k} v={v} depth={depth} />
          </div>
        ) : (
          <Details
            key={k}
            summary={
              <>
                {titleCase(k)}
                {Array.isArray(v) && <Badge>{v.length}</Badge>}
              </>
            }
            open={depth === 0 && complex.length <= 3}
          >
            <Value k={k} v={v} depth={depth} />
          </Details>
        ),
      )}
    </div>
  );
}

/** Renders any structured analysis output: lead text first, caveats called out, the rest as tables and key/value lists. */
export function ResultView({ data, title }: { data: any; title?: ReactNode }) {
  if (data === undefined || data === null) return null;
  return (
    <div>
      {title && <h4 className="mb">{title}</h4>}
      {isPrim(data) ? <Prim v={data} /> : Array.isArray(data) ? <Value v={data} /> : <ObjectView data={data} />}
    </div>
  );
}
