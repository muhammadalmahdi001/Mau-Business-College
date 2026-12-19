// A60 CMP031-CMP036 — competency moderation: a trainer proposes a level for a learner, a second person checks it and sets the final level with a note, a sample of past decisions is drawn for checking, and
// "my moderation" shows what has been proposed or decided by the signed-in staff member.
// Real routes (under /registry-cmp38): POST /moderation, GET /moderation/queue, GET /moderation/mine, POST /moderation/:id/decide, GET /competencies/:id/moderation-sample.
import { useState } from "react";
import { Loaded, Notice, useAction, useGet } from "./ui51";
import { Chip, Figure, FigureRow, useCall } from "./ui56";
import { Pick } from "./ui52";
import { Banner, Hint } from "./ui57";
import { PersonPicker, useDirectory } from "./ui58";
import { Go, ItemList, NoteBox, idOf, pick, stampOf } from "./ui59";
import { Aside, Block, FormCard, Select, listIn, plainFacts } from "./ui60";

const B = "/registry-cmp38";
const LEVELS = [
  { id: "developing", label: "Still developing" },
  { id: "competent", label: "Competent" },
  { id: "advanced", label: "Advanced" },
];
const levelWord = (l: string) =>
  LEVELS.find((x) => x.id === l)?.label ?? (l ? l.replace(/_/g, " ") : "—");

export default function ModerationPanels() {
  const dir = useDirectory();
  const comps = useGet<unknown>("/competency-map/competencies");
  const queue = useGet<unknown>(`${B}/moderation/queue`);
  const mine = useGet<unknown>(`${B}/moderation/mine`);
  const sample = useCall<unknown>();
  const act = useAction(() => {
    queue.reload();
    mine.reload();
  });
  const [view, setView] = useState<"queue" | "mine" | "propose" | "sample">("queue");
  const [student, setStudent] = useState("");
  const [comp, setComp] = useState("");
  const [level, setLevel] = useState("competent");
  const [open, setOpen] = useState("");
  const [final, setFinal] = useState<Record<string, string>>({});
  const compRows = listIn(comps.data);
  const compOpts = compRows.map((c) => ({ id: idOf(c), label: pick(c, "name", "title") }));
  const nameOf = (id: string) => compOpts.find((c) => c.id === id)?.label ?? "A competency";
  const personOf = (id: string) =>
    dir.people.find((p) => p.id === id)?.label.split(" · ")[0] ?? `Learner ${id.slice(0, 6)}`;
  const q = listIn(queue.data);
  const m = listIn(mine.data);
  const samples = listIn(sample.data);
  return (
    <div className="space-y-4">
      <Aside title="Why moderate?">
        A second pair of eyes checks that a level given to a learner is fair. The person who
        proposed a level cannot be the one who confirms it.
      </Aside>
      <FigureRow>
        <Figure label="Waiting for a check" value={q.length} tone={q.length ? "warn" : "ok"} />
        <Figure label="Proposed by me" value={m.length} />
      </FigureRow>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Moderation">
        <Chip on={view === "queue"} onClick={() => setView("queue")} count={q.length}>
          To check
        </Chip>
        <Chip on={view === "mine"} onClick={() => setView("mine")} count={m.length}>
          Mine
        </Chip>
        <Chip on={view === "propose"} onClick={() => setView("propose")}>
          Propose a level
        </Chip>
        <Chip on={view === "sample"} onClick={() => setView("sample")}>
          Draw a sample
        </Chip>
      </div>
      {view === "queue" && (
        <Loaded q={queue}>
          {() => (
            <ItemList
              rows={q}
              empty="Nothing is waiting for a check."
              title={(r) =>
                `${personOf(pick(r, "studentId"))} · ${nameOf(pick(r, "competencyId"))}`
              }
              status={(r) => pick(r, "status")}
              meta={(r) => [
                { k: "Proposed level", v: levelWord(pick(r, "proposedLevel")) },
                { k: "Proposed", v: stampOf(r.createdAt) },
              ]}
              body={(r) =>
                open === idOf(r) ? (
                  <div className="space-y-2">
                    <Select
                      label="Final level"
                      value={final[idOf(r)] ?? pick(r, "proposedLevel")}
                      onChange={(v) => setFinal({ ...final, [idOf(r)]: v })}
                      options={LEVELS}
                    />
                    <NoteBox
                      labelText="Your note"
                      submit="Confirm the level"
                      min={0}
                      busy={act.busy}
                      hint="If you change the level, say why."
                      onSubmit={async (note) => {
                        if (
                          await act.run(
                            `${B}/moderation/${encodeURIComponent(idOf(r))}/decide`,
                            "POST",
                            { finalLevel: final[idOf(r)] ?? pick(r, "proposedLevel"), note },
                            "Decision saved.",
                          )
                        )
                          setOpen("");
                      }}
                    />
                  </div>
                ) : null
              }
              actions={(r) => (
                <Go quiet onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}>
                  {open === idOf(r) ? "Close" : "Check"}
                </Go>
              )}
            />
          )}
        </Loaded>
      )}
      {view === "mine" && (
        <Loaded q={mine}>
          {() => (
            <ItemList
              rows={m}
              empty="You have not proposed a level."
              title={(r) =>
                `${personOf(pick(r, "studentId"))} · ${nameOf(pick(r, "competencyId"))}`
              }
              status={(r) => pick(r, "status")}
              meta={(r) => [
                { k: "You proposed", v: levelWord(pick(r, "proposedLevel")) },
                {
                  k: "Final",
                  v: pick(r, "finalLevel") ? levelWord(pick(r, "finalLevel")) : "Not decided",
                },
                { k: "Note", v: pick(r, "note") || "—" },
              ]}
            />
          )}
        </Loaded>
      )}
      {view === "propose" && (
        <FormCard
          title="Propose a level for moderation"
          submit="Send for checking"
          busy={act.busy}
          disabled={!student || !comp}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/moderation`,
                "POST",
                { studentId: student, competencyId: comp, proposedLevel: level },
                "Sent for checking.",
              )
            ) {
              setStudent("");
              setComp("");
            }
          }}
        >
          <PersonPicker
            labelText="Learner"
            value={student}
            onChange={setStudent}
            people={dir.people}
            ok={dir.ok}
            hint="Choose the learner's student record."
          />
          <Pick
            label="Competency"
            value={comp}
            onChange={setComp}
            options={compOpts}
            none="Choose…"
          />
          <Select label="Level you propose" value={level} onChange={setLevel} options={LEVELS} />
          <Hint>Someone else will confirm or change the level and add a note.</Hint>
        </FormCard>
      )}
      {view === "sample" && (
        <Block
          title="Sample of past decisions"
          hint="A random few decisions for one competency, to check that levels are given consistently."
        >
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[16rem] flex-1">
              <Pick
                label="Competency"
                value={comp}
                onChange={setComp}
                options={compOpts}
                none="Choose…"
              />
            </div>
            <Go
              disabled={!comp}
              busy={sample.busy}
              onClick={() =>
                sample.call(`${B}/competencies/${encodeURIComponent(comp)}/moderation-sample`)
              }
            >
              Draw a sample
            </Go>
          </div>
          {sample.err && <Banner tone="danger">{sample.err}</Banner>}
          {sample.data !== null && (
            <ItemList
              rows={samples}
              empty="There are no decisions to sample yet."
              title={(r) => personOf(pick(r, "studentId")) || "Decision"}
              meta={(r) =>
                plainFacts(r, ["id", "studentId", "competencyId"])
                  .slice(0, 4)
                  .map((f) => ({ k: f.k, v: f.v }))
              }
            />
          )}
        </Block>
      )}
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}
