// B2 applicant journey (staff) — find an applicant by reference, name or e-mail. Shared by the admissions desks.
// Routes called: GET /registry-b2-applicant/staff/search
import { useState } from "react";
import { Loaded, useGet } from "../ui51";
import { SearchBox } from "../ui56";
import { Empty, Hint, ToneBadge, useDebounced } from "../ui57";
import { STATUS_WORDS, statusTone, type Applicant } from "./applicantShared";

const BASE = "/registry-b2-applicant";

export default function ApplicantFinder({
  picked,
  onPick,
}: {
  picked: string;
  onPick: (a: Applicant) => void;
}) {
  const [text, setText] = useState("");
  const typed = useDebounced(text, 350);
  const q = useGet<Applicant[]>(
    typed.trim().length >= 2 ? `${BASE}/staff/search?q=${encodeURIComponent(typed.trim())}` : null,
    [typed],
  );
  return (
    <div className="space-y-2">
      <SearchBox label="Find an applicant" value={text} onChange={setText} />
      {typed.trim().length < 2 ? (
        <Hint>Type at least two letters of a name, e-mail or reference number.</Hint>
      ) : (
        <Loaded q={q} empty={<Empty>No applicant matches.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>No applicant matches.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      aria-pressed={picked === a.id}
                      onClick={() => onPick(a)}
                      className={`min-h-[44px] w-full border p-3 text-left text-sm ${picked === a.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                    >
                      <span className="block font-medium">{a.fullName}</span>
                      <span className="block text-xs text-ink/65">
                        {a.refNumber} · {a.programme}
                      </span>
                      <ToneBadge
                        text={STATUS_WORDS[a.status] ?? a.status}
                        tone={statusTone(a.status)}
                      />
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
    </div>
  );
}
