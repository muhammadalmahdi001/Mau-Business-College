import { PageBanner } from "../components/Photo";

const rows = [
  { req: "TVETA institutional registration", status: "Pending" },
  { req: "TVETA ODeL delivery approval", status: "Pending" },
  { req: "Programme accreditation (each programme)", status: "Pending" },
  { req: "KUCCPS listing", status: "Pending" },
  { req: "KUCCPS placement eligibility", status: "Not applicable yet" },
  { req: "Data Protection (ODPC) registration", status: "Pending" },
];

export default function Accreditation() {
  return (
    <>
      <PageBanner
        slot="about"
        kicker="Accreditation"
        title="Where we are with accreditation"
        intro="We have not yet received our regulator approvals, and we won't say we have. Here is each one and where it stands."
      />
      <div className="container-page py-16">
        <div className="overflow-hidden rounded-sm border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-navy text-white">
              <tr>
                <th className="px-5 py-3 font-medium">Approval</th>
                <th className="px-5 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.req}>
                  <td className="px-5 py-4">{r.req}</td>
                  <td className="px-5 py-4">
                    <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-gold-dark">
                      <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="mt-8 max-w-prose text-sm leading-relaxed text-ink/70">
          When a document is issued we'll link to it from this table. We will not call a programme
          accredited until TVETA has confirmed it in writing. If you have a question about our
          status, write to compliance@mau.ac.ke.
        </p>
      </div>
    </>
  );
}
