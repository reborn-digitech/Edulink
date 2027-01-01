/**
 * The approvals register's reminders (24 December 2026): papers that run out, points that fall due, and the calendar's rows
 * for AICTE's approval and the university's affiliation, on ZZ colleges of this suite's own. The figures are the design's:
 * a fire certificate to 31 March 2027, a point due on 20 January 2027, AICTE's usual window of 28 November to 17 January.
 *
 * The council's notice is entered for 2044, as RegulatorNotice belongs to no school and gap-notices has 2034 to 2036.
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { iqacOverviewSchema, REGULATOR_DEADLINES, type StreamCode } from "@edulink/contracts";
import { createSession, type ActiveContext } from "@/lib/session";
import { iqacOverview } from "@/lib/iqac";
import { remindRegulatorDeadlines } from "@/lib/operator-college";
import { remindApprovals } from "@/lib/approval-reminders";
import { formatDateKey } from "@/lib/dates";
import { catchUpAllowed } from "@/lib/job-scheduler";
import { JOBS, runJob } from "@/lib/jobs";
import { I18nProvider } from "@/lib/i18n/provider";
import { ToastProvider } from "@/components/ui/toast";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import IqacPage from "@/app/(app)/iqac/page";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/iqac", useSearchParams: () => new URLSearchParams() }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const AGENT = `zz-gapchase-${STAMP}`;
const NOTICE_YEAR = 2044;
const DESKS = ["ADMIN", "IQAC", "PRINCIPAL"] as const;
type Person = { userId: string; membershipId: string };
type College = { id: string; people: Record<string, Person> };
const made: College[] = [];
const users: string[] = [];

async function person(schoolId: string, tag: string, role: string): Promise<Person> {
  const userId = (await db.user.create({ data: { name: `ZZ Gap chasing ${tag}`, email: `zz-gapchase-${tag}-${users.length}-${STAMP}@test.invalid`, prefs: "{}" }, select: { id: true } })).id;
  users.push(userId);
  return { userId, membershipId: (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id };
}
async function college(tag: string, more: { kind?: string; streams?: StreamCode[]; naacGrade?: string; naacValidUntil?: Date } = {}): Promise<College> {
  const { streams = ["ENGINEERING"], ...rest } = more;
  const { id } = await db.school.create({
    data: { name: `ZZ Gap chasing ${tag} ${STAMP}`, slug: `zz-gapchase-${tag}-${STAMP}`, code: `ZH${tag.slice(0, 3).toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gapchase-${tag}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(streams), ...rest },
    select: { id: true },
  });
  const c: College = { id, people: {} };
  made.push(c);
  await db.schoolModule.createMany({ data: [{ schoolId: id, module: "ACADEMICS" }, { schoolId: id, module: "IQAC" }, { schoolId: id, module: "LIBRARY" }] });
  for (const role of [...DESKS, "HOD", "FACULTY", "LIBRARIAN"]) c.people[role] = await person(id, `${tag}-${role}`, role);
  return c;
}
type LetterInput = Partial<{ kind: string; body: string; purpose: string; state: string; title: string; letterDate: string; fromSession: number; toSession: number; validUntil: string; appliedOn: string; courses: string[] }>;
const letter = async (c: College, { courses = [], ...l }: LetterInput) =>
  (await db.collegeApproval.create({ data: { schoolId: c.id, kind: "FIRE_SAFETY", body: "FIRE_SERVICE", createdByUserId: c.people.ADMIN!.userId, ...l, seats: { create: courses.map((programmeId) => ({ schoolId: c.id, programmeId })) } }, select: { id: true } })).id;
const LAST = formatDateKey("2027-03-31", { day: "numeric", month: "short", year: "numeric" }, "en");
const TEXT = "ZZ the words of the council, which no notice may carry";
const point = async (c: College, p: { approvalId: string; kind?: string; dueOn: string; owner?: Person | null }) =>
  (await db.collegeApprovalPoint.create({ data: { schoolId: c.id, approvalId: p.approvalId, kind: p.kind ?? "QUESTION", text: TEXT, receivedOn: "2027-01-05", dueOn: p.dueOn, ownerMembershipId: p.owner?.membershipId ?? null, createdByUserId: c.people.ADMIN!.userId }, select: { id: true } })).id;
const programme = async (c: College, code: string) => {
  const dept = await db.department.upsert({ where: { schoolId_code: { schoolId: c.id, code: "ZZD" } }, update: {}, create: { schoolId: c.id, code: "ZZD", name: "ZZ Department" }, select: { id: true } });
  return (await db.programme.create({ data: { schoolId: c.id, departmentId: dept.id, code, name: `ZZ ${code}`, level: "UG", durationYears: 4, intake: 60, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
};

const at = (day: string) => new Date(`${day}T03:10:00.000Z`);
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const heardOn = async (userId: string, prefix: string, since: Set<string>) => {
  const rows = await db.notification.findMany({ where: { userId, OR: [{ titleKey: { startsWith: prefix } }, { bodyKey: { startsWith: prefix } }] }, select: { id: true, titleKey: true, bodyKey: true } });
  const fresh = rows.filter((r) => !since.has(r.id));
  for (const r of fresh) since.add(r.id);
  return fresh;
};
/** Runs a morning job every day of the stretch and says on which days each of the college's people heard of it. */
async function mornings(c: College, from: string, to: string, job: (now: Date) => Promise<unknown>, prefix = "approvalReminders.") {
  const days: Record<string, string[]> = Object.fromEntries(Object.keys(c.people).map((k) => [k, []]));
  const seen = new Set((await db.notification.findMany({ where: { userId: { in: users } }, select: { id: true } })).map((n) => n.id));
  for (let day = from; day <= to; day = nextDay(day)) {
    await job(at(day));
    for (const [who, p] of Object.entries(c.people)) days[who]!.push(...(await heardOn(p.userId, prefix, seen)).map(() => day));
  }
  return days;
}
const chase = (c: College) => (now: Date) => remindApprovals(now, { schoolIds: [c.id] });
const windows = (c: College) => (now: Date) => remindRegulatorDeadlines(now, { schoolIds: [c.id] });
const words = async (userId: string) => (await db.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { title: true, body: true, url: true } }));

const ctx = (c: College): ActiveContext =>
  ({ sessionId: "test", membershipId: c.people.IQAC!.membershipId, schoolId: c.id, role: "IQAC", user: { id: c.people.IQAC!.userId, name: "Test", prefs: { locale: "en" } } }) as unknown as ActiveContext;
const on = (day: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at(day));
};
const row = async (c: College, code: string) => iqacOverviewSchema.parse(await iqacOverview(ctx(c))).calendar.find((r) => r.code === code);

let fire: College, desk: College, tech: College, auto: College, school: College;

beforeAll(async () => {
  fire = await college("fire");
  desk = await college("desk");
  tech = await college("tech");
  auto = await college("auto", { kind: "AUTONOMOUS_COLLEGE" });
  school = await college("school", { kind: "SCHOOL" });
  await db.regulatorNotice.deleteMany({ where: { year: NOTICE_YEAR } });
}, 120_000);

afterEach(async () => {
  vi.useRealTimers();
  await db.regulatorNotice.deleteMany({ where: { year: NOTICE_YEAR } });
  for (const { id } of made) {
    await db.collegeApprovalPoint.deleteMany({ where: { schoolId: id } });
    await db.collegeApproval.deleteMany({ where: { schoolId: id } });
    await db.collegeFiling.deleteMany({ where: { schoolId: id } });
    await db.auditLog.deleteMany({ where: { schoolId: id, action: "approval.remind" } });
    await db.auditLog.deleteMany({ where: { action: "superuser.regulator.remind", targetId: { startsWith: `${id}:` } } });
  }
  await db.notification.deleteMany({ where: { userId: { in: users } } });
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userAgent: AGENT } });
  for (const { id } of made) await db.school.delete({ where: { id } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("a paper that runs out", () => {
  it("tells the office and the coordinator of a fire certificate to 31 March 2027 on 2 October, 30 January, 17 March and 1 April, and nobody else", async () => {
    await letter(fire, { validUntil: "2027-03-31", letterDate: "2026-04-01", title: "Main building" });
    const days = await mornings(fire, "2026-09-25", "2027-05-10", chase(fire));
    const want = ["2026-10-02", "2027-01-30", "2027-03-17", "2027-04-01"];
    expect(days).toEqual({ ADMIN: want, IQAC: want, PRINCIPAL: [], HOD: [], FACULTY: [], LIBRARIAN: [] });
    const heard = await words(fire.people.ADMIN!.userId);
    expect(heard[0]).toMatchObject({ title: "The fire safety certificate (Main building)", url: "/admin/approvals" });
    expect(heard[0]!.body).toBe(`ZZ Gap chasing fire ${STAMP}: its last day on file is ${LAST}. Add the new one under Approvals when it comes, and these reminders stop.`);
    expect(heard[3]!.body).toContain(`it ended on ${LAST},`);
  }, 120_000);

  it("sends one at once for a certificate typed in only on 1 February, then the one of 17 March", async () => {
    await letter(fire, { validUntil: "2027-03-31" });
    expect((await mornings(fire, "2027-02-01", "2027-03-20", chase(fire))).ADMIN).toEqual(["2027-02-01", "2027-03-17"]);
  });

  it("makes up a morning it missed", async () => {
    await letter(fire, { validUntil: "2027-03-31" });
    await remindApprovals(at("2027-03-16"), { schoolIds: [fire.id] });
    expect((await mornings(fire, "2027-03-19", "2027-03-21", chase(fire))).ADMIN).toEqual(["2027-03-19"]);
  });

  it("is silent on 17 March once a certificate of 10 March is on file, and not for one that is only applied for or was withdrawn", async () => {
    await letter(fire, { validUntil: "2027-03-31", letterDate: "2026-04-01" });
    await letter(fire, { state: "APPLIED", appliedOn: "2027-03-01", validUntil: "2028-03-31" });
    await letter(fire, { state: "WITHDRAWN", letterDate: "2027-03-02", validUntil: "2028-03-31" });
    // An old approval with no last day of its own does not stand in for this year's certificate.
    await letter(fire, { letterDate: "2010-06-01" });
    expect((await mornings(fire, "2027-02-01", "2027-02-03", chase(fire))).ADMIN).toEqual(["2027-02-01"]);
    await letter(fire, { validUntil: "2028-03-31", letterDate: "2027-03-10" });
    expect((await mornings(fire, "2027-03-10", "2027-04-05", chase(fire))).ADMIN).toEqual([]);
  });

  it("says nothing of a certificate of 2019 typed in now, nor of one that ended more than 30 days ago", async () => {
    await letter(fire, { validUntil: "2019-12-31" });
    await letter(fire, { validUntil: "2026-12-01", kind: "OCCUPANCY" });
    expect(await remindApprovals(at("2027-01-01"), { schoolIds: [fire.id] })).toMatchObject({ colleges: 1, papers: 0, people: 0 });
    // Thirty days after its end one is still told of.
    expect(await remindApprovals(at("2026-12-31"), { schoolIds: [fire.id] })).toMatchObject({ papers: 1 });
  });

  it("tells the office alone of the half-yearly fire certificate, 30 and 7 days before and the day after", async () => {
    await letter(fire, { kind: "FIRE_MAINTENANCE", validUntil: "2027-01-31" });
    const days = await mornings(fire, "2026-12-20", "2027-02-10", chase(fire));
    expect(days).toMatchObject({ ADMIN: ["2027-01-01", "2027-01-24", "2027-02-01"], IQAC: [], PRINCIPAL: [] });
  });

  it("tells the principal too of a lease, a structural certificate and an NBA award, a year before, 180 and 60 days before", async () => {
    for (const kind of ["LEASE", "STRUCTURAL", "NBA_AWARD"]) {
      await letter(fire, { kind, validUntil: "2030-05-31" });
      const heard: string[] = [];
      for (const day of ["2029-05-30", "2029-05-31", "2029-06-01", "2029-12-02", "2030-04-01", "2030-05-17", "2030-06-01", "2030-06-02"]) if ((await remindApprovals(at(day), { schoolIds: [fire.id] })).people === 3) heard.push(day);
      expect(heard, kind).toEqual(["2029-05-31", "2029-12-02", "2030-04-01", "2030-06-01"]);
      await db.collegeApproval.deleteMany({ where: { schoolId: fire.id } });
    }
  });

  it("reads NAAC's grade from the college profile, and does not say after its last day that it has lapsed", async () => {
    const c = await college("naac", { naacGrade: "A", naacValidUntil: new Date("2027-03-31T00:00:00Z") });
    expect((await mornings(c, "2027-01-28", "2027-04-02", chase(c))).PRINCIPAL).toEqual(["2027-01-28", "2027-01-30", "2027-04-01"]);
    const heard = await words(c.people.PRINCIPAL!.userId);
    expect(heard.at(-1)!.body).toContain("was 31/03/2027. By NAAC's notice of 22/04/2026, it still stands, until at most six months after NAAC's new graded scheme starts.");
    expect(heard[0]!.body).toContain("is 31/03/2027. By NAAC's notice of 22/04/2026, a grade that ends now stands");
    expect((await words(c.people.ADMIN!.userId))[0]!.url).toBe("/admin/settings/college");
    await db.school.update({ where: { id: c.id }, data: { naacGrade: null } });
    expect(await remindApprovals(at("2027-04-05"), { schoolIds: [c.id] })).toMatchObject({ papers: 0 });
  });

  it("goes on with one building's fire certificate while the other's runs longer, until one of the same name is on file", async () => {
    await letter(fire, { title: "Hostel", validUntil: "2027-03-31" });
    await letter(fire, { title: "Main building", validUntil: "2028-03-31" });
    expect((await mornings(fire, "2027-01-30", "2027-02-01", chase(fire))).ADMIN).toEqual(["2027-01-30"]);
    expect((await words(fire.people.ADMIN!.userId)).map((n) => n.title)).toEqual(["The fire safety certificate (Hostel)"]);
    await letter(fire, { title: "hostel", validUntil: "2028-03-31" });
    expect((await mornings(fire, "2027-03-17", "2027-04-02", chase(fire))).ADMIN).toEqual([]);
  });

  it("goes on with one department's NBA award while another's newer one is on file, and with a second lease", async () => {
    const [computer, mechanical] = [await programme(fire, "ZZCO"), await programme(fire, "ZZME")];
    await letter(fire, { kind: "NBA_AWARD", body: "NBA", letterDate: "2024-07-01", validUntil: "2027-06-30", courses: [computer] });
    await letter(fire, { kind: "NBA_AWARD", body: "NBA", letterDate: "2026-07-01", validUntil: "2029-06-30", courses: [mechanical] });
    await letter(fire, { kind: "LEASE", body: "OTHER", title: "Hostel", validUntil: "2027-06-30" });
    await letter(fire, { kind: "LEASE", body: "OTHER", title: "Main campus", validUntil: "2045-06-30" });
    expect(await remindApprovals(at("2027-05-01"), { schoolIds: [fire.id] })).toMatchObject({ papers: 2 });
    await letter(fire, { kind: "NBA_AWARD", body: "NBA", letterDate: "2027-05-20", validUntil: "2030-06-30", courses: [computer] });
    await letter(fire, { kind: "LEASE", body: "OTHER", title: " hostel ", validUntil: "2040-06-30" });
    expect(await remindApprovals(at("2027-07-01"), { schoolIds: [fire.id] })).toMatchObject({ papers: 0 });
  });

  it("tells two councils' yearly approvals apart, and names each", async () => {
    await letter(fire, { kind: "COUNCIL_YEARLY", body: "AICTE", validUntil: "2027-06-30" });
    await letter(fire, { kind: "COUNCIL_YEARLY", body: "PCI", validUntil: "2028-06-30" });
    await remindApprovals(at("2027-06-20"), { schoolIds: [fire.id] });
    expect((await words(fire.people.IQAC!.userId)).map((n) => n.title)).toEqual(["The council's yearly approval (AICTE)"]);
  });

  it("tells afresh when a wrong last day is put right, and remembers nothing where there is nobody to tell", async () => {
    const id = await letter(fire, { validUntil: "2027-03-31" });
    await remindApprovals(at("2027-02-01"), { schoolIds: [fire.id] });
    await db.collegeApproval.update({ where: { id }, data: { validUntil: "2027-03-13" } });
    expect(await remindApprovals(at("2027-02-02"), { schoolIds: [fire.id] })).toMatchObject({ papers: 1 });
    await db.collegeApproval.update({ where: { id }, data: { validUntil: "2027-04-10" } });
    const both = [fire.people.ADMIN!.membershipId, fire.people.IQAC!.membershipId];
    await db.membership.updateMany({ where: { id: { in: both } }, data: { leftAt: new Date(), status: "LEFT" } });
    expect(await remindApprovals(at("2027-02-20"), { schoolIds: [fire.id] })).toMatchObject({ papers: 0 });
    await db.membership.updateMany({ where: { id: { in: both } }, data: { leftAt: null, status: "ACTIVE" } });
    expect(await remindApprovals(at("2027-02-21"), { schoolIds: [fire.id] })).toMatchObject({ papers: 1, people: 2 });
  });

  it("leaves a school alone, and every college but the one asked for", async () => {
    await letter(school, { validUntil: "2027-03-31" });
    await letter(desk, { validUntil: "2027-03-31" });
    expect(await remindApprovals(at("2027-02-01"), { schoolIds: [school.id, fire.id] })).toEqual({ colleges: 1, papers: 0, points: 0, dates: 0, people: 0, perSchool: {} });
    expect(await db.notification.count({ where: { userId: { in: [...Object.values(school.people), ...Object.values(desk.people)].map((p) => p.userId) } } })).toBe(0);
  });
});

describe("a point with a last day", () => {
  it("tells the person named on 13, 17, 19 and 21 January of a point due on the 20th, and the office from the 17th", async () => {
    const under = await letter(desk, { kind: "COUNCIL_YEARLY", body: "AICTE" });
    await point(desk, { approvalId: under, dueOn: "2027-01-20", owner: desk.people.LIBRARIAN });
    const days = await mornings(desk, "2027-01-06", "2027-02-25", chase(desk));
    expect(days).toEqual({ LIBRARIAN: ["2027-01-13", "2027-01-17", "2027-01-19", "2027-01-21"], ADMIN: ["2027-01-17", "2027-01-19", "2027-01-21"], IQAC: [], PRINCIPAL: [], HOD: [], FACULTY: [] });
    const [mine, office] = [await words(desk.people.LIBRARIAN!.userId), await words(desk.people.ADMIN!.userId)];
    expect(mine[0]).toMatchObject({ title: "A question to answer", url: "/staff/points" });
    expect(office[0]!.url).toBe("/admin/approvals/points");
    // Neither the notice nor the log carries what the council wrote.
    const log = await db.auditLog.findMany({ where: { schoolId: desk.id, action: "approval.remind" } });
    expect(log).toHaveLength(4);
    expect(JSON.stringify([mine, office, log])).not.toContain("words of the council");
  });

  it("is silent from the 19th when it was marked sent on the 18th, and when it is closed", async () => {
    const under = await letter(desk, { kind: "COUNCIL_YEARLY", body: "AICTE" });
    const id = await point(desk, { approvalId: under, dueOn: "2027-01-20", owner: desk.people.FACULTY });
    expect((await mornings(desk, "2027-01-10", "2027-01-18", chase(desk))).FACULTY).toEqual(["2027-01-13", "2027-01-17"]);
    await db.collegeApprovalPoint.update({ where: { id }, data: { sentOn: "2027-01-18" } });
    expect((await mornings(desk, "2027-01-19", "2027-01-25", chase(desk))).FACULTY).toEqual([]);
    await db.collegeApprovalPoint.update({ where: { id }, data: { sentOn: null, result: "DROPPED", closedOn: "2027-01-18" } });
    expect(await remindApprovals(at("2027-01-21"), { schoolIds: [desk.id] })).toMatchObject({ points: 0 });
  });

  it("tells the principal too of a university's condition, in words that say the affiliation ends by itself, and not of AICTE's", async () => {
    const [university, aicte] = [await letter(desk, { kind: "AFFILIATION_YEARLY", body: "UNIVERSITY" }), await letter(desk, { kind: "COUNCIL_YEARLY", body: "AICTE" })];
    const mine = await point(desk, { approvalId: university, kind: "CONDITION", dueOn: "2027-01-20", owner: desk.people.HOD });
    const days = await mornings(desk, "2027-01-10", "2027-01-22", chase(desk));
    expect(days).toMatchObject({ HOD: ["2027-01-13", "2027-01-17", "2027-01-19", "2027-01-21"], PRINCIPAL: ["2027-01-17", "2027-01-19", "2027-01-21"], ADMIN: ["2027-01-17", "2027-01-19", "2027-01-21"] });
    for (const who of ["PRINCIPAL", "ADMIN", "HOD"]) for (const n of await words(desk.people[who]!.userId)) expect(n.body, who).toContain("ends the affiliation by itself");
    await db.collegeApprovalPoint.delete({ where: { id: mine } });
    await point(desk, { approvalId: aicte, kind: "CONDITION", dueOn: "2027-01-20", owner: desk.people.HOD });
    await point(desk, { approvalId: university, kind: "QUESTION", dueOn: "2027-01-20", owner: desk.people.HOD });
    expect((await mornings(desk, "2027-01-19", "2027-01-19", chase(desk))).PRINCIPAL).toEqual([]);
  });

  it("tells the office from the first stage that nobody answers, where nobody is named or the person has left, and not who left", async () => {
    const under = await letter(desk, { kind: "COUNCIL_YEARLY", body: "AICTE" });
    const gone = await person(desk.id, "gone", "FACULTY");
    await db.membership.update({ where: { id: gone.membershipId }, data: { status: "LEFT", leftAt: new Date("2026-12-31T00:00:00Z") } });
    await point(desk, { approvalId: under, dueOn: "2027-01-20", owner: gone });
    await point(desk, { approvalId: under, dueOn: "2027-01-20", owner: null });
    expect((await mornings(desk, "2027-01-13", "2027-01-13", chase(desk))).ADMIN).toHaveLength(2);
    expect(new Set((await words(desk.people.ADMIN!.userId)).map((n) => n.title))).toEqual(new Set(["A point under Approvals has nobody to answer it"]));
    expect(await words(gone.userId)).toEqual([]);
  });

  it("tells the office the next morning when the person named leaves between two stages, and whoever is named then is not told of that stage again", async () => {
    const under = await letter(desk, { kind: "COUNCIL_YEARLY", body: "AICTE" });
    const leaver = await person(desk.id, "leaver", "FACULTY");
    const id = await point(desk, { approvalId: under, dueOn: "2027-01-20", owner: leaver });
    expect((await mornings(desk, "2027-01-12", "2027-01-14", chase(desk))).ADMIN).toEqual([]);
    expect(await words(leaver.userId)).toHaveLength(1);
    await db.membership.update({ where: { id: leaver.membershipId }, data: { status: "LEFT", leftAt: new Date("2027-01-14T00:00:00Z") } });
    expect((await mornings(desk, "2027-01-15", "2027-01-16", chase(desk))).ADMIN).toEqual(["2027-01-15"]);
    expect((await words(desk.people.ADMIN!.userId))[0]!.title).toBe("A point under Approvals has nobody to answer it");
    await db.collegeApprovalPoint.update({ where: { id }, data: { ownerMembershipId: null, dueOn: "2027-01-21" } });
    expect((await mornings(desk, "2027-01-16", "2027-01-16", chase(desk))).ADMIN).toEqual(["2027-01-16"]);
    await db.collegeApprovalPoint.update({ where: { id }, data: { ownerMembershipId: desk.people.HOD!.membershipId } });
    expect((await mornings(desk, "2027-01-17", "2027-01-18", chase(desk))).HOD).toEqual(["2027-01-18"]);
  });

  it("takes a condition under the affiliation return for the university's too, and not one under another return", async () => {
    for (const [kind, principal] of [["AFFILIATION_RETURN", ["2027-01-19"]], ["AISHE", []]] as const) {
      const filing = await db.collegeFiling.create({ data: { schoolId: desk.id, kind, year: 2025, format: "PDF", body: "{}", hash: "zz" }, select: { id: true } });
      await db.collegeApprovalPoint.create({ data: { schoolId: desk.id, filingId: filing.id, kind: "CONDITION", text: TEXT, receivedOn: "2027-01-05", dueOn: "2027-01-20", ownerMembershipId: desk.people.HOD!.membershipId, createdByUserId: desk.people.ADMIN!.userId } });
      expect((await mornings(desk, "2027-01-19", "2027-01-19", chase(desk))).PRINCIPAL, kind).toEqual(principal);
    }
  });

  it("tells one who is both the office and the person named once, with their own page", async () => {
    const under = await letter(desk, { kind: "COUNCIL_YEARLY", body: "AICTE" });
    await point(desk, { approvalId: under, dueOn: "2027-01-20", owner: desk.people.ADMIN });
    await remindApprovals(at("2027-01-19"), { schoolIds: [desk.id] });
    expect((await words(desk.people.ADMIN!.userId)).map((n) => n.url)).toEqual(["/staff/points"]);
  });
});

describe("AICTE's approval and the affiliation on the regulators' calendar", () => {
  const eoa = "operatorCollege.deadline.AICTE_EOA";
  const affiliation = "operatorCollege.deadline.AFFILIATION";
  const applied = (c: College, more: LetterInput = {}) => letter(c, { kind: "COUNCIL_YEARLY", body: "AICTE", state: "APPLIED", appliedOn: "2027-01-12", fromSession: 2027, toSession: 2027, ...more });

  it("reminds of AICTE's last fortnight too, which it never did, until the application is marked", async () => {
    expect((await mornings(tech, "2026-11-10", "2027-01-20", windows(tech), eoa)).IQAC).toEqual(["2026-11-14", "2027-01-03"]);
    const heard = await words(tech.people.ADMIN!.userId);
    const last = heard.find((n) => n.title === "AICTE's extension of approval" && n.body.includes("no application is marked"));
    expect(last).toMatchObject({ url: "/admin/approvals" });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    await db.auditLog.deleteMany({ where: { action: "superuser.regulator.remind", targetId: { startsWith: `${tech.id}:` } } });
    await applied(tech, { appliedOn: "2026-12-20" });
    expect((await mornings(tech, "2026-12-20", "2027-01-20", windows(tech), eoa)).IQAC).toEqual([]);
  });

  it("reads 'Applied on' in the college's calendar and on its page, and asks again the next November under an approval for three years", async () => {
    on("2027-01-14");
    expect(await row(tech, "AICTE_EOA")).toMatchObject({ from: "2026-11-28", to: "2027-01-17", appliedOn: null });
    const id = await applied(tech);
    expect(await row(tech, "AICTE_EOA")).toMatchObject({ from: "2026-11-28", appliedOn: "2027-01-12", filedThisYear: false });
    __resetCookies();
    __setHeaders({ "user-agent": AGENT });
    await createSession(tech.people.IQAC!.userId, { schoolId: tech.id, role: "IQAC" });
    const html = renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await IqacPage({ searchParams: Promise.resolve({}) }))));
    expect(html).toMatch(/Applied on [^<]*12 Jan\w* 2027/);
    await db.collegeApproval.update({ where: { id }, data: { state: "GRANTED", letterDate: "2027-04-28", toSession: 2029 } });
    on("2027-12-01");
    expect(await row(tech, "AICTE_EOA")).toMatchObject({ from: "2027-11-28", appliedOn: null });
    vi.useRealTimers();
    expect((await mornings(tech, "2027-11-10", "2027-11-20", windows(tech), eoa)).IQAC).toEqual(["2027-11-14"]);
  }, 60_000);

  it("does not take a planned application, another council's, or last year's with no session for this year's", async () => {
    await applied(tech, { state: "PLANNED" });
    await applied(tech, { body: "PCI" });
    const { id } = await db.collegeApproval.findFirstOrThrow({ where: { schoolId: tech.id, body: "PCI" }, select: { id: true } });
    on("2027-01-14");
    expect((await row(tech, "AICTE_EOA"))!.appliedOn).toBeNull();
    await db.collegeApproval.update({ where: { id }, data: { body: "AICTE", fromSession: null, toSession: null } });
    expect((await row(tech, "AICTE_EOA"))!.appliedOn).toBe("2027-01-12");
    on("2027-12-01");
    expect((await row(tech, "AICTE_EOA"))!.appliedOn).toBeNull();
  });

  it("tells each college not yet applied once more when a notice moves 31 January to 15 February, and none that has applied", async () => {
    const notice = (closesOn: string) => db.regulatorNotice.upsert({ where: { code_year: { code: "AICTE_EOA", year: NOTICE_YEAR } }, update: { closesOn }, create: { code: "AICTE_EOA", year: NOTICE_YEAR, opensOn: "2044-12-01", closesOn, note: "" } });
    await notice("2045-01-31");
    await applied(auto, { appliedOn: "2045-01-10", fromSession: 2045, toSession: 2045 });
    expect((await mornings(tech, "2044-11-15", "2045-01-20", windows(tech), eoa)).IQAC).toEqual(["2044-11-17", "2045-01-17"]);
    await notice("2045-02-15");
    expect((await mornings(tech, "2045-01-21", "2045-01-31", windows(tech), eoa)).IQAC).toEqual(["2045-01-21"]);
    expect((await mornings(auto, "2045-01-21", "2045-02-20", windows(auto), eoa)).IQAC).toEqual([]);
    // The last fortnight of the new last day is reminded of like any other.
    expect((await mornings(tech, "2045-02-01", "2045-02-20", windows(tech), eoa)).IQAC).toEqual(["2045-02-01"]);
    // 129 mornings, each a whole run of the job.
  }, 120_000);

  it("asks the affiliation of an autonomous college too, until its yearly application or letter is on file; a new course's does not answer it", async () => {
    expect(REGULATOR_DEADLINES.find((r) => r.code === "AFFILIATION")!.kinds).toEqual(["COLLEGE", "AUTONOMOUS_COLLEGE"]);
    await letter(auto, { kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", purpose: "NEW_COURSE", state: "APPLIED", appliedOn: "2026-09-20", fromSession: 2027, toSession: 2027 });
    expect((await mornings(auto, "2027-02-10", "2027-03-05", windows(auto), affiliation)).ADMIN).toEqual(["2027-02-15"]);
    const id = await letter(auto, { kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", state: "APPLIED", appliedOn: "2027-03-10", fromSession: 2027, toSession: 2027 });
    on("2027-04-01");
    expect(await row(auto, "AFFILIATION")).toMatchObject({ from: "2027-03-01", to: "2027-05-31", appliedOn: "2027-03-10" });
    vi.useRealTimers();
    expect((await mornings(auto, "2027-05-15", "2027-05-31", windows(auto), affiliation)).ADMIN).toEqual([]);
    // The university's letter for the session, entered without the day of applying, answers it as well.
    await db.collegeApproval.update({ where: { id }, data: { state: "GRANTED", appliedOn: null, letterDate: "2027-04-20" } });
    expect((await mornings(auto, "2027-05-15", "2027-05-31", windows(auto), affiliation)).ADMIN).toEqual([]);
    await db.collegeApproval.delete({ where: { id } });
    expect((await mornings(auto, "2027-05-15", "2027-05-31", windows(auto), affiliation)).ADMIN).toEqual(["2027-05-17"]);
  });

  it("tells no college again, on the day this goes live, of a window it was told of before", async () => {
    await db.auditLog.create({ data: { action: "superuser.regulator.remind", targetType: "RegulatorWindow", targetId: `${tech.id}:AICTE_EOA:2026-11-28`, meta: "{}" } });
    expect((await mornings(tech, "2026-12-24", "2027-01-02", windows(tech), eoa)).IQAC).toEqual([]);
  });
});

describe("the job", () => {
  it("runs each morning, is not caught up at night, and narrows to a college", async () => {
    expect(JOBS["approvals:remind"]).toMatchObject({ schedule: "40 8 * * *", narrows: ["schoolIds"], describeKey: "root.jobDescApprovalsRemind" });
    expect(catchUpAllowed("approvals:remind", new Date(2027, 1, 1, 3, 0))).toBe(false);
    expect(catchUpAllowed("approvals:remind", new Date(2027, 1, 1, 8, 55))).toBe(true);
    await letter(fire, { validUntil: "2027-03-31" });
    const ran = await runJob("approvals:remind", at("2027-02-01"), { schoolIds: [fire.id] });
    expect(ran).toMatchObject({ status: "done", summary: { papers: 1, points: 0, people: 2, perSchool: { [fire.id]: { papers: 1, people: 2 } } } });
  });
});
