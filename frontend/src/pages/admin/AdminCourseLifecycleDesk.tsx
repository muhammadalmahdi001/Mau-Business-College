// A65 — Course lifecycle (admin).
import PortalShell from "../../components/portal/PortalShell";
import { CourseLifecycleDesk } from "../../components/portal/clc65/ClcDesks";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

export default function AdminCourseLifecycleDesk() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <CourseLifecycleDesk />
    </PortalShell>
  );
}
