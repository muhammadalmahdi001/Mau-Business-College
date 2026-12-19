// A64 — Skills Practice (trainer).
import PortalShell from "../../components/portal/PortalShell";
import { SkillsTrainerDesk } from "../../components/portal/skl64/SklDesks";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

export default function TrainerSkillsPractice() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Trainer" links={links} userName={userName}>
      <SkillsTrainerDesk />
    </PortalShell>
  );
}
