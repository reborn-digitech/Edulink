/**
 * What was left at the desks of a college (December 2026): a full list said to be the whole, a door that no page showed,
 * a figure whose kind nobody named, a button that threw a claim away. One group of cases to a finding, DSK-1 to DSK-15;
 * the phone's case (DSK-5) stands in apps/mobile/test/screens/college-office.test.tsx, and the words of DSK-3 and
 * DSK-10 are also held where they are drawn, by gap-capacity, gap-dossier and gap-wprincipal.
 *
 * Two ZZ colleges and a ZZ school of this suite's own, removed at the end by their ids. Days are counted from today.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { familyUpiStartSchema, scholarshipClaimsSchema, seatsSchema, visitListSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { listSeats } from "@/lib/academics";
import { markLecture } from "@/lib/academics-attendance";
import { listPoints, pointsOf } from "@/lib/approval-points";
import { remindApprovals } from "@/lib/approval-reminders";
import { ackReport, createPost } from "@/lib/bulletin";
import { circularReach } from "@/lib/circulars";
import { yearKeyOf } from "@/lib/college-office";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { claimUpiPayment, startUpiPayment } from "@/lib/fees-payments";
import { leavingSettlementFor, settleOnLeaving } from "@/lib/leaving-settlement";
import { correctLegalName } from "@/lib/legal-name";
import { pairingOptions } from "@/lib/mentoring";
import { listVisits } from "@/lib/peer-visits";
import { listClaims } from "@/lib/scholarships";
import { staffMonth, staffMonthCsvRows } from "@/lib/staff-attendance";
import { LOCALES } from "@/lib/i18n/locales";
import { translator, type TranslationKey } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { VisitListView } from "@/components/peer-visits/visit-pages";
import StudentsPage from "@/app/(app)/admin/academics/students/page";
import ClaimsPage from "@/app/(app)/accounts/scholarships/page";
import ParentAttendancePage from "@/app/(app)/parent/attendance/page";
import StudentAcademicsPage from "@/app/(app)/student/academics/page";
import { POST as upiPost } from "@/app/api/v1/fees/family/upi/route";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, prefetch() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const TODAY = todayKey("Asia/Kolkata");
const day = (offset: number) => new Date(`${addDaysToKey(TODAY, offset)}T00:00:00Z`);
const RS = 100;
const schools: string[] = [];
const users: string[] = [];
const u: Record<string, string> = {};
const m: Record<string, string> = {};
const id: Record<string, string> = {};

const draw = (page: React.ReactElement) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page))).replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
const words = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

async function as(who: string, role: string, school: string | null = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(u[who]!, { schoolId: school ? id[school]! : null, role: role as never });
  const session = await getSession();
  if (!session) throw new Error(`no session for ${who}`);
  return session;
}
async function user(who: string, extra: object = {}): Promise<string> {
  u[who] = (await db.user.create({ data: { name: `ZZ Leftdesk ${who}`, email: `zz-gap-leftdesk-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false, ...extra }, select: { id: true } })).id;
  users.push(u[who]!);
  return u[who]!;
}
async function person(who: string, role: string, school = "college", more: object = {}): Promise<string> {
  const userId = await user(who, { birthdate: new Date("2004-05-10T00:00:00Z") });
  m[who] = (await db.membership.create({ data: { userId, schoolId: id[school]!, role, status: "ACTIVE", joinedAt: day(-300), ...more }, select: { id: true } })).id;
  return m[who]!;
}
async function institution(tag: string, kind: string): Promise<string> {
  id[tag] = (await db.school.create({ data: { name: `ZZ Gap leftdesk ${tag} ${STAMP}`, slug: `zz-gap-leftdesk-${tag}-${STAMP}`, code: `ZL${tag[0]!.toUpperCase()}${SUFFIX}`, contactEmail: `zz-gap-leftdesk-${tag}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true, feeUpiId: "zzgap@upi", feeUpiPayee: "ZZ Gap" }, select: { id: true } })).id;
  schools.push(id[tag]!);
  return id[tag]!;
}
/** A department of the college with one programme and its scheme: ids under `<code>Prog` and `<code>Scheme`. */
async function programme(school: string, code: string, regulator: string): Promise<void> {
  const dept = (await db.department.create({ data: { schoolId: id[school]!, code, name: `ZZ Leftdesk ${code}`, hodMembershipId: m.hod ?? null }, select: { id: true } })).id;
  id[`${code}Prog`] = (await db.programme.create({ data: { schoolId: id[school]!, departmentId: dept, code, name: `ZZ ${code}`, level: "UG", durationYears: 4, regulator, attendanceThreshold: 75 }, select: { id: true } })).id;
  id[`${code}Scheme`] = (await db.scheme.create({ data: { schoolId: id[school]!, programmeId: id[`${code}Prog`]!, name: `ZZ ${code} 2026`, effectiveYear: 2026, passingRules: "{}" }, select: { id: true } })).id;
}
const seat = (who: string, code: string) => db.studentProgramme.create({ data: { schoolId: id.college!, studentMembershipId: m[who]!, programmeId: id[`${code}Prog`]!, schemeId: id[`${code}Scheme`]!, entryYear: 2026 } });
const demand = async (who: string, label: string, rupees: number, due: number, paid = 0) =>
  (await db.feeDemand.create({ data: { schoolId: id.college!, studentMembershipId: m[who]!, academicYearId: id.year!, label, dueDate: day(due), grossPaise: rupees * RS, netPaise: rupees * RS, paidPaise: paid * RS, status: paid ? "PART" : "OPEN", linesJson: JSON.stringify([{ headId: id.tuition, code: "TUI", name: "ZZ Tuition", grossPaise: rupees * RS, concessionPaise: 0 }]) }, select: { id: true } })).id;
const notice = (who: string, titleKey: string) => db.notification.findFirst({ where: { userId: u[who]!, titleKey }, orderBy: { createdAt: "desc" }, select: { bodyKey: true, body: true } });

beforeAll(async () => {
  await institution("college", "COLLEGE");
  await institution("school", "SCHOOL");
  await db.schoolModule.createMany({ data: ["ACADEMICS", "EXAMS", "SCHOLARSHIPS", "IQAC", "LIBRARY"].map((module) => ({ schoolId: id.college!, module })) });
  for (const [who, role] of [["office", "ADMIN"], ["principal", "PRINCIPAL"], ["accounts", "ACCOUNTS"], ["iqac", "IQAC"], ["lecturer", "FACULTY"], ["hod", "HOD"], ["librarian", "LIBRARIAN"], ["asha", "STUDENT"], ["bina", "STUDENT"], ["chetan", "STUDENT"]] as const) await person(who, role);
  for (const [who, role] of [["head", "ADMIN"], ["teacher", "TEACHER"], ["pupil", "STUDENT"]] as const) await person(who, role, "school");
  await db.user.update({ where: { id: u.pupil! }, data: { birthdate: new Date("2014-01-01T00:00:00Z"), isMinor: true } });
  id.year = (await db.academicYear.create({ data: { schoolId: id.college!, name: `ZZ now ${STAMP}`, startDate: day(-150), endDate: day(210), isCurrent: true }, select: { id: true } })).id;
  id.tuition = (await db.feeHead.create({ data: { schoolId: id.college!, name: "ZZ Tuition", code: "TUI", kind: "TUITION" }, select: { id: true } })).id;
  await programme("college", "ENG", "AICTE");
  await programme("college", "MED", "NMC");
  // Asha's father, whom she lets see her attendance and her fees.
  await user("father");
  const link = await db.guardianship.create({ data: { parentUserId: u.father!, studentMembershipId: m.asha!, studentSchoolId: id.college!, status: "ACTIVE", consentSharingAt: new Date(), consentNotificationsAt: new Date() }, select: { id: true } });
  await db.studentConsent.createMany({ data: ["ATTENDANCE", "MONEY"].map((grant) => ({ schoolId: id.college!, studentMembershipId: m.asha!, guardianshipId: link.id, grant })) });
  await user("mother");
  await db.guardianship.create({ data: { parentUserId: u.mother!, studentMembershipId: m.pupil!, studentSchoolId: id.school!, status: "ACTIVE", consentSharingAt: new Date(), consentNotificationsAt: new Date() } });
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (schools.length > 0) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    await db.notification.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  for (let i = 0; i < users.length; i += 1000) {
    const some = users.slice(i, i + 1000);
    await db.session.deleteMany({ where: { userId: { in: some } } });
    await db.notification.deleteMany({ where: { userId: { in: some } } });
    await db.user.deleteMany({ where: { id: { in: some } } });
  }
  await db.$disconnect();
}, 300_000);

describe("DSK-1: the seats of a college of more than three thousand", () => {
  beforeAll(async () => {
    await institution("big", "COLLEGE");
    await db.schoolModule.create({ data: { schoolId: id.big!, module: "ACADEMICS" } });
    await person("bigOffice", "ADMIN", "big");
    await programme("big", "AAA", "AICTE");
    await programme("big", "ZZZ", "AICTE");
    // 2,995 seats of the first programme and 10 of the last; 510 students with no seat.
    const crowd = async (tag: string, count: number, prog: string | null) => {
      const rows = Array.from({ length: count }, (_, i) => ({ id: `zzld-${tag}-${i}-${STAMP}`, name: `ZZ Leftdesk ${tag} ${String(i).padStart(4, "0")}`, email: `zz-gap-leftdesk-${tag}-${i}-${STAMP}@test.invalid` }));
      users.push(...rows.map((r) => r.id));
      await db.user.createMany({ data: rows });
      const members = await db.membership.createManyAndReturn({ data: rows.map((r) => ({ userId: r.id, schoolId: id.big!, role: "STUDENT", status: "ACTIVE" })), select: { id: true } });
      if (prog) await db.studentProgramme.createMany({ data: members.map((x) => ({ schoolId: id.big!, studentMembershipId: x.id, programmeId: id[`${prog}Prog`]!, schemeId: id[`${prog}Scheme`]!, entryYear: 2026 })) });
    };
    await crowd("first", 2995, "AAA");
    await crowd("last", 10, "ZZZ");
    await crowd("unseated", 510, null);
  });

  it("the list says how many of how many it holds, and a programme chosen lists the others", async () => {
    const office = await as("bigOffice", "ADMIN", "big");
    const all = seatsSchema.parse(await listSeats(office, {}));
    expect(all.seats).toHaveLength(3000);
    expect(all.seatsTotal).toBe(3005);
    // Programme by programme, by name: the five left out are the last programme's last.
    expect(all.seats.filter((s) => s.programmeCode === "ZZZ").map((s) => s.name)).toEqual(Array.from({ length: 5 }, (_, i) => `ZZ Leftdesk last 000${i}`));
    const last = await listSeats(office, { programmeId: id.ZZZProg! });
    expect(last.seats).toHaveLength(10);
    expect(last.seatsTotal).toBeUndefined();
  });

  it("the page says so with the choice of programme beside it, and every student with no seat can be picked", async () => {
    const office = await as("bigOffice", "ADMIN", "big");
    expect((await listSeats(office, {})).unseated).toHaveLength(510);
    const page = draw(await StudentsPage({ searchParams: Promise.resolve({}) }));
    // Fifty to a page since the list can be searched: every one of the 3,005 is on some page.
    expect(page).toContain('data-testid="student-finder"');
    expect(words(page)).toContain(t("academics.findCount", { total: 3005 }));
    expect(words(page)).toContain(t("people.showingRange", { from: 1, to: 50, total: 3005 }));
  });
});

describe("DSK-2: the card for telling the college of an absence", () => {
  it("stands on the student's own page and on the guardian's, in a college's words", async () => {
    await as("asha", "STUDENT");
    const own = words(draw(await StudentAcademicsPage({ searchParams: Promise.resolve({}) } as never)));
    expect(own).toContain(t("familyCare.absenceIntroSelfCollege"));
    expect(own).toContain(t("familyCare.absenceSendCollege"));
    await as("father", "PARENT", null);
    const his = words(draw(await ParentAttendancePage({ searchParams: Promise.resolve({ child: m.asha! }) })));
    expect(his).toContain(t("familyCare.absenceIntroCollege", { name: "ZZ Leftdesk asha" }));
    expect(his).toContain(t("familyCare.absenceSendCollege"));
  });

  it("a school's guardian reads the school's card as before", async () => {
    await as("mother", "PARENT", null);
    const page = words(draw(await ParentAttendancePage({ searchParams: Promise.resolve({}) })));
    expect(page).toContain(t("familyCare.absenceIntro", { name: "ZZ Leftdesk pupil" }));
    expect(page).not.toContain(t("familyCare.absenceSendCollege"));
  });
});

describe("DSK-3 and DSK-10: two sentences that said more or less than was known", () => {
  it("a body with no seats on file is not called a body with no letter", () => {
    for (const key of ["academics.seatsNotOnFile", "nbaReport.missSeatsBodies", "approvals.colMissing", "approvals.missing"] as TranslationKey[]) expect(t(key, { year: "2026–27", bodies: "AICTE" }), key).toMatch(/seats/);
  });

  it("no English sentence speaks of a slab of a refund rule", async () => {
    const { en } = await import("../../../packages/i18n/src/en");
    expect(JSON.stringify(en)).not.toMatch(/outside the slab/i);
  });
});

describe("DSK-4: a mentor whose places are all taken", () => {
  it("is not offered to the office, and one with a place or with no limit is", async () => {
    for (const [who, mentorCapacity, activeMentorships] of [["full", 2, 2], ["place", 2, 1], ["open", null, 9]] as const) {
      await user(who);
      id[`${who}P`] = (await db.expertProfile.create({ data: { userId: u[who]!, headline: `ZZ ${who}`, offering: "MENTORING", mentorCapacity, activeMentorships, publishedAt: new Date(), verifiedAt: new Date() }, select: { id: true } })).id;
    }
    const offered = (await pairingOptions(await as("office", "ADMIN"))).experts.map((e) => e.id);
    expect(offered).toEqual(expect.arrayContaining([id.placeP, id.openP]));
    expect(offered).not.toContain(id.fullP);
  });
});

describe("DSK-6: settling a leaver whose scholarship has not come", () => {
  it("shows the State's share, refuses to cancel that line, and takes the student's own", async () => {
    const claimed = await demand("bina", "ZZ Odd semester", 40_000, -60);
    // Of another year than the claim: the student's own.
    const before = (await db.academicYear.create({ data: { schoolId: id.college!, name: `ZZ before ${STAMP}`, startDate: day(-515), endDate: day(-151) }, select: { id: true } })).id;
    const own = (await db.feeDemand.create({ data: { schoolId: id.college!, studentMembershipId: m.bina!, academicYearId: before, label: "ZZ Last year", dueDate: day(-400), grossPaise: 5_000 * RS, netPaise: 5_000 * RS, status: "OPEN", linesJson: JSON.stringify([{ headId: id.tuition, code: "TUI", name: "ZZ Tuition", grossPaise: 5_000 * RS, concessionPaise: 0 }]) }, select: { id: true } })).id;
    await db.scholarshipClaim.create({ data: { schoolId: id.college!, studentMembershipId: m.bina!, scheme: "GOI_POST_MATRIC_SC", academicYear: yearKeyOf(day(-150)), expectedPaise: 40_000 * RS, sanctionedPaise: 40_000 * RS, sanctionedAt: new Date(), status: "SANCTIONED" } });
    await db.membership.update({ where: { id: m.bina! }, data: { status: "SUSPENDED", leftAt: day(-5) } });
    const office = await as("office", "ADMIN");
    const view = await leavingSettlementFor(office, m.bina!);
    expect(view.owed.map((l) => [l.demandId, l.awaitedPaise])).toEqual([[own, undefined], [claimed, 40_000 * RS]]);
    const choose = (c: "CANCEL" | "KEEP") => ({ lines: [{ demandId: own, choice: "CANCEL" as const }, { demandId: claimed, choice: c }] });
    await expect(settleOnLeaving(office, m.bina!, choose("CANCEL"))).rejects.toMatchObject({ key: "ownerDecisions.refuseCancelAwaited", vars: { label: "ZZ Odd semester" } });
    expect((await db.feeDemand.findUniqueOrThrow({ where: { id: claimed } })).status).toBe("OPEN");
    await settleOnLeaving(office, m.bina!, choose("KEEP"));
    expect((await db.feeDemand.findUniqueOrThrow({ where: { id: claimed } })).status).toBe("OPEN");
    expect((await db.feeDemand.findUniqueOrThrow({ where: { id: own } })).status).toBe("WAIVED");
  });
});

describe("DSK-7: the legal name of a college's own staff", () => {
  it("is the office's to correct for a lecturer, a head of department and a desk", async () => {
    for (const who of ["lecturer", "hod", "librarian"]) {
      const name = `ZZ Leftdesk Corrected ${who}`;
      expect([who, await correctLegalName(await as("office", "ADMIN"), m[who]!, name, "SPELLING")]).toEqual([who, { ok: true, changed: true }]);
      expect((await db.user.findUniqueOrThrow({ where: { id: u[who]! } })).name).toBe(name);
    }
  });

  it("not a former student's, nor somebody else's college", async () => {
    await person("alumna", "ALUMNUS");
    expect(await correctLegalName(await as("office", "ADMIN"), m.alumna!, "ZZ Leftdesk Other", "SPELLING")).toEqual({ ok: false, errorKey: "refusal.notAMemberHere" });
    expect(await correctLegalName(await as("office", "ADMIN"), m.teacher!, "ZZ Leftdesk Other", "SPELLING")).toEqual({ ok: false, errorKey: "refusal.notAMemberHere" });
  });
});

describe("DSK-8: a UPI payment made on a link opened before the student paid", () => {
  it("takes its UTR on the page and asks for no second payment; a new link and an older phone are refused as before", async () => {
    const fee = await demand("asha", "ZZ Exam fee", 1_200, 10);
    const dues = { studentMembershipId: m.asha!, demandIds: [fee] };
    const first = await startUpiPayment(await as("father", "PARENT", null), dues);
    expect(first.link).toMatch(/^upi:/);
    // The student pays the same dues and gives the UTR first.
    const self = await as("asha", "STUDENT");
    const hers = await startUpiPayment(self, dues);
    await claimUpiPayment(self, { paymentId: hers.paymentId, utr: `ZZUTR${SUFFIX}0001` });

    const father = await as("father", "PARENT", null);
    const door = (body: object) => upiPost(new Request("http://localhost/api/v1/fees/family/upi", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    const res = await door({ ...dues, forReference: true });
    expect(res.status).toBe(201);
    const again = familyUpiStartSchema.parse(await res.json());
    expect(again).toMatchObject({ paymentId: first.paymentId, reference: first.reference, referenceOnly: true, link: "" });
    await claimUpiPayment(father, { paymentId: again.paymentId, utr: `ZZUTR${SUFFIX}0002` });
    expect((await db.feePayment.findUniqueOrThrow({ where: { id: first.paymentId } })).status).toBe("CLAIMED");

    // Other dues beside it were never opened by him: a new link is another payment, and waits.
    const other = await demand("asha", "ZZ Library fee", 300, 12);
    await expect(startUpiPayment(father, { studentMembershipId: m.asha!, demandIds: [fee, other], forReference: true })).rejects.toMatchObject({ key: "fees.refuseClaimWaiting" });
    await expect(startUpiPayment(father, dues)).rejects.toMatchObject({ key: "fees.refuseClaimWaiting" });
  });
});

describe("DSK-9: the notice of short attendance", () => {
  /** A course with `held` lectures of each kind behind it, the student at the first `attended`, and then one more they miss. */
  async function missOneMore(who: string, code: string, prog: string, last: "LECTURE" | "LAB", held: [string, number, number][]) {
    id.term ??= (await db.academicTerm.create({ data: { schoolId: id.college!, name: "ZZ Now", academicYear: "2026–27", startsOn: addDaysToKey(TODAY, -60), endsOn: addDaysToKey(TODAY, 60), registrationOpensOn: addDaysToKey(TODAY, -60), registrationClosesOn: addDaysToKey(TODAY, -50) }, select: { id: true } })).id;
    const course = (await db.course.create({ data: { schoolId: id.college!, schemeId: id[`${prog}Scheme`]!, code, name: `ZZ ${code}`, semester: 1, creditsL: 3, kind: "CORE" }, select: { id: true } })).id;
    const offeringId = (await db.courseOffering.create({ data: { schoolId: id.college!, termId: id.term, courseId: course, facultyMembershipId: m.lecturer!, lectureHours: 3 }, select: { id: true } })).id;
    await db.courseRegistration.create({ data: { schoolId: id.college!, studentMembershipId: m[who]!, offeringId, termId: id.term, kind: "CORE" } });
    for (const [kind, n, attended] of held) {
      const rows = await db.lecture.createManyAndReturn({ data: Array.from({ length: n }, (_, i) => ({ schoolId: id.college!, offeringId, dateKey: addDaysToKey(TODAY, -1 - i), startMinute: kind === "LAB" ? 700 : 540, endMinute: kind === "LAB" ? 750 : 590, kind })), select: { id: true } });
      await db.lectureAttendance.createMany({ data: rows.map((l, i) => ({ schoolId: id.college!, lectureId: l.id, studentMembershipId: m[who]!, status: i < attended ? "PRESENT" : "ABSENT", markedByMembershipId: m.lecturer! })) });
    }
    const l = await db.lecture.create({ data: { schoolId: id.college!, offeringId, dateKey: TODAY, startMinute: 0, endMinute: 1, kind: last }, select: { id: true } });
    await markLecture(await as("lecturer", "FACULTY"), l.id, { clientId: `zz-leftdesk-${STAMP}-${code}`, entries: [{ studentMembershipId: m[who]!, status: "ABSENT" }] });
    return notice(who, "academics.notifyDefaulterTitle");
  }

  it("names the practical at a medical college, to the student and to a guardian", async () => {
    await user("uncle");
    const link = await db.guardianship.create({ data: { parentUserId: u.uncle!, studentMembershipId: m.chetan!, studentSchoolId: id.college!, status: "ACTIVE", consentSharingAt: new Date(), consentNotificationsAt: new Date() }, select: { id: true } });
    await db.studentConsent.create({ data: { schoolId: id.college!, studentMembershipId: m.chetan!, guardianshipId: link.id, grant: "ATTENDANCE" } });
    await seat("chetan", "MED");
    // Four of five practicals is 80, on the line; four of six is short. Theory stands at 90.
    const told = await missOneMore("chetan", "ANAT", "MED", "LAB", [["LECTURE", 20, 18], ["LAB", 5, 4]]);
    expect(told).toMatchObject({ bodyKey: "academics.notifyDefaulterPracticalBody" });
    expect(told!.body).toMatch(/practical attendance .*66\.7%.*80%/);
    expect(await notice("uncle", "academics.notifyDefaulterGuardianTitle")).toMatchObject({ bodyKey: "academics.notifyDefaulterGuardianPracticalBody" });
  });

  it("names the theory where the theory is short, and no kind for a course of one figure", async () => {
    expect(await missOneMore("chetan", "PHYS", "MED", "LECTURE", [["LECTURE", 4, 3], ["LAB", 5, 5]])).toMatchObject({ bodyKey: "academics.notifyDefaulterTheoryBody" });
    await seat("asha", "ENG");
    expect(await missOneMore("asha", "MATH", "ENG", "LECTURE", [["LECTURE", 4, 3]])).toMatchObject({ bodyKey: "academics.notifyDefaulterBody" });
  });
});

describe("DSK-11: the staff's month as a file", () => {
  it("ends at a college with the days nobody marked and the share over working days, as on the page", async () => {
    const month = addDaysToKey(`${TODAY.slice(0, 7)}-01`, -1).slice(0, 7);
    await db.staffAttendance.create({ data: { schoolId: id.college!, membershipId: m.librarian!, dateKey: `${month}-05`, status: "PRESENT", source: "OFFICE" } });
    const office = await as("office", "ADMIN");
    const shown = (await staffMonth(office, month)).rows.find((r) => r.membershipId === m.librarian)!;
    const file = await staffMonthCsvRows(office, month);
    expect(file.headers.slice(-4)).toEqual(["duty_days", "unmarked", "working_days", "percent_of_working_days"]);
    const line = file.rows.find((r) => r.name === shown.name)!;
    expect([line.unmarked, line.working_days, line.percent_of_working_days]).toEqual([shown.overWorkingDays!.unmarked, shown.overWorkingDays!.workingDays, shown.overWorkingDays!.percent]);
    expect(Number(line.unmarked)).toBeGreaterThan(15);
  });

  it("a school's file is as it was", async () => {
    const file = await staffMonthCsvRows(await as("head", "ADMIN", "school"), TODAY.slice(0, 7));
    expect(file.headers.at(-1)).toBe("on_leave");
  });
});

describe("DSK-12: one circular to the staff, one total", () => {
  const circular = async (who: string, school: string) => (await createPost(await as(who, "ADMIN", school), { title: "ZZ Duty list", body: "ZZ the duty list is on the board.", requiresAck: true, scope: "SCHOOL", audience: "TEACHERS" } as Parameters<typeof createPost>[1])).postId;

  it("the list of who has not acknowledged counts whom the reach report counts, the principal too", async () => {
    const postId = await circular("office", "college");
    const office = await as("office", "ADMIN");
    const [group] = await ackReport(office, postId);
    expect(group!.total).toBe((await circularReach(office, postId)).totals.total);
    expect(group!.outstanding).toContain("ZZ Leftdesk principal");
  });

  it("a school's list keeps its office and its teachers", async () => {
    await person("driver", "DRIVER", "school");
    const postId = await circular("head", "school");
    expect((await ackReport(await as("head", "ADMIN", "school"), postId))[0]!.total).toBe(2);
  });
});

describe("DSK-13: scholarship claims of more years than one list holds", () => {
  it("the year chosen lists that year's claims, and a list that is cut says how many there are", async () => {
    // One student stands for many: what is counted is the claims.
    const claim = (academicYear: string) => ({ schoolId: id.college!, studentMembershipId: m.asha!, scheme: "GOI_POST_MATRIC_SC", academicYear, expectedPaise: 100, status: "REJECTED" });
    await db.scholarshipClaim.createMany({ data: ["2019-20", "2020-21"].map(claim) });
    await as("accounts", "ACCOUNTS");
    const html = draw(await ClaimsPage({ searchParams: Promise.resolve({ year: "2019-20" }) }));
    const rows = html.slice(html.indexOf("<tbody"));
    expect(html).toMatch(/<select[^>]*name="year"/);
    expect(html).toContain('<option value="2019-20" selected="">');
    expect(rows).toContain("2019-20");
    expect(rows).not.toContain("2020-21");

    const crowd = Array.from({ length: 3000 }, (_, i) => ({ ...claim("2018-19"), scheme: `ZZ_${i}`, createdAt: day(-900) }));
    await db.scholarshipClaim.createMany({ data: crowd });
    const accounts = await as("accounts", "ACCOUNTS");
    const total = await db.scholarshipClaim.count({ where: { schoolId: id.college! } });
    const all = await listClaims(accounts, {});
    expect([all.items.length, all.total]).toEqual([3000, total]);
    expect((await listClaims(accounts, { academicYear: "2019-20" })).total).toBeUndefined();
    expect(scholarshipClaimsSchema.shape.total.isOptional()).toBe(true);
    await db.scholarshipClaim.deleteMany({ where: { schoolId: id.college!, academicYear: "2018-19" } });
  });
});

describe("DSK-14: what came of a visit, on the list", () => {
  it("stands beside a finished visit and nowhere else", async () => {
    const visit = (title: string, more: object) => db.peerTeamVisit.create({ data: { schoolId: id.college!, framework: "NAAC", year: 2026, title, fromDate: "2026-03-02", toDate: "2026-03-04", createdByUserId: u.iqac!, ...more } });
    await visit("ZZ finished", { status: "DONE", outcome: "ZZ Grade A, five years" });
    await visit("ZZ planned", {});
    const list = visitListSchema.parse(await listVisits(await as("iqac", "IQAC")));
    expect(Object.fromEntries(list.visits.map((v) => [v.title, v.outcome ?? null]))).toEqual({ "ZZ finished": "ZZ Grade A, five years", "ZZ planned": null });
    const page = words(draw(VisitListView({ list, base: "/iqac/visits", t, locale: "en", thisYear: 2026 })));
    expect(page.split(t("peerVisit.outcome"))).toHaveLength(2);
    expect(page).toContain("ZZ Grade A, five years");
  });
});

describe("DSK-15: a point whose person's desk is switched off", () => {
  it("counts as nobody's beside the point and in the morning's reminder, and is theirs again when the desk is back", async () => {
    const letter = (await db.collegeApproval.create({ data: { schoolId: id.college!, kind: "COUNCIL_YEARLY", body: "AICTE", state: "GRANTED", letterNumber: "ZZ/1", letterDate: addDaysToKey(TODAY, -20), createdByUserId: u.office! }, select: { id: true } })).id;
    const point = (await db.collegeApprovalPoint.create({ data: { schoolId: id.college!, approvalId: letter, kind: "QUESTION", text: "ZZ how many journals", receivedOn: addDaysToKey(TODAY, -10), dueOn: addDaysToKey(TODAY, 6), ownerMembershipId: m.librarian!, createdByUserId: u.office! }, select: { id: true } })).id;
    const named = async () => (await listPoints(await as("office", "ADMIN"), { show: "open", page: 1 } as never)).items.find((p) => p.id === point)!;
    expect((await named()).ownerMembershipId).toBe(m.librarian);
    await db.schoolModule.deleteMany({ where: { schoolId: id.college!, module: "LIBRARY" } });
    expect(await named()).toMatchObject({ ownerMembershipId: null, ownerName: null });
    expect((await pointsOf(id.college!, { approvalId: letter } as never))[0]).toMatchObject({ ownerName: null });
    await remindApprovals(new Date(), { schoolIds: [id.college!] });
    const told = await db.notification.findMany({ where: { schoolId: id.college!, titleKey: { startsWith: "approvalReminders.point" } }, select: { userId: true, titleKey: true } });
    expect(told).toEqual([{ userId: u.office!, titleKey: "approvalReminders.point.NOBODY" }]);
    await db.schoolModule.create({ data: { schoolId: id.college!, module: "LIBRARY" } });
    expect((await named()).ownerMembershipId).toBe(m.librarian);
  });
});

describe("the new sentences", () => {
  it("are said in three languages, each its own", () => {
    const vars = { shown: 3000, total: 3005, course: "PHYS", percent: 70, threshold: 75, child: "ZZ", label: "ZZ", amount: "₹1" };
    for (const key of ["academics.unseatedListed", "academics.notifyDefaulterTheoryBody", "academics.notifyDefaulterGuardianPracticalBody", "collegeOffice.claimsListed", "fees.upiReferenceOnly", "ownerDecisions.refuseCancelAwaited"] as TranslationKey[]) {
      const said = LOCALES.map((l) => translator(l.code)(key, vars));
      expect(new Set(said).size, key).toBe(said.length);
      for (const s of said) expect(s, key).not.toMatch(/[{}]/);
    }
  });
});
