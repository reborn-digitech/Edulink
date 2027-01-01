import "server-only";
import { cache } from "react";
import { COLLEGE_KINDS, NOTICE_PEOPLE_SHOWN, NOTICE_VERSION, type NoticeSeenInput, type PrivacyDesk } from "@edulink/contracts";
import { db } from "./db";
import { nameOf } from "./college-office";
import { isCollegeKind } from "./institution";
import { institutionKindOf } from "./modules";
import { countsUnderEighteen } from "./under-eighteen";
import { forOwnSchools, forSchool, forUser } from "./tenant-context";

/**
 * THE PRIVACY NOTICE OF A COLLEGE (29 December 2026): its words are `dataPrivacy.notice`, its version NOTICE_VERSION. What is
 * kept is that a version was SHOWN to a person, in which language and when: never that they agreed to anything.
 */

export type DataPlace = { schoolId: string; name: string; timeZone: string; children: { studentMembershipId: string; name: string }[] };

/**
 * The colleges that hold this person's data: where they are or once were a member, a leaver and somebody suspended too, and
 * where a student is whose guardian they are. A child is named only while under eighteen: from then the student asks alone.
 */
export async function placesOf(userId: string): Promise<DataPlace[]> {
  const [own, links] = await forUser(userId, () =>
    Promise.all([
      db.membership.findMany({ where: { userId }, orderBy: { joinedAt: "asc" }, select: { schoolId: true } }),
      db.guardianship.findMany({ where: { parentUserId: userId, status: "ACTIVE", relation: { not: "SCHOOL" } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { studentMembershipId: true, studentSchoolId: true } }),
    ]),
  );
  const ids = [...new Set([...own.map((m) => m.schoolId), ...links.map((l) => l.studentSchoolId)])];
  if (ids.length === 0) return [];
  return forOwnSchools(userId, ids, async () => {
    const [schools, students] = await Promise.all([
      db.school.findMany({ where: { id: { in: ids }, kind: { in: [...COLLEGE_KINDS] }, removedAt: null }, select: { id: true, name: true, timezone: true } }),
      db.membership.findMany({ where: { id: { in: links.map((l) => l.studentMembershipId) } }, select: { id: true, schoolId: true, user: { select: { id: true, name: true, preferredName: true, birthdate: true, isMinor: true } } } }),
    ]);
    const out: DataPlace[] = [];
    for (const id of ids) {
      const school = schools.find((s) => s.id === id);
      if (!school) continue;
      const children: DataPlace["children"] = [];
      for (const l of links) {
        const m = students.find((s) => s.id === l.studentMembershipId && s.schoolId === id);
        if (m && (await countsUnderEighteen(m.user, school.timezone))) children.push({ studentMembershipId: m.id, name: nameOf(m.user) });
      }
      out.push({ schoolId: id, name: school.name, timeZone: school.timezone, children });
    }
    return out;
  });
}

/** When the person was first shown this version, by college. */
export async function shownTo(userId: string, schoolIds: readonly string[], version: string = NOTICE_VERSION): Promise<Map<string, Date>> {
  if (schoolIds.length === 0) return new Map();
  const rows = await forOwnSchools(userId, [...schoolIds], () => db.noticeSeen.findMany({ where: { userId, version, schoolId: { in: [...schoolIds] } }, select: { schoolId: true, seenAt: true } }));
  return new Map(rows.map((r) => [r.schoolId, r.seenAt]));
}

/** Whether this version is still to be shown to the person where they are now: the line above the pages, until they have opened the notice. */
export const noticeWaits = cache(async (session: { user: { id: string }; schoolId: string | null; membershipId: string | null; role: string | null }): Promise<boolean> => {
  const userId = session.user.id;
  if (session.role === "PARENT") {
    const places = await placesOf(userId);
    return places.length > 0 && (await shownTo(userId, places.map((p) => p.schoolId))).size < places.length;
  }
  if (!session.schoolId || !session.membershipId || !isCollegeKind(await institutionKindOf(session.schoolId))) return false;
  return (await db.noticeSeen.count({ where: { userId, schoolId: session.schoolId, version: NOTICE_VERSION } })) === 0;
});

/** The page that shows the notice says so once it is drawn: one line for each of the person's colleges, the first showing kept. */
export async function noticeShown(userId: string, input: NoticeSeenInput): Promise<void> {
  for (const { schoolId } of await placesOf(userId))
    await forSchool(schoolId, () => db.noticeSeen.createMany({ data: [{ schoolId, userId, version: input.version, language: input.language }], skipDuplicates: true }));
}

/** How many of the college's people have been shown this version, and, for a name asked for, which versions each of them saw. */
export async function noticeOfCollege(schoolId: string, q?: string): Promise<PrivacyDesk["notice"]> {
  const [members, links, seen] = await Promise.all([
    db.membership.findMany({ where: { schoolId, status: "ACTIVE", leftAt: null, role: { not: "ALUMNUS" } }, select: { userId: true, role: true, user: { select: { name: true, preferredName: true } } } }),
    db.guardianship.findMany({ where: { studentSchoolId: schoolId, status: "ACTIVE", relation: { not: "SCHOOL" }, student: { status: "ACTIVE", leftAt: null } }, select: { parentUserId: true, parent: { select: { name: true, preferredName: true } } } }),
    db.noticeSeen.findMany({ where: { schoolId }, orderBy: [{ version: "desc" }, { id: "asc" }], select: { userId: true, version: true, language: true, seenAt: true } }),
  ]);
  const now = new Set(seen.filter((s) => s.version === NOTICE_VERSION).map((s) => s.userId));
  const count = (ids: string[]) => {
    const people = [...new Set(ids)];
    return { people: people.length, shown: people.filter((id) => now.has(id)).length };
  };
  const everybody = new Map<string, { name: string; role: string }>();
  for (const m of members) if (!everybody.has(m.userId)) everybody.set(m.userId, { name: nameOf(m.user), role: m.role });
  for (const l of links) if (!everybody.has(l.parentUserId)) everybody.set(l.parentUserId, { name: nameOf(l.parent), role: "PARENT" });
  const asked = q?.trim().toLowerCase();
  const fits = asked ? [...everybody].filter(([, p]) => p.name.toLowerCase().includes(asked)).sort(([a, p], [b, r]) => p.name.localeCompare(r.name) || a.localeCompare(b)) : null;
  return {
    version: NOTICE_VERSION,
    students: count(members.filter((m) => m.role === "STUDENT").map((m) => m.userId)),
    staff: count(members.filter((m) => m.role !== "STUDENT").map((m) => m.userId)),
    guardians: count(links.map((l) => l.parentUserId)),
    found: fits && {
      people: fits.slice(0, NOTICE_PEOPLE_SHOWN).map(([userId, p]) => ({ userId, ...p, shown: seen.filter((s) => s.userId === userId).map((s) => ({ version: s.version, language: s.language as "en", at: s.seenAt.toISOString() })) })),
      more: Math.max(0, fits.length - NOTICE_PEOPLE_SHOWN),
    },
  };
}
