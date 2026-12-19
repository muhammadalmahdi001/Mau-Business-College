// B10 — the data subject opens a released data-request response with the code the college gave them. Routes: GET /registry-b10-dpr/mine, POST /registry-b10-dpr/mine/:id/open
import { useState } from "react";
import { Loaded, Notice, day, useGet, words } from "../ui51";
import { apiFetch } from "../../../lib/api";
import { Empty, PageHeader } from "../ui57";
import { Card } from "../ui56";
import { ActionButton } from "../b3shared";
import { TextBox } from "../b9/b9ui";

type Mine = {
  requestId: string;
  type: string;
  releasedAt: string;
  expires: string;
  opened: boolean;
  expired: boolean;
}[];
type Opened = {
  type: string;
  summary: string;
  refused: boolean;
  reason: string | null;
  explanation: string;
};

export default function MyDataResponsesScreen() {
  const q = useGet<Mine>("/registry-b10-dpr/mine");
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [out, setOut] = useState<Record<string, Opened>>({});
  const [err, setErr] = useState("");
  const open = async (id: string) => {
    setErr("");
    try {
      const r = (await apiFetch(`/registry-b10-dpr/mine/${id}/open`, {
        method: "POST",
        body: JSON.stringify({ code: codes[id] ?? "" }),
      })) as Opened;
      setOut((o) => ({ ...o, [id]: r }));
      q.reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title="My data request responses"
        intro="When the college has answered one of your data requests, enter the code it gave you to read the answer. You can open it once."
      />
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No responses are waiting for you.</Empty>
          ) : (
            <div className="space-y-3">
              {rows.map((r) => (
                <Card key={r.requestId} title={`${words(r.type)} request`}>
                  {out[r.requestId] ? (
                    <div className="space-y-1 text-sm">
                      <p className="font-medium">
                        {out[r.requestId].refused
                          ? `We could not do this: ${out[r.requestId].reason}`
                          : "Response"}
                      </p>
                      <p>{out[r.requestId].summary}</p>
                      {out[r.requestId].explanation && <p>{out[r.requestId].explanation}</p>}
                    </div>
                  ) : r.opened ? (
                    <p className="text-sm">You have already opened this response.</p>
                  ) : r.expired ? (
                    <p className="text-sm">
                      The code expired on {day(r.expires)}. Ask the college for a new one.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-sm">Code valid until {day(r.expires)}.</p>
                      <TextBox
                        label={`Code for your ${r.type} request`}
                        value={codes[r.requestId] ?? ""}
                        onChange={(v) => setCodes((c) => ({ ...c, [r.requestId]: v }))}
                      />
                      <ActionButton
                        onClick={() => void open(r.requestId)}
                        disabled={(codes[r.requestId] ?? "").trim().length < 6}
                        why="Enter your code."
                      >
                        Open response
                      </ActionButton>
                    </div>
                  )}
                </Card>
              ))}
              <Notice err={err} />
            </div>
          )
        }
      </Loaded>
    </div>
  );
}
