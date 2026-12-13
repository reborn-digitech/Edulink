import "server-only";
import { writeDefaultModules } from "./modules";
import { selfReadAgeDefault } from "./self-read";
import { checkStreams, streamsToStore } from "./streams";
import { adminDutiesHeld, INSTITUTION_KINDS, isCollegeKind, type InstitutionKind } from "@edulink/contracts";
import { cache } from "react";
import type { Prisma } from "@prisma/client";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { audit, type AuditTx } from "./audit";
import { AccessError } from "./tenancy";
import { forTenant } from "./tenant-context";
import { assignPen, onAnotherRoll } from "./pen";
import { keptBackPupils } from "./pupil-records";
import { schoolMark } from "./unchecked-school";
import { marksOfStaffAt, storedMarkFollows } from "./under-eighteen";
import { RemovalMovedOn, takeOffPlanPricesAtRestore } from "./school-terms";
import { RuleRefusal } from "./rule-refusal";
import type { KeptPenReason, KeptPenLine } from "@edulink/contracts";
import { generateToken, hashToken } from "./crypto";
import { schoolCode, slugify } from "./codes";
import { localeForAddress, localeForUser, sendMagicLink, sendTeacherInvite } from "./email";
import { revokeAllAccess } from "./session";
import { MAGIC_LINK_TTL_MINUTES } from "./constants";
import { notify } from "./notify";
import { readJson, writeJson } from "./json";
import { syncStandinGuardian } from "./standin-guardian";
import { INVITE_TTL_DAYS } from "./constants";
import { normaliseLocation } from "./places";
import type { ActiveContext } from "./session";
import { kycViews } from "./expert-kyc";
import { isValidTimeZone } from "./dates";
import { emailSchema } from "./validation";
import { isWebsiteAddress } from "./website-address";
import type { ExpertKyc, OperatorVisitKind } from "@edulink/contracts";

/**
 * The client a write goes through: the module's `db` by default, or the
 * transaction client of a caller that holds several of these steps together
 * (the operator's onboarding, subscriptions.ts). Inside such a transaction the
 * module's `db` must not be touched — its extension re-issues nothing there
 * and the query would run on another connection, outside the unit.
 */
type Tx = typeof db;

/**
 * Whoever runs the server.
 *
 * THIS IS THE FIRST ACTOR IN THIS APP ABOVE A SCHOOL, and the README spent a
 * long time saying there wasn't one. So the shape of it matters more than the
 * feature: the temptation is a role that can do everything, and what is built
 * here is a key to two tables.
 *
 * A superuser can create a school, correct its details, invite its first
 * administrator, remove a school from the installation, and look inside any
 * school — see "THE OPERATOR'S SIGHT INTO A SCHOOL" further down. The flag
 * itself still opens exactly two tables (`app.is_superuser` appears in the
 * School and Invite policies and nowhere else); sight into a school's rows is
 * always through `withSchoolAccess`, which binds that one school and records
 * the visit where the school can read it.
 *
 * Removal is a button now, and deliberately not a delete: `removeSchool` runs
 * the ordinary departure machinery for the whole roll so every pupil leaves the
 * way an alumnus does — account intact, certificate issued — and the School row
 * itself is only flagged `removedAt`.
 */

export type SchoolSummary = {
  id: string;
  name: string;
  slug: string;
  code: string;
  city: string | null;
  country: string | null;
  logoPath: string | null;
  gradeLow: string | null;
  gradeHigh: string | null;
  timezone: string;
  verifiedAt: Date | null;
  createdAt: Date;
  /** Set when the operator took this school off the installation. */
  removedAt: Date | null;
  isTestFixture: boolean;
  /** Its premium add-on's switches (decision 0010). */
  premiumStudents: boolean;
  premiumTeachers: boolean;
  /** Pending admin invitations, so an operator can see a school with no admin yet. */
  pendingAdminInvites: number;
};

/** Throws unless this session belongs to somebody who runs the server. */
export function assertSuperuser(session: ActiveContext): void {
  if (!session.user.isSuperuser) {
    throw new AccessError("access.thisAreaBelongsToWhoeverRunsThe", "NOT_FOUND");
  }
}

/**
 * Every school on this installation.
 *
 * Works only because School is in SUPERUSER_TABLES — for anybody else this
 * returns the one school on their session, which is the whole point of the
 * tenancy model and is left completely intact.
 */
export type SchoolListOpts = {
  q?: string;
  /** live (default): not removed; removed; noadmin: live with no admin yet; unverified: live and not yet checked by the operator; test: the fixtures the tests make; all. Every state but test and all leaves the fixtures out. */
  state?: "live" | "removed" | "noadmin" | "unverified" | "test" | "all";
  country?: string;
  sort?: "newest" | "oldest" | "name";
};

export async function listSchools(session: ActiveContext, opts: SchoolListOpts = {}): Promise<SchoolSummary[]> {
  assertSuperuser(session);
  const q = opts.q?.trim();
  const state = opts.state ?? "live";

  const schools = await db.school.findMany({
    where: {
      ...(state === "removed" ? { removedAt: { not: null } } : state === "all" ? {} : { removedAt: null }),
      ...(state === "unverified" ? { verifiedAt: null } : {}),
      ...(state === "test" ? { isTestFixture: true } : state === "all" ? {} : { isTestFixture: false }),
      ...(opts.country ? { country: opts.country } : {}),
      ...(q
        ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { city: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }] }
        : {}),
    },
    orderBy: opts.sort === "name" ? { name: "asc" } : { createdAt: opts.sort === "oldest" ? "asc" : "desc" },
    select: {
      id: true,
      name: true,
      slug: true,
      code: true,
      city: true,
      country: true,
      logoPath: true,
      gradeLow: true,
      gradeHigh: true,
      timezone: true,
      verifiedAt: true,
      createdAt: true,
      removedAt: true,
      isTestFixture: true,
      premiumStudents: true,
      premiumTeachers: true,
    },
  });

  // Invite is the other superuser-readable table, so this count works without
  // being a member of any of these schools. Membership is NOT readable here,
  // deliberately — an operator sees that a school has nobody to run it yet, and
  // does not see who its people are.
  const invites = await db.invite.groupBy({
    by: ["schoolId"],
    where: { role: "ADMIN", status: "PENDING", expiresAt: { gt: new Date() } },
    _count: true,
  });
  const pending = new Map(invites.map((i) => [i.schoolId, i._count]));

  const rows = schools.map((school) => ({
    ...school,
    pendingAdminInvites: pending.get(school.id) ?? 0,
  }));
  // "No admin yet" is a fact about invitations, which the query above cannot
  // join on, so it narrows the rows rather than the where clause.
  return state === "noadmin" ? rows.filter((s) => s.pendingAdminInvites > 0) : rows;
}

/** Every country the server's schools name, for the operator's filter. */
export async function schoolCountries(session: ActiveContext): Promise<string[]> {
  assertSuperuser(session);
  const rows = await db.school.findMany({ where: { country: { not: null } }, select: { country: true }, distinct: ["country"], orderBy: { country: "asc" } });
  return rows.map((r) => r.country).filter((c): c is string => Boolean(c));
}

export async function getSchool(session: ActiveContext, schoolId: string) {
  assertSuperuser(session);
  return db.school.findUnique({ where: { id: schoolId } });
}

export type SchoolDetails = {
  name: string;
  contactEmail: string;
  contactPhone?: string | null;
  website?: string | null;
  addressLine?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
  gradeLow?: string | null;
  gradeHigh?: string | null;
  timezone: string;
  brandPrimary?: string | null;
  /** What kind of institution (4 Oct 2026): a school when left out. Set when the tenant is made; a correction does not change it. */
  kind?: InstitutionKind;
  /** A college's streams (5 Oct 2026): at least one for a college, ignored for a school; set when the tenant is made, changed afterwards by the registrar (lib/streams.ts). */
  streams?: readonly string[];
};

/** ⚠ `errorKey`, not a sentence — the leave.ts pattern; the action boundary
    translates into the reader's language. */
export type CreateResult =
  | { ok: true; schoolId: string; code: string }
  | { ok: false; errorKey: TranslationKey };

/**
 * Creates a school.
 *
 * COLLISIONS ARE HANDLED BY TRYING, not by looking first, and that is inherited
 * from the registration flow for a reason worth repeating: a pre-check asks
 * about OTHER schools, which the policies hide from an ordinary caller, so it
 * saw nothing, reported no clash, and left the unique index to fail the insert.
 * A superuser CAN see them all — but a pre-check would still be a race between
 * two operators, so this does the same race-free thing either way.
 */
export async function createSchool(
  session: ActiveContext,
  details: SchoolDetails,
  client: Tx = db,
  /**
   * TA-172: inside a caller's transaction (`client` is not `db`) a unique violation aborts the whole transaction, so
   * the loop below cannot try the next slug there. Such a call makes ONE attempt: the slug typed by the operator if
   * there is one, else the name's slug with this attempt's number, and a collision is answered `root.slugTaken` or
   * `root.nameCollides` for the caller to roll back and try again (onboardSchool does).
   */
  opts: { slug?: string; attempt?: number } = {},
): Promise<CreateResult> {
  assertSuperuser(session);

  const name = details.name.trim();
  if (name.length < 2) return { ok: false, errorKey: "root.giveSchoolName" };
  if (!details.contactEmail.trim()) return { ok: false, errorKey: "root.contactEmailRequired" };
  const contactProblem = checkSchoolContact(details);
  if (contactProblem) return { ok: false, errorKey: contactProblem };

  const rangeProblem = checkGradeRange(details.gradeLow, details.gradeHigh);
  if (rangeProblem) return { ok: false, errorKey: rangeProblem };
  // Every day the school keeps is cut in this zone: one the runtime cannot resolve took down the operator's list (A3-journeys-2).
  if (!isValidTimeZone(details.timezone)) return { ok: false, errorKey: "refusal.timezoneUnknown" };
  // A server action's argument is the browser's word: the kind is one of the four or it is refused.
  if (details.kind !== undefined && !(INSTITUTION_KINDS as readonly string[]).includes(details.kind)) return { ok: false, errorKey: "institution.refuseUnknownKind" };
  // A college comes with its streams (5 Oct 2026): none, or a word off the list, is refused before anything is written.
  const streamsRefusal = checkStreams(details.kind ?? "SCHOOL", details.streams);
  if (streamsRefusal) return { ok: false, errorKey: streamsRefusal };

  const baseSlug = slugify(name);
  const location = normaliseLocation(details);

  const inTransaction = client !== db;
  for (let tried = 0; tried < (inTransaction ? 1 : 6); tried++) {
    const attempt = inTransaction ? (opts.attempt ?? 0) : tried;
    const schoolId = randomUUID();
    const code = schoolCode(name);
    const slug = opts.slug ?? (attempt === 0 ? baseSlug : `${baseSlug}-${attempt + 1}`);

    try {
      await client.school.create({
        data: {
          id: schoolId,
          name,
          slug,
          code,
          contactEmail: details.contactEmail.trim(),
          contactPhone: details.contactPhone || null,
          website: details.website?.trim() || null,
          addressLine: details.addressLine || null,
          city: details.city || null,
          region: location.region,
          postalCode: details.postalCode || null,
          country: location.country,
          gradeLow: details.gradeLow || null,
          gradeHigh: details.gradeHigh || null,
          timezone: details.timezone,
          brandPrimary: details.brandPrimary || null,
          onboardingState: writeJson({ createdSchool: true }),
          // The operator's own mark, made by the operator's own hand: a
          // school added from /root is checked by the act of adding it. The
          // queue is for schools that registered themselves.
          verifiedAt: new Date(),
          kind: details.kind ?? "SCHOOL",
          streamsJson: streamsToStore(details.kind ?? "SCHOOL", details.streams),
          // A college's adults read their own health card and incidents from 18 (DS-5, self-read.ts); a school starts at never.
          selfReadAge: selfReadAgeDefault(details.kind ?? "SCHOOL"),
        },
      });
      // Every school starts with ALUMNI on (3 Oct 2026), a college with ACADEMICS too (4 Oct) and its streams' preset (5 Oct); the operator may write it for a school with no tenant yet (SUPERUSER_TABLES).
      await writeDefaultModules(schoolId, client, details.kind ?? "SCHOOL", details.streams ?? []);

      // schoolId NULL, with the school named in meta. An operator's actions
      // belong to the operator, not to the tenant — so this appears in nobody's
      // Safety Centre. See NULL_SCHOOL_WRITABLE in scripts/gen-rls.ts.
      await audit(
        {
          schoolId: null,
          actorUserId: session.user.id,
          action: "superuser.school.create",
          targetType: "School",
          targetId: schoolId,
          meta: { schoolId, name, code, kind: details.kind ?? "SCHOOL", streams: JSON.parse(streamsToStore(details.kind ?? "SCHOOL", details.streams)) },
        },
        client === db ? undefined : client,
      );

      return { ok: true, schoolId, code };
    } catch (error) {
      if (isUniqueViolation(error)) {
        if (inTransaction) return { ok: false, errorKey: opts.slug && uniqueTargetIs(error, "slug") ? "root.slugTaken" : "root.nameCollides" };
        continue;
      }
      throw error;
    }
  }

  return { ok: false, errorKey: "root.nameCollides" };
}

export async function updateSchool(
  session: ActiveContext,
  schoolId: string,
  details: Partial<SchoolDetails> & { logoPath?: string | null },
): Promise<{ ok: boolean; errorKey?: TranslationKey }> {
  assertSuperuser(session);

  if (details.name !== undefined && details.name.trim().length < 2) {
    return { ok: false, errorKey: "root.giveSchoolName" };
  }
  const contactProblem = checkSchoolContact(details);
  if (contactProblem) return { ok: false, errorKey: contactProblem };
  const rangeProblem = checkGradeRange(details.gradeLow, details.gradeHigh);
  if (rangeProblem) return { ok: false, errorKey: rangeProblem };
  if (details.timezone !== undefined && !isValidTimeZone(details.timezone)) return { ok: false, errorKey: "refusal.timezoneUnknown" };

  const existing = await db.school.findUnique({
    where: { id: schoolId },
    select: { id: true, country: true, region: true },
  });
  if (!existing) return { ok: false, errorKey: "root.noSuchSchool" };

  // A partial correction that touches either half of the location is
  // normalised against the other half the row already holds, so "country:
  // Gujarat" alone still lands as India / Gujarat.
  const touchesLocation = details.country !== undefined || details.region !== undefined;
  const location = touchesLocation
    ? normaliseLocation({
        country: details.country !== undefined ? details.country : existing.country,
        region: details.region !== undefined ? details.region : existing.region,
      })
    : null;

  await db.school.update({
    where: { id: schoolId },
    data: {
      ...(details.name !== undefined ? { name: details.name.trim() } : {}),
      ...(details.contactEmail !== undefined ? { contactEmail: details.contactEmail.trim() } : {}),
      ...(details.contactPhone !== undefined ? { contactPhone: details.contactPhone || null } : {}),
      ...(details.website !== undefined ? { website: details.website?.trim() || null } : {}),
      ...(details.addressLine !== undefined ? { addressLine: details.addressLine || null } : {}),
      ...(details.city !== undefined ? { city: details.city || null } : {}),
      ...(location ? { region: location.region, country: location.country } : {}),
      ...(details.postalCode !== undefined ? { postalCode: details.postalCode || null } : {}),
      ...(details.gradeLow !== undefined ? { gradeLow: details.gradeLow || null } : {}),
      ...(details.gradeHigh !== undefined ? { gradeHigh: details.gradeHigh || null } : {}),
      ...(details.timezone !== undefined ? { timezone: details.timezone } : {}),
      ...(details.brandPrimary !== undefined ? { brandPrimary: details.brandPrimary || null } : {}),
      ...(details.logoPath !== undefined ? { logoPath: details.logoPath } : {}),
    },
  });

  await audit({
    schoolId: null,
    actorUserId: session.user.id,
    action: "superuser.school.update",
    targetType: "School",
    targetId: schoolId,
    meta: { schoolId, fields: Object.keys(details) },
  });

  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* The content team, appointed by the operator                                 */
/* -------------------------------------------------------------------------- */

/**
 * The operator appoints and dismisses the content team from /root.
 *
 * THIS USED TO BE CLI-ONLY, deliberately — make-app-admin.ts kept "who can
 * write to every school's question bank" out of reach of any web session. The
 * product decision has since been made the other way: the operator, who can
 * already remove a whole school from a browser, appoints the content team from
 * one too. What the CLI keeps is the bootstrap and the recovery path — the
 * first superuser still cannot be appointed from the web, and an installation
 * whose operator locked themselves out still has the machine.
 *
 * APPOINT BY EMAIL, TO AN EXISTING ACCOUNT. There is no invite token here on
 * purpose: an app-admin invite would need a school-less Invite row (the model
 * requires a schoolId), and the flag on a half-created account is a standing
 * key nobody is using. The person registers through the ordinary flow first,
 * then the operator flips the flag — same order the CLI imposes, and the error
 * message says exactly that.
 *
 * The User table carries no row-level policy (a parent must see themselves
 * before any school is known), so these writes need no tenant binding; the
 * boundary is `assertSuperuser`, the same application boundary that guards
 * every other operator power. Every change is audited with no school id —
 * this is a server-level appointment and belongs in the server log.
 */

export type AppAdminSummary = {
  id: string;
  name: string;
  email: string | null;
  disabledAt: Date | null;
  isSuperuser: boolean;
};

/** Everybody holding the content-team flag, for the operator's list. */
export async function listAppAdmins(session: ActiveContext): Promise<AppAdminSummary[]> {
  assertSuperuser(session);
  return db.user.findMany({
    where: { isAppAdmin: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, email: true, disabledAt: true, isSuperuser: true },
  });
}

/** Flips the flag on for the account behind an email address. */
export async function appointAppAdmin(
  session: ActiveContext,
  emailRaw: string,
): Promise<{ ok: boolean; errorKey?: TranslationKey }> {
  assertSuperuser(session);

  const email = emailRaw.trim().toLowerCase();
  if (!email) return { ok: false, errorKey: "root.contentTeamNoEmail" };

  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, isAppAdmin: true, disabledAt: true },
  });
  // One error for "no account", worded as the instruction it implies: the
  // person registers first, the operator appoints second.
  if (!user) return { ok: false, errorKey: "root.contentTeamNoAccount" };
  if (user.disabledAt) return { ok: false, errorKey: "root.contentTeamDisabledAccount" };
  if (user.isAppAdmin) return { ok: false, errorKey: "root.contentTeamAlready" };

  await db.user.update({ where: { id: user.id }, data: { isAppAdmin: true } });

  await audit({
    schoolId: null,
    actorUserId: session.user.id,
    action: "superuser.appadmin.appoint",
    targetType: "User",
    targetId: user.id,
    meta: { email },
  });

  return { ok: true };
}

/**
 * Flips the flag off. No last-one guard, matching the CLI: an installation
 * with no app admin still runs — the bank is simply not being curated. The
 * operator can also dismiss themselves harmlessly; their own gate is the
 * superuser flag, not this one.
 */
export async function dismissAppAdmin(
  session: ActiveContext,
  userId: string,
): Promise<{ ok: boolean; errorKey?: TranslationKey }> {
  assertSuperuser(session);

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, isAppAdmin: true, email: true },
  });
  if (!user || !user.isAppAdmin) return { ok: false, errorKey: "root.contentTeamNotAMember" };

  await db.user.update({ where: { id: user.id }, data: { isAppAdmin: false } });

  await audit({
    schoolId: null,
    actorUserId: session.user.id,
    action: "superuser.appadmin.dismiss",
    targetType: "User",
    targetId: user.id,
    meta: { email: user.email },
  });

  return { ok: true };
}

/** The delegates the removal transaction touches — see school-record.ts. */
type RemovalTx = {
  school: { updateMany(args: unknown): Promise<{ count: number }> };
  invite: { updateMany(args: unknown): Promise<unknown> };
  schoolRecord: { createMany(args: unknown): Promise<unknown> };
  membership: { updateMany(args: unknown): Promise<unknown> };
  enrollment: { updateMany(args: unknown): Promise<unknown> };
  guardianship: { updateMany(args: unknown): Promise<unknown> };
  jobPosting: { updateMany(args: unknown): Promise<unknown> };
  enquiry: { updateMany(args: unknown): Promise<unknown> };
  schoolSiteVersion: { updateMany(args: unknown): Promise<unknown> };
  schoolSite: { updateMany(args: unknown): Promise<unknown> };
};

type RestoreTx = {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
  schoolRecord: { deleteMany(args: unknown): Promise<{ count: number }> };
  user: { updateMany(args: unknown): Promise<{ count: number }> };
  membership: { updateMany(args: unknown): Promise<{ count: number }> };
  enrollment: { updateMany(args: unknown): Promise<{ count: number }> };
};

/**
 * Written onto every certificate a removal mints, and the marker `restoreSchool`
 * uses to take back exactly those and no other — an organic leaver's
 * certificate never carries it. One constant so the two can never drift.
 */
const REMOVAL_NOTE = "The school was removed from this Shalaghar installation.";

/**
 * Takes a school off the installation.
 *
 * REMOVED, NOT DELETED. A hard delete cascades through everything the school
 * owns — including every SchoolRecord it ever issued, which is the one document
 * a pupil is supposed to carry away. So removal is the departure machinery from
 * school-record.ts run for the whole roll at once: every pupil still on it gets
 * a leaving certificate with their snapshot figures, every membership gets its
 * `leftAt`, and the school itself gets `removedAt` and drops out of every
 * listing, join code and switcher.
 *
 * THE CHILDREN KEEP THEIR ACCOUNTS. A User belongs to no school; what ends here
 * is the membership, exactly as it does for a pupil who transfers. Their
 * certificate, report cards and badges stay reachable through the same
 * user-keyed policies every alumnus already relies on (see CHILD-PORTABLE in
 * gen-rls.ts).
 *
 * ONE TRANSACTION for the roll, for the same reason recordDeparture is one: a
 * membership ended without its certificate is a child who vanished with nothing
 * to show for their years. `removedAt` is claimed first inside it, with the
 * roll's own stamp (TA-361): if anything fails the school is left fully intact
 * and the operation can simply be pressed again, and a second press while the
 * first runs is refused rather than re-stamping the school.
 */
export async function removeSchool(
  session: ActiveContext,
  schoolId: string,
): Promise<{ ok: boolean; errorKey?: TranslationKey }> {
  assertSuperuser(session);

  const school = await db.school.findUnique({
    where: { id: schoolId },
    select: { id: true, name: true, removedAt: true },
  });
  if (!school) return { ok: false, errorKey: "root.noSuchSchool" };
  if (school.removedAt) return { ok: false, errorKey: "root.schoolWasRemoved" };

  const leftAt = new Date();

  const counts = await withSchoolAccess(session, schoolId, async () => {
    const roll = await db.membership.findMany({
      where: { schoolId, leftAt: null },
      select: { id: true, userId: true, role: true, gradeLevel: true, joinedAt: true },
    });
    const students = roll.filter((m) => m.role === "STUDENT");

    // Snapshot figures for every certificate in two GROUP BYs, not two queries
    // per child — the same counts recordDeparture takes, taken once for the roll.
    const [attendance, reportCards] = await Promise.all([
      db.attendanceRecord.groupBy({
        by: ["studentMembershipId", "status"],
        where: { schoolId, studentMembershipId: { in: students.map((s) => s.id) } },
        _count: { _all: true },
      }),
      db.reportCard.groupBy({
        by: ["studentMembershipId"],
        where: {
          schoolId,
          status: "PUBLISHED",
          studentMembershipId: { in: students.map((s) => s.id) },
        },
        _count: { _all: true },
      }),
    ]);

    const marked = new Map<string, number>();
    const present = new Map<string, number>();
    for (const row of attendance) {
      const id = row.studentMembershipId;
      marked.set(id, (marked.get(id) ?? 0) + row._count._all);
      // LATE COUNTS AS PRESENT, matching every other attendance figure here.
      if (row.status === "PRESENT" || row.status === "LATE") {
        present.set(id, (present.get(id) ?? 0) + row._count._all);
      }
    }
    const cards = new Map(reportCards.map((r) => [r.studentMembershipId, r._count._all]));

    const removed = await db.$tenantTransaction(async (tx: unknown) => {
      const t = tx as RemovalTx;
      // TA-361: the flag is claimed FIRST and in the same transaction as the roll, with the same stamp, by a write
      // conditional on the school not being removed yet. A second press (two tabs, the single button and the bulk
      // bar, two operators) waits on this row until the first commits, then finds the flag set and writes nothing,
      // so the school and its roll can never carry two different stamps and Restore always finds its undo list.
      const claimed = await t.school.updateMany({ where: { id: schoolId, removedAt: null }, data: { removedAt: leftAt } });
      if (claimed.count === 0) return false;

      // TA-174: a removed school takes nobody in. Its pending invitations are withdrawn with the roll, so a link
      // mailed last week cannot make an ACTIVE member of a school that is on no listing (acceptance refuses a removed
      // school too). Restore does not bring them back: the office invites again.
      await t.invite.updateMany({ where: { schoolId, status: "PENDING" }, data: { status: "REVOKED" } });

      // `skipDuplicates` is what makes re-running safe: a pupil whose departure
      // was already recorded keeps the certificate that was written then.
      await t.schoolRecord.createMany({
        data: students.map((s) => ({
          schoolId,
          studentUserId: s.userId,
          studentMembershipId: s.id,
          schoolName: school.name,
          gradeLevel: s.gradeLevel,
          joinedAt: s.joinedAt,
          leftAt,
          reason: "LEFT",
          destination: null,
          note: REMOVAL_NOTE,
          attendanceMarked: marked.get(s.id) ?? 0,
          attendancePresent: present.get(s.id) ?? 0,
          reportCardCount: cards.get(s.id) ?? 0,
          issuedByMembershipId: null,
        })),
        skipDuplicates: true,
      });

      // REMOVED rather than deleted, as cohort.ts does it, so last term's marks
      // still have a class to belong to. Stamped with the removal moment —
      // the same instant every membership gets — which is both the house
      // style (cohort and promotion stamp too) and what lets `restoreSchool`
      // revive exactly these enrolments and no organically-removed one.
      await t.enrollment.updateMany({
        where: { schoolId, status: "ACTIVE" },
        data: { status: "REMOVED", removedAt: leftAt },
      });

      // Staff and pupils alike: everybody's post at this school has ended.
      await t.membership.updateMany({
        where: { schoolId, leftAt: null },
        data: { leftAt },
      });

      // The school's stand-in guardianships end with the school, the same rule
      // recordDeparture applies per pupil: a teacher is guardian of a pupil
      // they teach, never of an alumnus. Family guardianships deliberately
      // survive — they are what keeps each child's record reachable to their
      // own parents after the school is gone.
      await t.guardianship.updateMany({
        where: { studentSchoolId: schoolId, relation: "SCHOOL", status: "ACTIVE" },
        data: { status: "REVOKED" },
      });

      // The school leaves the marketplace with the same stamp. This is not
      // just tidiness: JobPosting's global-read clause is `status = 'OPEN'`
      // and DELIBERATELY does not check the school (a policy pair that
      // reference each other is infinite recursion — see gen-rls.ts), so
      // closing here is what actually takes a removed school's vacancies off
      // every teacher's board. Enquiries close with the same stamp: the desk
      // that would have answered them has just stopped existing, and an
      // OPEN thread nobody can ever answer is a promise the platform would
      // be making on behalf of nobody. Restore reopens neither — a vacancy
      // is timely, and a school that returns can post and answer afresh.
      await t.jobPosting.updateMany({
        where: { schoolId, status: "OPEN" },
        data: { status: "CLOSED", closedAt: leftAt },
      });
      await t.enquiry.updateMany({
        where: { schoolId, status: "OPEN" },
        data: { status: "CLOSED", closedAt: leftAt },
      });

      // TA-228: the school's public website comes down with it (Unpublish's own writes, site-publish.ts takeDown), so
      // its pages, its enquiry form and the pictures a live version made public stop being served. The versions and
      // the domain are kept: restoreSchool leaves the site unpublished for the office to publish again.
      await t.schoolSiteVersion.updateMany({
        where: { schoolId, liveAt: { not: null } },
        data: { liveAt: null },
      });
      await t.schoolSite.updateMany({
        where: { schoolId },
        data: { publishedVersionId: null },
      });
      return true;
    });

    return removed ? { members: roll.length, certificates: students.length } : null;
  });

  if (!counts) return { ok: false, errorKey: "root.schoolWasRemoved" };

  await audit({
    schoolId: null,
    actorUserId: session.user.id,
    action: "superuser.school.remove",
    targetType: "School",
    targetId: schoolId,
    meta: { schoolId, name: school.name, ...counts },
  });

  return { ok: true };
}

/**
 * Puts a removed school back.
 *
 * THE REMOVAL MOMENT IS THE UNDO LIST. `removeSchool` stamps one timestamp —
 * `School.removedAt` — onto every membership it closes and every enrolment it
 * removes, and writes `REMOVAL_NOTE` onto every certificate it mints. So the
 * restore needs no bookkeeping table: everything carrying exactly that stamp
 * is the removal's work and comes back; everything else — the pupil who left
 * in June with a real certificate, the enrolment a teacher ended by hand — is
 * somebody's decision and stays exactly as they left it.
 *
 * STAND-INS ARE REBUILT, NOT REVIVED. The removal revoked the school-relation
 * guardianships, and Guardianship carries no revocation stamp — but reviving
 * old rows would be wrong anyway: the right stand-in is whoever teaches the
 * child NOW, and `syncStandinGuardian` already computes that from scratch.
 * Reconcile, don't choreograph — the rule that file wrote down.
 *
 * Schools removed before enrolment stamping existed restore their people but
 * not their class lists — the counts in the audit row say so honestly, and
 * the admin re-enrols from the class pages.
 *
 * A PLAN PRICE OF THE SCHOOL'S OWN THAT NO LONGER STANDS IS TAKEN OFF (decision
 * 0012, point 18 and invariant 5). While the school was removed our price for a
 * plan may have moved under its own setting, which nothing judged then. At the
 * restore each of its settings is judged against our prices under the plans'
 * lock, and one that no longer stands against our price is taken off, so that
 * the school has our price for that plan (takeOffPlanPricesAtRestore in
 * school-terms.ts, the one writer of those settings); the answer names the plans.
 *
 * A PUPIL WHO IS ON ANOTHER SCHOOL'S ROLL NOW STAYS LEFT. Each pupil whose
 * place the removal closed is asked for by the test the intake and the
 * admission ask (onAnotherRoll in pen.ts): one who is on another school's roll
 * now keeps the place left, the removal's certificate and the closed class
 * places, and the answer and the restore's row say how many.
 */
/**
 * MANY SCHOOLS, ONE PRESS, TWO DOORS — the same two the single-school page
 * has. Removal is the flag that turns a roll into leavers and can be put
 * back; erasure is the shredder. Each school goes through the door it would
 * have gone through alone, so every refusal, audit row and cascade is the
 * one already proven for one; this only loops, and reports per school.
 */
export type BulkOutcome = { done: number; failed: { id: string; name: string | null; errorKey: TranslationKey }[] };

/** How many schools one bulk press may take (TA-594: past it, the press says so). */
const BULK_SCHOOLS_MAX = 100;

export async function removeSchools(session: ActiveContext, schoolIds: string[]): Promise<BulkOutcome> {
  assertSuperuser(session);
  const chosen = [...new Set(schoolIds)];
  const ids = chosen.slice(0, BULK_SCHOOLS_MAX);
  const names = new Map((await db.school.findMany({ where: { id: { in: chosen } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
  // TA-594: every school past the limit is named in the failures with the limit's sentence, never dropped in silence.
  const out: BulkOutcome = { done: 0, failed: chosen.slice(BULK_SCHOOLS_MAX).map((id) => ({ id, name: names.get(id) ?? null, errorKey: "root.bulkTooMany" as const })) };
  for (const id of ids) {
    const result = await removeSchool(session, id);
    if (result.ok) out.done++;
    else out.failed.push({ id, name: names.get(id) ?? null, errorKey: result.errorKey ?? "root.noSuchSchool" });
  }
  return out;
}

/**
 * The bulk shredder's gate is the COUNT, typed: "DELETE 3" for three
 * schools. Checked here rather than only in the dialog, because a POST is
 * its own entry point; each school's own name gate is then satisfied from
 * the row, since the operator has already said, in words, how many go.
 */
export async function deleteSchoolsEntirely(
  session: ActiveContext,
  schoolIds: string[],
  confirmPhrase: string,
): Promise<BulkOutcome & { ok: boolean; errorKey?: TranslationKey }> {
  assertSuperuser(session);
  const ids = [...new Set(schoolIds)];
  if (ids.length === 0) return { ok: false, errorKey: "root.noSuchSchool", done: 0, failed: [] };
  // TA-594: more than the limit is refused whole, by the limit, rather than erasing the first hundred and calling the
  // operator's typed count the wrong phrase.
  if (ids.length > BULK_SCHOOLS_MAX) return { ok: false, errorKey: "root.bulkTooMany", done: 0, failed: [] };
  if (confirmPhrase.trim().toUpperCase() !== `DELETE ${ids.length}`) {
    return { ok: false, errorKey: "root.bulkDeleteMismatch", done: 0, failed: [] };
  }
  const rows = await db.school.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const names = new Map(rows.map((s) => [s.id, s.name]));
  const out: BulkOutcome = { done: 0, failed: [] };
  for (const id of ids) {
    const name = names.get(id);
    if (!name) {
      out.failed.push({ id, name: null, errorKey: "root.noSuchSchool" });
      continue;
    }
    const result = await deleteSchoolEntirely(session, id, name);
    if (result.ok) out.done++;
    else out.failed.push({ id, name, errorKey: result.errorKey ?? "root.noSuchSchool" });
  }
  return { ok: out.failed.length === 0, ...out };
}

export async function restoreSchool(
  session: ActiveContext,
  schoolId: string,
): Promise<{ ok: boolean; errorKey?: TranslationKey; planPricesReset?: ("STUDENT" | "TEACHER")[]; pupilsOnOtherRolls?: number; atCollege?: true }> {
  assertSuperuser(session);

  const school = await db.school.findUnique({
    where: { id: schoolId },
    select: { id: true, name: true, removedAt: true, kind: true },
  });
  if (!school) return { ok: false, errorKey: "root.noSuchSchool" };
  const removedAt = school.removedAt;
  if (!removedAt) return { ok: false, errorKey: "root.schoolNotRemoved" };

  const counts = await withSchoolAccess(session, schoolId, async () => {
    const ended = await db.membership.findMany({
      where: { schoolId, leftAt: removedAt },
      select: { id: true, role: true, userId: true },
    });
    // A pupil who is on another school's roll now stays as the removal left them: the place left, the removal's
    // certificate standing, the class places closed, no stand-in guardian. The test is the one the intake and the
    // admission ask before they bring a pupil over (onAnotherRoll, pen.ts), each pupil's other places read in turn.
    const staysLeft: string[] = [];
    for (const membership of ended) {
      if (membership.role === "STUDENT" && (await onAnotherRoll(schoolId, membership.userId))) staysLeft.push(membership.id);
    }
    const revived = ended.filter((membership) => !staysLeft.includes(membership.id));
    // With nobody staying left the three writes are filtered as they always were.
    const others = staysLeft.length > 0 ? { notIn: staysLeft } : undefined;

    const result: { members: number; certificates: number; enrollments: number; pupilsOnOtherRolls?: number } = {
      members: revived.length,
      certificates: 0,
      enrollments: 0,
      // In the answer and in the restore's row only where there is one, so that a restore with none reads as before.
      ...(staysLeft.length > 0 ? { pupilsOnOtherRolls: staysLeft.length } : {}),
    };
    await db.$tenantTransaction(async (tx: unknown) => {
      const t = tx as RestoreTx;
      // ONE ORDER OF A PERSON'S ROWS: the accounts' rows first, in the order of their ids, and only then the leaving
      // records and the places, as a joining of two accounts takes the accounts' rows before the places
      // (account-merge.ts), so that neither waits on the other in a circle. The account of every place the restore
      // reopens is taken, whatever the place's role. The lock holds off every other writer of an account's row and no
      // row that only names the account.
      const accounts = [...new Set(revived.map((membership) => membership.userId))];
      if (accounts.length > 0) await t.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ANY(${accounts}::text[]) ORDER BY "id" COLLATE "C" FOR NO KEY UPDATE`;
      const pupils = [...new Set(revived.filter((membership) => membership.role === "STUDENT" || membership.role === "ALUMNUS").map((membership) => membership.userId))];
      result.certificates = (
        await t.schoolRecord.deleteMany({
          where: { schoolId, leftAt: removedAt, note: REMOVAL_NOTE, ...(others ? { OR: [{ studentMembershipId: null }, { studentMembershipId: others }] } : {}) },
        })
      ).count;
      await t.membership.updateMany({
        where: { schoolId, leftAt: removedAt, ...(others ? { id: others } : {}) },
        data: { leftAt: null },
      });
      // The marks of the accounts with no date of birth whose student's place or former pupil's row stands again here,
      // on the roll or paused, stated with the reopening: under eighteen. The writer of the mark, called below for each
      // revived account with no date of birth, marks each as the rule has it (under-eighteen.ts).
      if (pupils.length > 0) {
        await t.user.updateMany({
          where: { id: { in: pupils }, birthdate: null, memberships: { some: { schoolId, leftAt: null, role: { in: ["STUDENT", "ALUMNUS"] }, status: { in: ["ACTIVE", "SUSPENDED"] } } } },
          data: { isMinor: true },
        });
      }
      result.enrollments = (
        await t.enrollment.updateMany({
          where: { schoolId, status: "REMOVED", removedAt, ...(others ? { studentMembershipId: others } : {}) },
          data: { status: "ACTIVE", removedAt: null },
        })
      ).count;
    });

    // Every revived pupil gets the stand-in reconciler, which puts a school
    // guardian back only where no family holds one — the ordinary rule.
    for (const membership of revived) {
      if (membership.role !== "STUDENT") continue;
      await syncStandinGuardian({
        schoolId,
        studentMembershipId: membership.id,
        actorUserId: session.user.id,
      });
    }

    // The marks stored on the revived accounts with no date of birth follow the rule once their places stand again.
    const undated = await db.user.findMany({ where: { id: { in: [...new Set(revived.map((membership) => membership.userId))] }, birthdate: null }, select: { id: true } });
    await storedMarkFollows("superuser.school.restore", undated.map((account) => account.id));

    return result;
  });

  // The flag comes off LAST — the mirror of removal, which flags last too. A
  // restore that fails midway leaves the school still marked removed, so the
  // operator can simply run it again: every predicate above keys on the stamp
  // and is idempotent, and nothing here checks the flag once inside. The last
  // step is one transaction: the school's own plan prices judged against ours
  // under the plans' lock, one that no longer stands taken off, then the flag,
  // then the restore's row, the writes compared and set on the stamp read
  // above, so that a second restore, or a removal since, writes nothing.
  let named: ("STUDENT" | "TEACHER")[] = [];
  try {
    await db.$tenantTransaction(async (tx: unknown) => {
      const prices = await takeOffPlanPricesAtRestore(tx, session, schoolId, removedAt);
      const flag = await (tx as typeof db).school.updateMany({ where: { id: schoolId, removedAt }, data: { removedAt: null } });
      if (flag.count !== 1) throw new RemovalMovedOn();
      await audit(
        {
          schoolId: null,
          actorUserId: session.user.id,
          action: "superuser.school.restore",
          targetType: "School",
          targetId: schoolId,
          meta: { schoolId, name: school.name, ...counts, ...(prices.takenOff.length > 0 ? { planPricesReset: prices.takenOff.map((p) => p.plan) } : {}) },
        },
        tx as AuditTx,
      );
      named = prices.named;
    });
  } catch (error) {
    if (!(error instanceof RemovalMovedOn)) throw error;
    // Nothing was written: a second restore met the first, or the school was removed again since this one began.
    const now = await db.school.findUnique({ where: { id: schoolId }, select: { removedAt: true } });
    return { ok: false, errorKey: now && !now.removedAt ? "root.schoolNotRemoved" : "root.didNotWork" };
  }

  return {
    ok: true,
    ...(named.length > 0 ? { planPricesReset: named } : {}),
    ...(counts.pupilsOnOtherRolls ? { pupilsOnOtherRolls: counts.pupilsOnOtherRolls, ...(isCollegeKind(school.kind) ? { atCollege: true as const } : {}) } : {}),
  };
}

/**
 * The operator's mark on a school: somebody has checked that it is real.
 *
 * WHAT THE MARK OPENS (decision 0013, rule 1): bringing over, by PEN and date
 * of birth, a pupil who has an account from another school (`mayBringOver` in
 * pen.ts); and setting, changing or removing the date of birth, the legal name
 * or the PEN of a person who is or was at another school or college here, or who has
 * a child at one (`uncheckedSchoolRefusal` in unchecked-school.ts). The
 * security assessment of 2026-09-24 put the check in; nothing in the app could
 * set the mark until this.
 *
 * WITHDRAWING IS THE SAME DOOR, the other way, for a mark given by mistake.
 * It ends nothing: pupils already brought over keep their memberships, and a
 * pupil returning to a school that already knew them needs no mark at all.
 *
 * A school already in the state asked for is left as it is, first stamp and
 * all, and no second audit row is written: the press was harmless and the
 * log says what changed, not what was pressed. A removed school is refused,
 * since every door that would grow it again is shut until it is restored.
 *
 * THE MARK ALSO DECIDES WHICH STAFF POSTS COUNT (decision 0012's amendment to point 32, clause (g)): a staff post at a
 * checked school, held or left, counts for everyone, so that a person with no date of birth on record who holds one, or
 * has left one, is read as an adult; a post at a school that is not checked does not count as making a person an adult
 * where no date of birth is on record, if that person is or was at another school or college here, or has a child at
 * one. So giving the mark, and withdrawing it, writes again the mark stored on each account that holds or has left a
 * staff post at the school and has no date of birth on record (marksOfStaffAt in under-eighteen.ts), straight after the
 * mark's own row in the log and before the numbers move. That read goes under the school's own binding and records no
 * visit, and nothing it meets stops the check.
 *
 * The mark itself is on the School table, one of the two the superuser flag opens. Giving it also moves the PENs the
 * school kept on its own records onto its pupils' accounts (decision 0013; moveKeptPens), which reads inside the school:
 * that goes through withSchoolAccess, and so records the operator's visit (decision 0009).
 */
export async function setSchoolVerified(
  session: ActiveContext,
  schoolId: string,
  verified: boolean,
): Promise<{ ok: boolean; errorKey?: TranslationKey; moved?: number; leftOut?: KeptPenLine[]; moveFailed?: boolean; atCollege?: boolean }> {
  assertSuperuser(session);

  const school = await db.school.findUnique({
    where: { id: schoolId },
    select: { id: true, name: true, removedAt: true, verifiedAt: true, kind: true },
  });
  if (!school) return { ok: false, errorKey: "root.noSuchSchool" };
  if (school.removedAt) return { ok: false, errorKey: "root.schoolWasRemoved" };
  if (Boolean(school.verifiedAt) === verified) return { ok: true };

  // Written on the condition, in the write itself, that the school has not been removed and the mark is not yet as asked.
  const { count } = await db.school.updateMany({ where: { id: schoolId, removedAt: null, verifiedAt: verified ? null : { not: null } }, data: { verifiedAt: verified ? new Date() : null } });
  if (count === 0) {
    // Nothing was written: the mark was already as asked, or the school has been removed since it was read, which is refused as above.
    const now = await db.school.findUnique({ where: { id: schoolId }, select: { removedAt: true } });
    return now?.removedAt ? { ok: false, errorKey: "root.schoolWasRemoved" } : { ok: true };
  }

  await audit({
    schoolId: null,
    actorUserId: session.user.id,
    action: verified ? "superuser.school.verify" : "superuser.school.unverify",
    targetType: "School",
    targetId: schoolId,
    meta: { schoolId, name: school.name },
  });

  // The mark also decides whether a staff post at the school counts (the header above): the marks stored on the accounts
  // that hold or have left one and have no date of birth are written again, straight after the mark's row and before the
  // numbers move. Nothing it meets stops the check.
  await marksOfStaffAt(schoolId);

  // The numbers the school kept on its own records move after the mark and its row, and before the school is told.
  const move = verified ? await moveKeptPens(session, schoolId, school.name, isCollegeKind(school.kind)) : null;

  if (verified) await tellSchoolVerified(session, schoolId, school.name, isCollegeKind(school.kind));

  // At a college the answer says so, so that its words name the college and its students.
  return { ok: true, ...(move ?? {}), ...(move && isCollegeKind(school.kind) ? { atCollege: true } : {}) };
}

/**
 * The pupils of a checked school whose record holds a PEN that is not on their account (decision 0013), named and never
 * numbered, for the operator's page and door of the school, when the operator opens the list: read inside the school, so
 * through withSchoolAccess, which records the operator's visit (decision 0009). At a school not checked it names nobody and
 * reads nothing.
 */
export async function keptBackAt(session: ActiveContext, schoolId: string, checked: boolean) {
  if (!checked) return [];
  return withSchoolAccess(session, schoolId, () => keptBackPupils(session, schoolId));
}

/** A pupil's place on the roll: a STUDENT row not left, ACTIVE or SUSPENDED. */
const stillOnRoll = (m: { role: string; status: string; leftAt: Date | null }) => m.role === "STUDENT" && m.leftAt === null && (m.status === "ACTIVE" || m.status === "SUSPENDED");

/**
 * AT THE CHECK (decision 0013): the PENs a school kept on its own records while it was not checked go onto its pupils'
 * accounts. Each record that holds a number and whose pupil is still on the roll (a STUDENT row not left, ACTIVE or
 * SUSPENDED) moves where the account holds no PEN, no other account holds the number and no record of another pupil of
 * the school holds it, through assignPen on the condition, in the write itself, that the account still holds none and
 * has not been joined into another. Every other number stays where it is and is listed with the reason it was kept back,
 * by the pupil's name and code and never the number; one where the account already holds that same number is neither.
 * The mark is read again first, and nothing moves where it is no longer set. Pupil by pupil, the place read again just
 * before the write, that read and each number's write in a try of its own, the others going on, a place that cannot be
 * read again kept back as not written; after each number moved, one log row at the school, with no actor and no address.
 * A failure of the reads before the pupils' own, of the mark, the records or the accounts that hold their numbers, moves
 * nothing and the answer says so. Each admin is told where something was left out.
 */
async function moveKeptPens(session: ActiveContext, schoolId: string, schoolName: string, college: boolean): Promise<{ moved: number; leftOut: KeptPenLine[]; moveFailed?: boolean }> {
  try {
    return await withSchoolAccess(session, schoolId, async () => {
      // The mark is read again, before anything else: where it is no longer set, nothing moves.
      if (!(await schoolMark(schoolId)).checked) return { moved: 0, leftOut: [] };
      const records = await db.pupilRecord.findMany({
        where: { schoolId, penNumber: { not: null } },
        select: { studentMembershipId: true, penNumber: true, student: { select: { userId: true, role: true, status: true, leftAt: true, studentCode: true, user: { select: { name: true, preferredName: true, penNumber: true } } } } },
        orderBy: { student: { user: { name: "asc" } } },
      });
      const shared = new Map<string, number>();
      for (const r of records) shared.set(r.penNumber!, (shared.get(r.penNumber!) ?? 0) + 1);
      const holders = new Map((await db.user.findMany({ where: { penNumber: { in: [...shared.keys()] } }, select: { id: true, penNumber: true } })).map((u) => [u.penNumber!, u.id]));
      let moved = 0;
      const leftOut: KeptPenLine[] = [];
      for (const r of records) {
        const pen = r.penNumber!;
        const pupil = r.student;
        if (pupil.user.penNumber === pen) continue;
        const line = (reason: KeptPenReason, left = pupil.leftAt !== null): KeptPenLine => ({ membershipId: r.studentMembershipId, name: pupil.user.preferredName ?? pupil.user.name, studentCode: pupil.studentCode, left, reason });
        const onRoll = stillOnRoll(pupil);
        const holder = holders.get(pen);
        const reason: KeptPenReason | null = pupil.leftAt !== null ? "LEFT" : !onRoll ? "NOT_ON_ROLL" : pupil.user.penNumber ? "ACCOUNT_HOLDS_ANOTHER" : holder && holder !== pupil.userId ? "HELD_ELSEWHERE" : (shared.get(pen) ?? 0) > 1 ? "SHARED_HERE" : null;
        if (reason) {
          leftOut.push(line(reason));
          continue;
        }
        // The place is read again just before the write: a pupil who has left the roll since the records were read is kept back
        // as left, and one whose place is no longer on the roll, though it has not been left, as that. That read stands in a try
        // of its own, as each write does: a place that cannot be read again is kept back as not written, the others going on.
        let placeNow: { role: string; status: string; leftAt: Date | null } | null;
        try {
          placeNow = await db.membership.findUnique({ where: { id: r.studentMembershipId }, select: { role: true, status: true, leftAt: true } });
        } catch (error) {
          console.error("[superuser] a kept PEN's place could not be read again at the check", { schoolId, membershipId: r.studentMembershipId, error: error instanceof Error ? error.name : "unknown" });
          leftOut.push(line("COULD_NOT_WRITE"));
          continue;
        }
        if (!placeNow || !stillOnRoll(placeNow)) {
          const left = placeNow ? placeNow.leftAt !== null : false;
          leftOut.push(line(left ? "LEFT" : "NOT_ON_ROLL", left));
          continue;
        }
        try {
          await assignPen(pupil.userId, pen, { holds: null });
        } catch (error) {
          console.error("[superuser] a kept PEN could not be moved at the check", { schoolId, membershipId: r.studentMembershipId, error: error instanceof RuleRefusal ? error.key : error instanceof Error ? error.name : "unknown" });
          leftOut.push(line("COULD_NOT_WRITE"));
          continue;
        }
        moved += 1;
        await audit({ schoolId, actorUserId: null, action: "pen.movedAtCheck", targetType: "Membership", targetId: r.studentMembershipId, withoutAddress: true });
      }
      if (leftOut.length > 0) {
        // The admins' read and their notices stand in a try of their own, so that the answer is the move's own count and list.
        try {
          const admins = await db.membership.findMany({ where: { schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null }, select: { userId: true }, distinct: ["userId"] });
          for (const admin of admins) {
            try {
              await notify({
                userId: admin.userId,
                schoolId,
                kind: "SYSTEM",
                titleKey: college ? "notifTitle.pensKeptBackCollege" : "notifTitle.pensKeptBack",
                titleVars: { school: schoolName },
                bodyKey: leftOut.length === 1 ? (college ? "notifBody.pensKeptBackCollegeOne" : "notifBody.pensKeptBackOne") : college ? "notifBody.pensKeptBackCollege" : "notifBody.pensKeptBack",
                bodyVars: { count: leftOut.length },
                url: "/admin/records?keptBack=1",
              });
            } catch (error) {
              console.error("[superuser] an admin was not told of the PENs kept back at the check", { schoolId, error: error instanceof Error ? error.name : "unknown" });
            }
          }
        } catch (error) {
          console.error("[superuser] the admins could not be told of the PENs left out at the check", { schoolId, error: error instanceof Error ? error.name : "unknown" });
        }
      }
      return { moved, leftOut };
    });
  } catch (error) {
    console.error("[superuser] the kept PENs could not be read at the check", { schoolId, error: error instanceof Error ? error.name : "unknown" });
    return { moved: 0, leftOut: [], moveFailed: true };
  }
}

/**
 * The school hears that it was checked: every active admin and head gets one
 * notification ("Shalaghar has checked <school>"), naming two things the check
 * decides: bringing over, by PEN and date of birth, a pupil who has an account
 * from another school, and, by decision 0013, rule 1, setting, changing or
 * removing the date of birth, the legal name or the PEN of a person who is or
 * was at another school or college here, or who has a child at one; a college's
 * in its own words. Its link is by the person's place at the school: an admin's
 * opens the office's intake page, where a pupil is brought over, which opens
 * for an admin alone; a head with no admin's place there is linked to the
 * records page, which opens for both; a person who holds both places gets the
 * admin's link. Bound to the school as the operator, because a Notification
 * row lives inside the tenant fence and the memberships do too; nothing of
 * the school is read but who its office is. Withdrawing the mark tells
 * nobody — it is a correction of the operator's own record. Best-effort:
 * a notification that fails to write must not undo the mark.
 */
async function tellSchoolVerified(session: ActiveContext, schoolId: string, schoolName: string, college: boolean): Promise<void> {
  try {
    await asOperatorIn(session, schoolId, async () => {
      const office = await db.membership.findMany({
        where: { schoolId, role: { in: ["ADMIN", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null },
        select: { userId: true, role: true },
      });
      // One notice a person. Each link is written as a notice's own `url`, as the phone reads the server's notice links.
      const admins = new Set(office.filter((member) => member.role === "ADMIN").map((member) => member.userId));
      for (const userId of new Set(office.map((member) => member.userId))) {
        const link = admins.has(userId) ? { url: "/admin/intake" } : { url: "/admin/records" };
        await notify({
          userId,
          schoolId,
          kind: "SYSTEM",
          titleKey: "notifTitle.schoolVerified",
          titleVars: { school: schoolName },
          bodyKey: college ? "notifBody.collegeVerified" : "notifBody.schoolVerified",
          bodyVars: { school: schoolName },
          ...link,
          meta: { event: "school.verified" },
        });
      }
    });
  } catch (error) {
    console.error("[superuser] school.verified notification failed", error instanceof Error ? error.message : error);
  }
}

/**
 * Invites somebody to be an administrator of a school.
 *
 * THE ONLY WAY A SCHOOL GETS ITS FIRST ADMIN, which is why Invite is the second
 * superuser table. Note what this does NOT do: it does not create the user, set
 * their password, or make them a member. It writes an invitation, and the person
 * accepts it themselves through the ordinary `/invite/[token]` flow. An operator
 * who could mint memberships directly could give themselves one.
 *
 * `createdByMembershipId` is null, which is correct and slightly unusual: a
 * superuser has no membership anywhere. The audit log carries who it really was.
 *
 * THE MAIL. Sent here, after the row, unless `input.mail` is "after-commit":
 * a caller holding this step inside a transaction (the operator's onboarding)
 * cannot send a mail that may need rolling back, so it gets the mail handed
 * back in the result and sends it through `sendAdminInviteMail` once the
 * transaction has committed.
 */
export type AdminInviteMail = { to: string; url: string; schoolName: string; /** The school's language, for an address with no account yet. */ schoolLocale: string };

export async function sendAdminInviteMail(mail: AdminInviteMail): Promise<void> {
  await sendTeacherInvite(mail.to, mail.url, mail.schoolName, null, await localeForAddress(mail.to, mail.schoolLocale));
}

export async function inviteAdmin(
  session: ActiveContext,
  schoolId: string,
  input: { email: string; name?: string | null; role?: "ADMIN" | "PRINCIPAL"; mail?: "now" | "after-commit" },
  client: Tx = db,
): Promise<{ ok: boolean; errorKey?: TranslationKey; mail?: AdminInviteMail }> {
  assertSuperuser(session);

  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, errorKey: "root.emailLooksWrong" };
  }
  // NOT THEMSELVES. The invitation is the one door into a school's admin
  // seat that the operator holds the key to, and an operator who could
  // address it to their own account would be minting themselves a
  // membership in two clicks — exactly what "no membership is created here"
  // below exists to prevent. Refused by address, the only identity an
  // invitation carries. (The sentence is the generic refusal: a dedicated
  // one needs the three dictionaries.)
  const own = session.user.email?.trim().toLowerCase();
  if (own && own === email) return { ok: false, errorKey: "root.didNotWork" };

  const school = await client.school.findUnique({
    where: { id: schoolId },
    select: { id: true, name: true, removedAt: true, locale: true },
  });
  if (!school) return { ok: false, errorKey: "root.noSuchSchool" };
  // A removed school must not quietly grow a new administrator.
  if (school.removedAt) return { ok: false, errorKey: "root.schoolWasRemoved" };

  const role = input.role ?? "ADMIN";

  const already = await client.invite.findFirst({
    where: { schoolId, email, status: "PENDING" },
    select: { id: true },
  });
  if (already) return { ok: false, errorKey: "root.inviteAlreadyWaiting" };

  const token = generateToken();
  await client.invite.create({
    data: {
      schoolId,
      role,
      email,
      name: input.name || null,
      tokenHash: hashToken(token),
      // Deliberately null: whoever runs the server is a member of no school.
      createdByMembershipId: null,
      expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000),
    },
  });

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const mail: AdminInviteMail = { to: email, url: `${appUrl}/invite/${token}`, schoolName: school.name, schoolLocale: school.locale };
  if (input.mail !== "after-commit") await sendAdminInviteMail(mail);

  // TWICE, ON PURPOSE. The unattributed row is the operator's own record and
  // is what /root/audit lists; the row bound to the school is what puts "the
  // Shalaghar team invited an administrator" in THAT school's Safety Centre —
  // the same standing as a takedown or a suspension. Until it was written the
  // school could not see the one operator action that hands out its keys.
  const tx = client === db ? undefined : client;
  await audit(
    {
      schoolId: null,
      actorUserId: session.user.id,
      action: "superuser.invite.admin",
      targetType: "School",
      targetId: schoolId,
      meta: { schoolId, email, role },
    },
    tx,
  );
  await audit(
    {
      schoolId,
      actorUserId: session.user.id,
      action: "superuser.invite.admin",
      targetType: "School",
      targetId: schoolId,
      meta: { email, role },
    },
    tx,
  );

  return input.mail === "after-commit" ? { ok: true, mail } : { ok: true };
}

/** Pending admin/principal invitations for one school. */
export async function listAdminInvites(session: ActiveContext, schoolId: string) {
  assertSuperuser(session);
  return db.invite.findMany({
    where: { schoolId, role: { in: ["ADMIN", "PRINCIPAL"] } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      status: true,
      createdAt: true,
      expiresAt: true,
    },
    take: 50,
  });
}

export async function revokeInvite(
  session: ActiveContext,
  inviteId: string,
): Promise<{ ok: boolean; errorKey?: TranslationKey }> {
  assertSuperuser(session);
  // TA-364: the operator's door withdraws what the operator hands out, a pending ADMIN or PRINCIPAL invitation, and
  // nothing else: a school's own teacher, pupil or parent invitation is the office's to withdraw. Like the invitation
  // itself (inviteAdmin), the withdrawal is written twice, the operator's own row and one in the school's own Safety
  // Centre, both in the same transaction as the write, naming the role and never the address.
  const where = { id: inviteId, status: "PENDING", role: { in: ["ADMIN", "PRINCIPAL"] } };
  const invite = await db.invite.findFirst({ where, select: { id: true, schoolId: true, role: true } });
  if (!invite) return { ok: false, errorKey: "root.inviteNotPending" };

  const revoked = await asOperatorIn(session, invite.schoolId, () =>
    db.$tenantTransaction(async (tx: unknown) => {
      const t = tx as Tx;
      const result = await t.invite.updateMany({ where, data: { status: "REVOKED" } });
      if (result.count === 0) return false;
      await audit(
        { schoolId: null, actorUserId: session.user.id, action: "superuser.invite.revoke", targetType: "Invite", targetId: inviteId, meta: { schoolId: invite.schoolId, role: invite.role } },
        t,
      );
      await audit(
        { schoolId: invite.schoolId, actorUserId: session.user.id, action: "superuser.invite.revoke", targetType: "Invite", targetId: inviteId, meta: { role: invite.role } },
        t,
      );
      return true;
    }),
  );
  if (!revoked) return { ok: false, errorKey: "root.inviteNotPending" };
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Grade ranges                                                                */
/* -------------------------------------------------------------------------- */

/**
 * The grades a school actually teaches, e.g. 3–10, 5–12, K–5.
 *
 * FREE-FORM STRINGS, NOT NUMBERS, and the schema has said so since the
 * beginning: "K", "Nursery", "LKG", "Reception" and "I" are all real first
 * years, and a school that teaches 3 to 10 is not describing the same thing as
 * one that teaches K to 5. So the range is compared numerically when BOTH ends
 * are numeric, and otherwise accepted as written. Refusing "K" because it will
 * not parse would be the software telling a school it is named wrong.
 */
export function gradeToNumber(grade: string | null | undefined): number | null {
  const trimmed = (grade ?? "").trim();
  if (!trimmed) return null;
  const asNumber = Number(trimmed);
  return Number.isInteger(asNumber) ? asNumber : null;
}

/**
 * THE OFFICE'S RULE FOR THE TWO WAYS A SCHOOL IS REACHED, on the operator's
 * hand too (QA-27, 24 Oct 2026): the contact email is an email (it is where the
 * platform writes to the school) and the website, when given, starts with
 * http:// or https:// (it is drawn as a link for families). Only the fields a
 * correction sends are checked; an empty website clears it.
 */
export function checkSchoolContact(details: { contactEmail?: string; website?: string | null }): TranslationKey | null {
  if (details.contactEmail !== undefined && !emailSchema.safeParse(details.contactEmail).success) return "register.enterContactEmail";
  if (details.website && details.website.trim() !== "" && !isWebsiteAddress(details.website)) return "refusal.startWithHttp";
  return null;
}

export function checkGradeRange(
  low: string | null | undefined,
  high: string | null | undefined,
): TranslationKey | null {
  const lowNum = gradeToNumber(low);
  const highNum = gradeToNumber(high);
  if (lowNum === null || highNum === null) return null; // not both numeric: accept as written
  if (lowNum > highNum) return "root.lowestAboveHighest";
  return null;
}

/**
 * Every grade in a school's range, as strings, for the class-creation form.
 *
 * Returns an empty list when either end is non-numeric — a school using "LKG"
 * to "V" gets a free-text box instead of a dropdown, which is the honest
 * fallback rather than a guessed sequence.
 */
export function gradesInRange(
  low: string | null | undefined,
  high: string | null | undefined,
): string[] {
  const lowNum = gradeToNumber(low);
  const highNum = gradeToNumber(high);
  if (lowNum === null || highNum === null || lowNum > highNum) return [];
  // A guard rather than a limit: 40 grades means the range is wrong, and
  // rendering 900 options would only hide that.
  if (highNum - lowNum > 40) return [];
  return Array.from({ length: highNum - lowNum + 1 }, (_, i) => String(lowNum + i));
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: string }).code === "P2002"
  );
}

/** Whether a unique violation was on this column (Prisma names the index's fields in `meta.target`). */
function uniqueTargetIs(error: unknown, field: string): boolean {
  const target = (error as { meta?: { target?: unknown } }).meta?.target;
  return Array.isArray(target) ? target.includes(field) : typeof target === "string" && target.includes(field);
}

/* -------------------------------------------------------------------------- */
/* The operator's own trail                                                    */
/* -------------------------------------------------------------------------- */

export type ServerAuditRow = {
  id: string;
  action: string;
  /** Null when the row was written by a script with no actor — the page says "System". */
  actorUserId: string | null;
  /** Null when the actor's account no longer exists — the page says "Deleted user". */
  actorName: string | null;
  targetType: string | null;
  targetId: string | null;
  meta: Record<string, unknown>;
  ip: string | null;
  at: Date;
};

export type ServerAuditFilter = {
  /** An exact action, or a family with a trailing dot: "superuser." */
  action?: string;
  /** Matches the actor's name, the target's name/email in meta, or the ip. */
  q?: string;
  from?: Date;
  to?: Date;
  /** Leave out rows whose actor account has since been deleted. */
  liveActorsOnly?: boolean;
  skip?: number;
  take?: number;
};

export type ServerAuditPage = {
  rows: ServerAuditRow[];
  total: number;
  skip: number;
  take: number;
  /** Every action present in the log, for the filter menu. */
  actions: string[];
};

/** The families of action the server log shows. One place, so the filter menu and the query agree. */
export const SERVER_AUDIT_WHERE: Prisma.AuditLogWhereInput = {
  schoolId: null,
  OR: [
    { action: { startsWith: "superuser." } },
    { action: { startsWith: "operator." } },
    { action: { in: ["expert.invite", "expert.profile.update"] } },
    // TA-362: the content team the operator appoints (bank questions, platform competitions) and the operator's own
    // expert decisions (publish, unpublish, the identity check) are written with no school, and this log is their only
    // reader. The sign-in rows stay out: they carry the addresses that were tried.
    { action: { startsWith: "appadmin." } },
    { action: { in: ["expert.publish", "expert.unpublish", "expert.kyc.verify", "expert.kyc.reject"] } },
    // TA-173: a problem or crash report from the app by someone with no school on the session (a guardian, an expert,
    // a recruiter) is written with no school, and no school's Safety centre lists it; the operator reads those here,
    // as decision 0002 row 24 says the operator reads the crash rows.
    { action: { in: ["APP_PROBLEM_REPORTED", "APP_CRASH_REPORTED"] } },
  ],
};

/**
 * Everything done from outside any school.
 *
 * THE ROWS EXISTED AND NOTHING COULD READ THEM. Every operator action is
 * audited with `schoolId` NULL so it appears in no tenant's Safety Centre —
 * correct, and it meant the trail had no reader anywhere in the app. A record
 * that only `psql` can see is one that will not be looked at after an incident,
 * which is the only time it matters.
 *
 * `schoolId: null` in the WHERE is not the security boundary — the policy is,
 * and it lets a superuser read exactly these rows. The filter is here so the
 * query says what it means, and so that a superuser who ALSO administers a
 * school does not find their own school's history mixed into the server log.
 *
 * "DELETED USER" ON EVERY ROW is not a lookup failing: it is what a server
 * whose test suites create an operator, act, and delete the operator again
 * looks like after a month. The actor id is kept on the row (there is no
 * foreign key, on purpose — an audit row must outlive its actor), the name
 * is resolved at read time, and a name that no longer resolves is reported
 * as null so the page can say so honestly and the filter can hide it.
 */
export async function listServerAudit(
  session: ActiveContext,
  opts: ServerAuditFilter = {},
): Promise<ServerAuditPage> {
  assertSuperuser(session);

  const take = Math.min(Math.max(opts.take ?? 50, 1), 200);
  const skip = Math.max(opts.skip ?? 0, 0);
  const q = opts.q?.trim();

  const where: Prisma.AuditLogWhereInput = {
    AND: [
      SERVER_AUDIT_WHERE,
      ...(opts.action
        ? [opts.action.endsWith(".") ? { action: { startsWith: opts.action } } : { action: opts.action }]
        : []),
      ...(opts.from ? [{ createdAt: { gte: opts.from } }] : []),
      ...(opts.to ? [{ createdAt: { lte: opts.to } }] : []),
    ],
  };

  // A text search has to see actor names, which live on User, not on the row.
  // Resolve the matching people first and search by id; the meta string is
  // searched as text because it is JSON in a text column.
  if (q) {
    const people = await db.user.findMany({
      where: { OR: [{ name: { contains: q, mode: "insensitive" } }, { preferredName: { contains: q, mode: "insensitive" } }] },
      select: { id: true },
      take: 200,
    });
    (where.AND as Prisma.AuditLogWhereInput[]).push({
      OR: [
        { actorUserId: { in: people.map((p) => p.id) } },
        { meta: { contains: q, mode: "insensitive" } },
        { ip: { contains: q } },
        { action: { contains: q, mode: "insensitive" } },
      ],
    });
  }

  const [candidates, actionRows] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: opts.liveActorsOnly ? 2000 : take, skip: opts.liveActorsOnly ? 0 : skip }),
    // TA-454: a GROUP BY in the database, not Prisma's in-memory distinct, which fetched every server row for the names.
    db.auditLog.groupBy({ by: ["action"], where: SERVER_AUDIT_WHERE }),
  ]);

  const actorIds = [...new Set(candidates.map((r) => r.actorUserId).filter((id): id is string => Boolean(id)))];
  const actors = await db.user.findMany({
    where: { id: { in: actorIds } },
    select: { id: true, name: true, preferredName: true },
  });
  const nameById = new Map(actors.map((a) => [a.id, a.preferredName ?? a.name]));

  const shaped = candidates.map((row) => ({
    id: row.id,
    action: row.action,
    actorUserId: row.actorUserId,
    actorName: row.actorUserId ? (nameById.get(row.actorUserId) ?? null) : null,
    targetType: row.targetType,
    targetId: row.targetId,
    meta: readJson<Record<string, unknown>>(row.meta, {}),
    ip: row.ip,
    at: row.createdAt,
  }));

  if (opts.liveActorsOnly) {
    // Filtered in memory over a bounded window: "live" is a property of the
    // User table, not of the row, and joining the two is what an audit log
    // deliberately does not do.
    const live = shaped.filter((r) => r.actorUserId === null || r.actorName !== null);
    return { rows: live.slice(skip, skip + take), total: live.length, skip, take, actions: actionRows.map((a) => a.action).sort() };
  }

  const total = await db.auditLog.count({ where });
  return { rows: shaped, total, skip, take, actions: actionRows.map((a) => a.action).sort() };
}

/* -------------------------------------------------------------------------- */
/* Curating the expert marketplace                                             */
/* -------------------------------------------------------------------------- */

/**
 * THE MISSING HALF OF A FEATURE THAT WAS OTHERWISE FINISHED.
 *
 * `ExpertProfile.publishedAt` has always been the curation gate, and it works:
 * an unpublished expert is invisible to every school, cannot be booked, and
 * cannot be paired with a child. What did not exist was anything that SET it.
 * Only `prisma/seed.ts` ever wrote the column, so on a real installation no
 * expert could reach the marketplace at all without somebody opening psql — a
 * whole built feature standing behind a door with no handle. The same class of
 * bug as the empty VAPID keys and the unused AUTH_SECRET, and found the same
 * way: by asking what proves the data moved end to end.
 *
 * WHY THIS BELONGS TO THE OPERATOR AND NOT TO A SCHOOL. An expert belongs to no
 * school — that is the point of the marketplace — so no school is in a position
 * to vouch for one, and a school that could publish would be publishing an
 * adult to every OTHER school on the installation. Admins and teachers may
 * still INVITE an expert; what an invitation buys is a profile, not an
 * audience. Approval is the operator's, which is what makes "subject to
 * approval" true rather than a sentence in a document.
 *
 * NO POLICY CHANGE WAS NEEDED, and that is worth saying because the rest of
 * this file is about a boundary held in Postgres. ExpertProfile is in
 * NO_SCHOOL_POLICY — it holds no school-owned rows — so an operator writing it
 * is not a widening of `SUPERUSER_TABLES`, and they still cannot read a single
 * register. `verifiedAt` is set alongside because the two answer different
 * questions: published is "may schools see this person", verified is "has a
 * human checked who they are", and a marketplace that conflates them is one
 * where being listed implies being checked.
 */

export type CurationEntry = {
  profileId: string;
  userId: string;
  name: string;
  email: string | null;
  headline: string;
  bio: string;
  organisation: string | null;
  specialisms: string[];
  offering: string;
  mentorCapacity: number | null;
  activeMentorships: number;
  publishedAt: Date | null;
  verifiedAt: Date | null;
  createdAt: Date;
  /** Their papers: status, note, and the stored ids the operator opens through /api/files. */
  kyc: ExpertKyc;
  /** When the operator closed the account (G4-28); null while it is open. */
  disabledAt: Date | null;
};

/**
 * Every expert profile on the installation, unpublished first.
 *
 * UNPUBLISHED FIRST because that is the queue. A list sorted by name buries the
 * three people waiting to be looked at underneath forty who were dealt with
 * months ago, and a queue nobody can find is a queue nobody works. Postgres
 * puts NULL last in an ascending sort, so "first" has to be said: without it
 * the queue sat under everyone already dealt with.
 */
export async function listExpertsForCuration(session: ActiveContext): Promise<CurationEntry[]> {
  assertSuperuser(session);

  const profiles = await db.expertProfile.findMany({
    orderBy: [{ publishedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: 500,
    select: {
      id: true,
      userId: true,
      headline: true,
      bio: true,
      organisation: true,
      specialisms: true,
      offering: true,
      mentorCapacity: true,
      activeMentorships: true,
      publishedAt: true,
      verifiedAt: true,
      createdAt: true,
      disabledAt: true,
      kycStatus: true,
      kycNote: true,
      kycSubmittedAt: true,
      kycDecidedAt: true,
      kycDocumentIds: true,
      user: { select: { name: true, email: true } },
    },
  });
  const kyc = await kycViews(profiles);

  return profiles.map((profile) => ({
    profileId: profile.id,
    userId: profile.userId,
    name: profile.user.name,
    email: profile.user.email,
    headline: profile.headline,
    bio: profile.bio,
    organisation: profile.organisation,
    specialisms: readJson<string[]>(profile.specialisms, []),
    offering: profile.offering,
    mentorCapacity: profile.mentorCapacity,
    activeMentorships: profile.activeMentorships,
    publishedAt: profile.publishedAt,
    verifiedAt: profile.verifiedAt,
    createdAt: profile.createdAt,
    kyc: kyc.get(profile.id)!,
    disabledAt: profile.disabledAt,
  }));
}

export type CurationResult = { ok: true } | { ok: false; errorKey: TranslationKey };

/**
 * Puts an expert in front of schools, or takes them back out.
 *
 * `verified` is a SEPARATE argument rather than being implied by publishing,
 * because they are separate claims and the marketplace shows a badge for the
 * second. An operator who has read a profile and thinks it is reasonable may
 * publish; only one who has actually checked an identity should verify.
 *
 * REFUSES TO PUBLISH AN EMPTY PROFILE. `updateOwnProfile` requires a headline,
 * but a profile created by accepting an invitation has whatever the invitation
 * carried — which can be nothing. Publishing that puts a blank card in a
 * marketplace and tells a school it has been curated.
 */
export async function setExpertStanding(
  session: ActiveContext,
  profileId: string,
  next: { published: boolean; verified: boolean },
): Promise<CurationResult> {
  assertSuperuser(session);

  const profile = await db.expertProfile.findUnique({
    where: { id: profileId },
    select: { id: true, headline: true, publishedAt: true, verifiedAt: true, verifiedBy: true, kycStatus: true, kycDocumentIds: true, user: { select: { name: true } } },
  });
  if (!profile) return { ok: false, errorKey: "root.noSuchExpert" };

  if (next.published && profile.headline.trim().length < 3) {
    return {
      ok: false,
      errorKey: "root.noHeadline",
    };
  }

  // UNPUBLISHING DOES NOT END ANYTHING ALREADY AGREED. Existing bookings and
  // mentorships stay exactly as they were: a school that has arranged an hour
  // next Tuesday, or a child who has a mentor, must not have it removed
  // silently because somebody was taken off a list. It stops them being found.
  // ONE TRUTH WITH KYC (src/lib/expert-kyc.ts): "identity checked" here IS a
  // VERIFIED decision, and withdrawing it puts the papers, if any, back in the
  // queue rather than leaving a badge whose two columns disagree.
  const verifiedNow = next.verified && profile.kycStatus !== "VERIFIED";
  await db.expertProfile.update({
    where: { id: profileId },
    data: {
      publishedAt: next.published ? (profile.publishedAt ?? new Date()) : null,
      verifiedAt: next.verified ? (profile.verifiedAt ?? new Date()) : null,
      verifiedBy: next.verified ? (profile.verifiedBy ?? session.user.id) : null,
      ...(next.verified ? (verifiedNow ? { kycStatus: "VERIFIED", kycDecidedAt: new Date() } : {}) : profile.kycStatus === "VERIFIED" ? { kycStatus: profile.kycDocumentIds.length > 0 ? "SUBMITTED" : "NONE", kycDecidedAt: null } : {}),
    },
  });

  // No schoolId: an operator's actions belong to the operator and land in no
  // tenant's Safety Centre. See the NULL_SCHOOL_WRITABLE note in gen-rls.ts.
  await audit({
    actorUserId: session.user.id,
    action: next.published ? "expert.publish" : "expert.unpublish",
    targetType: "ExpertProfile",
    targetId: profileId,
    meta: { name: profile.user.name, verified: next.verified },
  });

  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Looking inside a school                                                     */
/* -------------------------------------------------------------------------- */

/**
 * THE OPERATOR'S SIGHT INTO A SCHOOL, ALWAYS ON.
 *
 * This used to be a request flow: the operator opened one school at a time, for
 * a written reason, on a sixty-minute grant. The product decision has since
 * been made the other way — the operator holds total access to every school on
 * the installation, down to the individual, with no door to knock on first.
 *
 * WHAT SURVIVES FROM THE OLD DESIGN is the part that made it accountable: the
 * school is still told. Every look inside writes an OperatorAccess row (one per
 * hour rather than one per query, so the school reads "the operator was here
 * this afternoon" and not five hundred lines of it), and that row surfaces in
 * the school's own Safety Centre exactly as before. Actions taken inside —
 * takedowns, suspensions — are audited against the school's id as they always
 * were. The operator no longer asks; they are still seen. The decision is on
 * record as docs/decisions/0009-operator-access-always-on.md (14 November 2026),
 * and the privacy page says it to every parent.
 *
 * MECHANICALLY, `app.is_superuser` still opens exactly two tables, School and
 * Invite. Everything else is reached by binding the ONE school being looked at
 * through `asOperatorIn`, so the ordinary tenant policies govern the operator
 * exactly as they govern that school's admin — including the part where the
 * school next door stays invisible to the queries of this one.
 */

/**
 * Binds one school AS THE OPERATOR, carrying the flag with it.
 *
 * NOT `forSchool`, and the difference cost a real bug. `forSchool` derives
 * `userId` and `isSuperuser` from the OVERRIDE STORE — which is exactly right
 * when it is narrowing inside an existing context, and empty on a fresh request.
 * So an operator writing their own grant arrived at Postgres with
 * `app.is_superuser` unset, and the INSERT policy refused it: `new row violates
 * row-level security policy for table "OperatorAccess"`.
 *
 * WHICH IS THE POLICY DOING ITS JOB. The application intended to write that row
 * and the database would not let it, because nothing had said who was asking.
 * The fix is to say so — explicitly, from the session in hand — rather than to
 * loosen the policy, and it is worth writing down because the failure was loud
 * only by luck: a SELECT in the same state returns zero rows and looks like an
 * empty school.
 */
function asOperatorIn<T>(session: ActiveContext, schoolId: string, work: () => Promise<T>): Promise<T> {
  return forTenant(
    { schoolIds: [schoolId], userId: session.user.id, joinCode: null, isSuperuser: true },
    work,
  );
}

/** How long one recorded visit covers before the next look writes a new row. */
export const OPERATOR_ACCESS_MINUTES = 60;

/**
 * WHAT A VISIT ROW HOLDS WHERE A REASON USED TO BE (decision 0009, TA-410).
 *
 * `OperatorAccess.reason` was the sentence the operator typed before the door opened. Since 9 August 2026 nobody
 * types one, and every visit was written with the same English words, which the school's Safety Centre then printed
 * as "the reason", in a Hindi or Marathi school too. The column stays (no migration), and what it holds is now a
 * MARKER: these words for a look inside a school, as every row since that day already has them, and the second
 * marker for the school's numbers read by opening the list of colleges. `operatorVisitKind` reads a row back as a
 * coded kind, and each screen words the kind in the reader's language; anything else is a reason typed before
 * 9 August 2026 and is shown as typed.
 */
export const OPERATOR_VISIT_REASON = "Operator access";
export const OPERATOR_COLLEGES_LIST_REASON = "Operator access: colleges list";

/** How a stored visit row reads: a look inside, the list of colleges, or a reason typed before access was always on. */
export function operatorVisitKind(reason: string): OperatorVisitKind {
  if (reason === OPERATOR_VISIT_REASON) return "VISIT";
  if (reason === OPERATOR_COLLEGES_LIST_REASON) return "COLLEGES_LIST";
  return "REASON";
}

/**
 * Notes in the school's visitor book that the operator is looking, at most once
 * per hour.
 *
 * NOT A GATE — access no longer has one. This exists so the always-on key does
 * not become an unobserved one: the row surfaces in the school's own Safety
 * Centre, which is the half of the old grant flow worth keeping. Reusing an
 * open row keeps a working session from writing a line per query.
 *
 * WRAPPED IN REACT'S `cache`, and that is load-bearing, not a speed-up: a page
 * fetches its numbers, posts and people in one Promise.all, so three
 * `withSchoolAccess` calls race through here concurrently. Each would see "no
 * open row yet" and write its own line — three visits in the school's book for
 * one look. `cache` collapses the concurrent calls of one request into a
 * single promise; the open-row check below handles reuse ACROSS requests.
 *
 * `via` SAYS WHICH DOOR (decision 0009, TA-410). Opening the list of colleges reads every college's numbers through
 * this door, and each college's book used to say the operator had looked inside it. A list writes its own marker,
 * and only when no line of either kind is open. A look inside is covered by an open look inside, never by an open
 * list line: it then writes its own, so a college never reads a look inside as a list. Rows are only ever added.
 */
const recordVisit = cache(async (userId: string, schoolId: string, via: "VISIT" | "COLLEGES_LIST" = "VISIT"): Promise<void> => {
  const asOperator = { schoolIds: [schoolId], userId, joinCode: null, isSuperuser: true };

  const open = await forTenant(asOperator, () =>
    db.operatorAccess.findFirst({
      where: {
        schoolId,
        userId,
        endedAt: null,
        expiresAt: { gt: new Date() },
        ...(via === "VISIT" ? { reason: { not: OPERATOR_COLLEGES_LIST_REASON } } : {}),
      },
      select: { id: true },
    }),
  );
  if (open) return;

  await forTenant(asOperator, () =>
    db.operatorAccess.create({
      data: {
        schoolId,
        userId,
        reason: via === "COLLEGES_LIST" ? OPERATOR_COLLEGES_LIST_REASON : OPERATOR_VISIT_REASON,
        expiresAt: new Date(Date.now() + OPERATOR_ACCESS_MINUTES * 60_000),
      },
      select: { id: true },
    }),
  );
});

/**
 * Erases a school and everything it owns. Permanently.
 *
 * NOT THE SAME AS removeSchool, and the difference is the whole reason both
 * exist. Removal is a flag: the roll becomes leavers, each pupil keeps their
 * account and certificate, and the operator can put it all back. This is the
 * shredder — for a school that should never have existed on this server (a
 * test school, a duplicate registered by mistake) — and there is no undo, so
 * it asks for the school's exact name and refuses anything else.
 *
 * WHAT GOES: every row the school owns, through the schema's own cascades —
 * memberships, classes, registers, marks, cards, series, posts, threads,
 * postings, enquiries, alumni certificates issued BY this school. Nothing is
 * enumerated here by hand: a table added tomorrow with the same
 * `onDelete: Cascade` every school-owned table already carries goes with it.
 *
 * WHAT STAYS: people. A user is not school-owned — a teacher at two schools
 * must keep the other one — so accounts survive the cascade. The one
 * exception is the account that existed ONLY for this school: a pupil the
 * school admitted who belongs nowhere else, guards nobody, holds no expert
 * profile, no alumni record from any other school, and no platform flag.
 * Those are shredded too, because leaving them is leaving the test school's
 * children behind as ownerless logins. The audit row is written UNATTRIBUTED
 * (schoolId null, the id in meta) — an attributed one would cascade away with
 * the school it describes.
 *
 * WHAT STOPS IT (TA-366): money. While the school's bookings carry seat
 * payments, or an account it would remove holds payments, payouts, invoices
 * or earnings, nothing is erased (accountsErasedWithMoney).
 */
export async function deleteSchoolEntirely(
  session: ActiveContext,
  schoolId: string,
  confirmName: string,
): Promise<{ ok: boolean; errorKey?: TranslationKey; removedUsers?: number }> {
  assertSuperuser(session);

  const school = await db.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true } });
  if (!school) return { ok: false, errorKey: "root.noSuchSchool" };
  if (confirmName.trim() !== school.name) return { ok: false, errorKey: "root.deleteMismatch" };

  // Who was here, read through the operator's one door into the school —
  // needed after the cascade, when the memberships are already gone.
  const { userIds, guardianIds, memberships, classes, seatPayments } = await withSchoolAccess(session, schoolId, async () => {
    const roll = await db.membership.findMany({ where: { schoolId }, select: { userId: true } });
    const classes = await db.class.count({ where: { schoolId } });
    // TA-366: a pupil's paid seat would go with the school's bookings by cascade. The bookings are read bound to the
    // school; their payments (no school policy) by id, not through the booking.
    const bookings = await db.gigBooking.findMany({ where: { schoolId }, select: { id: true } });
    const seatPayments = bookings.length
      ? await db.sessionPayment.count({ where: { bookingId: { in: bookings.map((b) => b.id) } } })
      : 0;
    // The guardians of the school's pupils, read before the delete, which takes their links with the pupils' places.
    const guardians = await db.guardianship.findMany({ where: { studentSchoolId: schoolId }, select: { parentUserId: true } });
    return { userIds: [...new Set(roll.map((m) => m.userId))], guardianIds: [...new Set(guardians.map((g) => g.parentUserId))], memberships: roll.length, classes, seatPayments };
  });

  // TA-366 (the owner's decision of 14 November 2026): the shredder keeps money. While the school's bookings carry
  // seat payments, or an account the erase would remove holds seat payments, payouts, invoices, question-writer
  // payments or earnings, or slots with payments, nothing is erased and the operator is pointed to removal, which
  // keeps everything. The database's own refusing rules wait on the go-live runbook (docs/runbooks/go-live.md 2.8).
  if (seatPayments > 0 || (await accountsErasedWithMoney(schoolId, userIds)).length > 0) {
    return { ok: false, errorKey: "root.deleteHoldsMoney" };
  }

  await db.school.delete({ where: { id: schoolId } });

  // Accounts that existed only for this school, and now belong to nothing.
  const unclaimed = await db.user.findMany({
    where: {
      id: { in: userIds },
      isSuperuser: false,
      isAppAdmin: false,
      guardianships: { none: {} },
      operatorAccess: { none: {} },
      expertProfile: null,
    },
    select: { id: true },
  });
  // A MEMBERSHIP OR A SCHOOL RECORD ELSEWHERE IS ASKED AS THE PERSON (TA-014).
  // Under row security the operator's own session sees no school's memberships
  // and no school's records, so `memberships: { none: {} }` was true for a
  // teacher who also teaches next door, an admin of the real school of a
  // duplicate pair and a pupil who moved on, and their accounts went with that
  // other school's rows by cascade. Both policies let a person read their OWN
  // rows at every school, so each candidate is asked about under their own
  // identity, with no school bound and no flag: a read, never a write, and
  // nothing wider than what that person sees of themselves when they sign in.
  const orphans: string[] = [];
  for (const { id } of unclaimed) {
    const elsewhere = await forTenant({ schoolIds: [], userId: id, joinCode: null, isSuperuser: false }, () =>
      db.user.count({ where: { id, OR: [{ memberships: { some: {} } }, { schoolRecords: { some: {} } }] } }),
    );
    if (elsewhere === 0) orphans.push(id);
  }
  const removedUsers = orphans.length
    ? (await db.user.deleteMany({ where: { id: { in: orphans } } })).count
    : 0;

  await audit({
    schoolId: null,
    actorUserId: session.user.id,
    action: "superuser.school.delete",
    targetType: "School",
    targetId: schoolId,
    meta: { schoolId, name: school.name, memberships, classes, removedUsers },
  });

  // The marks stored on the accounts that had a place or a child at the school, that still exist and that hold no date
  // of birth, follow the rule once the school's rows are gone (under-eighteen.ts).
  const undated = await db.user.findMany({ where: { id: { in: [...new Set([...userIds, ...guardianIds])] }, birthdate: null }, select: { id: true } });
  await storedMarkFollows("superuser.school.delete", undated.map((account) => account.id));

  return { ok: true, removedUsers };
}

/**
 * TA-366: of the people on the roll of `schoolId`, the ones the erase would remove (the same rule as the orphan check
 * after the cascade, asked before it: no flag, no expert profile, no guardianship or operator visit at another school,
 * and, asked as the person, no membership or school record at another school) who hold money rows that would go with
 * their account by cascade: seat payments as payer or provider, payouts, commission invoices, question-writer
 * earnings or payments, or a slot with payments on it. The money tables carry no school policy, so the operator's
 * session reads them all.
 */
async function accountsErasedWithMoney(schoolId: string, userIds: string[]): Promise<string[]> {
  if (userIds.length === 0) return [];
  const among = { in: userIds };
  const [seats, payouts, invoices, earnings, payments, slots] = await Promise.all([
    db.sessionPayment.findMany({ where: { OR: [{ payerUserId: among }, { expertUserId: among }] }, select: { payerUserId: true, expertUserId: true } }),
    db.expertPayout.findMany({ where: { expertUserId: among }, select: { expertUserId: true }, distinct: ["expertUserId"] }),
    db.gigInvoice.findMany({ where: { expertUserId: among }, select: { expertUserId: true }, distinct: ["expertUserId"] }),
    db.gigEarning.findMany({ where: { userId: among }, select: { userId: true }, distinct: ["userId"] }),
    db.gigPayment.findMany({ where: { userId: among }, select: { userId: true }, distinct: ["userId"] }),
    db.gigSlot.findMany({ where: { providerUserId: among, payments: { some: {} } }, select: { providerUserId: true }, distinct: ["providerUserId"] }),
  ]);
  const holders = new Set<string>([
    ...seats.flatMap((s) => [s.payerUserId, s.expertUserId]),
    ...payouts.map((p) => p.expertUserId),
    ...invoices.map((i) => i.expertUserId),
    ...earnings.map((e) => e.userId),
    ...payments.map((p) => p.userId),
    ...slots.map((s) => s.providerUserId),
  ]);
  const held = userIds.filter((id) => holders.has(id));
  if (held.length === 0) return [];

  const candidates = await db.user.findMany({
    where: {
      id: { in: held },
      isSuperuser: false,
      isAppAdmin: false,
      guardianships: { none: { studentSchoolId: { not: schoolId } } },
      operatorAccess: { none: { schoolId: { not: schoolId } } },
      expertProfile: null,
    },
    select: { id: true },
  });
  const erased: string[] = [];
  for (const { id } of candidates) {
    const elsewhere = await forTenant({ schoolIds: [], userId: id, joinCode: null, isSuperuser: false }, () =>
      db.user.count({
        where: {
          id,
          OR: [{ memberships: { some: { schoolId: { not: schoolId } } } }, { schoolRecords: { some: { schoolId: { not: schoolId } } } }],
        },
      }),
    );
    if (elsewhere === 0) erased.push(id);
  }
  return erased;
}

/**
 * Runs `work` bound to one school, as the operator.
 *
 * THE ONLY WAY INTO A SCHOOL'S ROWS FROM THIS FILE, and everything that reads or
 * writes school data goes through it — the check lives here rather than at each
 * call site, because a check repeated in eight places is a check missing from
 * the ninth. The visit is recorded on the way in, so the school can always see
 * that somebody outside it was looking.
 *
 * `asOperatorIn` narrows to exactly that school, so the tenant policies do the
 * rest and the school next door is as invisible to the operator's queries as it
 * is to anybody.
 *
 * `via: "COLLEGES_LIST"` is for the one caller that reads a college's numbers as a row of the list of colleges
 * (operator-college.ts): the visit is then recorded as that, and the school reads it as that (decision 0009).
 */
export async function withSchoolAccess<T>(
  session: ActiveContext,
  schoolId: string,
  work: () => Promise<T>,
  opts: { via?: "COLLEGES_LIST" } = {},
): Promise<T> {
  assertSuperuser(session);
  await recordVisit(session.user.id, schoolId, opts.via ?? "VISIT");
  return asOperatorIn(session, schoolId, work);
}

/** Every time this school has been opened, newest first. For the school to read. */
export async function accessHistory(schoolId: string, take = 50) {
  const rows = await db.operatorAccess.findMany({
    where: { schoolId },
    orderBy: { startedAt: "desc" },
    take,
    select: {
      id: true,
      reason: true,
      startedAt: true,
      expiresAt: true,
      endedAt: true,
      user: { select: { name: true, email: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    reason: row.reason,
    // How the line reads (decision 0009): the screens word a visit and a list in the reader's language, and show
    // only a reason typed before 9 August 2026 as typed.
    kind: operatorVisitKind(row.reason),
    startedAt: row.startedAt,
    expiresAt: row.expiresAt,
    endedAt: row.endedAt,
    operatorName: row.user.name,
    operatorEmail: row.user.email,
    live: row.endedAt === null && row.expiresAt.getTime() > Date.now(),
  }));
}

/* -------------------------------------------------------------------------- */
/* Support tooling — help a school's office in without ever becoming it        */
/* -------------------------------------------------------------------------- */

/**
 * THREE DOORS AND NO IMPERSONATION. An administrator locked out of their
 * school rings whoever runs the server, and until these existed the honest
 * answers were "I will invite you again" by hand and "I cannot". What the
 * operator can do now: send a pending admin invitation again with a fresh
 * link; send an administrator a sign-in link by email (a magic link — the
 * operator never sees, sets or resets a password); and sign an administrator
 * out of every device (every session, every unspent token, every push
 * registration — the same revocation a password reset performs).
 *
 * WHAT THE OPERATOR STILL CANNOT DO is the point: none of these signs the
 * operator in as anybody, reads anything of the school, or creates an account
 * or a membership. Each is aimed at a person the school ALREADY made its
 * administrator or head, checked by membership, and each is audited twice —
 * the operator's own unattributed row and a row in the school's own Safety
 * Centre — with the school's office told by notification, exactly as a
 * verification is (tellSchoolVerified above).
 */

export type SchoolAdminRow = {
  userId: string;
  name: string;
  email: string | null;
  role: "ADMIN" | "PRINCIPAL";
  liveSessions: number;
  lastSeenAt: Date | null;
};

/** The school's active administrators and head: who the doors below may be aimed at. */
export async function listSchoolAdmins(session: ActiveContext, schoolId: string): Promise<SchoolAdminRow[]> {
  assertSuperuser(session);
  const members = await asOperatorIn(session, schoolId, () =>
    db.membership.findMany({
      where: { schoolId, role: { in: ["ADMIN", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null },
      select: { userId: true, role: true, user: { select: { name: true, email: true } } },
      orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
    }),
  );
  const seen = new Map<string, SchoolAdminRow>();
  for (const m of members) {
    if (seen.has(m.userId)) continue;
    seen.set(m.userId, { userId: m.userId, name: m.user.name, email: m.user.email, role: m.role as "ADMIN" | "PRINCIPAL", liveSessions: 0, lastSeenAt: null });
  }
  if (seen.size === 0) return [];
  const sessions = await db.session.groupBy({
    by: ["userId"],
    where: { userId: { in: [...seen.keys()] }, revokedAt: null, expiresAt: { gt: new Date() } },
    _count: { _all: true },
    _max: { lastSeenAt: true },
  });
  for (const row of sessions) {
    const admin = seen.get(row.userId);
    if (!admin) continue;
    admin.liveSessions = row._count._all;
    admin.lastSeenAt = row._max.lastSeenAt;
  }
  return [...seen.values()];
}

/** One of the school's active admins or its head, by account id — or the refusal. */
async function schoolAdmin(session: ActiveContext, schoolId: string, userId: string): Promise<{ ok: true; user: { id: string; name: string; email: string | null; role: string }; schoolName: string } | { ok: false; errorKey: TranslationKey }> {
  const school = await db.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true, removedAt: true } });
  if (!school) return { ok: false, errorKey: "root.noSuchSchool" };
  if (school.removedAt) return { ok: false, errorKey: "root.schoolWasRemoved" };
  const member = await asOperatorIn(session, schoolId, () =>
    db.membership.findFirst({
      where: { schoolId, userId, role: { in: ["ADMIN", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null },
      select: { role: true, user: { select: { id: true, name: true, email: true, disabledAt: true } } },
    }),
  );
  if (!member) return { ok: false, errorKey: "root.notAnAdminHere" };
  if (member.user.disabledAt) return { ok: false, errorKey: "root.adminAccountDisabled" };
  return { ok: true, user: { id: member.user.id, name: member.user.name, email: member.user.email, role: member.role }, schoolName: school.name };
}

/** The school's office hears what the operator did for it — best-effort, as tellSchoolVerified is. */
async function tellSchoolOffice(
  session: ActiveContext,
  schoolId: string,
  text: { titleKey: TranslationKey; bodyKey: TranslationKey; vars: Record<string, string | number>; event: string },
): Promise<void> {
  try {
    await asOperatorIn(session, schoolId, async () => {
      const office = await db.membership.findMany({
        where: { schoolId, role: { in: ["ADMIN", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null },
        select: { userId: true, role: true, dutiesJson: true },
      });
      // The safety centre is one of the head's pages (owner-batch-item9): an admin without them is sent to the office's home instead.
      const head = office.some((m) => m.role === "PRINCIPAL");
      const reads = new Set(office.filter((m) => m.role === "PRINCIPAL" || adminDutiesHeld(m.dutiesJson, head).includes("HEAD_PAGES")).map((m) => m.userId));
      for (const member of [...new Map(office.map((m) => [m.userId, m])).values()]) {
        await notify({
          userId: member.userId,
          schoolId,
          kind: "SYSTEM",
          titleKey: text.titleKey,
          titleVars: text.vars,
          bodyKey: text.bodyKey,
          bodyVars: text.vars,
          url: reads.has(member.userId) ? "/admin/safety" : "/admin",
          meta: { event: text.event },
        });
      }
    });
  } catch (error) {
    console.error(`[superuser] ${text.event} notification failed`, error instanceof Error ? error.message : error);
  }
}

/**
 * Sends a pending admin or principal invitation again, with a fresh link;
 * the old link stops working. The same steps resendInviteFor takes for the
 * office, through the operator's own table (Invite is one of the two).
 */
export async function resendAdminInvite(session: ActiveContext, schoolId: string, inviteId: string): Promise<{ ok: boolean; errorKey?: TranslationKey }> {
  assertSuperuser(session);
  const school = await db.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true, removedAt: true, locale: true } });
  if (!school) return { ok: false, errorKey: "root.noSuchSchool" };
  if (school.removedAt) return { ok: false, errorKey: "root.schoolWasRemoved" };
  const invite = await db.invite.findFirst({
    where: { id: inviteId, schoolId, role: { in: ["ADMIN", "PRINCIPAL"] }, status: "PENDING" },
    select: { id: true, email: true, role: true },
  });
  if (!invite?.email) return { ok: false, errorKey: "root.inviteNotPending" };

  const token = generateToken();
  await db.invite.update({ where: { id: invite.id }, data: { tokenHash: hashToken(token), expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000) } });
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  await sendTeacherInvite(invite.email, `${appUrl}/invite/${token}`, school.name, null, await localeForAddress(invite.email, school.locale));

  await audit({ schoolId: null, actorUserId: session.user.id, action: "superuser.invite.resend", targetType: "Invite", targetId: invite.id, meta: { schoolId, name: school.name, email: invite.email, role: invite.role } });
  await audit({ schoolId, actorUserId: session.user.id, action: "superuser.invite.resend", targetType: "Invite", targetId: invite.id, meta: { email: invite.email, role: invite.role } });
  await tellSchoolOffice(session, schoolId, {
    titleKey: "notifTitle.operatorResentInvite",
    bodyKey: "notifBody.operatorResentInvite",
    vars: { school: school.name, email: invite.email },
    event: "operator.invite.resend",
  });
  return { ok: true };
}

/**
 * Emails one of the school's administrators a sign-in link — the same
 * MAGIC_LINK token the login page mints, good for twenty minutes and once.
 * NEVER A PASSWORD: the operator sets nothing, sees nothing, and the person
 * changes their own password from their account page once in.
 */
export async function sendAdminResetLink(session: ActiveContext, schoolId: string, userId: string): Promise<{ ok: boolean; errorKey?: TranslationKey }> {
  assertSuperuser(session);
  const found = await schoolAdmin(session, schoolId, userId);
  if (!found.ok) return found;
  const email = found.user.email?.trim().toLowerCase();
  // A handle (name.x4f9@edulink.local) is a lookup key wearing an address's shape; nothing routes there.
  if (!email || email.endsWith(".local") || email.endsWith(".invalid")) return { ok: false, errorKey: "root.adminHasNoEmail" };

  const token = generateToken();
  await db.authToken.create({
    data: { userId: found.user.id, email, purpose: "MAGIC_LINK", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + MAGIC_LINK_TTL_MINUTES * 60_000) },
  });
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  await sendMagicLink(email, `${appUrl}/magic?token=${token}`, MAGIC_LINK_TTL_MINUTES, await localeForUser(found.user.id));

  await audit({ schoolId: null, actorUserId: session.user.id, action: "superuser.admin.signInLink", targetType: "User", targetId: found.user.id, meta: { schoolId, name: found.schoolName, email } });
  await audit({ schoolId, actorUserId: session.user.id, action: "superuser.admin.signInLink", targetType: "User", targetId: found.user.id, meta: { email, role: found.user.role } });
  await tellSchoolOffice(session, schoolId, {
    titleKey: "notifTitle.operatorSignInLink",
    bodyKey: "notifBody.operatorSignInLink",
    vars: { school: found.schoolName, name: found.user.name },
    event: "operator.admin.signInLink",
  });
  return { ok: true };
}

/**
 * Signs one of the school's administrators out everywhere: every session,
 * every unspent token and every push registration, as a password reset does
 * (revokeAllAccess). For the phone left in a taxi and the laptop in the
 * staff room; the person signs in again with what they know.
 */
export async function signOutAdminEverywhere(session: ActiveContext, schoolId: string, userId: string): Promise<{ ok: boolean; errorKey?: TranslationKey; sessionsEnded?: number }> {
  assertSuperuser(session);
  const found = await schoolAdmin(session, schoolId, userId);
  if (!found.ok) return found;

  const sessionsEnded = await revokeAllAccess(found.user.id, { tokens: true });

  await audit({ schoolId: null, actorUserId: session.user.id, action: "superuser.admin.signOut", targetType: "User", targetId: found.user.id, meta: { schoolId, name: found.schoolName, sessionsEnded } });
  await audit({ schoolId, actorUserId: session.user.id, action: "superuser.admin.signOut", targetType: "User", targetId: found.user.id, meta: { role: found.user.role, sessionsEnded } });
  await tellSchoolOffice(session, schoolId, {
    titleKey: "notifTitle.operatorSignedOut",
    bodyKey: "notifBody.operatorSignedOut",
    vars: { school: found.schoolName, name: found.user.name },
    event: "operator.admin.signOut",
  });
  return { ok: true, sessionsEnded };
}
