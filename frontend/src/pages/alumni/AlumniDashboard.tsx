import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { useCurrentUserName } from "../../lib/api";

const links = [
  { to: "/alumni/dashboard", label: "Dashboard" },
  { to: "/alumni/network", label: "Alumni Network" },
  { to: "/alumni/opportunities", label: "Opportunities" },
];

// A26: this page used to show another person's name, programme and a graduation date (demo text) to every alumnus, plus a button that did nothing.
export default function AlumniDashboard() {
  const userName = useCurrentUserName();
  return (
    <PortalShell role="Alumni portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Welcome back{userName ? `, ${userName}` : ""}</h1>
      <p className="mt-1 text-sm text-ink/60">
        The alumni network and opportunities are available from the menu.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <PortalSection title="Your credentials">
          <p className="text-sm text-ink/70">
            Your certificate and transcript are issued by the registry. Ask the registry for a copy,
            or give an employer your certificate code to check it on the public verification page.
          </p>
        </PortalSection>

        <PortalSection title="Stay involved">
          <ul className="space-y-3 text-sm text-ink/70">
            <li>Mentor a current student in your field.</li>
            <li>Share a job or internship opening with the college.</li>
            <li>Update your employment status for our tracer study.</li>
          </ul>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
