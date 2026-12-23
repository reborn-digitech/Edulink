/**
 * Who is told, and where a notice leads, at a college (the college gap review of 22 December 2026):
 *   ADMIT-04   a staff circular reaches lecturers, heads and the college desks, and its report counts them
 *   ADMIT-06   the office's broadcast asks what an adult student lets each guardian be told, whichever group is chosen
 *   EXTRA-P04  the new-message page draws every member of staff, and says when a search is needed
 *   EXTRA-P13  a notice opens its reader's own page, and an internship is told to the student's own head
 *   TIDY-01    a retry asks about the students the notice is about, and the count before sending says how many are left out
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { inboxPeopleSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { ackReport, createPost, getPost } from "@/lib/bulletin";
import { circularReach, remindCircular } from "@/lib/circulars";
import { createBroadcast, previewBroadcast, resendBroadcastFailures, resolveAudience, saveMessagingSettings, type Audience } from "@/lib/messaging";
import { POST as previewPost } from "@/app/api/v1/messaging/broadcasts/preview/route";
import { readPeople } from "@/lib/api-reads/shared";
import { decideLeave } from "@/lib/leave";
import { setStaffRecord } from "@/lib/staff-records";
import { setMemberBirthdate } from "@/lib/birthdate";
import { correctLegalName } from "@/lib/legal-name";
import { listInternships, proposeInternship } from "@/lib/placement-internships";
import { pageOpener } from "@/lib/page-links";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { translator } from "@/lib/i18n/dictionary";
import { grantToGuardians, revokeFromGuardians } from "./consent-grants";

(globalThis as { React?: typeof React }).React = React;
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/remarks/people", useSearchParams: () => new URLSearchParams() }));
import PeoplePage from "@/app/(app)/remarks/people/page";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";

const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const MAIL = (who: string) => `zz-gapmsg-${who.toLowerCase()}-${STAMP}@test.invalid`;
const t = translator("en");
const TODAY = todayKey("Asia/Kolkata");
const u: Record<string, string> = {};
const m: Record<string, string> = {};
const users: string[] = [];
const schools: string[] = [];
let college = "";
let school = "";
let lecturers: { userId: string; membershipId: string }[] = [];

async function person(who: string, role: string | null, extra: Record<string, unknown> = {}, schoolId = college, seat: Record<string, unknown> = {}): Promise<void> {
  u[who] = (await db.user.create({ data: { name: `ZZ Gapmsg ${who}`, email: MAIL(who), ...extra }, select: { id: true } })).id;
  users.push(u[who]!);
  if (role) m[who] = (await db.membership.create({ data: { userId: u[who]!, schoolId, role, status: "ACTIVE", ...seat }, select: { id: true } })).id;
}

async function crowd(prefix: string, role: string, count: number, schoolId = college) {
  const rows = Array.from({ length: count }, (_, i) => ({ id: `zzgm-${prefix}-${i}-${STAMP}`, name: `ZZ Gapmsg ${prefix} ${String(i).padStart(3, "0")}`, email: MAIL(`${prefix}-${i}`) }));
  users.push(...rows.map((r) => r.id));
  await db.user.createMany({ data: rows });
  await db.membership.createMany({ data: rows.map((r) => ({ userId: r.id, schoolId, role, status: "ACTIVE" })) });
  return (await db.membership.findMany({ where: { schoolId, role, userId: { in: rows.map((r) => r.id) } }, select: { id: true, userId: true }, orderBy: { user: { name: "asc" } } })).map((x) => ({ userId: x.userId, membershipId: x.id }));
}

async function asUser(userId: string, role: string, schoolId: string | null = college): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(userId, { schoolId, role: role as never });
  return (await getSession())!;
}
const as = (who: string, role: string, schoolId: string | null = college) => asUser(u[who]!, role, schoolId);

const circular = (ctx: ActiveContext, input: Record<string, unknown>) => createPost(ctx, { title: "ZZ Examination duty", body: "ZZ the duty list is on the board.", requiresAck: true, scope: "SCHOOL", ...input } as Parameters<typeof createPost>[1]);
const toldOf = async (postId: string) => (await db.notification.findMany({ where: { url: `/bulletin/${postId}` }, select: { userId: true } })).map((n) => n.userId);
const lastNotice = async (userId: string, titleKey: string) => (await db.notification.findFirstOrThrow({ where: { userId, titleKey }, orderBy: { createdAt: "desc" }, select: { url: true } })).url;

beforeAll(async () => {
  process.env.SMS_TRANSPORT = "devbox";
  process.env.WHATSAPP_TRANSPORT = "devbox";
  const make = async (kind: string, tag: string) => {
    const id = (await db.school.create({ data: { name: `ZZ Gap messages ${tag} ${STAMP}`, slug: `zz-gap-messages-${tag}-${STAMP}`, code: `ZG${tag[0]!.toUpperCase()}${SUFFIX}`, contactEmail: MAIL(`contact-${tag}`), timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(id);
    return id;
  };
  college = await make("COLLEGE", "college");
  school = await make("SCHOOL", "school");
  await db.schoolModule.createMany({ data: ["ACADEMICS", "PLACEMENT"].map((module) => ({ schoolId: college, module })) });
  await person("office", "ADMIN");
  await person("principal", "PRINCIPAL");
  lecturers = await crowd("Lecturer", "FACULTY", 40);
  m.klass = (await db.class.create({ data: { schoolId: college, name: "ZZ Gapmsg FY", gradeLevel: "1", joinCode: `ZGM${SUFFIX}` }, select: { id: true } })).id;
});

afterAll(async () => {
  __resetCookies();
  if (users.length > 0) {
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    await db.session.deleteMany({ where: { userId: { in: users } } });
  }
  if (schools.length > 0) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length > 0) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 180_000);

describe("ADMIT-04: a staff circular at a college", () => {
  let postId = "";

  it("tells the office, the principal and the 40 lecturers, and reports 2 of 42 when two have opened it", async () => {
    postId = (await circular(await as("office", "ADMIN"), { audience: "TEACHERS" })).postId;
    for (const [who, role] of [["office", "ADMIN"], ["principal", "PRINCIPAL"]] as const) await getPost(await as(who, role), postId);
    for (const who of ["office", "principal"]) await db.postRead.upsert({ where: { postId_userId: { postId, userId: u[who]! } }, create: { postId, schoolId: college, userId: u[who]! }, update: {} });
    const reach = await circularReach(await as("office", "ADMIN"), postId);
    expect([reach.totals.seen, reach.totals.total]).toEqual([2, 42]);
    expect(reach.totals.told).toBe(42);
    expect(new Set(await toldOf(postId))).toEqual(new Set([u.office!, u.principal!, ...lecturers.map((l) => l.userId)]));
  });

  it("names the lecturers in the list of who has not acknowledged", async () => {
    const [group] = await ackReport(await as("office", "ADMIN"), postId);
    expect(group!.outstanding).toContain("ZZ Gapmsg Lecturer 000");
    // The principal too: the list counts whom the reach report counts.
    expect(group!.outstanding).toContain("ZZ Gapmsg principal");
    expect(group!.total).toBe(42);
  });

  it("a circular sent before the mend shows its lecturers as not reached, and a reminder tells them", async () => {
    // As the old code left it: delivered, and only the office and the principal told.
    await db.notification.deleteMany({ where: { url: `/bulletin/${postId}`, userId: { in: lecturers.map((l) => l.userId) } } });
    const office = await as("office", "ADMIN");
    expect((await circularReach(office, postId)).totals).toMatchObject({ total: 42, told: 2, seen: 2 });
    expect((await remindCircular(office, postId)).reminded).toBe(42);
    expect((await circularReach(office, postId)).totals).toMatchObject({ total: 42, told: 42 });
  });

  it("reaches a head of department and each college desk; a circular for one class only those who teach it", async () => {
    for (const [who, role] of [["hodChem", "HOD"], ["cell", "EXAM_CONTROLLER"], ["iqac", "IQAC"], ["tpo", "TPO"], ["accounts", "ACCOUNTS"]] as const) await person(who, role);
    const office = await as("office", "ADMIN");
    const all = (await circular(office, { audience: "ALL" })).postId;
    expect(await toldOf(all)).toEqual(expect.arrayContaining([u.hodChem, u.cell, u.iqac, u.tpo, u.accounts, lecturers[0]!.userId]));
    await db.classTeacher.create({ data: { schoolId: college, classId: m.klass!, teacherMembershipId: lecturers[0]!.membershipId } });
    const one = (await circular(office, { audience: "TEACHERS", scope: "CLASS", classId: m.klass })).postId;
    expect(new Set(await toldOf(one))).toEqual(new Set([u.office!, u.principal!, lecturers[0]!.userId]));
    expect((await circularReach(office, one)).totals.total).toBe(3);
    expect((await ackReport(office, one))[0]!.total).toBe(3);
    // Those told of it can open it.
    expect((await getPost(await asUser(lecturers[0]!.userId, "FACULTY"), one)).id).toBe(one);
  });
});

describe("ADMIT-06: the office's broadcast and an adult student's guardians", () => {
  let year = "";
  const AUDIENCES: () => Audience[] = () => [{ kind: "OVERDUE_FEES" }, { kind: "ALL_PARENTS" }, { kind: "CLASS", classId: m.klass! }, { kind: "GRADE", gradeLevel: "1" }, { kind: "PEOPLE", userIds: [u.father!, u.mother!, u.minorMother!] }];

  beforeAll(async () => {
    const birth = (years: number) => new Date(`${addDaysToKey(TODAY, -Math.round(years * 365.25) - 5)}T00:00:00.000Z`);
    await person("adult", "STUDENT", { isMinor: false, birthdate: birth(20) }, college, { gradeLevel: "1" });
    await person("minor", "STUDENT", { isMinor: true, birthdate: birth(17) }, college, { gradeLevel: "1" });
    for (const [i, who] of ["father", "mother", "minorMother"].entries()) {
      await person(who, null, { phone: `+91987${i}${SUFFIX}0`.slice(0, 13), phoneVerifiedAt: new Date() });
      await db.guardianship.create({ data: { parentUserId: u[who]!, studentMembershipId: who === "minorMother" ? m.minor! : m.adult!, studentSchoolId: college, status: "ACTIVE" } });
    }
    year = (await db.academicYear.create({ data: { schoolId: college, name: "ZZ year", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
    for (const who of ["adult", "minor"]) {
      await db.enrollment.create({ data: { schoolId: college, classId: m.klass!, studentMembershipId: m[who]!, status: "ACTIVE" } });
      await db.feeDemand.create({ data: { schoolId: college, studentMembershipId: m[who]!, academicYearId: year, label: "ZZ Term 1", dueDate: new Date(`${addDaysToKey(TODAY, -5)}T00:00:00.000Z`), grossPaise: 50_000_00, netPaise: 50_000_00, status: "OPEN" } });
    }
  });

  it("tells no guardian the adult has not allowed, whichever group is chosen, and counts none before sending; a minor's as before", async () => {
    const office = await as("office", "ADMIN");
    for (const audience of AUDIENCES()) {
      expect((await resolveAudience(college, audience)).parentUserIds, audience.kind).toEqual([u.minorMother]);
      expect((await previewBroadcast(office, { audience, body: "ZZ please see the office." })).recipients, audience.kind).toBe(1);
    }
    const sent = await createBroadcast(office, { title: "ZZ fees", body: "ZZ fees are overdue, please pay.", audience: { kind: "OVERDUE_FEES" }, channels: ["TEXT", "PUSH"] });
    expect(sent.recipients).toBe(1);
    expect(await db.outboundMessage.count({ where: { broadcastId: sent.broadcastId, userId: { in: [u.father!, u.mother!] } } })).toBe(0);
    expect(await db.notification.count({ where: { userId: { in: [u.father!, u.mother!] } } })).toBe(0);
  });

  it("asks for the money grant for overdue fees and the messages grant for every other group, one guardian at a time", async () => {
    const mothers = await db.guardianship.findFirstOrThrow({ where: { parentUserId: u.mother!, studentMembershipId: m.adult! }, select: { id: true } });
    await db.studentConsent.create({ data: { schoolId: college, studentMembershipId: m.adult!, guardianshipId: mothers.id, grant: "MONEY" } });
    for (const audience of AUDIENCES()) {
      const want = audience.kind === "OVERDUE_FEES" ? [u.mother!, u.minorMother!] : [u.minorMother!];
      expect((await resolveAudience(college, audience)).parentUserIds.sort(), audience.kind).toEqual(want.sort());
    }
    await revokeFromGuardians(db, m.adult!);
    await grantToGuardians(db, college, m.adult!, "MESSAGES");
    for (const audience of AUDIENCES()) {
      const want = audience.kind === "OVERDUE_FEES" ? [u.minorMother!] : [u.father!, u.mother!, u.minorMother!];
      expect((await resolveAudience(college, audience)).parentUserIds.sort(), audience.kind).toEqual(want.sort());
    }
  });

  it("does not try a failed text again to a guardian whose grant the student has taken back", async () => {
    const office = await as("office", "ADMIN");
    const sent = await createBroadcast(office, { title: "ZZ meeting", body: "ZZ a meeting on Friday.", audience: { kind: "PEOPLE", userIds: [u.father!, u.minorMother!] }, channels: ["TEXT"] });
    await db.outboundMessage.updateMany({ where: { broadcastId: sent.broadcastId }, data: { status: "FAILED", error: "ZZ unreachable" } });
    await revokeFromGuardians(db, m.adult!);
    const before = await db.outboundMessage.findFirstOrThrow({ where: { broadcastId: sent.broadcastId, userId: u.father! } });
    await resendBroadcastFailures(office, sent.broadcastId);
    expect(await db.outboundMessage.findFirstOrThrow({ where: { broadcastId: sent.broadcastId, userId: u.father! } })).toMatchObject({ status: "FAILED", error: before.error });
    expect((await db.outboundMessage.findFirstOrThrow({ where: { broadcastId: sent.broadcastId, userId: u.minorMother! } })).error).not.toBe("ZZ unreachable");
  });

  it("says why when nobody in the group may be told, and does not say that they have no guardian", async () => {
    const office = await as("office", "ADMIN");
    await revokeFromGuardians(db, m.adult!);
    const sent = createBroadcast(office, { title: "ZZ meeting", body: "ZZ a meeting on Friday.", audience: { kind: "PEOPLE", userIds: [u.father!, u.mother!] }, channels: ["PUSH"] });
    await expect(sent).rejects.toThrow("messaging.refuseNobodyCollege");
    expect(t("messaging.refuseNobodyCollege")).toBe("No guardian in that group can be told. At a college an adult student must allow it first.");
  });
});

describe("TIDY-01: the retry's question, and who the count leaves out", () => {
  // A college and a school of their own with the same families, so that the counts of the cases below stay theirs.
  const birth = (years: number) => new Date(`${addDaysToKey(TODAY, -Math.round(years * 365.25) - 5)}T00:00:00.000Z`);
  const at: Record<string, { id: string; klass: string; son: string; rao: string; fee: string }> = {};
  const BODY = "ZZ fees are overdue, please pay.";

  /** Mr Rao's son of 20, whose fee is overdue, and his daughter of 17 in the same class, whose fee is paid. */
  async function family(kind: "COLLEGE" | "SCHOOL"): Promise<void> {
    const tag = `rao-${kind.toLowerCase()}`;
    const id = (await db.school.create({ data: { name: `ZZ Gap messages ${tag} ${STAMP}`, slug: `zz-gap-messages-${tag}-${STAMP}`, code: `ZR${kind[0]}${SUFFIX}`, contactEmail: MAIL(`contact-${tag}`), timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(id);
    await person(`${tag}-office`, "ADMIN", {}, id);
    const klass = (await db.class.create({ data: { schoolId: id, name: "ZZ Gapmsg Rao", gradeLevel: "1", joinCode: `ZR${kind[0]}K${SUFFIX}` }, select: { id: true } })).id;
    const year = (await db.academicYear.create({ data: { schoolId: id, name: "ZZ year", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
    await person(`${tag}-father`, null, { phone: `+9197${kind === "COLLEGE" ? 1 : 2}0${SUFFIX}`, phoneVerifiedAt: new Date() });
    for (const [who, age] of [["son", 20], ["daughter", 17]] as const) {
      await person(`${tag}-${who}`, "STUDENT", { isMinor: age < 18, birthdate: birth(age) }, id, { gradeLevel: "1" });
      await db.enrollment.create({ data: { schoolId: id, classId: klass, studentMembershipId: m[`${tag}-${who}`]!, status: "ACTIVE" } });
      await db.guardianship.create({ data: { parentUserId: u[`${tag}-father`]!, studentMembershipId: m[`${tag}-${who}`]!, studentSchoolId: id, status: "ACTIVE" } });
    }
    const demand = { schoolId: id, academicYearId: year, label: "ZZ Term 1", dueDate: new Date(`${addDaysToKey(TODAY, -5)}T00:00:00.000Z`), grossPaise: 50_000_00, netPaise: 50_000_00 };
    const fee = (await db.feeDemand.create({ data: { ...demand, studentMembershipId: m[`${tag}-son`]!, status: "OPEN" }, select: { id: true } })).id;
    await db.feeDemand.create({ data: { ...demand, studentMembershipId: m[`${tag}-daughter`]!, paidPaise: 50_000_00, status: "PAID" } });
    at[kind] = { id, klass, son: m[`${tag}-son`]!, rao: u[`${tag}-father`]!, fee };
  }
  const officeOf = (kind: "COLLEGE" | "SCHOOL") => as(`rao-${kind.toLowerCase()}-office`, "ADMIN", at[kind]!.id);

  /** The notice goes out and the text to Mr Rao fails; then `change` happens, and the office presses "Try again". */
  async function retried(kind: "COLLEGE" | "SCHOOL", audience: Audience, change: () => Promise<unknown>) {
    const office = await officeOf(kind);
    const sent = await createBroadcast(office, { title: "ZZ fees", body: BODY, audience, channels: ["TEXT"] });
    expect([sent.recipients, sent.queued]).toEqual([1, 1]);
    await db.outboundMessage.updateMany({ where: { broadcastId: sent.broadcastId }, data: { status: "FAILED", error: "ZZ unreachable" } });
    await change();
    const { requeued } = await resendBroadcastFailures(office, sent.broadcastId);
    const row = await db.outboundMessage.findFirstOrThrow({ where: { broadcastId: sent.broadcastId, userId: at[kind]!.rao }, select: { status: true, error: true } });
    return { requeued, untouched: row.status === "FAILED" && row.error === "ZZ unreachable" };
  }
  const NOT_TRIED = { requeued: 0, untouched: true };
  const TRIED = { requeued: 1, untouched: false };

  beforeAll(async () => {
    await family("COLLEGE");
    await family("SCHOOL");
    for (const kind of ["COLLEGE", "SCHOOL"] as const) await saveMessagingSettings(await officeOf(kind), { smsEnabled: true });
  });

  it("does not text Mr Rao about his son's fee once the son has taken the permission back, though his daughter is a minor", async () => {
    const { id, son } = at.COLLEGE!;
    await grantToGuardians(db, id, son, "MONEY");
    expect(await retried("COLLEGE", { kind: "OVERDUE_FEES" }, async () => undefined)).toEqual(TRIED);
    expect(await retried("COLLEGE", { kind: "OVERDUE_FEES" }, () => revokeFromGuardians(db, son, "MONEY"))).toEqual(NOT_TRIED);
  });

  it("does not text a family that has paid in the meantime; a school tries every failed text again, as before", async () => {
    const { id, son } = at.COLLEGE!;
    const pay = (fee: string) => db.feeDemand.update({ where: { id: fee }, data: { paidPaise: 50_000_00, status: "PAID" } });
    await grantToGuardians(db, id, son, "MONEY");
    expect(await retried("COLLEGE", { kind: "OVERDUE_FEES" }, () => pay(at.COLLEGE!.fee))).toEqual(NOT_TRIED);
    expect(await retried("SCHOOL", { kind: "OVERDUE_FEES" }, () => pay(at.SCHOOL!.fee))).toEqual(TRIED);
  });

  it("says how many guardians are left out, and names nobody: 40 guardians, 12 allowed", async () => {
    const { id } = at.COLLEGE!;
    const klass = (await db.class.create({ data: { schoolId: id, name: "ZZ Gapmsg Forty", gradeLevel: "2", joinCode: `ZRF${SUFFIX}` }, select: { id: true } })).id;
    const students = await crowd("Forty", "STUDENT", 40, id);
    await db.user.updateMany({ where: { id: { in: students.map((s) => s.userId) } }, data: { isMinor: false, birthdate: birth(20) } });
    await db.membership.updateMany({ where: { id: { in: students.map((s) => s.membershipId) } }, data: { gradeLevel: "2" } });
    await db.enrollment.createMany({ data: students.map((s) => ({ schoolId: id, classId: klass, studentMembershipId: s.membershipId, status: "ACTIVE" })) });
    const guardians = Array.from({ length: 40 }, (_, i) => ({ id: `zzgm-guardian-${i}-${STAMP}`, name: `ZZ Gapmsg Guardian ${i}`, email: MAIL(`guardian-${i}`) }));
    users.push(...guardians.map((g) => g.id));
    await db.user.createMany({ data: guardians });
    await db.guardianship.createMany({ data: students.map((s, i) => ({ parentUserId: guardians[i]!.id, studentMembershipId: s.membershipId, studentSchoolId: id, status: "ACTIVE" })) });
    for (const s of students.slice(0, 12)) await grantToGuardians(db, id, s.membershipId, "MESSAGES");
    // The college's own stand-in for a student is no guardian the student could allow, so it is not counted.
    await db.guardianship.create({ data: { parentUserId: u["rao-college-office"]!, studentMembershipId: students[20]!.membershipId, studentSchoolId: id, status: "ACTIVE", relation: "SCHOOL" } });

    const preview = async (kind: "COLLEGE" | "SCHOOL", audience: Audience) => {
      await officeOf(kind);
      const response = await previewPost(new Request("http://localhost/api/v1/messaging/broadcasts/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ audience, body: BODY }) }));
      expect(response.status).toBe(200);
      return (await response.json()) as Record<string, unknown>;
    };
    for (const audience of [{ kind: "CLASS", classId: klass }, { kind: "GRADE", gradeLevel: "2" }] as Audience[]) {
      const answer = await preview("COLLEGE", audience);
      expect(answer, audience.kind).toMatchObject({ recipients: 12, leftOut: 28 });
      expect(Object.values(answer).every((v) => typeof v === "number"), "counts alone, no name").toBe(true);
    }
    // Mr Rao may be told, as his daughter is a minor: he is not left out of a notice to every guardian.
    expect(await preview("COLLEGE", { kind: "ALL_PARENTS" })).toMatchObject({ recipients: 13, leftOut: 28 });
    expect(await preview("SCHOOL", { kind: "ALL_PARENTS" })).toEqual({ recipients: 1, withPhone: 1, whatsapp: 0, sms: 1, unreachable: 0, estimatedSegments: expect.any(Number) });
  });

  it("a class that no longer exists does not break the retry: nobody is texted about it", async () => {
    const { klass } = at.COLLEGE!;
    expect(await retried("COLLEGE", { kind: "CLASS", classId: klass }, async () => undefined)).toEqual(TRIED);
    expect(await retried("COLLEGE", { kind: "CLASS", classId: klass }, () => db.class.delete({ where: { id: klass } }))).toEqual(NOT_TRIED);
  });
});

describe("EXTRA-P04: the new-message page", () => {
  const page = async (query: Record<string, string> = {}) =>
    renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], await PeoplePage({ searchParams: Promise.resolve(query) })));
  const rows = (html: string) => (html.match(/name="userId"/g) ?? []).length;

  it("draws the 1 principal, 2 office staff and 40 lecturers a student may write to, and finds a lecturer by name", async () => {
    // A college of the example's own size, beside the one the cases above have filled.
    const small = (await db.school.create({ data: { name: `ZZ Gap messages small ${STAMP}`, slug: `zz-gap-messages-small-${STAMP}`, code: `ZGQ${SUFFIX}`, contactEmail: MAIL("contact-small"), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
    schools.push(small);
    await person("smallHead", "PRINCIPAL", {}, small);
    await person("smallOffice1", "ADMIN", {}, small);
    await person("smallOffice2", "ADMIN", {}, small);
    await crowd("SmallLecturer", "FACULTY", 40, small);
    await person("smallStudent", "STUDENT", {}, small);
    await as("smallStudent", "STUDENT", small);
    const html = await page();
    expect(rows(html)).toBe(43);
    expect(html).not.toContain(t("convo.moreBySearch"));
    expect(await page({ q: "SmallLecturer 007" })).toContain("ZZ Gapmsg SmallLecturer 007");
  });

  it("lists every member of staff of a large college, and says that a student or guardian may need a search", async () => {
    await crowd("Student", "STUDENT", 130);
    const reader = await asUser(lecturers[0]!.userId, "FACULTY");
    const read = inboxPeopleSchema.parse(await readPeople(reader, {}));
    const staff = read.people.filter((p) => p.role !== "STUDENT" && p.role !== "PARENT");
    // The office, the principal, 39 other lecturers, a head and the four desks.
    expect(staff.length).toBe(46);
    expect(staff.map((p) => p.role)).toEqual(expect.arrayContaining(["TPO", "HOD", "PRINCIPAL"]));
    expect(read.people.filter((p) => p.role === "STUDENT").length).toBe(60);
    expect(read.people.filter((p) => p.role === "PARENT").length).toBe(3);
    expect(read.more).toBe(true);
    const html = await page();
    expect(html).toContain(t("convo.moreBySearch"));
    expect(rows(html)).toBe(read.people.length);
    // A search that finds everyone it looks for says nothing.
    expect((await readPeople(reader, { q: "Student 007" })).more).toBeUndefined();
  });
});

describe("EXTRA-P13: where a notice leads", () => {
  it("opens the reader's own page for leave decided and for a change to their record", async () => {
    const lecturer = lecturers[1]!;
    const readers = [[lecturer.userId, lecturer.membershipId, "FACULTY"], [u.hodChem!, m.hodChem!, "HOD"], [u.accounts!, m.accounts!, "ACCOUNTS"]] as const;
    for (const [userId, membershipId, role] of readers) {
      const leave = await db.leaveRequest.create({ data: { schoolId: college, teacherMembershipId: membershipId, fromDateKey: addDaysToKey(TODAY, 10), toDateKey: addDaysToKey(TODAY, 10), reason: "ZZ family function" }, select: { id: true } });
      expect(await decideLeave(await as("office", "ADMIN"), leave.id, "DECLINED", { note: "ZZ exams that week" })).toMatchObject({ ok: true });
      const office = await as("office", "ADMIN");
      expect(await setStaffRecord(office, membershipId, { designation: "ZZ Assistant Professor" } as Parameters<typeof setStaffRecord>[2])).toEqual({ ok: true });
      expect(await setMemberBirthdate(office, membershipId, "1985-04-03")).toMatchObject({ ok: true });
      const opens = await pageOpener({ role, schoolId: college, membershipId });
      const urls = [];
      for (const key of ["notifTitle.leaveDeclined", "notifTitle.staffRecordUpdated", "notifTitle.birthdateSet"]) urls.push(await lastNotice(userId, key));
      expect(urls, role).toEqual(["/account/leave", "/account", "/account"]);
      expect(urls.map((url) => opens(url!)), role).toEqual([true, true, true]);
      // Their account does not show the staff record, so the notice does not say that it does.
      expect((await db.notification.findFirstOrThrow({ where: { userId, titleKey: "notifTitle.staffRecordUpdated" }, select: { bodyKey: true } })).bodyKey, role).toBe("notifBody.staffRecordUpdatedAsk");
    }
    expect(await correctLegalName(await as("office", "ADMIN"), m.principal!, "ZZ Gapmsg Principal Corrected", "SPELLING")).toMatchObject({ ok: true });
    expect(await lastNotice(u.principal!, "notifTitle.legalNameSet")).toBe("/account");
  }, 180_000);

  it("a school's teacher still lands on the teacher's own pages", async () => {
    await person("schoolOffice", "ADMIN", {}, school);
    await person("teacher", "TEACHER", {}, school);
    const office = await as("schoolOffice", "ADMIN", school);
    const leave = await db.leaveRequest.create({ data: { schoolId: school, teacherMembershipId: m.teacher!, fromDateKey: addDaysToKey(TODAY, 10), toDateKey: addDaysToKey(TODAY, 10), reason: "ZZ family function" }, select: { id: true } });
    expect(await decideLeave(office, leave.id, "DECLINED", { note: "ZZ no" })).toMatchObject({ ok: true });
    await setStaffRecord(office, m.teacher!, { designation: "ZZ TGT" } as Parameters<typeof setStaffRecord>[2]);
    expect([await lastNotice(u.teacher!, "notifTitle.leaveDeclined"), await lastNotice(u.teacher!, "notifTitle.staffRecordUpdated")]).toEqual(["/teacher/leave", "/teacher/profile"]);
  });

  it("tells the placement cell and the chemistry student's own head of an internship, each on the page they decide it on", async () => {
    const heads = [];
    for (let i = 1; i <= 7; i++) {
      await person(`hod${i}`, "HOD");
      heads.push(`hod${i}`);
    }
    const seat = async (who: string, code: string, hod: string | null) => {
      const dept = await db.department.create({ data: { schoolId: college, code: `${code}${SUFFIX}`, name: `ZZ ${code}`, hodMembershipId: hod }, select: { id: true } });
      if (!who) return;
      const programme = await db.programme.create({ data: { schoolId: college, departmentId: dept.id, code: `ZZ${code}`, name: `ZZ BSc ${code}`, level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } });
      const scheme = await db.scheme.create({ data: { schoolId: college, programmeId: programme.id, name: "ZZ scheme", effectiveYear: 2025 }, select: { id: true } });
      await db.studentProgramme.create({ data: { schoolId: college, studentMembershipId: m[who]!, programmeId: programme.id, schemeId: scheme.id, entryYear: 2025 } });
    };
    // The head of chemistry heads a second department, which sorts before it (TA-275: one head may hold two).
    await seat("", "AAA", m.hodChem!);
    await seat("adult", "CHEM", m.hodChem!);
    for (const h of heads) await seat("", `D${h}`, m[h]!);
    const propose = async (who: string, company: string) => {
      await proposeInternship(await as(who, "STUDENT"), { companyName: company, kind: "INDUSTRY", from: addDaysToKey(TODAY, 30), to: addDaysToKey(TODAY, 90), hours: 300, windowSemester: 4, supervisorName: "ZZ Sup" } as Parameters<typeof proposeInternship>[1]);
      const rows = await db.notification.findMany({ where: { schoolId: college, titleKey: "placement.notifInternshipProposed", titleVars: { contains: company } }, select: { userId: true, url: true } });
      return rows.map((r) => [r.userId, r.url]).sort();
    };
    expect(await propose("adult", "ZZ Labs")).toEqual([[u.tpo, "/placement/internships"], [u.hodChem, "/hod/projects"]].sort());
    // The head's page lists it, and the gate lets the head through.
    expect((await listInternships(await as("hodChem", "HOD"))).internships.map((i) => i.companyName)).toContain("ZZ Labs");
    expect((await pageOpener({ role: "HOD", schoolId: college, membershipId: m.hodChem! }))("/hod/projects")).toBe(true);
    // A student whose department has no head on record: the head with no department yet, whose page lists everyone's.
    await person("hodFree", "HOD");
    await seat("minor", "NOHEAD", null);
    expect(await propose("minor", "ZZ Works")).toEqual([[u.tpo, "/placement/internships"], [u.hodFree, "/hod/projects"]].sort());
  });
});
