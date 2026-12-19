// A65 — Books of account (admin).
import PortalShell from "../../components/portal/PortalShell";
import { BooksOfAccountDesk } from "../../components/portal/mfk65/MfkDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminBooksOfAccountDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <BooksOfAccountDesk />
    </PortalShell>
  );
}
