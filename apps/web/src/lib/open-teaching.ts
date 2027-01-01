import "server-only";
import { db } from "./db";
import { todayKey } from "./dates";
import { isModuleOn } from "./modules";
import { notify } from "./notify";
import { nameOf } from "./placement";
import { schoolZone } from "./school-zone";

/**
 * THE CLASSES STILL IN THE NAME OF A TEACHER WHO LEAVES, in the terms not yet over: the courses they are the teacher of,
 * and the laboratory batches and single weekly hours given to them (ACAD-15). Read from the rows each time, so naming
 * another teacher takes one off. A course whose internal marks are locked is left out, as its teacher can no longer be
 * changed (academics.ts saveOffering). Classes held already stay in the leaver's name.
 */
export type Teaching = { courses: number; batches: number; hours: number };
/** The first of the terms with such a course, and with such an hour: where the office begins. */
export type OpenTeaching = Teaching & { coursesTermId: string | null; hoursTermId: string | null };

/** Inside a transaction the caller gives its client and the college's day, read before it began. */
export async function openTeaching(schoolId: string, membershipIds: readonly string[], within?: { tx: Pick<typeof db, "courseOffering" | "offeringSlot">; today: string }): Promise<Map<string, OpenTeaching>> {
  if (!membershipIds.length) return new Map();
  // With the module off the pages where another teacher is named are closed, so there is nothing to ask for; a leaving's own notice asks the same (tellToTeachInstead).
  if (!within && !(await isModuleOn(schoolId, "ACADEMICS"))) return new Map();
  const ids = [...membershipIds];
  const client = within?.tx ?? db;
  const term = { endsOn: { gte: within?.today ?? todayKey(await schoolZone(schoolId)) } };
  const [courses, hours] = await Promise.all([
    client.courseOffering.findMany({ where: { schoolId, facultyMembershipId: { in: ids }, term, lock: null }, orderBy: [{ term: { startsOn: "asc" } }, { id: "asc" }], select: { facultyMembershipId: true, termId: true } }),
    client.offeringSlot.findMany({ where: { schoolId, facultyMembershipId: { in: ids }, offering: { term } }, orderBy: [{ offering: { term: { startsOn: "asc" } } }, { id: "asc" }], select: { facultyMembershipId: true, offeringId: true, labBatchId: true, offering: { select: { termId: true } } } }),
  ]);
  const out = new Map<string, OpenTeaching>();
  const at = (id: string) => out.get(id) ?? out.set(id, { courses: 0, batches: 0, hours: 0, coursesTermId: null, hoursTermId: null }).get(id)!;
  for (const c of courses) {
    const x = at(c.facultyMembershipId!);
    x.courses += 1;
    x.coursesTermId ??= c.termId;
  }
  // A batch that meets twice a week is one batch.
  const seen = new Set<string>();
  for (const h of hours) {
    const x = at(h.facultyMembershipId!);
    x.hoursTermId ??= h.offering.termId;
    const batch = `${h.facultyMembershipId}|${h.offeringId}|${h.labBatchId}`;
    if (!h.labBatchId) x.hours += 1;
    else if (!seen.has(batch)) x.batches += 1;
    seen.add(batch);
  }
  return out;
}

/** What a screen reads of it: the three numbers. */
export const teachingOf = (x: OpenTeaching): Teaching => ({ courses: x.courses, batches: x.batches, hours: x.hours });

/** Where another teacher is named: for a course among the offerings, for a batch or an hour on the timetable. */
export const coursesHref = (x: OpenTeaching) => `/admin/academics/offerings?termId=${x.coursesTermId}`;
export const hoursHref = (x: OpenTeaching) => `/admin/academics/timetable?termId=${x.hoursTermId}`;

/** Which of these people have left the college: a course's list says so beside their name. */
export async function leftAmong(schoolId: string, membershipIds: readonly (string | null)[]): Promise<Set<string>> {
  const ids = [...new Set(membershipIds.filter((x) => x !== null))];
  return new Set((ids.length ? await db.membership.findMany({ where: { schoolId, id: { in: ids }, leftAt: { not: null } }, select: { id: true } }) : []).map((m) => m.id));
}

/** The office, which names another teacher, is told once, when the leaving is written. A failed notice is logged and never undoes the leaving. */
export async function tellToTeachInstead(schoolId: string, membershipId: string, open: OpenTeaching | undefined): Promise<void> {
  if (!open) return;
  try {
    if (!(await isModuleOn(schoolId, "ACADEMICS"))) return;
    const [leaver, office] = await Promise.all([
      db.membership.findFirstOrThrow({ where: { id: membershipId, schoolId }, select: { user: { select: { name: true, preferredName: true } } } }),
      db.membership.findMany({ where: { schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null }, select: { userId: true } }),
    ]);
    for (const userId of new Set(office.map((m) => m.userId))) await notify({ userId, schoolId, kind: "SYSTEM", titleKey: "people.teachingLeftTitle", titleVars: { name: nameOf(leaver.user) }, bodyKey: "people.teachingLeftBody", bodyVars: { ...teachingOf(open), name: nameOf(leaver.user) }, url: open.courses ? coursesHref(open) : hoursHref(open) });
  } catch (error) {
    console.error("[open-teaching] the office was not told to name another teacher", error instanceof Error ? error.name : "failed");
  }
}
