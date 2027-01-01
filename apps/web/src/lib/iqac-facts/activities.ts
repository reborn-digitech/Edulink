import "server-only";
import { db } from "../db";
import { AccessError } from "../access-error";
import { audit } from "../audit";
import { readJsonArray } from "../json";
import { RuleRefusal } from "../rule-refusal";
import { yearSpan } from "../on-the-rolls";
import { trainingsHeld } from "../soft-skills-count";
import { daysOf, readDetail } from "../activity-record";
import { academicYearAt, factGroup, keyIn, stillStudying } from "./context";

/**
 * THE ACTIVITY REGISTER: courses, extension work, collaborations, guidance, awards, events and training. The rows are
 * read once for the context, as the projects (projects.ts) and the audits (governance.ts) are counted from them too.
 */
export type ActivityRow = { id: string; kind: string; title: string; at: string; participants: number; participantIdsJson: string; theme: string | null; hours: number | null; agreementId: string | null; endsOn: string | null; /** Attended elsewhere: no programme of the college's own. */ elsewhere: boolean };

/** Whether the register says that the college attended the activity and did not conduct it. One that says nothing is the college's, as before the register asked. */
export const attendedElsewhere = (detailJson: string | null): boolean => readDetail(detailJson).detail.held === "ATTENDED";

export const readActivities = async (schoolId: string, windowFrom: string, windowTo: string): Promise<ActivityRow[]> => {
  const rows = await db.activity.findMany({ where: { schoolId, at: { gte: windowFrom, lte: windowTo } }, select: { id: true, kind: true, title: true, at: true, participants: true, participantIdsJson: true, theme: true, hours: true, agreementId: true, endsOn: true, detailJson: true } });
  return rows.map(({ detailJson, ...a }) => ({ ...a, elsewhere: attendedElsewhere(detailJson) }));
};

/** The activities of these kinds, in the register's order. */
export const ofKinds = (rows: readonly ActivityRow[], ...kinds: string[]) => rows.filter((a) => kinds.includes(a.kind));
export const activityEvidence = (xs: readonly { id: string; title: string; at: string }[]) => xs.map((x) => ({ type: "Activity", id: x.id, label: x.title + " (" + x.at + ")" }));

/** NAAC 1.2.1 counts a certificate or value-added course of 30 hours or more. */
export const COURSE_LEAST_HOURS = 30;

/** NAAC 6.3.3 counts who took part in a faculty development programme of five days or more. One whose last day nobody has said is counted, as it was before the register asked. */
export const TRAINING_LEAST_DAYS = 5;
export const longEnough = (a: { at: string; endsOn: string | null }) => (daysOf(a) ?? TRAINING_LEAST_DAYS) >= TRAINING_LEAST_DAYS;

/** Whether an agreement was in force on a day: from the year it was signed in to its last day, or on, where no end is said. */
export const agreementInForce = (a: { year: number; endsOn: string | null }, day: string) => day >= `${a.year}-01-01` && (a.endsOn === null || day <= a.endsOn);

/** A row the NSS or NCC unit wrote, with the hours each student has from it: the unit's own page puts it right, never the register's. */
export const ofUnit = (a: { kind: string; hours: number | null }) => (a.kind === "NSS" || a.kind === "NCC") && a.hours !== null;

/** Take an activity off the register, for whoever the caller found may. Of two who press at once the second is told that it is gone; the log keeps what was counted. An audit or a review with findings stays until they are taken off: they would be left with no audit. */
export async function takeOffRegister(by: { schoolId: string; userId: string }, a: { id: string; kind: string; at: string; participants: number; hours: number | null }, action: "iqac.activity.remove" | "duties.corps.remove", tx: typeof db = db): Promise<void> {
  // Held against a finding written at the same moment, which takes the same row (quality-plan.ts).
  await tx.$queryRaw`SELECT id FROM "Activity" WHERE id = ${a.id} AND "schoolId" = ${by.schoolId} FOR UPDATE`;
  if (await tx.qualityAction.count({ where: { schoolId: by.schoolId, activityId: a.id } })) throw new RuleRefusal("qualityPlan.refuseHasFindings", 409);
  const gone = await tx.activity.deleteMany({ where: { id: a.id, schoolId: by.schoolId, at: a.at } });
  if (gone.count === 0) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  await audit({ schoolId: by.schoolId, actorUserId: by.userId, action, targetType: "Activity", targetId: a.id, meta: { kind: a.kind, at: a.at, participants: a.participants, ...(a.hours === null ? {} : { hours: a.hours }) } }, tx);
}

export const named = (title: string) => title.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
function groupedBy<R>(rows: readonly R[], key: (r: R) => string): R[][] {
  const out = new Map<string, R[]>();
  for (const r of rows) (out.get(key(r)) ?? out.set(key(r), []).get(key(r))!).push(r);
  return [...out.values()];
}

type EventRow = Pick<ActivityRow, "title" | "at" | "participants" | "theme" | "hours">;
/**
 * One event for each name and day, however many lines record it (NAAC takes the activities of one event as one): two
 * desks may each write it down. Its students are the largest number said, never the sum, and a mark on one line is the event's.
 */
const eventsOf = <R extends EventRow>(rows: readonly R[]) => groupedBy(rows, (r) => `${r.at} ${named(r.title)}`).map((lines) => ({ lines, participants: Math.max(...lines.map((l) => l.participants)), nationalDay: lines.some((l) => l.theme === "NATIONAL_DAY") }));

/** How many events these lines are, one however many lines record it. */
export const eventCount = (xs: readonly EventRow[]) => eventsOf(xs).length;
/** The students of these activities, an event counted once however many lines record it. */
export const headsOf = (xs: readonly EventRow[]) => eventsOf(xs).reduce((a, e) => a + e.participants, 0);

/** The lines of what the college conducted, for the figures NAAC asks that of, and how many events are left out as attended elsewhere. A figure that asks who took part, what was won or what was done together counts it wherever it was. */
const conducted = (rows: readonly ActivityRow[]) => {
  const own = rows.filter((r) => !r.elsewhere);
  return { own, leftOut: eventsOf(rows).length - eventsOf(own).length };
};

/** The courses by name, a course that ran every year being one. A run with no hours said takes those of another run of it; one said to be shorter does not count its students. */
export function coursesByName<R extends EventRow>(rows: readonly R[]): { counted: R[][]; leftOut: R[][] } {
  const courses = groupedBy(rows, (r) => named(r.title));
  const long = (runs: R[]) => Math.max(...runs.map((r) => r.hours ?? 0)) >= COURSE_LEAST_HOURS;
  return { counted: courses.filter(long), leftOut: courses.filter((runs) => !long(runs)) };
}

export const activities = factGroup(
  "activities",
  ["valueAddedCourses", "valueAddedParticipants", "valueAddedHeld", "valueAddedHeldParticipants", "extensionProgrammes", "extensionParticipants", "extensionAwards", "collaborations", "iprWorkshops", "careerGuidanceParticipants", "competitiveQualified", "studentAwards", "sportsCulturalEvents", "sportsCulturalHeld", "capacityThemes", "staffInFdp", "teachersInFdp", "workshops", "eventKinds"],
  async (c, { set, because }) => {
    const acts = (...kinds: string[]) => ofKinds(c.activities, ...kinds);
    /** Says how many are left out as attended elsewhere, beside each figure that leaves them out. */
    const attended = (n: number, ...keys: ("extensionProgrammes" | "extensionParticipants" | "iprWorkshops" | "careerGuidanceParticipants" | "workshops" | "eventKinds" | "sportsCulturalHeld" | "capacityThemes" | "valueAddedHeldParticipants")[]) => {
      if (n) for (const k of keys) because(k, `attended:${n}`);
    };
    const long = (rows: ActivityRow[][]) => rows.flat().filter((r) => (r.hours ?? COURSE_LEAST_HOURS) >= COURSE_LEAST_HOURS);
    const courses = coursesByName(acts("VALUE_ADDED_COURSE"));
    const runs = long(courses.counted);
    set("valueAddedCourses", courses.counted.length, { evidence: activityEvidence(runs) });
    set("valueAddedParticipants", headsOf(runs), { evidence: activityEvidence(runs) });
    if (courses.leftOut.length) for (const k of ["valueAddedCourses", "valueAddedParticipants"] as const) because(k, `courses:${courses.leftOut.length}`);
    // The council counts online courses its students completed elsewhere beside those the college offers; the yearly form and the older autonomous list ask for the courses offered alone (iqac-facts.ts naacFacts).
    const own = conducted(acts("VALUE_ADDED_COURSE"));
    const offered = coursesByName(own.own);
    set("valueAddedHeld", offered.counted.length, { evidence: activityEvidence(long(offered.counted)) });
    set("valueAddedHeldParticipants", headsOf(long(offered.counted)), { evidence: activityEvidence(long(offered.counted)) });
    if (offered.leftOut.length) for (const k of ["valueAddedHeld", "valueAddedHeldParticipants"] as const) because(k, `courses:${offered.leftOut.length}`);
    attended(own.leftOut, "valueAddedHeldParticipants");
    // A national day kept is not extension work (NAAC 3.4.3).
    const extension = conducted(eventsOf(acts("EXTENSION", "NSS", "NCC")).filter((e) => !e.nationalDay).flatMap((e) => e.lines));
    const extensionRows = extension.own;
    set("extensionProgrammes", eventsOf(extensionRows).length, { evidence: activityEvidence(extensionRows) });
    set("extensionParticipants", headsOf(extensionRows), { evidence: activityEvidence(extensionRows) });
    attended(extension.leftOut, "extensionProgrammes", "extensionParticipants");
    // What was won, what was done with others and the programmes teachers took part in are counted wherever they were: no table asks that the college held them.
    // An award, and those who qualified in an examination, are a line each: two students may win by one name on one day.
    set("extensionAwards", acts("EXTENSION_AWARD").length, { evidence: activityEvidence(acts("EXTENSION_AWARD")) });
    set("collaborations", eventsOf(acts("COLLABORATION", "INDUSTRIAL_VISIT")).length, { evidence: activityEvidence(acts("COLLABORATION", "INDUSTRIAL_VISIT")) });
    const ipr = conducted(acts("IPR_WORKSHOP"));
    set("iprWorkshops", eventsOf(ipr.own).length, { evidence: activityEvidence(ipr.own) });
    attended(ipr.leftOut, "iprWorkshops");
    const guidance = conducted(acts("CAREER_GUIDANCE"));
    set("careerGuidanceParticipants", headsOf(guidance.own), { evidence: activityEvidence(guidance.own) });
    attended(guidance.leftOut, "careerGuidanceParticipants");
    // Divided by the outgoing students, so of the same years as those (placement.ts): the years that are over.
    const qualified = acts("COMPETITIVE_EXAM").filter((a) => c.over.includes(academicYearAt(new Date(`${a.at}T00:00:00Z`))));
    set("competitiveQualified", c.over.length ? qualified.reduce((a, x) => a + x.participants, 0) : null, { evidence: activityEvidence(qualified) });
    const studying = stillStudying(c);
    if (studying) because("competitiveQualified", studying);
    set("studentAwards", acts("STUDENT_AWARD").length, { evidence: activityEvidence(acts("STUDENT_AWARD")) });
    const events = acts("SPORTS", "CULTURAL");
    set("sportsCulturalEvents", eventsOf(events).length, { evidence: activityEvidence(events) });
    // The older lists' self-study asks for the events the college organised (iqac-facts.ts naacFacts).
    const held = conducted(events);
    set("sportsCulturalHeld", eventsOf(held.own).length, { evidence: activityEvidence(held.own) });
    attended(held.leftOut, "sportsCulturalHeld", "eventKinds");
    // The lists of 2023 count every workshop, seminar and conference, and the kinds of event held.
    const workshops = conducted(acts("WORKSHOP", "IPR_WORKSHOP"));
    set("workshops", eventsOf(workshops.own).length, { evidence: activityEvidence(workshops.own) });
    attended(workshops.leftOut, "workshops");
    set("eventKinds", new Set(held.own.map((a) => a.kind)).size, { evidence: activityEvidence(held.own) });
    const trainings = await trainingsHeld(c.schoolId, c.windowFrom, c.windowTo, c.zone);
    const skills = conducted(acts("CAPACITY_BUILDING"));
    const themes = new Set(skills.own.map((a) => a.theme).filter(Boolean));
    if (trainings.length) themes.add("SOFT_SKILLS");
    set("capacityThemes", themes.size, { evidence: [...activityEvidence(skills.own), ...trainings.map((x) => ({ ...activityEvidence([x])[0]!, type: "SoftSkillsTraining" }))] });
    attended(skills.leftOut, "capacityThemes");
    const longTrainings = acts("FDP").filter(longEnough);
    const trainedIn = (y: number, people = c.staffBy) => {
      const span = yearSpan(y);
      const ids = new Set(longTrainings.filter((a) => keyIn(a.at, span.from, span.to)).flatMap((a) => readJsonArray<string>(a.participantIdsJson)));
      return people.get(y)!.filter((p) => p.ids.some((i) => ids.has(i))).length;
    };
    set("staffInFdp", c.average((y) => trainedIn(y)), { evidence: activityEvidence(longTrainings) });
    set("teachersInFdp", c.average((y) => trainedIn(y, c.fullTimeBy)), { evidence: activityEvidence(longTrainings) });
    const short = acts("FDP").length - longTrainings.length;
    if (short) for (const k of ["staffInFdp", "teachersInFdp"] as const) because(k, `trainings:${short}`);
  },
);
