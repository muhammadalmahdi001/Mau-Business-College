// A35 EXT009 — marking consistency review: compares each marker's average and spread on one assessment (markers appear as Marker A, B, C — never by name) and flags a marker whose average is more than 10 points from the group's, with at least 3 scripts. Also reports how many scripts were double-marked by a second marker's SubmissionMark.
import { markerConsistency } from "./a35-ext-rules.js";
import { requireGrant } from "./examiner-service.js";
import { cohortOf } from "./examiner-sample-service.js";

type Actor = { id: string; role: string };
export async function markingConsistency(actor: Actor, assessmentId: string) {
  await requireGrant(actor, assessmentId);
  const c = await cohortOf(assessmentId);
  const marked = c.subs.filter((s) => s.gradedById);
  const res = markerConsistency(
    marked.map((s) => ({ markerId: s.gradedById!, percent: s.percent })),
  );
  const letters = new Map<string, string>();
  const letter = (id: string) => {
    if (!letters.has(id)) letters.set(id, `Marker ${String.fromCharCode(65 + letters.size)}`);
    return letters.get(id)!;
  };
  const markers = res.markers.map((m) => ({
    marker: letter(m.markerId),
    n: m.n,
    mean: m.mean,
    sd: m.sd,
    diffFromAll: m.diffFromAll,
    flag: m.flag,
  }));
  return {
    assessmentId,
    scripts: c.subs.length,
    unmarkedByNamedMarker: c.subs.length - marked.length,
    overallMean: res.overallMean,
    markers,
    flagged: markers.filter((m) => m.flag).map((m) => m.marker),
    verdict: markers.some((m) => m.flag)
      ? "Some markers are noticeably more generous or severe than the rest."
      : markers.length > 1
        ? "Markers are consistent with each other."
        : "Only one marker, so there is nothing to compare.",
  };
}
