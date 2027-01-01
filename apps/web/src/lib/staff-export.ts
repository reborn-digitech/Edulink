import "server-only";
import type { StaffDataCopy } from "@edulink/contracts";
import { POINT_STAFF } from "./approval-points";
import { myAppraisalSheets } from "./appraisal-rounds";
import { notesShownTo } from "./appraisal";
import { audit } from "./audit";
import { myDates } from "./college-dates";
import { collegeDesk, nameOf } from "./college-office";
import type { Role } from "./constants";
import { dateKeyInZone, safeTimeZone } from "./dates";
import { db } from "./db";
import { myInventory } from "./inventory";
import { readJsonArray } from "./json";
import { libraryOfStaff } from "./library";
import { isModuleOn } from "./modules";
import { ownEResources, ownSeats } from "./own-seats";
import { fileToken } from "./marks-export";
import { dataAsked, held, noticesShown, section, some } from "./person-export";
import { myActions } from "./quality-plan";
import type { ActiveContext } from "./session";
import { staffRecordFor } from "./staff-records";
import { teacherCredentials } from "./teacher-credentials";
import { teacherHistories } from "./teacher-history";

/**
 * THE COPY A MEMBER OF A COLLEGE'S STAFF TAKES OF THEIR OWN DATA (29 December 2026; the data protection law of 2023). As in
 * the student's (person-export.ts), a part with a page of the person's own is that page's read, so the file says what the
 * page says and no more: an appraisal is as its own page shows it at its stage. A part never used has no section.
 *
 * NOT IN IT, and why: a head's notes that were not shown to the person, and an appraisal's marks still being written, as
 * they are the writer's until given; who asked for, confirmed or refused what, as that is somebody else's data; a complaint
 * or a case, of either side, which is read on its own page and never lies in a downloaded file; what a committee decided,
 * and the safety register's rows, which name others. Pay slips, leave and attendance are not in it because their own pages
 * give them; the page that offers this file says so.
 */
const TEACH: readonly Role[] = ["FACULTY", "HOD", "PRINCIPAL"];
const APPRAISED: readonly Role[] = ["FACULTY", "HOD", "LIBRARIAN"];

/** A row as the page shows it, without the keys its form needs and the name of whoever confirmed it. */
const plain = (row: object) => Object.fromEntries(Object.entries(row).filter(([key]) => !["id", "version", "confirmedByName"].includes(key)));

type Holder = { membershipId?: string | null; from?: string | null; until?: string | null };

/** The sanctioned posts the person holds or held: the post's number and name, and their own days in it. */
async function postsOf(schoolId: string, ids: readonly string[]) {
  const mine = new Set(ids);
  const rows = await db.staffPost.findMany({
    where: { schoolId, OR: [{ holderMembershipId: { in: [...mine] } }, { holdersBeforeJson: { not: null } }] },
    orderBy: [{ code: "asc" }, { id: "asc" }],
    select: { code: true, designation: true, subject: true, holderMembershipId: true, heldSince: true, holdersBeforeJson: true },
  });
  return rows.flatMap((p) => {
    const post = { code: p.code, designation: p.designation, subject: p.subject || null };
    const before = readJsonArray<Holder | null>(p.holdersBeforeJson).flatMap((h) => (h?.membershipId && mine.has(h.membershipId) ? [{ ...post, from: h.from ?? null, until: h.until ?? null }] : []));
    return [...before, ...(p.holderMembershipId && mine.has(p.holderMembershipId) ? [{ ...post, from: p.heldSince, until: null }] : [])];
  });
}

export async function staffDataCopy(ctx: ActiveContext): Promise<{ filename: string; document: StaffDataCopy }> {
  const desk = await collegeDesk(ctx, POINT_STAFF);
  const { schoolId, userId, membershipId, role } = desk;
  const [places, user, school] = await Promise.all([
    db.membership.findMany({ where: { schoolId, userId }, orderBy: [{ joinedAt: "asc" }, { id: "asc" }], select: { id: true, role: true, status: true, joinedAt: true, leftAt: true } }),
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true, preferredName: true, email: true, phone: true } }),
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true, timezone: true } }),
  ]);
  const zone = safeTimeZone(school.timezone);
  const ids = places.map((p) => p.id);
  const teaches = TEACH.includes(role) && (await isModuleOn(schoolId, "IQAC"));
  const name = nameOf(user);
  const parts: [string, unknown][] = [
    ["profile", { name: user.name, preferredName: user.preferredName, email: user.email, phone: user.phone }],
    ["memberships", places.map((p) => ({ role: p.role, status: p.status, from: dateKeyInZone(p.joinedAt, zone), to: p.leftAt ? dateKeyInZone(p.leftAt, zone) : null }))],
    ...held("staffRecord", await section(() => staffRecordFor(ctx, membershipId)), (r) => r !== null),
    ...held("posts", await section(() => postsOf(schoolId, ids)), some),
    ...(teaches
      ? [
          ...held(
            "teacherHistory",
            await section(async () => {
              const mine = (await teacherHistories(ctx, { membershipId })).items[0];
              return { degrees: (mine?.degrees ?? []).map(plain), posts: (mine?.posts ?? []).map(plain), subjects: mine?.subjects ?? [], eligibility: mine?.eligibility ?? [] };
            }),
            (h) => some(h.degrees) || some(h.posts) || some(h.subjects) || some(h.eligibility),
          ),
          ...held("teacherLetters", await section(async () => (await teacherCredentials(ctx, { membershipId })).items.flatMap((p) => p.rows.map(plain))), some),
        ]
      : []),
    ...(APPRAISED.includes(role) ? held("appraisalSheets", await section(async () => (await myAppraisalSheets(ctx)).sheets), some) : []),
    ...held("appraisalNotesShown", await section(async () => (await notesShownTo(schoolId, membershipId)).map(plain)), some),
    ...held("committees", await section(() => ownSeats(schoolId, ids)), some),
    ...held("qualityActions", await section(async () => (await myActions(ctx)).items), some),
    ...held("collegeDates", await section(async () => (await myDates(ctx)).items), some),
    ...held(
      "stores",
      await section(async () => {
        const { issued, assets, requests } = await myInventory(ctx);
        return { issued, assets, requests };
      }),
      (s) => some(s.issued) || some(s.assets) || some(s.requests),
    ),
    ...held(
      "library",
      await section(() => libraryOfStaff(schoolId, membershipId)),
      (l) => some(l.loans) || some(l.fines) || some(l.reservations),
    ),
    ...held("eResources", await section(() => ownEResources(schoolId, ids)), some),
    ...held("dataRequests", await dataAsked(schoolId, userId, null), some),
    ...held("privacyNoticeShown", await noticesShown(schoolId, userId), some),
  ];
  const exportedAt = new Date();
  const document: StaffDataCopy = {
    format: "relay-person-export",
    version: 1,
    exportedAt: exportedAt.toISOString(),
    exportedBy: { userId, role },
    subject: { membershipId, name, schoolId, schoolName: school.name },
    sections: parts.map(([part]) => part),
    ...Object.fromEntries(parts),
  };
  await audit({ schoolId, actorUserId: userId, action: "family.export", targetType: "Membership", targetId: membershipId, meta: { role, sections: document.sections } });
  return { filename: `relay-export-${fileToken(name)}-${dateKeyInZone(exportedAt, zone)}.json`, document };
}
