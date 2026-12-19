// A47 — shapes of the generated workspace catalogue (see scripts/gen-a47-workspace.py).
export type WField = {
  name: string;
  label: string;
  kind: "text" | "number" | "bool" | "json" | "area" | "datetime" | "enum";
  at: "path" | "query" | "body";
  req: boolean;
  options?: string[];
};
export type WOp = {
  m: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  p: string;
  l: string;
  f: WField[];
  r: string;
  pt: ("student" | "trainer" | "admin")[];
  bin?: 1;
};
export type WSection = { code: string; title: string; module: string; ops: WOp[] };
