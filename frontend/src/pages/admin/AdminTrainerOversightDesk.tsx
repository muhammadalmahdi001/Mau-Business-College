// A65 — Trainer oversight (admin).
import PortalShell from "../../components/portal/PortalShell";
import { TrainerOversightDesk } from "../../components/portal/trn65/TrnDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminTrainerOversightDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <TrainerOversightDesk />
    </PortalShell>
  );
}
