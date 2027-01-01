import "server-only";
import { addDaysToKey, zonedStartOfDay } from "../dates";
import { db } from "../db";
import { activityEvidence, ofKinds } from "./activities";
import { factGroup, stepsReason } from "./context";
import { ticked } from "./entered";

/** The quality cell's own work, the audits, and the areas run electronically (e-governance). */
export const governance = factGroup("governance", ["auditOptions", "qaOptions", "qualityOptions", "egovOptions"], async (c, { set, because }) => {
  const days = { gte: c.windowFrom, lte: c.windowTo };
  const times = { gte: zonedStartOfDay(c.windowFrom, c.zone), lt: zonedStartOfDay(addDaysToKey(c.windowTo, 1), c.zone) };
  const first = { take: 1, select: { id: true } } as const;
  const [meetings, rankings, run] = await Promise.all([
    db.committeeMeeting.findMany({ where: { schoolId: c.schoolId, state: null, at: days, committee: { kind: "IQAC" } }, select: { id: true, at: true, committee: { select: { name: true } } } }),
    // The window's own years (DS-10, 6 Oct 2026): a NIRF filed for a later year never counts toward an earlier AQAR.
    // Taking part is filing it: a sheet that is only drafted here has not reached the ranking.
    db.collegeFiling.findMany({ where: { schoolId: c.schoolId, kind: "NIRF", status: "FILED", year: { gte: c.years[0]!, lte: c.years[c.years.length - 1]! } }, select: { id: true, year: true } }),
    // One row of the period is enough to show that an area was really run here; a module switched on shows nothing.
    db.school.findUniqueOrThrow({
      where: { id: c.schoolId },
      select: {
        staffAttendance: { where: { dateKey: days }, ...first },
        leaveRequests: { where: { fromDateKey: days }, ...first },
        lectures: { where: { dateKey: days, cancelledAt: null, attendance: { some: {} } }, ...first },
        feePayments: { where: { status: "PAID", paidAt: times }, ...first },
        payrollRuns: { where: { month: { gte: c.windowFrom.slice(0, 7), lte: c.windowTo.slice(0, 7) }, lockedAt: { not: null } }, ...first },
        collegeApplications: { where: { createdAt: times }, ...first },
        scholarshipClaims: { where: { appliedAt: times }, ...first },
        examSessions: { where: { OR: [{ forms: { some: { submittedAt: times } } }, { runs: { some: { publishedAt: times } } }] }, ...first },
      },
    }),
  ]);
  // Audits on environment and energy alone: the manual lists neither the gender audit (7.1.1) nor the academic one (6.5).
  // An audit attended elsewhere is not one the college undertook.
  const undertaken = c.activities.filter((a) => !a.elsewhere);
  const audits = ofKinds(undertaken, "AUDIT_GREEN", "AUDIT_ENERGY");
  set("auditOptions", new Set(audits.map((a) => a.kind)).size, { evidence: activityEvidence(audits) });
  const elsewhere = ofKinds(c.activities, "AUDIT_GREEN", "AUDIT_ENERGY").length - audits.length;
  if (elsewhere) because("auditOptions", `attended:${elsewhere}`);

  const academic = ofKinds(undertaken, "AUDIT_ACADEMIC");
  const quality = {
    IQAC_MEETINGS: meetings.length >= Math.max(1, c.begun.length) * 2,
    ACADEMIC_AUDIT: academic.length > 0 && ticked(c.entered, "QUALITY", "AUDIT_FOLLOWED_UP"),
    JOINT_WORK: ticked(c.entered, "QUALITY", "JOINT_WORK"),
    RANKING_FILED: rankings.length > 0,
    CERTIFIED: (c.entered.QA_CERTIFICATIONS?.value ?? 0) > 0,
  };
  const initiatives = Object.keys(quality) as (keyof typeof quality)[];
  const done = initiatives.filter((k) => quality[k]);
  // The manual of 2023 lists five and gives full marks for any four.
  set("qaOptions", Math.min(4, done.length), {
    evidence: [...meetings.map((m) => ({ type: "CommitteeMeeting", id: m.id, label: m.committee.name + " (" + m.at + ")" })), ...(quality.ACADEMIC_AUDIT ? activityEvidence(academic) : []), ...rankings.map((f) => ({ type: "Filing", id: f.id, label: "NIRF " + f.year }))],
  });
  because("qaOptions", stepsReason(done, initiatives.filter((k) => !quality[k])));
  // The autonomous manual of 2023 (6.5.3) lists six: these without the cell's own meetings, and a conference and an
  // orientation on quality, which the register does not tell apart from other events.
  const six = initiatives.filter((k) => k !== "IQAC_MEETINGS");
  set("qualityOptions", six.filter((k) => quality[k]).length, { evidence: [...(quality.ACADEMIC_AUDIT ? activityEvidence(academic) : []), ...rankings.map((f) => ({ type: "Filing", id: f.id, label: "NIRF " + f.year }))] });
  because("qualityOptions", stepsReason(six.filter((k) => quality[k]), six.filter((k) => !quality[k])));

  const some = (...rows: { id: string }[][]) => rows.some((r) => r.length > 0);
  const byRecord = {
    ADMINISTRATION: some(run.staffAttendance, run.leaveRequests, run.lectures),
    FINANCE: some(run.feePayments, run.payrollRuns),
    ADMISSION: some(run.collegeApplications, run.scholarshipClaims),
    EXAMINATION: some(run.examSessions),
  };
  const areas = Object.keys(byRecord) as (keyof typeof byRecord)[];
  const electronic = areas.filter((k) => byRecord[k] || ticked(c.entered, "EGOVERNANCE", k));
  set("egovOptions", electronic.length);
  because("egovOptions", stepsReason(electronic, areas.filter((k) => !electronic.includes(k))));
});
