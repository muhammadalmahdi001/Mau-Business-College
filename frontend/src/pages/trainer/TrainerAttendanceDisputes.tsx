// A52 — a trainer reviews attendance disputes for the classes they teach.
import PortalShell from "../../components/portal/PortalShell";
import AttendanceDisputeDesk from "../../components/portal/AttendanceDisputeDesk";
import { Loaded, useGet } from "../../components/portal/ui51";
import RelatedTools from "../../components/portal/RelatedTools";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerAttendanceDisputes() {
  const userName = useCurrentUserName();
  const courses = useGet<{ id: string; title: string }[]>("/trainer-self/course-options");
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Attendance disputes</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Students can say a register entry is wrong. Read their reason and evidence, then uphold or
        dismiss. Upholding changes the register and is logged.
      </p>
      <Loaded q={courses}>
        {(cs) => <AttendanceDisputeDesk courses={cs.map((c) => ({ id: c.id, label: c.title }))} />}
      </Loaded>
      <RelatedTools area="trainerAttendance" />
    </PortalShell>
  );
}
