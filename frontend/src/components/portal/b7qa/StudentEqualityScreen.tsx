// Routes called: GET /registry-b7-qa/equality/mine; POST /equality/declare, /equality/withdraw
import { useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Card, Check } from "../ui56";
import { Banner, PageHeader } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";
import { useDo } from "../b6shared/b6kit";
import { TwoStep } from "../ui56";

const BASE = "/registry-b7-qa";
type Mine = {
  genders: { id: string; label: string }[];
  disability: { id: string; label: string }[];
  declaration: { gender: string; disability: string; declaredAt?: string } | null;
  withdrawn: boolean;
};

export default function StudentEqualityScreen() {
  const q = useGet<Mine>(`${BASE}/equality/mine`);
  const act = useDo(q.reload);
  const [gender, setGender] = useState("");
  const [dis, setDis] = useState("");
  const [ok, setOk] = useState(false);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Equality information"
        intro="Optional. The college uses these answers to check that every group of learners is treated fairly."
      />
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-4">
            {act.view}
            <Banner tone="neutral" title="How your answers are used">
              Staff only ever see totals for groups of 10 or more people. No one sees your own
              answers, and they have no effect on your marks, fees or place. You can remove them at
              any time.
            </Banner>
            {d.declaration ? (
              <Card title="Your answers are on record">
                <p className="text-sm">
                  Gender: {d.genders.find((g) => g.id === d.declaration!.gender)?.label ?? "—"}
                </p>
                <p className="text-sm">
                  Disability:{" "}
                  {d.disability.find((g) => g.id === d.declaration!.disability)?.label ?? "—"}
                </p>
                {d.declaration.declaredAt && (
                  <p className="text-xs text-ink/60">Given {when(d.declaration.declaredAt)}</p>
                )}
                <div className="mt-3">
                  <TwoStep
                    label="Remove my answers"
                    sure="Yes, remove them"
                    danger
                    onYes={() =>
                      void act.run(
                        `${BASE}/equality/withdraw`,
                        "POST",
                        {},
                        "Your answers were removed.",
                      )
                    }
                  />
                </div>
              </Card>
            ) : (
              <Card
                title={d.withdrawn ? "You removed your answers" : "Share your answers (optional)"}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <SelectField
                    label="Gender"
                    blank="Choose"
                    value={gender}
                    options={d.genders}
                    onChange={setGender}
                  />
                  <SelectField
                    label="Do you have a disability?"
                    blank="Choose"
                    value={dis}
                    options={d.disability}
                    onChange={setDis}
                  />
                </div>
                <div className="mt-3">
                  <Check
                    label="I agree that the college may use my answers in anonymous totals."
                    checked={ok}
                    onChange={setOk}
                  />
                </div>
                <div className="mt-3">
                  <ActionButton
                    busy={act.busy}
                    disabled={!gender || !dis || !ok}
                    why={
                      !gender || !dis
                        ? "Choose an answer for both questions. “I would rather not say” is fine."
                        : "Tick the box to agree."
                    }
                    onClick={() =>
                      void act.run(
                        `${BASE}/equality/declare`,
                        "POST",
                        { gender, disability: dis, consent: true },
                        "Thank you. Your answers were saved.",
                      )
                    }
                  >
                    Save my answers
                  </ActionButton>
                </div>
              </Card>
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}
