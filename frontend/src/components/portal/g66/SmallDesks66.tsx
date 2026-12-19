// A66 — Placement matches and sign out. Real routes called here:
//   GET  /employers/postings                    open internship postings
//   GET  /employers/postings/:postingId/matches students whose competencies fit a posting (rule-based overlap, not AI)
//   POST /auth/logout                           end this session on the server
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Meter, TwoStep } from "../ui56";
import { Banner, PageHeader, num, str, type Rec } from "../ui57";
import { Go, ItemList, Panel } from "../ui59";
import { Select } from "../ui60";
import { Strip, nameFrom, rowsFrom } from "./kit66";
import { endSession } from "../../../lib/api";

const EMP = "/employers";
const AUTH = "/auth";

const rec0 = (d: unknown): Rec =>
  d && typeof d === "object" && !Array.isArray(d) ? (d as Rec) : {};

export function PlacementMatchesDesk66() {
  const postings = useGet<unknown>(`${EMP}/postings`);
  const [pick, setPick] = useState("");
  const q = useGet<unknown>(pick ? `${EMP}/postings/${pick}/matches` : null);
  const rows = useMemo(() => rowsFrom(postings.data, "postings", "items"), [postings.data]);
  const posting = rows.find((r) => str(r.id) === pick);
  const skills = Array.isArray(posting?.skillsRequired)
    ? (posting!.skillsRequired as unknown[]).map(String)
    : [];
  return (
    <div className="space-y-4">
      <PageHeader
        title="Placement matches"
        intro="See which students already show the skills an internship asks for."
      />
      <Loaded q={postings}>
        {() => (
          <Select
            label="Posting"
            value={pick}
            onChange={setPick}
            none="Choose a posting…"
            options={rows.map((r) => ({
              id: str(r.id),
              label: `${nameFrom(r, "title") || "Posting"}${nameFrom(rec0(r.employer), "name", "companyName") ? ` · ${nameFrom(rec0(r.employer), "name", "companyName")}` : ""}`,
            }))}
          />
        )}
      </Loaded>
      {pick && skills.length > 0 && (
        <p className="text-sm text-ink/70">Skills asked for: {skills.join(", ")}.</p>
      )}
      {pick && (
        <Loaded q={q}>
          {(d) => {
            const r = rec0(d);
            const list = rowsFrom(r.matches ?? d, "matches", "items");
            return (
              <Panel
                title="Students who fit"
                note="Based on the competencies each student has shown, not on a guess."
              >
                {str(r.message) && <Banner tone="neutral">{str(r.message)}</Banner>}
                <Strip
                  items={[
                    { k: "Matches", v: list.length },
                    {
                      k: "Full fit",
                      v: list.filter((m) => num(m.matchPercent) === 100).length,
                      tone: "ok",
                    },
                  ]}
                />
                <ItemList
                  rows={list}
                  empty="No student shows any of these skills yet."
                  title={(m) => nameFrom(m, "fullName") || "Student"}
                  meta={(m) => [
                    { k: "Number", v: nameFrom(m, "studentNumber") },
                    {
                      k: "Skills matched",
                      v: Array.isArray(m.matchedSkills)
                        ? (m.matchedSkills as unknown[]).map(String).join(", ")
                        : "",
                    },
                  ]}
                  body={(m) => (
                    <Meter
                      label={`${num(m.matchPercent)}% match`}
                      value={num(m.matchPercent)}
                      max={100}
                    />
                  )}
                />
              </Panel>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}

export function SignOutDesk66() {
  const act = useAction();
  const [done, setDone] = useState(false);
  const out = async () => {
    await act.run(`${AUTH}/logout`, "POST", undefined, "Signed out.");
    setDone(true);
    endSession("signed-out");
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title="Sign out"
        intro="End this session on the server as well as on this device. Do this on a shared computer."
      />
      <Panel title="This device">
        <p className="text-sm">You will need your password again to come back.</p>
        <TwoStep
          label="Sign out of this device"
          sure="Yes, sign me out"
          onYes={() => void out()}
          disabled={act.busy || done}
        />
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
        <Go quiet onClick={() => endSession("signed-out")}>
          Sign out here only
        </Go>
      </Panel>
    </div>
  );
}
