/**
 * WHO COUNTS AS UNDER EIGHTEEN, AS THE APPLICATION ROLE (decision 0012's amendment to point 32, clauses (a), (g) and
 * (h); decision 0013, rule 1). A date of birth on the account decides. With none, a staff post at any school or college,
 * held or left, makes the person an adult, though a post at a school or college the operator has not checked does not
 * count for a person who is or was at another school or college here, or who has a child at one. With none and no such
 * post, a student's place or a former pupil's row makes the person under eighteen, whatever the mark stored on the
 * account says. Anyone else is read by that mark.
 *
 * Held here in each place that holds a student's place: a plan's offer and the ask of a parent, a guardian's offer and
 * the family's reads, a seat at a session, a permission slip, hostel leave, a placement, what a guardian sees of a
 * college student, the end of a guardian's link and a guardian's claim, the notices of an incident and of a
 * certificate, a competition entry and the assistant; and for a former pupil in joining the directory, in being made a
 * mentor and in a comment's review. Each of these runs once with the stored mark saying adult and once with it saying
 * under eighteen, and answers the same. Four refusals held here answer such a student or former pupil themself that
 * their date of birth is not on record (clause (e)), in a school's form or a college's: of paying for a priced seat, of
 * their own answer to a slip, of ending a guardian's link and of joining the directory.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts): a person's places
 * at other schools, and a school's mark, are read only under the binding each read gives itself. Each product call runs
 * under the session's cookie, as its request would; the operator's check runs under the operator's own binding. Set-up,
 * clean-up and every read-back go through a second, owner client. Skipped where the configuration has one role.
 *
 * ZZ schools marked as test fixtures and ZZ-named accounts of this suite's own, removed afterwards. The operator's gig
 * settings are read and never written; the plans' sale and the plans asked for come from the suites' own seams. The one
 * priced seat of these cases waits at a teacher of this suite's own, who holds no payee, so that no checkout can open.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  let appUser: string | null = null;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) appUser = new URL(app).username;
  } catch {
    appUser = null;
  }
  if (appUser) process.env.DATABASE_URL = app;
  return { appUser, admin };
});
/** The accounts whose places cannot be read, for the length of a case: how a read across schools comes to fail. */
const UNREADABLE = vi.hoisted(() => ({ accounts: new Set<string>() }));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/lib/tenant-context", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/tenant-context")>();
  return {
    ...real,
    forUser: <T>(userId: string, work: () => Promise<T>): Promise<T> =>
      UNREADABLE.accounts.has(userId) ? Promise.reject(new Error("the places of this account could not be read")) : real.forUser(userId, work),
  };
});

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { db } from "@/lib/db";
import type { Role } from "@/lib/constants";
import { todayKey } from "@/lib/dates";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { forTenant } from "@/lib/tenant-context";
import * as consent from "@/lib/student-consent";
import { childAccess, familyChildren } from "@/lib/family-child";
import { askGuardianForPass, passOverview, setPassSaleForTests } from "@/lib/pass-orders";
import { setPlanSaleDaysForTests } from "@/lib/plan-sale-days";
import { setActivePlansForTests } from "@/lib/person-plans";
import type { CompanyDetails } from "@/lib/gig-payments";
import { bookSeat, familySessions, seatCheckout } from "@/lib/gig-sessions";
import { answerSlip, slipForReader } from "@/lib/permission-slips";
import { requestLeave } from "@/lib/hostel";
import { applyToDrive } from "@/lib/placement";
import { familyFees } from "@/lib/fees-payments";
import { listThreads } from "@/lib/remarks";
import { endGuardianLinkAsStudent } from "@/lib/guardianship";
import { decideClaim, waitingClaimsForOffice, waitingClaimsForStudent } from "@/lib/guardian-claims";
import { recordIncident } from "@/lib/incidents";
import { revokeCertificate } from "@/lib/certificates";
import { enterCompetition } from "@/lib/competitions";
import { assistantStatus, noticeGuardiansOnce } from "@/lib/assistant/service";
import { alumniDirectory, joinAlumniDirectory, setAlumnusMentor } from "@/lib/alumni";
import { addComment } from "@/lib/bulletin";
import { readPost } from "@/lib/api-reads/shared";
import { notifyGuardians } from "@/lib/notify";
import { setSchoolVerified } from "@/lib/superuser";

const { consentApplies, guardiansToTell, parentMaySee, studentsGuardianMaySee } = consent;
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Under Eighteen ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-under-eighteen-${who}-${STAMP}@test.invalid`;

/**
 * The suite's schools. S: a checked school, where its pupils study, board and take seats. K: a checked college.
 * N, M and W: schools the operator has not checked. C: a second checked school.
 */
type At = "S" | "K" | "N" | "M" | "W" | "C";
const KIND: Record<At, { checked: boolean; college: boolean }> = {
  S: { checked: true, college: false }, K: { checked: true, college: true }, N: { checked: false, college: false },
  M: { checked: false, college: false }, W: { checked: false, college: false }, C: { checked: true, college: false },
};
const schoolName = (at: At) => `${PREFIX} School ${at}`;

/** The rule's own file, taken by its path, so that a tree without it fails at a case's expectation. */
type RuleFile = typeof import("@/lib/under-eighteen");
const RULE_FILE = fileURLToPath(new URL("../src/lib/under-eighteen.ts", import.meta.url));
const ruleFile = async (): Promise<RuleFile | null> => (existsSync(RULE_FILE) ? ((await import(/* @vite-ignore */ RULE_FILE)) as RuleFile) : null);

const COMPANY: CompanyDetails = { legalName: "ZZ Shalaghar Test Private Limited", gstin: "27AAACZ1234A1Z5", address: "ZZ 1 Test Road, Pune", stateCode: "27", sacCode: "998431", invoicePrefix: "ZZU18", gstPercent: 18, missing: [] };
const PRICES = { STUDENT: { monthly: 9_900, yearly: 99_900 }, TEACHER: { monthly: 19_900, yearly: 199_900 }, EXPERT: { monthly: 49_900, yearly: 499_900 } };
const PURPOSE = "a purpose of this suite's own";
const TWENTY = "2006-06-01";
const SEVENTEEN = "2009-08-01";

const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
const names = new Map<string, string>();
/** The former pupils who commented: each one's allowance is removed by its own key. */
const commenters: string[] = [];
let seq = 0;
let beds = 0;
let seatKind: "ONE_TO_ONE" | "WORKSHOP" = "ONE_TO_ONE";
let assistantSwitch: string | undefined;

const daysBack = (days: number) => new Date(Date.now() - days * 86_400_000);
const born = (key: string) => new Date(`${key}T00:00:00.000Z`);
const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

async function school(at: At): Promise<string> {
  const id = (
    await owner.school.create({
      data: {
        // Enabled for its students, as the sale asks (decision 0012, decision 3).
        isTestFixture: true, name: schoolName(at), slug: `zz-under-eighteen-${at.toLowerCase()}-${STAMP}`, code: `ZUE${at}${TAIL}`, contactEmail: MAIL(`school-${at.toLowerCase()}`), timezone: "Asia/Kolkata", studentPlanOpen: true,
        ...(KIND[at].checked ? { verifiedAt: new Date() } : {}),
        ...(KIND[at].college ? { kind: "COLLEGE" } : {}),
        ...(at === "S" ? { teacherGuidanceOn: true } : {}),
      },
      select: { id: true },
    })
  ).id;
  schools.push(id);
  return id;
}

/** An account of this suite: no date of birth and the mark "not under eighteen", unless said otherwise. */
async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  seq += 1;
  const label = `${tag}${seq}`;
  const id = (await owner.user.create({ data: { name: `${PREFIX} ${label}`, email: MAIL(label.toLowerCase()), prefs: "{}", isTestFixture: true, birthdate: null, isMinor: false, ...data }, select: { id: true } })).id;
  people.push(id);
  names.set(id, `${PREFIX} ${label}`);
  return id;
}
/** A place of a role at one of the suite's schools: on the roll and active, unless said to have left, to be paused or to be no more than a request. */
async function seat(account: string, at: At, role: string, how: { left?: boolean; paused?: boolean; asked?: boolean } = {}): Promise<string> {
  seq += 1;
  const data = {
    userId: account, schoolId: ids[at]!, role, status: how.asked ? "PENDING" : how.paused ? "SUSPENDED" : "ACTIVE", joinedAt: daysBack(300), leftAt: how.left ? daysBack(30) : null,
    ...(how.paused ? { suspendedAt: daysBack(40), suspendedReason: "a reason of this suite's own" } : {}),
    ...(role === "STUDENT" ? { studentCode: `STU-ZUE${TAIL.slice(-5)}-${seq}` } : {}),
  };
  return (await owner.membership.create({ data, select: { id: true } })).id;
}
/** A parent's link to a pupil's place: its id. */
const linked = async (parent: string, at: At, place: string) =>
  (await owner.guardianship.create({ data: { parentUserId: parent, studentMembershipId: place, studentSchoolId: ids[at]!, relation: "PARENT", status: "ACTIVE" }, select: { id: true } })).id;
/** A student of one of the suite's schools with no date of birth, the stored mark as said, and a parent linked. */
async function family(at: At, mark: boolean, data: Record<string, unknown> = {}) {
  const pupil = await person("Pupil", { isMinor: mark, ...data });
  const place = await seat(pupil, at, "STUDENT");
  const parent = await person("Parent");
  const link = await linked(parent, at, place);
  return { pupil, place, parent, link };
}
const leaves = (place: string) => owner.membership.update({ where: { id: place }, data: { leftAt: daysBack(1) } });

/** Work done as a person signed in at one of the suite's schools in a role, or as a parent: under that session's cookie, removed again. */
async function as<T>(account: string, at: At | null, role: string, work: (ctx: ActiveContext) => Promise<T>): Promise<T> {
  __resetCookies();
  __setHeaders({});
  const own = await createSession(account, { schoolId: at ? ids[at]! : null, role: role as Role });
  try {
    const ctx = await getSession();
    if (!ctx) throw new Error(`no session for ${role}`);
    return await work(ctx);
  } finally {
    __resetCookies();
    await owner.session.deleteMany({ where: { id: own } });
  }
}
const asPupil = <T>(account: string, at: At, work: (ctx: ActiveContext) => Promise<T>) => as(account, at, "STUDENT", work);
const asParent = <T>(account: string, work: (ctx: ActiveContext) => Promise<T>) => as(account, null, "PARENT", work);

/** The operator, under the operator's own binding: the check of a school given or withdrawn through the product's writer. */
const operator = (): ActiveContext =>
  ({
    sessionId: "test", membershipId: null, schoolId: null, role: null,
    user: { id: ids.operator!, name: "Operator", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: true, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  }) as ActiveContext;
const check = (at: At, on: boolean) => forTenant({ schoolIds: [], userId: ids.operator!, joinCode: null, isSuperuser: true }, () => setSchoolVerified(operator(), ids[at]!, on));

/** How many notices an account holds of one kind. */
const told = (account: string, where: Record<string, unknown>) => owner.notification.count({ where: { userId: account, ...where } });

/** A time a teacher of the first school offers: free unless a price is given. */
async function slot(pricePaise = 0): Promise<string> {
  seq += 1;
  const startsAt = new Date(Date.now() + 72 * 3_600_000 + seq * 60_000);
  const data = { providerUserId: ids.teacher!, providerKind: "TEACHER", teacherSchoolId: ids.S!, kind: seatKind, title: `${PREFIX} time ${seq}`, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), meetingUrl: `https://meet.jit.si/zz-under-eighteen-${STAMP}-${seq}`, pricePaise };
  return (await owner.gigSlot.create({ data, select: { id: true } })).id;
}
/** A bed in the first school's hostel for a pupil's place. */
async function boards(place: string): Promise<void> {
  beds += 1;
  await owner.hostelAllotment.create({
    data: { schoolId: ids.S!, membershipId: place, roomId: ids.room!, bed: beds, fromDate: todayKey("Asia/Kolkata"), status: "ACTIVE", activePupilKey: place, activeBedKey: `${ids.room!}:${beds}`, allottedByUserId: ids.office! },
  });
}
const leaveAsk = () => ({ kind: "HOME" as const, fromAt: inHours(1), toAt: inHours(30), destination: "ZZ a town", reason: "" });

/**
 * How a pupil of the first school is read in three places that read in different ways: their own offer of a plan, a free
 * seat they ask for, and hostel leave they ask for. Each reading is a fresh ask; the seats asked before are taken away
 * first, so that the free allowance is never what answers.
 */
async function readings(pupil: string, place: string) {
  await owner.gigBooking.deleteMany({ where: { studentMembershipId: place } });
  setActivePlansForTests(["STUDENT"]);
  try {
    const offer = (await asPupil(pupil, "S", (ctx) => passOverview(ctx))).offers.map((o) => o.buy);
    const asked = await asPupil(pupil, "S", async (ctx) => bookSeat(ctx, { slotId: await slot(), purpose: PURPOSE }));
    const leave = await asPupil(pupil, "S", (ctx) => requestLeave(ctx, leaveAsk()));
    return { offer, seat: asked.ok ? asked.status : asked.errorKey, leave: leave.status };
  } finally {
    setActivePlansForTests([]);
  }
}
const AS_A_CHILD = { offer: ["ASK_GUARDIAN"], seat: "PENDING_CONSENT", leave: "AWAITING_CONSENT" };
const AS_AN_ADULT = { offer: ["PAY"], seat: "CONFIRMED", leave: "PENDING" };
/** A pupil's own offer of a plan, at any of the suite's schools: the one reading that needs nothing but the place. */
async function offerAt(pupil: string, at: At) {
  setActivePlansForTests(["STUDENT"]);
  try {
    return (await asPupil(pupil, at, (ctx) => passOverview(ctx))).offers.map((o) => o.buy);
  } finally {
    setActivePlansForTests([]);
  }
}

/* -------------------------------------------------------------------------- */
/* The places that decide for a student, each for a student with no date of birth */
/* -------------------------------------------------------------------------- */

/** Buying a plan: their own offer is to ask a parent, never to pay, and the ask is taken. */
async function plan(mark: boolean) {
  const { pupil, parent } = await family("S", mark);
  setActivePlansForTests(["STUDENT"]);
  try {
    const own = await asPupil(pupil, "S", (ctx) => passOverview(ctx));
    expect(own.offers.map((o) => [o.plan, o.buy]), "the pupil's own offer").toEqual([["STUDENT", "ASK_GUARDIAN"]]);
    expect(await asPupil(pupil, "S", (ctx) => askGuardianForPass(ctx, "STUDENT")), "the ask of a parent").toEqual({ told: 1, already: false });
    expect(await told(parent, { titleKey: "passes.notifAsk" }), "the parent is told").toBe(1);
  } finally {
    setActivePlansForTests([]);
  }
}

/** A guardian's child: the guardian's offer is never that the child buys their own, and at the college the guardian reads the family's pages with no grant. */
async function guardiansChild(mark: boolean) {
  const atSchool = await family("S", mark);
  setActivePlansForTests(["STUDENT"]);
  try {
    const offers = await asParent(atSchool.parent, (ctx) => passOverview(ctx));
    expect(offers.offers.map((o) => [o.holder.studentMembershipId, o.buy]), "the guardian's offer for the child").toEqual([[atSchool.place, "PAY"]]);
  } finally {
    setActivePlansForTests([]);
  }
  const atCollege = await family("K", mark);
  await asParent(atCollege.parent, async () => {
    expect((await familyChildren(atCollege.parent)).map((c) => [c.studentMembershipId, c.adult, c.guarded, c.readable]), "the family's children").toEqual([[atCollege.place, false, false, true]]);
    expect((await childAccess(atCollege.parent, atCollege.place)).refused, "a family page that names no grant").toBeNull();
  });
}

/** A seat at a session: a free one waits for a guardian's consent, and a priced one is not the pupil's to pay. */
async function aSeat(mark: boolean) {
  const { pupil, place, parent } = await family("S", mark);
  const asked = await asPupil(pupil, "S", async (ctx) => bookSeat(ctx, { slotId: await slot(), purpose: PURPOSE }));
  expect(asked, "a free seat the pupil asks for").toMatchObject({ ok: true, status: "PENDING_CONSENT" });
  expect(await told(parent, { titleKey: "gigs.notifConsent" }), "the guardian is asked").toBe(1);
  expect((await asPupil(pupil, "S", (ctx) => familySessions(ctx))).children.map((c) => c.selfPays), "who pays for a priced seat").toEqual([false]);
  const waiting = await owner.gigBooking.create({
    data: { schoolId: ids.S!, slotId: await slot(15_000), studentMembershipId: place, providerUserId: ids.teacher!, kind: seatKind, bookedByUserId: parent, purpose: PURPOSE, status: "PENDING_PAYMENT", paid: true },
    select: { id: true },
  });
  await expect(asPupil(pupil, "S", (ctx) => seatCheckout(ctx, waiting.id)), "a priced seat waiting for its payment").rejects.toMatchObject({ key: "common.birthdateNotOnRecord" });
}

/** A permission slip: the pupil's own answer is refused, and a guardian's "no" stands. */
async function aSlip(mark: boolean) {
  const { pupil, place, parent } = await family("S", mark);
  seq += 1;
  const post = (
    await owner.post.create({
      data: { schoolId: ids.S!, authorUserId: ids.office!, scope: "SCHOOL", title: `${PREFIX} slip ${seq}`, body: "ZZ", tags: "[]", media: "[]", status: "APPROVED", reviewedAt: new Date(), audience: "ALL", consentQuestion: "May your child go?", consentBy: null },
      select: { id: true },
    })
  ).id;
  await expect(asPupil(pupil, "S", (ctx) => answerSlip(ctx, post, { studentMembershipId: place, answer: "YES" })), "the pupil's own answer").rejects.toMatchObject({ key: "common.birthdateNotOnRecord" });
  expect(await owner.postConsent.count({ where: { postId: post } }), "nothing answered yet").toBe(0);
  const answered = await asParent(parent, (ctx) => answerSlip(ctx, post, { studentMembershipId: place, answer: "NO" }));
  expect(answered.children.map((c) => [c.studentMembershipId, c.answer]), "the guardian's answer").toEqual([[place, "NO"]]);
  expect((await asPupil(pupil, "S", (ctx) => slipForReader(ctx, post))).children, "the slip is not the pupil's own to answer").toEqual([]);
  expect(await owner.postConsent.findMany({ where: { postId: post }, select: { answer: true, answeredByUserId: true } }), "the answer on record").toEqual([{ answer: "NO", answeredByUserId: parent }]);
}

/** Hostel leave: the boarder's own ask waits for a guardian's consent, and the guardians are told. */
async function hostelLeave(mark: boolean) {
  const { pupil, place, parent } = await family("S", mark);
  await boards(place);
  const asked = await asPupil(pupil, "S", (ctx) => requestLeave(ctx, leaveAsk()));
  expect(asked.status, "the boarder's own ask").toBe("AWAITING_CONSENT");
  expect(await told(parent, { titleKey: "hostel.notifConsentTitle" }), "the guardian is told").toBe(1);
  expect(await told(ids.warden!, { titleKey: "hostel.notifLeaveAsk", titleVars: { contains: names.get(pupil)! } }), "the warden is not asked yet").toBe(0);
}

/** A placement, at the college: applying does not share the record until a guardian consents. */
async function aPlacement(mark: boolean) {
  const { pupil, place, parent } = await family("K", mark);
  const applied = await asPupil(pupil, "K", (ctx) => applyToDrive(ctx, ids.drive!));
  expect(applied.consentAt, "the application's consent").toBeNull();
  expect(await owner.driveApplication.findUniqueOrThrow({ where: { driveId_studentMembershipId: { driveId: ids.drive!, studentMembershipId: place } }, select: { consentAt: true } })).toEqual({ consentAt: null });
  expect(await told(parent, { titleKey: "placement.notifGuardianConsentAsk" }), "the guardian is asked").toBe(1);
}

/** What a guardian sees of a college student: attendance, results, money and messages, with no grant. */
async function guardianSees(mark: boolean) {
  const { place, parent } = await family("K", mark);
  seq += 1;
  const thread = (await owner.remarkThread.create({ data: { schoolId: ids.K!, studentMembershipId: place, teacherMembershipId: ids.facultyPlace!, subject: `${PREFIX} thread ${seq}` }, select: { id: true } })).id;
  await asParent(parent, async (ctx) => {
    for (const grant of ["ATTENDANCE", "RESULTS", "MONEY", "MESSAGES"] as const) {
      expect(await parentMaySee(place, grant, parent), `what ${grant} guards`).toBe(true);
      expect((await childAccess(parent, place, grant)).refused, `the family page of ${grant}`).toBeNull();
    }
    expect(await studentsGuardianMaySee([place], "RESULTS", parent), "the guardian's children whose results are open").toEqual([place]);
    expect((await guardiansToTell([place], "ATTENDANCE")).get(place), "who a notice of attendance goes to").toEqual([parent]);
    expect((await familyFees(ctx)).children.map((c) => c.studentMembershipId), "the family's fees").toEqual([place]);
    expect((await listThreads(ctx)).map((t) => t.id), "the family's messages").toEqual([thread]);
  });
}

/** At the college: ending a guardian's link is refused, and a guardian's claim is not the student's to decide. */
async function linkAndClaim(mark: boolean) {
  const { pupil, place, link } = await family("K", mark);
  const claimant = await person("Claimant");
  const claim = (await owner.guardianClaim.create({ data: { schoolId: ids.K!, studentMembershipId: place, claimantUserId: claimant }, select: { id: true } })).id;
  await expect(asPupil(pupil, "K", (ctx) => endGuardianLinkAsStudent(ctx, link)), "the student's ending of a guardian's link").rejects.toMatchObject({ key: "common.birthdateNotOnRecordCollege" });
  expect((await owner.guardianship.findUniqueOrThrow({ where: { id: link }, select: { status: true } })).status, "the link").toBe("ACTIVE");
  expect(await asPupil(pupil, "K", (ctx) => waitingClaimsForStudent(ctx)), "the claims that wait for the student's own answer").toEqual([]);
  await expect(asPupil(pupil, "K", (ctx) => decideClaim(ctx, claim, "DECLINE")), "the student's own deciding").rejects.toMatchObject({ key: "access.claimNotFound" });
  expect((await as(ids.officeK!, "K", "ADMIN", (ctx) => waitingClaimsForOffice(ctx))).map((c) => c.id), "the claims that wait for the office").toContain(claim);
  expect((await owner.guardianClaim.findUniqueOrThrow({ where: { id: claim }, select: { status: true } })).status, "the claim").toBe("PENDING");
}

/** At the college: the guardians are told of an incident and of a certificate, a competition entry waits for a guardian's yes, a guardian's switch turns the assistant off, and the guardians are told of its first use. */
async function collegeNotices(mark: boolean) {
  const { pupil, place, parent } = await family("K", mark);
  seq += 1;
  const incident = await as(ids.officeK!, "K", "ADMIN", (ctx) =>
    recordIncident(ctx, { studentMembershipId: place, kind: "ILLNESS", severity: "MINOR", place: "", title: `${PREFIX} felt faint ${seq}`, body: "ZZ a short note.", actionTaken: "", notifyGuardians: true }),
  );
  expect(await told(parent, { kind: "INCIDENT", url: { contains: incident.id } }), "the guardian is told of the incident").toBe(1);
  const paper = (await owner.issuedCertificate.create({ data: { schoolId: ids.K!, studentMembershipId: place, kind: "BONAFIDE", locale: "en", serial: `ZZ-U18-${seq}`, number: seq, title: "Bonafide certificate", code: `ZZU18${seq}${TAIL}` }, select: { id: true } })).id;
  await as(ids.officeK!, "K", "ADMIN", (ctx) => revokeCertificate(ctx, paper, "a reason of this suite's own"));
  expect(await told(parent, { titleKey: "pupilRecord.certificateRevoked", url: `/certificates/${paper}` }), "the guardian is told of the certificate").toBe(1);
  const entered = await asPupil(pupil, "K", (ctx) => enterCompetition(ctx, ids.competition!));
  expect(entered.awaitingConsent, "the competition entry waits").toBe(true);
  expect(await told(parent, { titleKey: "notifTitle.childWantsToEnter" }), "the guardian is asked for a yes").toBe(1);
  await owner.assistantChildSetting.create({ data: { schoolId: ids.K!, studentMembershipId: place, optedOut: true, changedByUserId: parent, changedAt: new Date() } });
  expect((await asPupil(pupil, "K", (ctx) => assistantStatus(ctx))).reason, "the guardian's switch").toBe("OPTED_OUT");
  expect(await asPupil(pupil, "K", () => noticeGuardiansOnce(ids.K!, place)), "the first use of the assistant").toBe(true);
  expect(await told(parent, { titleKey: "assistantService.noticeTitle" }), "the guardian is told of it").toBe(1);
}

/** A former pupil with no date of birth: joining the directory is refused, they are not made a mentor, and their comment waits for review. */
async function formerPupil(mark: boolean) {
  const alumnus = await person("FormerPupil", { isMinor: mark });
  const row = await seat(alumnus, "S", "ALUMNUS");
  commenters.push(alumnus);
  expect((await as(alumnus, "S", "ALUMNUS", (ctx) => alumniDirectory(ctx))).canJoin, "whether they may join the directory").toBe(false);
  await expect(as(alumnus, "S", "ALUMNUS", (ctx) => joinAlumniDirectory(ctx, { city: "", occupation: "", contactPref: "OFFICE" })), "joining the directory").rejects.toMatchObject({ key: "common.birthdateNotOnRecord" });
  await expect(as(ids.office!, "S", "ADMIN", (ctx) => setAlumnusMentor(ctx, row, true)), "being made a mentor").rejects.toMatchObject({ key: "alumni.refuseMentorMinor" });
  expect((await as(alumnus, "S", "ALUMNUS", (ctx) => readPost(ctx, ids.post!))).commentsWillBeHeld, "what the post says of a comment beforehand").toBe(true);
  expect(await as(alumnus, "S", "ALUMNUS", (ctx) => addComment(ctx, ids.post!, "a comment of this suite's own")), "their comment").toEqual({ status: "PENDING" });
}

const MARKS = [
  { mark: false, said: "the stored mark saying adult" },
  { mark: true, said: "the stored mark saying under eighteen" },
] as const;

beforeAll(async () => {
  if (!ENV.appUser) return;
  process.env.EMAIL_TRANSPORT ??= "devbox";
  assistantSwitch = process.env.ASSISTANT_ENABLED;
  delete process.env.ASSISTANT_ENABLED;
  const settings = await owner.gigSettings.findUnique({ where: { id: "gigs" }, select: { pupilFreeOneToOnes: true, pupilFreeWorkshops: true } });
  if (!settings) throw new Error("GigSettings has no row: run any gig door once first");
  seatKind = settings.pupilFreeOneToOnes >= 1 ? "ONE_TO_ONE" : "WORKSHOP";
  setPassSaleForTests({ company: COMPANY, prices: PRICES });
  // The sale for a child under eighteen open, as its guardian pays (decision 0012, point 32).
  setPlanSaleDaysForTests({ firstOnSale: null, minorSaleOpened: new Date("2026-12-01T00:00:00.000Z") });
  setActivePlansForTests([]);
  for (const at of ["S", "K", "N", "M", "W", "C"] as const) ids[at] = await school(at);
  await owner.schoolModule.createMany({ data: [{ schoolId: ids.S!, module: "HOSTEL" }, { schoolId: ids.S!, module: "ALUMNI" }, { schoolId: ids.K!, module: "PLACEMENT" }, { schoolId: ids.K!, module: "ASSISTANT" }] });
  ids.operator = await person("Operator", { isSuperuser: true });
  ids.office = await person("Office");
  await seat(ids.office, "S", "ADMIN");
  ids.teacher = await person("Teacher");
  await seat(ids.teacher, "S", "TEACHER");
  ids.warden = await person("Warden");
  await seat(ids.warden, "S", "WARDEN");
  ids.officeK = await person("CollegeOffice");
  await seat(ids.officeK, "K", "ADMIN");
  ids.faculty = await person("Faculty");
  ids.facultyPlace = await seat(ids.faculty, "K", "FACULTY");
  ids.hostel = (await owner.hostel.create({ data: { schoolId: ids.S!, name: `${PREFIX} hostel`, kind: "MIXED" }, select: { id: true } })).id;
  ids.room = (await owner.hostelRoom.create({ data: { schoolId: ids.S!, hostelId: ids.hostel, number: "101", beds: 500 }, select: { id: true } })).id;
  ids.post = (
    await owner.post.create({ data: { schoolId: ids.S!, authorUserId: ids.office, scope: "SCHOOL", title: `${PREFIX} sports day`, body: "ZZ", tags: "[]", media: "[]", status: "APPROVED", reviewedAt: new Date() }, select: { id: true } })
  ).id;
  ids.company = (await owner.company.create({ data: { name: `${PREFIX} company`, identifier: `ZZ-U18-${STAMP}`, sectors: JSON.stringify(["IT_SOFTWARE"]), pointOfContact: "ZZ", verifiedAt: new Date() }, select: { id: true } })).id;
  ids.drive = (
    await owner.drive.create({ data: { schoolId: ids.K!, companyId: ids.company, kind: "ON_CAMPUS", title: `${PREFIX} drive`, packageMinRupees: 600_000, packageMaxRupees: 800_000, status: "OPEN", createdByUserId: ids.officeK }, select: { id: true } })
  ).id;
  ids.competition = (
    await owner.competition.create({ data: { organizerSchoolId: ids.K!, organizerName: schoolName("K"), title: `${PREFIX} quiz`, summary: "ZZ a quiz", status: "PUBLISHED", requiresParentConsent: true, enrolmentOpen: true }, select: { id: true } })
  ).id;
}, 120_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  UNREADABLE.accounts.clear();
  if (ENV.appUser) {
    setPassSaleForTests(null);
    setPlanSaleDaysForTests(null);
    setActivePlansForTests([]);
    if (assistantSwitch === undefined) delete process.env.ASSISTANT_ENABLED;
    else process.env.ASSISTANT_ENABLED = assistantSwitch;
  }
  if (schools.length > 0 || people.length > 0) {
    // The allowances of this suite's own commenters, each by its own key.
    if (commenters.length > 0) await owner.rateLimit.deleteMany({ where: { bucket: { in: commenters.map((account) => `comment:${account}`) } } });
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: people } } });
    await owner.session.deleteMany({ where: { userId: { in: people } } });
    // The times this suite's teacher offered, with every seat asked at them.
    await owner.gigSlot.deleteMany({ where: { providerUserId: { in: people } } });
    await owner.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    // The schools' own rows go with them: places, modules, the hostel, posts, the drive, the competition, papers, claims.
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    if (ids.company) await owner.company.deleteMany({ where: { id: ids.company } });
    await owner.user.deleteMany({ where: { id: { in: people } } });
  }
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("who counts as under eighteen, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("the rule, line by line in its order: a date of birth decides, for anyone; with none a staff post that counts makes an adult; with none and no such post a student's place or a former pupil's row makes under eighteen, whatever the stored mark says; anyone else is read by the stored mark", async () => {
    const file = await ruleFile();
    expect(file, "the rule's own file").not.toBeNull();
    const { underEighteen } = file!;
    const now = new Date("2026-12-12T20:00:00.000Z");
    const none = { staffPost: false, studentPlace: false, formerPupil: false };
    expect(underEighteen({ birthdate: born("2009-06-01"), isMinor: false }, { ...none, staffPost: true }, "Asia/Kolkata", now), "a teacher whose date shows seventeen").toBe(true);
    expect(underEighteen({ birthdate: born("2006-06-01"), isMinor: true }, { ...none, studentPlace: true }, "Asia/Kolkata", now), "a student whose date shows twenty").toBe(false);
    expect(underEighteen({ birthdate: born("2008-12-13"), isMinor: true }, none, "Asia/Kolkata", now), "eighteen on the day, where the day has turned").toBe(false);
    expect(underEighteen({ birthdate: born("2008-12-13"), isMinor: true }, none, "UTC", now), "and not yet, where it has not").toBe(true);
    expect(underEighteen({ birthdate: null, isMinor: true }, { staffPost: true, studentPlace: true, formerPupil: true }, "Asia/Kolkata", now), "no date and a staff post that counts, also with a student's place").toBe(false);
    expect(underEighteen({ birthdate: null, isMinor: false }, { ...none, studentPlace: true }, "Asia/Kolkata", now), "no date and a student's place, the mark saying adult").toBe(true);
    expect(underEighteen({ birthdate: null, isMinor: false }, { ...none, formerPupil: true }, "Asia/Kolkata", now), "no date and a former pupil's row, the mark saying adult").toBe(true);
    expect(underEighteen({ birthdate: null, isMinor: true }, none, "Asia/Kolkata", now), "none of these, by the mark").toBe(true);
    expect(underEighteen({ birthdate: null, isMinor: false }, none, "Asia/Kolkata", now), "none of these, by the mark, the other way").toBe(false);
  });

  it("the loader reads a student's place that is on the roll or paused, and neither one that was left nor one that is no more than a request", async () => {
    const file = await ruleFile();
    expect(file, "the rule's own file").not.toBeNull();
    const onRoll = await person("OnRoll");
    await seat(onRoll, "S", "STUDENT");
    const paused = await person("Paused");
    await seat(paused, "S", "STUDENT", { paused: true });
    const left = await person("Left");
    await seat(left, "S", "STUDENT", { left: true });
    const asked = await person("Asked");
    await seat(asked, "S", "STUDENT", { asked: true });
    const place = { staffPost: false, studentPlace: true, formerPupil: false };
    const none = { staffPost: false, studentPlace: false, formerPupil: false };
    expect(await file!.ageFacts(onRoll), "on the roll").toEqual(place);
    expect(await file!.ageFacts(paused), "paused").toEqual(place);
    expect(await file!.ageFacts(left), "left").toEqual(none);
    expect(await file!.ageFacts(asked), "no more than a request").toEqual(none);
  }, 30_000);

  it("the loader reads a former pupil's row that is open, active or paused, and not one that was closed", async () => {
    const file = await ruleFile();
    expect(file, "the rule's own file").not.toBeNull();
    const open = await person("FormerOpen");
    await seat(open, "S", "ALUMNUS");
    const paused = await person("FormerPaused");
    await seat(paused, "S", "ALUMNUS", { paused: true });
    const closed = await person("FormerClosed");
    await seat(closed, "S", "ALUMNUS", { left: true });
    const former = { staffPost: false, studentPlace: false, formerPupil: true };
    expect(await file!.ageFacts(open), "open").toEqual(former);
    expect(await file!.ageFacts(paused), "paused").toEqual(former);
    expect(await file!.ageFacts(closed), "closed").toEqual({ ...former, formerPupil: false });
  }, 30_000);

  it("the loader reads a staff post held, paused or left, a support worker's among them, and not a row that is no more than a request; a guardian holds no post", async () => {
    const file = await ruleFile();
    expect(file, "the rule's own file").not.toBeNull();
    const post = { staffPost: true, studentPlace: false, formerPupil: false };
    const held = await person("PostHeld");
    await seat(held, "C", "TEACHER");
    const paused = await person("PostPaused");
    await seat(paused, "C", "LIBRARIAN", { paused: true });
    const left = await person("PostLeft");
    await seat(left, "C", "TEACHER", { left: true });
    const support = await person("Support");
    await seat(support, "C", "SUPPORT");
    const asked = await person("PostAsked");
    await seat(asked, "C", "TEACHER", { asked: true });
    const parent = (await family("C", false)).parent;
    expect(await file!.ageFacts(held), "held").toEqual(post);
    expect(await file!.ageFacts(paused), "paused").toEqual(post);
    expect(await file!.ageFacts(left), "left").toEqual(post);
    expect(await file!.ageFacts(support), "a support worker's").toEqual(post);
    expect(await file!.ageFacts(asked), "no more than a request").toEqual({ ...post, staffPost: false });
    expect(await file!.ageFacts(parent), "a guardian").toEqual({ ...post, staffPost: false });
  }, 30_000);

  it("the loader is never asked from inside a tenant transaction's work: it refuses there, and so does the form for an account known by its id", async () => {
    const file = await ruleFile();
    expect(file, "the rule's own file").not.toBeNull();
    const account = await person("AskedInside");
    const said = (asked: Promise<unknown>) => asked.then(() => "answered", (error: Error) => error.message);
    const [facts, byId] = await db.$tenantTransaction(async () => [await said(file!.ageFacts(account)), await said(file!.countsUnderEighteenById(account))]);
    expect(facts).toMatch(/^ageFacts: asked from inside a tenant transaction's work/);
    expect(byId).toMatch(/^countsUnderEighteenById: asked from inside a tenant transaction's work/);
  }, 30_000);

  for (const { mark, said } of MARKS) {
    describe(`in each place that holds a student's place, a student with no date of birth on record is read as under eighteen, ${said}`, () => {
      it("buying a plan: their own offer is to ask a parent, never to pay, and the ask is taken", () => plan(mark), 60_000);
      it("a guardian's child: the guardian's offer is never that the child buys their own, and at a college the guardian reads the family's pages with no grant", () => guardiansChild(mark), 60_000);
      it("a seat at a session: a free one waits for a guardian's consent, and a priced one is not the student's to pay", () => aSeat(mark), 60_000);
      it("a permission slip: the student's own answer is refused, and a guardian's no stands", () => aSlip(mark), 60_000);
      it("hostel leave: the boarder's own ask waits for a guardian's consent, and the guardians are told", () => hostelLeave(mark), 60_000);
      it("a placement, at a college: applying does not share the record until a guardian consents", () => aPlacement(mark), 60_000);
      it("what a guardian sees of a college student: attendance, results, money and messages, with no grant", () => guardianSees(mark), 60_000);
      it("at a college: ending a guardian's link is refused, and a guardian's claim is not the student's to decide", () => linkAndClaim(mark), 60_000);
      it("at a college: the guardians are told of an incident and of a certificate, a competition entry waits for a guardian's yes, a guardian's switch turns the assistant off, and the guardians are told of its first use", () => collegeNotices(mark), 90_000);
    });
    it(`a former pupil with no date of birth on record is read as under eighteen in joining the directory, in being made a mentor and in a comment's review, ${said}: joining is refused, they are not made a mentor, and their comment waits`, () => formerPupil(mark), 60_000);
  }

  it("a staff post at another school, held and then left, makes a student with no date of birth an adult in a plan's offer, at a seat and in hostel leave, also where the stored mark says under eighteen; a guardian's offer then says that such a child buys their own", async () => {
    const { pupil, place, parent } = await family("S", true);
    await boards(place);
    const post = await seat(pupil, "C", "TEACHER");
    expect(await readings(pupil, place), "the post held").toEqual(AS_AN_ADULT);
    await leaves(post);
    expect(await readings(pupil, place), "the post left").toEqual(AS_AN_ADULT);
    setActivePlansForTests(["STUDENT"]);
    try {
      expect((await asParent(parent, (ctx) => passOverview(ctx))).offers.map((o) => [o.holder.studentMembershipId, o.buy]), "the guardian's offer for a child of a school").toEqual([[place, "ADULT_BUYS_OWN"]]);
    } finally {
      setActivePlansForTests([]);
    }
  }, 120_000);

  it("a date of birth on record decides in a plan's offer, at a seat, in hostel leave and in joining the directory, whatever the stored mark says: one that shows eighteen or over makes an adult, and one that shows seventeen makes under eighteen", async () => {
    const older = await family("S", true, { birthdate: born(TWENTY) });
    await boards(older.place);
    expect(await readings(older.pupil, older.place), "a date that shows twenty, the mark saying under eighteen").toEqual(AS_AN_ADULT);
    const younger = await family("S", false, { birthdate: born(SEVENTEEN) });
    await boards(younger.place);
    expect(await readings(younger.pupil, younger.place), "a date that shows seventeen, the mark saying adult").toEqual(AS_A_CHILD);
    const former = await person("FormerPupilOfTwenty", { birthdate: born(TWENTY), isMinor: true });
    await seat(former, "S", "ALUMNUS");
    expect((await as(former, "S", "ALUMNUS", (ctx) => joinAlumniDirectory(ctx, { city: "", occupation: "", contactPref: "OFFICE" }))).listed, "a former pupil whose date shows twenty, the mark saying under eighteen").toBe(true);
    const formerChild = await person("FormerPupilOfSeventeen", { birthdate: born(SEVENTEEN), isMinor: false });
    await seat(formerChild, "S", "ALUMNUS");
    await expect(as(formerChild, "S", "ALUMNUS", (ctx) => joinAlumniDirectory(ctx, { city: "", occupation: "", contactPref: "OFFICE" })), "a former pupil whose date shows seventeen, the mark saying adult").rejects.toMatchObject({ key: "alumni.refuseMinor" });
  }, 120_000);

  it("a student of twenty with a date of birth on record is treated as an adult: at a school in a plan's offer, a seat and hostel leave, and at a college the grants are theirs to give, a guardian sees nothing without one and their application carries its consent; a former pupil of twenty joins the directory", async () => {
    const atSchool = await family("S", false, { birthdate: born(TWENTY) });
    await boards(atSchool.place);
    expect(await readings(atSchool.pupil, atSchool.place), "at a school").toEqual(AS_AN_ADULT);
    const atCollege = await family("K", false, { birthdate: born(TWENTY) });
    expect(await asPupil(atCollege.pupil, "K", () => consentApplies(atCollege.place)), "the grants apply").toBe(true);
    expect(await asParent(atCollege.parent, () => parentMaySee(atCollege.place, "RESULTS", atCollege.parent)), "a guardian with no grant").toBe(false);
    expect((await asPupil(atCollege.pupil, "K", (ctx) => applyToDrive(ctx, ids.drive!))).consentAt, "the application's consent").not.toBeNull();
    const alumnus = await person("FormerPupilGrown", { birthdate: born(TWENTY) });
    await seat(alumnus, "S", "ALUMNUS");
    expect((await as(alumnus, "S", "ALUMNUS", (ctx) => joinAlumniDirectory(ctx, { city: "", occupation: "", contactPref: "OFFICE" }))).listed, "a former pupil of twenty in the directory").toBe(true);
  }, 120_000);

  it("a staff post at a school the operator has not checked does not make a person an adult who is or was at another school or college here: with a student's place at another school they are read as under eighteen in a plan's offer, at a seat and in hostel leave, the post held and the post left", async () => {
    const { pupil, place } = await family("S", false);
    await boards(place);
    const post = await seat(pupil, "N", "TEACHER");
    expect(await readings(pupil, place), "the post held").toEqual(AS_A_CHILD);
    await leaves(post);
    expect(await readings(pupil, place), "the post left").toEqual(AS_A_CHILD);
  }, 120_000);

  it("and a staff post at a school the operator has checked makes such a person an adult in the same three places", async () => {
    const { pupil, place } = await family("S", false);
    await boards(place);
    await seat(pupil, "C", "TEACHER");
    expect(await readings(pupil, place)).toEqual(AS_AN_ADULT);
  }, 60_000);

  it("a person whose only places are a student's place and a staff post at the one school the operator has not checked is read as an adult in their own offer of a plan: they are and were at no other school or college here", async () => {
    const pupil = await person("OnlyHere");
    await seat(pupil, "N", "STUDENT");
    await seat(pupil, "N", "TEACHER");
    expect(await offerAt(pupil, "N")).toEqual(["PAY"]);
  }, 60_000);

  it("of two staff posts at two schools the operator has not checked, neither counts for a person who is a student at one of them: they are read as under eighteen in their own offer of a plan", async () => {
    const pupil = await person("TwoPosts");
    await seat(pupil, "N", "STUDENT");
    await seat(pupil, "N", "TEACHER");
    await seat(pupil, "M", "TEACHER");
    expect(await offerAt(pupil, "N")).toEqual(["ASK_GUARDIAN"]);
  }, 60_000);

  it("once the operator has checked the school of a staff post, the post counts and its holder with no date of birth is read as an adult in their own offer of a plan; once the check is withdrawn, a student among them is read as under eighteen there again", async () => {
    const { pupil } = await family("S", false);
    await seat(pupil, "W", "TEACHER");
    expect(await offerAt(pupil, "S"), "the school of the post not checked").toEqual(["ASK_GUARDIAN"]);
    expect(await check("W", true)).toMatchObject({ ok: true });
    try {
      expect(await offerAt(pupil, "S"), "the school of the post checked").toEqual(["PAY"]);
    } finally {
      expect(await check("W", false)).toMatchObject({ ok: true });
    }
    expect(await offerAt(pupil, "S"), "the check withdrawn").toEqual(["ASK_GUARDIAN"]);
  }, 90_000);

  it("at a school or a junior college no age is read for the grants, for a notice to the guardians, for a family page, or in a guardian's own booking and a guardian's own ask for leave: each answers where the student's places cannot be read; the plans' offers read every child's age, and a college's reader then throws and guesses none, but for a student whose date of birth decides", async () => {
    const atSchool = await family("S", false);
    await boards(atSchool.place);
    const atCollege = await family("K", false);
    const dated = await family("K", false, { birthdate: born(TWENTY) });
    for (const account of [atSchool.pupil, atCollege.pupil, dated.pupil]) UNREADABLE.accounts.add(account);
    try {
      await asPupil(atSchool.pupil, "S", async () => {
        expect(await consentApplies(atSchool.place), "whether the grants apply at a school").toBe(false);
        expect(await notifyGuardians(atSchool.place, (name) => ({ schoolId: ids.S!, kind: "SYSTEM", titleKey: "hostel.notifConsentTitle", titleVars: { name }, url: "/parent/hostel" })), "the guardians told of a school's notice").toBe(1);
      });
      expect(await told(atSchool.parent, { titleKey: "hostel.notifConsentTitle" }), "the notice a guardian holds").toBe(1);
      await asParent(atSchool.parent, async (ctx) => {
        expect(await parentMaySee(atSchool.place, "RESULTS", atSchool.parent), "what a guardian sees at a school").toBe(true);
        expect((await guardiansToTell([atSchool.place], "ATTENDANCE")).get(atSchool.place), "who a school's notice goes to").toEqual([atSchool.parent]);
        expect((await childAccess(atSchool.parent, atSchool.place)).refused, "a family page").toBeNull();
        expect((await familyChildren(atSchool.parent)).map((c) => [c.studentMembershipId, c.adult, c.guarded]), "the family's children").toEqual([[atSchool.place, false, false]]);
        expect(await bookSeat(ctx, { slotId: await slot(), studentMembershipId: atSchool.place, purpose: PURPOSE }), "a guardian's own booking").toMatchObject({ ok: true, status: "CONFIRMED" });
        expect((await requestLeave(ctx, { ...leaveAsk(), childId: atSchool.place })).status, "a guardian's own ask for leave").toBe("PENDING");
        const every = familyChildren as unknown as (parentUserId: string, opts: { everyAge: boolean }) => Promise<unknown>;
        await expect(every(atSchool.parent, { everyAge: true }), "the plans' offers, which read every child's age").rejects.toThrow("the places of this account could not be read");
      });
      await expect(asPupil(atCollege.pupil, "K", () => consentApplies(atCollege.place)), "whether the grants apply at a college").rejects.toThrow("the places of this account could not be read");
      await expect(asParent(atCollege.parent, () => guardiansToTell([atCollege.place], "ATTENDANCE")), "who a college's notice goes to").rejects.toThrow("the places of this account could not be read");
      await expect(asParent(atCollege.parent, () => childAccess(atCollege.parent, atCollege.place)), "a family page at a college").rejects.toThrow("the places of this account could not be read");
      expect(await asPupil(dated.pupil, "K", () => consentApplies(dated.place)), "a college's student whose date of birth decides, with no read").toBe(true);
      expect((await asParent(dated.parent, () => guardiansToTell([dated.place], "ATTENDANCE"))).get(dated.place), "and in the reading for a list").toEqual([]);
    } finally {
      UNREADABLE.accounts.clear();
    }
  }, 120_000);

  it("the guardians to tell, asked for several grants at once, are answered for each grant as when each is asked alone", async () => {
    const each = (consent as unknown as { guardiansToTellEach?: (ids: readonly string[], grants: readonly ("ATTENDANCE" | "RESULTS")[]) => Promise<Map<string, Map<string, string[]>>> }).guardiansToTellEach;
    expect(each, "the form for several grants").toBeTypeOf("function");
    const child = await family("K", false);
    const adult = await family("K", false, { birthdate: born(TWENTY) });
    await owner.studentConsent.create({ data: { schoolId: ids.K!, studentMembershipId: adult.place, guardianshipId: adult.link, grant: "ATTENDANCE", grantedAt: new Date() } });
    const places = [child.place, adult.place];
    await as(ids.officeK!, "K", "ADMIN", async () => {
      const told = await each!(places, ["ATTENDANCE", "RESULTS"]);
      expect(Object.fromEntries(told.get("ATTENDANCE")!), "attendance").toEqual({ [child.place]: [child.parent], [adult.place]: [adult.parent] });
      expect(Object.fromEntries(told.get("RESULTS")!), "results").toEqual({ [child.place]: [child.parent], [adult.place]: [] });
      for (const grant of ["ATTENDANCE", "RESULTS"] as const) expect(Object.fromEntries(told.get(grant)!), `${grant}, asked alone`).toEqual(Object.fromEntries(await guardiansToTell(places, grant)));
    });
  }, 60_000);
});
