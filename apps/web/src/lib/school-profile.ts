import "server-only";
import { readerIsFixture, realSchoolsOnly } from "./fixtures";
import { db } from "./db";
import { audit } from "./audit";
import { AccessError } from "./tenancy";
import { CONTACTABLE_ROLES } from "./constants";
import { forSchool } from "./tenant-context";
import { isCollegeKind } from "@edulink/contracts";
import { institutionKindOf, isModuleOn } from "./modules";
import { readJson } from "./json";
import type { ActiveContext } from "./session";
import type { TranslationKey } from "./i18n/dictionary";

/**
 * The school directory — a school's public face on the platform.
 *
 * PUBLISHING IS AN ACT, NOT A DEFAULT. Registering a school does not put it in
 * a list every parent on the platform can browse; an admin publishing the
 * profile does, and unpublishing takes it straight back out — in the DATABASE
 * (the School global-read clause and the Enquiry insert policy both key on
 * `profilePublishedAt`), not in a page's `if`.
 *
 * PUBLISHING REQUIRES A PERSON. A profile invites admissions enquiries, and an
 * enquiry into a void teaches parents the platform doesn't answer. So the
 * admissions contact — an ACTIVE admin, principal or teacher of this school —
 * must be named before the profile can go up, and the checklist step that
 * points here says so.
 *
 * WHAT THE DIRECTORY SHOWS IS THE PROSPECTUS. Name, place, grades, website,
 * the school's own words, and how many vacancies are open. Nothing that names
 * a pupil or a teacher crosses; the RLS clause behind this cannot reach any
 * other table.
 */

export type ProfileResult = { ok: true } | { ok: false; errorKey: TranslationKey };

function requireAdmin(ctx: ActiveContext): { schoolId: string } {
  if (ctx.role !== "ADMIN" || !ctx.schoolId) {
    throw new AccessError("access.onlyAnAdminEditsTheProfile");
  }
  return { schoolId: ctx.schoolId };
}

/**
 * Is this membership somebody enquiries may land on? ACTIVE, of this school,
 * and staff — the shared gate for the admissions contact and every vacancy's
 * hiring contact.
 */
export async function contactableMembership(
  schoolId: string,
  membershipId: string,
): Promise<{ id: string; userId: string; role: string } | null> {
  const membership = await db.membership.findFirst({
    where: {
      id: membershipId,
      schoolId,
      status: "ACTIVE",
      role: { in: [...CONTACTABLE_ROLES] },
    },
    select: { id: true, userId: true, role: true },
  });
  return membership;
}

/** The picker: who could be named as a contact. Admin and principal both —
 *  the principal posts vacancies and needs the same list. */
export async function listContactCandidates(
  ctx: ActiveContext,
): Promise<{ membershipId: string; name: string; role: string }[]> {
  if ((ctx.role !== "ADMIN" && ctx.role !== "PRINCIPAL") || !ctx.schoolId) {
    throw new AccessError("access.onlyThePrincipalOrAnAdminCan");
  }
  const schoolId = ctx.schoolId;
  const rows = await db.membership.findMany({
    // A public admissions contact must be someone still at the school — a
    // departed principal must not be offered to a parent, nor be pinged.
    where: { schoolId, status: "ACTIVE", leftAt: null, role: { in: [...CONTACTABLE_ROLES] } },
    select: { id: true, role: true, userId: true, user: { select: { name: true, preferredName: true } } },
    orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
  });
  // ONE ROW PER PERSON, not per membership: an admin who also teaches held
  // two rows here and the picker showed their name twice with nothing to
  // tell them apart. Enquiries land on a person either way; role-ascending
  // order makes the kept membership their most senior post.
  const seen = new Set<string>();
  return rows.flatMap((m) => {
    if (seen.has(m.userId)) return [];
    seen.add(m.userId);
    return [{
      membershipId: m.id,
      name: m.user.preferredName ?? m.user.name,
      role: m.role,
    }];
  });
}

export async function updateSchoolProfile(
  ctx: ActiveContext,
  input: { about: string; admissionsContactMembershipId: string | null },
): Promise<ProfileResult> {
  const { schoolId } = requireAdmin(ctx);

  const about = input.about.trim().slice(0, 4000);
  let contactId: string | null = null;
  if (input.admissionsContactMembershipId) {
    const contact = await contactableMembership(schoolId, input.admissionsContactMembershipId);
    if (!contact) return { ok: false, errorKey: "explore.contactMustBeActiveStaff" };
    contactId = contact.id;
  }

  // Clearing the contact while published would leave a live profile with
  // nobody behind it — the exact state publishing refuses to create.
  const school = await db.school.findUniqueOrThrow({
    where: { id: schoolId },
    select: { profilePublishedAt: true },
  });
  if (school.profilePublishedAt && !contactId) {
    return { ok: false, errorKey: "explore.publishedNeedsAContact" };
  }

  await db.school.update({
    where: { id: schoolId },
    data: { profileAbout: about, admissionsContactMembershipId: contactId },
  });

  await audit({
    schoolId,
    actorUserId: ctx.user.id,
    action: "school.profile.update",
    targetType: "School",
    targetId: schoolId,
    meta: { contactSet: Boolean(contactId) },
  });

  return { ok: true };
}

export async function setProfilePublished(
  ctx: ActiveContext,
  publish: boolean,
): Promise<ProfileResult> {
  const { schoolId } = requireAdmin(ctx);

  if (publish) {
    const school = await db.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: { admissionsContactMembershipId: true },
    });
    const contact = school.admissionsContactMembershipId
      ? await contactableMembership(schoolId, school.admissionsContactMembershipId)
      : null;
    if (!contact) return { ok: false, errorKey: "explore.publishNeedsAContact" };
  }

  await db.school.update({
    where: { id: schoolId },
    data: { profilePublishedAt: publish ? new Date() : null },
  });

  await audit({
    schoolId,
    actorUserId: ctx.user.id,
    action: publish ? "school.profile.publish" : "school.profile.unpublish",
    targetType: "School",
    targetId: schoolId,
  });

  return { ok: true };
}

export type DirectoryEntry = {
  schoolId: string;
  name: string;
  city: string | null;
  region: string | null;
  country: string | null;
  logoPath: string | null;
  gradeLow: string | null;
  gradeHigh: string | null;
  about: string;
  openVacancies: number;
  /** The reader's own school, when they have one. */
  ours: boolean;
};

/**
 * Every published school, for anybody signed in. The `where` repeats what the
 * RLS clause already enforces — deliberately, so the list means the same
 * thing even read by a member whose own (unpublished) school the tenant
 * clause would otherwise let through.
 *
 * FILTERS ARE PLACE AND WORDS, nothing cleverer: a parent choosing a school
 * is choosing somewhere the child can physically go, so country and region
 * narrow the list, and the free-text search covers name and city. The
 * filter options themselves come from the published set (see
 * `directoryPlaces`), so the country dropdown never offers an empty page.
 */
export async function listDirectory(
  ctx: ActiveContext,
  filters: { q?: string; country?: string; region?: string } = {},
): Promise<DirectoryEntry[]> {
  const q = filters.q?.trim();
  const rows = await db.school.findMany({
    where: {
      profilePublishedAt: { not: null },
      removedAt: null,
      ...realSchoolsOnly(await readerIsFixture(ctx.schoolId)),
      ...(filters.country ? { country: filters.country } : {}),
      ...(filters.region ? { region: filters.region } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { city: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      name: true,
      city: true,
      region: true,
      country: true,
      logoPath: true,
      gradeLow: true,
      gradeHigh: true,
      profileAbout: true,
      _count: { select: { jobPostings: { where: { status: "OPEN" } } } },
    },
    orderBy: { name: "asc" },
    take: 200,
  });
  return rows.map((s) => ({
    schoolId: s.id,
    name: s.name,
    city: s.city,
    region: s.region,
    country: s.country,
    logoPath: s.logoPath,
    gradeLow: s.gradeLow,
    gradeHigh: s.gradeHigh,
    about: s.profileAbout,
    openVacancies: s._count.jobPostings,
    ours: s.id === ctx.schoolId,
  }));
}

/** The filter options: where the published schools actually are. */
export async function directoryPlaces(): Promise<{
  countries: string[];
  regionsByCountry: Record<string, string[]>;
}> {
  const rows = await db.school.findMany({
    where: { profilePublishedAt: { not: null }, removedAt: null },
    select: { country: true, region: true },
  });
  const countries = [...new Set(rows.map((r) => r.country).filter((c): c is string => Boolean(c)))].sort();
  const regionsByCountry: Record<string, string[]> = {};
  for (const row of rows) {
    if (!row.country || !row.region) continue;
    (regionsByCountry[row.country] ??= []).push(row.region);
  }
  for (const key of Object.keys(regionsByCountry)) {
    regionsByCountry[key] = [...new Set(regionsByCountry[key])].sort();
  }
  return { countries, regionsByCountry };
}

export type SchoolProfile = DirectoryEntry & {
  addressLine: string | null;
  postalCode: string | null;
  website: string | null;
  contactEmail: string;
  contactPhone: string | null;
  published: boolean;
  verified: boolean;
  /** The founding year, when the school gives it on its own published website; null when it is kept nowhere, never the year the account was made. */
  foundedYear: number | null;
  /** For the phones installed before `foundedYear`, which print this number as it comes: the founding year, else the year the account was made. */
  sinceYear: number;
  /**
   * THE PROSPECTUS NUMBERS — counts and only counts, computed by the server
   * under the school's own binding (`forSchool`) because Membership rows
   * correctly never cross the boundary. What a paper prospectus prints:
   * how many pupils, how many teachers, how many classes. No name, no id,
   * no row of any person leaves the fence — the CompetitionStanding
   * precedent, "what crosses is a school, not a child."
   */
  metrics: { pupils: number; teachers: number; classes: number; /** At a college, the programmes it runs now; null at a school. */ programmes: number | null };
  /**
   * Platform-competition standings whose organiser switched the leaderboard
   * on — ALREADY readable across schools by the standing policy; this only
   * surfaces on the profile what the competition pages could always show.
   */
  achievements: { competitionTitle: string; bestRank: number | null; participants: number }[];
  /**
   * The school's own APPROVED GLOBAL posts — the three latest things it
   * chose to say to every school. Readable across the boundary by the
   * global feed's own clause; the profile just quotes the noticeboard.
   */
  highlights: { id: string; title: string; category: string; createdAt: Date }[];
  /** Whether THIS reader may open an admissions enquiry here. */
  canEnquire: boolean;
  vacancies: { id: string; title: string; employmentType: string; createdAt: Date }[];
};

/**
 * One school's profile page. Readable when the school is published OR holds
 * an open vacancy (a teacher clicking a vacancy deserves to see whose it is)
 * — the same two arms as the RLS clause, repeated here so the page's answer
 * cannot drift from the database's.
 */
export async function readSchoolProfile(
  ctx: ActiveContext,
  schoolId: string,
): Promise<SchoolProfile | null> {
  const school = await db.school.findFirst({
    where: {
      id: schoolId,
      removedAt: null,
      OR: [
        { profilePublishedAt: { not: null } },
        { jobPostings: { some: { status: "OPEN" } } },
      ],
    },
    select: {
      id: true,
      name: true,
      city: true,
      region: true,
      country: true,
      addressLine: true,
      postalCode: true,
      website: true,
      contactEmail: true,
      contactPhone: true,
      logoPath: true,
      gradeLow: true,
      gradeHigh: true,
      profileAbout: true,
      profilePublishedAt: true,
      verifiedAt: true,
      createdAt: true,
      jobPostings: {
        where: { status: "OPEN" },
        select: { id: true, title: true, employmentType: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!school) return null;

  // Counts under the school's own binding — see the note on `metrics`.
  const { metrics, foundedYear } = await forSchool(schoolId, async () => {
    const [pupils, teachers, classes, kind, websiteOn] = await Promise.all([
      db.membership.count({ where: { schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null } }),
      // TA-395: the distinct people in every teaching role, a college's FACULTY and HOD too, as the website counts them (site-metrics.ts).
      db.membership.findMany({
        where: { schoolId, role: { in: ["TEACHER", "PRINCIPAL", "FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null },
        select: { userId: true },
        distinct: ["userId"],
      }),
      db.class.count({ where: { schoolId, archivedAt: null } }),
      institutionKindOf(schoolId),
      isModuleOn(schoolId, "WEBSITE"),
    ]);
    const programmes = isCollegeKind(kind) ? await db.programme.count({ where: { schoolId, archivedAt: null } }) : null;
    // Only what the school has published of itself: the year on the live website, not the one in a draft.
    const live = websiteOn ? await db.schoolSiteVersion.findFirst({ where: { schoolId, liveAt: { not: null } }, select: { snapshotJson: true } }) : null;
    const typed = readJson<{ config?: { foundedYear?: unknown } }>(live?.snapshotJson, {}).config?.foundedYear;
    const founded = typeof typed === "number" && Number.isInteger(typed) && typed >= 1800 && typed <= new Date().getFullYear() ? typed : null;
    return { metrics: { pupils, teachers: teachers.length, classes, programmes }, foundedYear: founded };
  });

  // Standings cross on their own policy (board on, platform competition);
  // the reader's session sees exactly what that clause admits, so no
  // widening happens here — an empty list for a school with the boards off.
  const standings = await db.competitionStanding.findMany({
    where: { schoolId, bestRank: { not: null } },
    select: {
      bestRank: true,
      entrants: true,
      competition: { select: { title: true } },
    },
    orderBy: { bestRank: "asc" },
    take: 3,
  });

  const highlights = await db.post.findMany({
    where: { schoolId, scope: "GLOBAL", status: "APPROVED" },
    select: { id: true, title: true, category: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 3,
  });

  return {
    schoolId: school.id,
    name: school.name,
    city: school.city,
    region: school.region,
    country: school.country,
    addressLine: school.addressLine,
    postalCode: school.postalCode,
    website: school.website,
    contactEmail: school.contactEmail,
    contactPhone: school.contactPhone,
    logoPath: school.logoPath,
    gradeLow: school.gradeLow,
    gradeHigh: school.gradeHigh,
    about: school.profileAbout,
    openVacancies: school.jobPostings.length,
    ours: school.id === ctx.schoolId,
    published: Boolean(school.profilePublishedAt),
    verified: Boolean(school.verifiedAt),
    foundedYear,
    sinceYear: foundedYear ?? school.createdAt.getFullYear(),
    metrics,
    achievements: standings.map((row) => ({
      competitionTitle: row.competition.title,
      bestRank: row.bestRank,
      participants: row.entrants,
    })),
    highlights,
    // A parent may knock only on a door that is open — published, and not
    // their own school's (their own school already has /remarks for them).
    canEnquire: ctx.role === "PARENT" && Boolean(school.profilePublishedAt),
    vacancies: school.jobPostings.map((j) => ({
      id: j.id,
      title: j.title,
      employmentType: j.employmentType,
      createdAt: j.createdAt,
    })),
  };
}

/** The admin's own view for the settings page, published or not. */
export async function readOwnProfileSettings(ctx: ActiveContext): Promise<{
  about: string;
  published: boolean;
  admissionsContactMembershipId: string | null;
  contactName: string | null;
  contactStillValid: boolean;
}> {
  const { schoolId } = requireAdmin(ctx);
  const school = await db.school.findUniqueOrThrow({
    where: { id: schoolId },
    select: { profileAbout: true, profilePublishedAt: true, admissionsContactMembershipId: true },
  });
  const contact = school.admissionsContactMembershipId
    ? await db.membership.findFirst({
        where: { id: school.admissionsContactMembershipId, schoolId },
        select: {
          status: true,
          role: true,
          user: { select: { name: true, preferredName: true } },
        },
      })
    : null;
  return {
    about: school.profileAbout,
    published: Boolean(school.profilePublishedAt),
    admissionsContactMembershipId: school.admissionsContactMembershipId,
    contactName: contact ? (contact.user.preferredName ?? contact.user.name) : null,
    contactStillValid: Boolean(
      contact &&
        contact.status === "ACTIVE" &&
        (CONTACTABLE_ROLES as readonly string[]).includes(contact.role),
    ),
  };
}
