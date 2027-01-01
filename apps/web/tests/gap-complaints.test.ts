/**
 * What the second wave's parts left between them on complaints (29 December 2026).
 *
 *   the two days     of an ordinary complaint are reminded three days before and once when late: the college's comments to
 *                    the office and the principal, the decision to whoever decides it, and never to whom it is about (A11);
 *   the new member   of the grievance committee is told to each student whose complaint waits, once (A18);
 *   the undertakings of students and parents are counted in the report on ragging, as of its last day (A17), and are not asked
 *                    of whoever only waits for the last semester's results (A13); a form drawn while the student had a bed in
 *                    the hostel does not empty the place of living (A14);
 *   a data request   is told to the office at most once a day of one person (A15), and what a guardian asked about a student is
 *                    the student's to read from eighteen (A16); a guardian's copy says what a college leaves out of it (A12).
 *
 * src/lib/db.ts connects here as the APPLICATION'S role, under row security, as gap-committee.test.ts does; the fixtures are
 * written and read back by a second client as the owner. ZZ schools of this suite's own, removed at the end by their ids.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const HOISTED = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) process.env.DATABASE_URL = app;
  } catch {
    // One role alone: the cases run without row security.
  }
  return { admin };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/" }));

import { PrismaClient } from "@prisma/client";
import * as React from "react";
import { PassThrough } from "node:stream";
import { text as wholeText } from "node:stream/consumers";
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server";
import * as c from "@edulink/contracts";
import { db } from "@/lib/db";
import { forTenant } from "@/lib/tenant-context";
import * as iqac from "@/lib/iqac";
import { addDaysToKey, isoToDisplayDate } from "@/lib/dates";
import { committeeReports, committeeReportSheet, figureWord, saveCommitteeReport } from "@/lib/committee-reports";
import { grievanceBench } from "@/lib/grievance-committee";
import { remindGrievances } from "@/lib/grievance-reminders";
import { JOBS } from "@/lib/jobs";
import { localiseVars } from "@/lib/notice-dates";
import { listAudit } from "@/lib/safety";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { myUndertakings, remindMissing, undertakings } from "@/lib/ragging-undertakings";
import { answerRequest, askAboutData, enterRequest, myData, privacyDesk, withdrawRequest } from "@/lib/data-requests";
import { personExport } from "@/lib/person-export";
import { FORM_IDLE } from "@/lib/form-state";
import { ROUTE_HEADER } from "@/lib/route-header";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator, type TranslationKey } from "@/lib/i18n/dictionary";
import StudentVoicePage from "@/app/(app)/student/voice/page";
import ReportsPage from "@/app/(app)/cases/report/sent/page";
import UndertakingsPage from "@/app/(app)/admin/undertakings/page";
import { saveUndertakingAction } from "@/app/(app)/admin/undertakings/actions";
import ParentSettingsPage from "@/app/(app)/parent/settings/page";
import StudentAcademicsPage from "@/app/(app)/student/academics/page";
import MyDataPage from "@/app/account/privacy/page";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

// The page is compiled here with the classic JSX call, which reads React from the global scope.
(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(HOISTED.admin ? { datasourceUrl: HOISTED.admin } : undefined);
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gap-complaints-${who.toLowerCase()}-${STAMP}@test.invalid`;
const ROLE = { ADMIN: "ADMIN", CLERK: "ADMIN", PRINCIPAL: "PRINCIPAL", PROF: "FACULTY", ASHA: "FACULTY", RAVI: "FACULTY", SUNIL: "FACULTY", KIRAN: "HOD", STUDENT: "STUDENT", MEERA: "STUDENT", IMRAN: "STUDENT", NEHA: "STUDENT", GONE: "STUDENT" } as const;
type Who = keyof typeof ROLE;
const STUDENTS = ["STUDENT", "MEERA", "IMRAN", "NEHA", "GONE"] as const;
const people = {} as Record<Who, { user: string; membership: string }>;
const users: string[] = [];
const ids = { college: "", school: "", scheme: "" };
const both = () => [ids.college, ids.school].filter(Boolean);

const ctx = (who: Who): ActiveContext => ({
  sessionId: "test",
  membershipId: people[who].membership,
  schoolId: ids.college,
  role: ROLE[who] as ActiveContext["role"],
  user: { id: people[who].user, name: `ZZ ${who}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
} as unknown as ActiveContext);
/** As a request of this person binds the database: their school, themselves, and nothing wider. */
const as = <T,>(who: Who, work: (who: ActiveContext) => Promise<T>) => forTenant({ schoolIds: [ids.college], userId: people[who].user, joinCode: null, isSuperuser: false }, () => work(ctx(who)));
/** The clock at a time of the college's own day. */
const at = (day: string, time = "08:40") => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T${time}:00+05:30`) });
const FILED = "2027-01-05";
const YEAR = { joinedOn: "2026-07-01", termEndsOn: "2028-06-30" };

const pick = async (committee: string, who: Who, more: Partial<c.CommitteeMemberPick> = {}) => {
  await as("ADMIN", (x) => iqac.pickMember(x, committee, { membershipId: people[who].membership, name: "", seat: "TEACHER", role: "", ...YEAR, ...more }));
  return (await owner.committeeMember.findFirstOrThrow({ where: { committeeId: committee, membershipId: people[who].membership, leftAt: null }, select: { id: true } })).id;
};
const confirm = (committee: string, memberId: string) => as("PRINCIPAL", (x) => iqac.confirmMember(x, committee, memberId));
const quiet = () => owner.notification.deleteMany({ where: { userId: { in: users } } });
/** A grievance committee of these people, each seat confirmed. */
const seat = async (...who: Who[]) => {
  const id = (await as("ADMIN", (x) => iqac.saveCommittee(x, { kind: "GRIEVANCE", name: "ZZ GRIEVANCE", members: [], orderedOn: null }))).items.find((x) => x.name === "ZZ GRIEVANCE")!.id;
  for (const [i, w] of who.entries()) await confirm(id, await pick(id, w, i === 0 ? { seat: "CHAIR" } : {}));
  await quiet();
  return id;
};
const SECRET = "ZZ my papers are held back";
const complain = async (names: Who[] = [], who: Who = "STUDENT", more: Record<string, unknown> = {}, text = `${SECRET} ${who}`) => {
  await as(who, (x) => iqac.fileGrievance(x, c.grievanceFileSchema.parse({ kind: "FEES", text, about: names.map((n) => ({ membershipId: people[n].membership, name: "" })), noneOfThese: names.length === 0, ...more })));
  return owner.grievance.findFirstOrThrow({ where: { schoolId: ids.college, text }, select: { id: true, dueOn: true } });
};
const t = translator("en");
/** Who was told what, by the part of the name they have here, as each reads it. */
const heard = async (prefix: string) => {
  const rows = await owner.notification.findMany({ where: { userId: { in: users }, titleKey: { startsWith: prefix } }, select: { userId: true, titleKey: true, bodyKey: true, bodyVars: true, url: true } });
  return rows
    .map((n) => ({ who: (Object.keys(people) as Who[]).find((w) => people[w].user === n.userId)!, title: t(n.titleKey as TranslationKey), body: t(n.bodyKey as TranslationKey, localiseVars(JSON.parse(n.bodyVars), "en")), url: n.url }))
    .sort((a, b) => a.title.localeCompare(b.title) || a.who.localeCompare(b.who));
};
/** The jobs run for every college and not for a person. */
const asJob = <T,>(work: () => Promise<T>) => forTenant({ schoolIds: [], userId: null, joinCode: null, isSuperuser: true }, work);
/** The morning of a day: the job runs and says who heard. */
const morning = async (day: string, times = 1) => {
  at(day);
  await quiet();
  await Promise.all(Array.from({ length: times }, () => asJob(() => remindGrievances(new Date(), { schoolIds: both() }))));
  return heard("iqac.remind");
};
const draw = async (who: Who, route: string, el: () => Promise<React.ReactNode>) => {
  __resetCookies();
  __setHeaders({ [ROUTE_HEADER]: route });
  await createSession(people[who].user, { schoolId: ids.college, role: ROLE[who] as never });
  const node = await el();
  return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
};

beforeAll(async () => {
  for (const key of ["college", "school"] as const) {
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap complaints ${key} ${STAMP}`, slug: `zz-gap-complaints-${key}-${STAMP}`, code: `ZGQ${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind: key === "college" ? "COLLEGE" : "SCHOOL", isTestFixture: true, streamsJson: JSON.stringify(["ENGINEERING"]) } as never, select: { id: true } })).id;
  }
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids.college, module })) });
  for (const who of Object.keys(ROLE) as Who[]) {
    const user = (await owner.user.create({ data: { name: `ZZ ${who}`, email: MAIL(who), prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
    users.push(user);
    people[who] = { user, membership: (await owner.membership.create({ data: { userId: user, schoolId: ids.college, role: ROLE[who], status: "ACTIVE", studentCode: ROLE[who] === "STUDENT" ? `ZZ-${who}` : null }, select: { id: true } })).id };
  }
  const dept = (await owner.department.create({ data: { schoolId: ids.college, code: "ZZC", name: "ZZ Computing" }, select: { id: true } })).id;
  const programmeId = (await owner.programme.create({ data: { schoolId: ids.college, departmentId: dept, code: "ZZBE", name: "ZZ BE", level: "UG", durationYears: 4, regulator: "AICTE" }, select: { id: true } })).id;
  const schemeId = (await owner.scheme.create({ data: { schoolId: ids.college, programmeId, name: "ZZ 2024", effectiveYear: 2024, passingRules: "{}" }, select: { id: true } })).id;
  ids.scheme = schemeId;
  for (const who of STUDENTS) await owner.studentProgramme.create({ data: { schoolId: ids.college, studentMembershipId: people[who].membership, programmeId, schemeId, entryYear: 2026, yearOfStudy: 1 } });
}, 60_000);

beforeEach(() => at(FILED, "10:00"));

afterEach(async () => {
  await quiet();
  await owner.auditLog.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.committeeReport.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.raggingUndertaking.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.dataRequest.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.caseFile.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.committee.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.grievance.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.schoolModule.createMany({ data: [{ schoolId: ids.college, module: "IQAC" }], skipDuplicates: true });
  await owner.membership.updateMany({ where: { id: { in: Object.values(people).map((p) => p.membership) } }, data: { status: "ACTIVE", leftAt: null } });
});

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  await owner.session.deleteMany({ where: { userId: { in: users } } });
  await quiet();
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: both() } }, { actorUserId: { in: users } }] } });
  await owner.school.deleteMany({ where: { id: { in: both() } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("A11: the two days of a complaint are reminded", () => {
  it("comments due on 20 January: told on the 17th and on the 21st to the office and the principal, once each, and nothing of what it is about", async () => {
    await seat("PROF", "ASHA", "RAVI");
    await complain();
    expect(await morning("2027-01-16")).toEqual([]);
    const soon = { title: "The college's comments on a student's complaint are due", body: "They must reach the grievance committee by 20/01/2027.", url: "/iqac/grievances" };
    // Two runs at the same moment, and one more: each person hears once.
    expect(await morning("2027-01-17", 2)).toEqual(["ADMIN", "CLERK", "PRINCIPAL"].map((who) => ({ who, ...soon })));
    expect(await morning("2027-01-17")).toEqual([]);
    for (const day of ["2027-01-18", "2027-01-20"]) expect((await morning(day)).filter((n) => n.url === soon.url)).toEqual([]);
    expect((await morning("2027-01-21")).filter((n) => n.url === soon.url)).toEqual(["ADMIN", "CLERK", "PRINCIPAL"].map((who) => ({ who, title: soon.title, body: "They were due to the grievance committee by 20/01/2027 and have not come. Send them now.", url: soon.url })));
    expect((await morning("2027-01-22")).filter((n) => n.url === soon.url)).toEqual([]);
    expect(JSON.stringify(await owner.notification.findMany({ where: { userId: { in: users } } }))).not.toContain(SECRET);
  });

  it("the decision's own day is told to the committee's members, once before and once when late", async () => {
    await seat("PROF", "ASHA", "RAVI");
    const g = await complain();
    await as("ADMIN", (x) => iqac.actOnGrievance(x, g.id, c.grievanceActionSchema.parse({ action: "COMMENTS", note: "ZZ The papers were sent." })));
    // The comments are there, so of the fifteen days nobody is told.
    expect((await morning("2027-01-17")).concat(await morning("2027-01-21")).filter((n) => n.url === "/iqac/grievances")).toEqual([]);
    const due = g.dueOn;
    const said = isoToDisplayDate(due);
    await owner.auditLog.deleteMany({ where: { schoolId: ids.college, action: "iqac.grievance.remind" } });
    const words = { title: "A student's complaint waits for its decision", url: "/iqac/grievances/committee" };
    expect(await morning(addDaysToKey(due, -4))).toEqual([]);
    expect(await morning(addDaysToKey(due, -3))).toEqual(["ASHA", "PROF", "RAVI"].map((who) => ({ who, ...words, body: `It must be decided by ${said}.` })));
    expect(await morning(due)).toEqual([]);
    expect(await morning(addDaysToKey(due, 1))).toEqual(["ASHA", "PROF", "RAVI"].map((who) => ({ who, ...words, body: `It was to be decided by ${said}. Until it is, the student can appeal to the Ombudsperson.` })));
    expect(await morning(addDaysToKey(due, 2))).toEqual([]);
  });

  it("whoever it is about hears nothing and finds no line of it in the log", async () => {
    await seat("PROF", "ASHA", "RAVI", "SUNIL");
    const g = await complain(["ADMIN", "PROF"]);
    expect((await morning("2027-01-17")).filter((n) => n.url === "/iqac/grievances").map((n) => n.who)).toEqual(["CLERK", "PRINCIPAL"]);
    expect((await morning(addDaysToKey(g.dueOn, 1))).filter((n) => n.url === "/iqac/grievances/committee").map((n) => n.who)).toEqual(["ASHA", "RAVI", "SUNIL"]);
    const lines = async (who: Who) => JSON.stringify(await as(who, (x) => listAudit(x, {} as never))).split("iqac.grievance.remind").length - 1;
    expect(await lines("ADMIN")).toBe(0);
    expect(await lines("CLERK")).toBeGreaterThan(0);
  });

  it("while too few members can sit the office and the principal decide, and are told of that day alone", async () => {
    await seat("PROF", "ASHA");
    const g = await complain();
    expect((await morning("2027-01-17")).filter((n) => n.title.startsWith("The college's comments"))).toEqual([]);
    expect((await morning(addDaysToKey(g.dueOn, -3))).map((n) => [n.who, n.url])).toEqual(["ADMIN", "CLERK", "PRINCIPAL"].map((who) => [who, "/iqac/grievances"]));
  });

  it("nobody is told of a complaint withdrawn or of ragging, of one long past, or while the module is off; a school has none", async () => {
    await seat("PROF", "ASHA", "RAVI");
    const g = await complain();
    await as("MEERA", (x) => iqac.fileGrievance(x, c.grievanceFileSchema.parse({ kind: "RAGGING", text: "ZZ ragging", noneOfThese: true, incidentOn: "2027-01-04" })));
    await owner.schoolModule.deleteMany({ where: { schoolId: ids.college, module: "IQAC" } });
    expect(await morning("2027-01-17")).toEqual([]);
    await owner.schoolModule.create({ data: { schoolId: ids.college, module: "IQAC" } });
    expect(await morning(addDaysToKey(g.dueOn, 31))).toEqual([]);
    at("2027-01-06");
    await as("STUDENT", (x) => iqac.withdrawMyGrievance(x, g.id, "ZZ settled"));
    expect(await morning("2027-01-17")).toEqual([]);
    // The job of the morning carries them.
    at(FILED, "10:00");
    await complain([], "IMRAN");
    at("2027-01-17");
    const run = async () => (await asJob(() => JOBS["approvals:remind"].run({ now: new Date(), scope: { schoolIds: both() } } as never))).summary;
    expect(await run()).toMatchObject({ complaints: 1 });
    expect(await run()).toMatchObject({ complaints: 0 });
  });
});

describe("A18: a new member of the committee is told to the students whose complaints wait", () => {
  const told = () => heard("iqac.notifyNewMember");

  it("once, with the name, the post and the place of the complaint; the student can say it is about them, and they read nothing more", async () => {
    const committee = await seat("PROF", "ASHA", "RAVI");
    const g = await complain();
    at(FILED, "10:30");
    await complain([], "STUDENT", {}, "ZZ a second one");
    at("2027-01-08", "11:00");
    const kiran = await pick(committee, "KIRAN");
    await quiet();
    await Promise.all([confirm(committee, kiran), confirm(committee, kiran)]);
    expect(await told()).toEqual([{ who: "STUDENT", title: "The grievance committee that works your complaint has a new member", body: "ZZ KIRAN (Head of department). If your complaint is about this person, open it and say so: they then read nothing more of it.", url: `/student/voice#complaint-${g.id}` }]);
    expect(JSON.stringify(await owner.notification.findMany({ where: { userId: people.STUDENT.user } }))).not.toContain(SECRET);
    expect(await draw("STUDENT", "GET /student/voice", () => StudentVoicePage({ searchParams: Promise.resolve({}) } as never))).toContain(`id="complaint-${g.id}"`);
    const reads = async () => (await as("KIRAN", (x) => grievanceBench(x))).items.some((i) => i.id === g.id);
    expect(await reads()).toBe(true);
    await as("STUDENT", (x) => iqac.sayWhomMyGrievanceIsAbout(x, g.id, { membershipIds: [people.KIRAN.membership], noneOfThese: false }));
    expect(await reads()).toBe(false);
    // Confirmed again after a longer term: told already.
    await quiet();
    await owner.committeeMember.update({ where: { id: kiran }, data: { confirmedAt: null, confirmedByUserId: null } });
    await confirm(committee, kiran);
    expect(await told()).toEqual([]);
  });

  it("a next term or a longer one makes nobody new: only a student who complained before this person sat is told, and once", async () => {
    const committee = await seat("PROF", "ASHA", "RAVI");
    await complain([], "MEERA");
    at("2027-01-08", "11:00");
    const kiran = await pick(committee, "KIRAN", { termEndsOn: "2027-06-30" });
    await confirm(committee, kiran);
    expect((await told()).map((n) => n.who)).toEqual(["MEERA"]);
    await quiet();
    at("2027-01-12", "11:00");
    // They stand on the list that this student answers.
    await complain([], "STUDENT");
    at("2027-01-14", "11:00");
    await pick(committee, "KIRAN", { joinedOn: "2027-07-01" });
    const next = (await owner.committeeMember.findFirstOrThrow({ where: { committeeId: committee, joinedOn: "2027-07-01" }, select: { id: true } })).id;
    await confirm(committee, next);
    expect(await told()).toEqual([]);
    const row = (await as("ADMIN", (x) => iqac.listCommittees(x))).items.find((x) => x.id === committee)!.members.find((m) => m.memberId === kiran)!;
    await owner.committeeMember.update({ where: { id: next }, data: { leftAt: new Date() } });
    await as("ADMIN", (x) => iqac.changeCommitteeMember(x, committee, kiran, c.committeeMemberChangeSchema.parse({ seat: "TEACHER", role: "", name: "", joinedOn: "2026-07-01", termEndsOn: "2028-06-30", version: row.version! })));
    await confirm(committee, kiran);
    expect(await told()).toEqual([]);
    // Off the committee when the complaint was made, and back since: the student did not have them on the list.
    await as("ADMIN", (x) => iqac.memberLeft(x, committee, kiran));
    at("2027-01-18", "11:00");
    await complain([], "IMRAN");
    at("2027-01-19", "11:00");
    await confirm(committee, await pick(committee, "KIRAN", { joinedOn: "2027-01-19" }));
    expect((await told()).map((n) => n.who)).toEqual(["IMRAN"]);
  });

  it("not where the complaint names the member or the principal who confirms, is decided, or was never put before the committee; and of no other committee", async () => {
    const committee = await seat("PROF", "ASHA", "RAVI");
    const kiran = await pick(committee, "KIRAN", { joinedOn: "2027-02-01" });
    await complain(["KIRAN"], "MEERA");
    await complain(["PRINCIPAL"], "IMRAN");
    const decided = await complain([], "NEHA");
    await owner.grievance.update({ where: { id: decided.id }, data: { status: "RESOLVED", resolvedAt: new Date() } });
    const unasked = await complain([], "GONE");
    await owner.grievance.update({ where: { id: unasked.id }, data: { againstIdsJson: null } });
    await complain([], "STUDENT");
    await quiet();
    const cell = (await as("ADMIN", (x) => iqac.saveCommittee(x, { kind: "ANTI_RAGGING", name: "ZZ ragging", members: [], orderedOn: null }))).items.find((x) => x.name === "ZZ ragging")!.id;
    await confirm(cell, await pick(cell, "SUNIL"));
    expect(await told()).toEqual([]);
    // A seat that begins later is told when it is confirmed: nobody would say so on its first day.
    await confirm(committee, kiran);
    expect((await told()).map((n) => n.who)).toEqual(["STUDENT"]);
  });
});

describe("A17: the report on ragging counts the undertakings", () => {
  const give = (who: Who, studentOn: string | null, parentOn: string | null, year = 2026) => owner.raggingUndertaking.create({ data: { schoolId: ids.college, studentMembershipId: people[who].membership, year, studentOn, parentOn, how: "PAPER", byUserId: people.ADMIN.user } });
  const CODES = ["undertakingsAsked", "undertakingsStudents", "undertakingsParents"];
  const three = (figures: readonly { code: string; n: number }[]) => CODES.map((code) => figures.find((f) => f.code === code)?.n);
  const count = async (from: string, kind: c.CommitteeReportKind = "RAGGING_WEEKLY", who: Who = "PRINCIPAL") => three((await as(who, (x) => committeeReports(x, { kind, from }))).draft!.figures);
  const left = (day: string) => owner.membership.update({ where: { id: people.GONE.membership }, data: { leftAt: new Date(`${day}T06:00:00Z`) } });

  it("students and parents who had given it by the period's last day, out of those at the college then, for the year that day falls in", async () => {
    await give("STUDENT", "2026-07-10", "2026-08-16");
    await give("MEERA", "2026-08-17", null);
    await give("GONE", "2026-07-01", "2026-07-01");
    await left("2026-12-01");
    // 10 to 16 August: the last day itself counts, the next one does not.
    expect(await count("2026-08-10")).toEqual([5, 2, 2]);
    expect(await count("2026-08-11")).toEqual([5, 3, 2]);
    expect(await count("2026-12-20")).toEqual([4, 2, 1]);
    expect(await count("2026-03-01", "RAGGING_YEARLY")).toEqual([4, 2, 1]);
    // The office's own page says the same of today.
    const page = await as("ADMIN", (x) => undertakings(x, { show: "ALL" } as never));
    expect(page.courses.map((k) => k.students)).toEqual([4]);
    // A week that ends in June belongs to the next year, for which nobody has given one yet.
    at("2027-06-20");
    expect(await count("2027-05-20")).toEqual([4, 2, 1]);
    expect(await count("2027-05-28")).toEqual([4, 0, 0]);
    expect(await count("2027-01-01", "ICC_YEARLY")).toEqual([undefined, undefined, undefined]);
  });

  it("the copy kept as sent keeps its numbers, a member of the committee reads them under row security, and the page and the sheet no longer ask to add them by hand", async () => {
    const cell = (await as("ADMIN", (x) => iqac.saveCommittee(x, { kind: "ANTI_RAGGING", name: "ZZ ragging", members: [], orderedOn: null }))).items.find((x) => x.name === "ZZ ragging")!.id;
    for (const who of ["SUNIL", "PROF"] as const) await confirm(cell, await pick(cell, who));
    at(FILED, "10:01");
    await give("STUDENT", "2026-07-10", "2026-07-10");
    const asked = { kind: "RAGGING_MONTHLY" as const, from: "2026-12-01" };
    const sent = await as("SUNIL", (x) => saveCommitteeReport(x, { kind: asked.kind, periodFrom: asked.from, sentOn: "2027-01-02", sentTo: "ZZ The Vice-Chancellor" }));
    expect(three(sent.figures)).toEqual([5, 1, 1]);
    // Entered afterwards for a day inside the period.
    await give("MEERA", "2026-12-15", null);
    // A complaint of that month names a member: the counts of cases are theirs, and these stand as sent.
    await owner.caseFile.create({ data: { schoolId: ids.college, kind: "RAGGING", reference: `ZGQ${String(STAMP).slice(-4)}1`, receivedAt: new Date("2026-12-10T06:00:00Z"), receivedHow: "PAPER", aboutAnsweredAt: new Date("2026-12-10T06:00:00Z"), parties: { create: [{ schoolId: ids.college, part: "COMPLAINED_OF", membershipId: people.PROF.membership }] } } });
    for (const who of ["SUNIL", "PROF"] as const) {
      const r = await as(who, (x) => committeeReports(x, asked));
      expect([three(r.items[0]!.figures), three(r.draft!.figures)]).toEqual([[5, 1, 1], [5, 2, 1]]);
    }
    const html = await draw("PRINCIPAL", "GET /cases/report/sent", () => ReportsPage({ searchParams: Promise.resolve(asked) }));
    for (const code of CODES) expect(html).toContain(figureWord(t, code));
    expect(html).toContain("The undertakings are those recorded as given by the last day counted");
    expect(html).not.toContain("add that number by hand");
    expect((await as("PRINCIPAL", (x) => committeeReportSheet(x, asked, "mr"))).subarray(0, 5).toString()).toBe("%PDF-");
  });
});

/** A session of this person, as the pages and the forms read it. */
const signIn = async (user: string, schoolId: string | null, role: string) => {
  __resetCookies();
  __setHeaders({});
  await createSession(user, { schoolId, role: role as never });
  return (await getSession())!;
};
/** A page whose parts wait for the database themselves. */
const drawWhole = async (node: React.ReactNode) =>
  new Promise<string>((done, failed) => {
    const into = new PassThrough();
    wholeText(into).then((html) => done(html.replace(/<!-- -->/g, "").replaceAll("&#x27;", "'").replaceAll("&quot;", '"')), failed);
    const { pipe } = renderToPipeableStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)), { onAllReady: () => pipe(into), onError: failed });
  });

describe("A13: whoever only waits for the last semester's results is not asked for the new year's undertaking", () => {
  const terms: string[] = [];
  afterEach(async () => {
    await owner.academicTerm.deleteMany({ where: { id: { in: terms.splice(0) } } });
    await owner.course.deleteMany({ where: { schoolId: ids.college } });
    await owner.studentProgramme.updateMany({ where: { schoolId: ids.college }, data: { semester: 1, yearOfStudy: 1, entryYear: 2026 } });
  });
  const missing = async (year?: number) => (await as("ADMIN", (x) => undertakings(x, { ...(year ? { year } : {}) }))).items.map((r) => r.name.replace("ZZ ", "")).sort();

  it("from the day after their term ends until they register again; the last day itself, somebody not registered and the year they studied are asked", async () => {
    const course = (await owner.course.create({ data: { schoolId: ids.college, schemeId: ids.scheme, code: "ZZ801", name: "ZZ Project", kind: "CORE", semester: 8, outcomes: "[]" } as never, select: { id: true } })).id;
    const term = async (name: string, startsOn: string, endsOn: string) => {
      const id = (await owner.academicTerm.create({ data: { schoolId: ids.college, name, academicYear: "2026-27", startsOn, endsOn, registrationOpensOn: startsOn, registrationClosesOn: startsOn }, select: { id: true } })).id;
      terms.push(id);
      return { id, offering: (await owner.courseOffering.create({ data: { schoolId: ids.college, termId: id, courseId: course }, select: { id: true } })).id };
    };
    const spring = await term("ZZ spring", "2027-01-04", "2027-05-15");
    const longer = await term("ZZ spring, longer", "2027-01-05", "2027-06-15");
    const autumn = await term("ZZ autumn", "2027-07-12", "2027-11-30");
    const register = (who: Who, at: { id: string; offering: string }) => owner.courseRegistration.create({ data: { schoolId: ids.college, studentMembershipId: people[who].membership, offeringId: at.offering, termId: at.id, kind: "CORE" }, select: { id: true } });
    const last = ["STUDENT", "MEERA", "IMRAN", "NEHA"] as const;
    await owner.studentProgramme.updateMany({ where: { studentMembershipId: { in: last.map((w) => people[w].membership) } }, data: { semester: 8, yearOfStudy: 4, entryYear: 2023 } });
    await register("STUDENT", spring);
    await register("IMRAN", spring);
    await register("MEERA", longer);

    // The term is over and the year is not: its undertaking is still owed.
    at("2027-05-20");
    expect(await missing()).toEqual(["GONE", "IMRAN", "MEERA", "NEHA", "STUDENT"]);
    at("2027-06-15");
    expect(await missing()).toEqual(["GONE", "MEERA", "NEHA"]);
    expect(await missing(2026)).toEqual(["GONE", "IMRAN", "MEERA", "NEHA", "STUDENT"]);
    at("2027-06-16");
    expect(await missing()).toEqual(["GONE", "NEHA"]);
    const desk = await as("ADMIN", (x) => undertakings(x, { show: "ALL" }));
    expect(desk.courses.map((k) => [k.students, k.missing])).toEqual([[2, 2]]);
    expect(desk.items.filter((r) => r.awaitsResults).map((r) => r.name)).toEqual(["ZZ IMRAN", "ZZ MEERA", "ZZ STUDENT"]);
    // The report on ragging of 10 to 16 June counts the same.
    const report = (await as("PRINCIPAL", (x) => committeeReports(x, { kind: "RAGGING_WEEKLY", from: "2027-06-10" }))).draft!.figures;
    expect(report.find((f) => f.code === "undertakingsAsked")?.n).toBe(2);
    // Nobody is reminded who is not asked; the student reads why.
    expect(await as("ADMIN", (x) => remindMissing(x, desk.courses[0]!.course!.id))).toMatchObject({ students: 2 });
    expect((await owner.notification.findMany({ where: { titleKey: "undertakings.noticeTitle", userId: { in: users } }, select: { userId: true } })).map((n) => n.userId).sort()).toEqual([people.GONE.user, people.NEHA.user].sort());
    expect((await as("STUDENT", (x) => myUndertakings(x))).years).toMatchObject([{ year: 2027, missing: [], awaitsResults: true }]);
    await signIn(people.STUDENT.user, ids.college, "STUDENT");
    const own = await drawWhole(await StudentAcademicsPage({ searchParams: Promise.resolve({}) } as never));
    expect(own).toContain(t("undertakings.notAskedWhy"));
    expect(own).not.toContain(t("undertakings.howToGive"));
    await signIn(people.ADMIN.user, ids.college, "ADMIN");
    const page = await drawWhole(await UndertakingsPage({ searchParams: Promise.resolve({ show: "ALL" }) }));
    expect(page.split(`${t("undertakings.notAsked")}<`).length - 1).toBe(3);
    expect(page).toContain("students whose last semester is over");
    // A paper to repeat: registered again, so asked; given up, not.
    const again = await register("IMRAN", autumn);
    expect(await missing()).toEqual(["GONE", "IMRAN", "NEHA"]);
    await owner.courseRegistration.update({ where: { id: again.id }, data: { status: "DROPPED" } });
    expect(await missing()).toEqual(["GONE", "NEHA"]);
  });
});

describe("A14: a form drawn while the student had a bed keeps the place of living that is stored", () => {
  it("the bed ends while the form is open: the stored home stays, a day given in the hostel stays, and a box that was there and emptied empties it", async () => {
    const hostel = (await owner.hostel.create({ data: { schoolId: ids.college, name: "ZZ complaints hostel", kind: "BOYS" }, select: { id: true } })).id;
    const room = (await owner.hostelRoom.create({ data: { schoolId: ids.college, hostelId: hostel, number: "1", beds: 1 }, select: { id: true } })).id;
    const bed = (await owner.hostelAllotment.create({ data: { schoolId: ids.college, membershipId: people.STUDENT.membership, roomId: room, bed: 1, fromDate: "2026-07-15", allottedByUserId: people.ADMIN.user }, select: { id: true } })).id;
    const stored = () => owner.raggingUndertaking.findFirstOrThrow({ where: { studentMembershipId: people.STUDENT.membership, year: 2026 } });
    const row = await owner.raggingUndertaking.create({ data: { schoolId: ids.college, studentMembershipId: people.STUDENT.membership, year: 2026, studentOn: "2026-07-10", how: "PAPER", livesWhere: "HOME", lodgingOn: "2026-07-20", byUserId: people.ADMIN.user } });
    await signIn(people.ADMIN.user, ids.college, "ADMIN");
    // The form as the page draws it for a boarder has no box for the place.
    const html = await drawWhole(await UndertakingsPage({ searchParams: Promise.resolve({ q: "ZZ STUDENT" }) }));
    expect(html).toContain('name="lodgingOn"');
    expect(html).not.toContain('name="livesWhere"');
    await owner.hostelAllotment.update({ where: { id: bed }, data: { toDate: "2027-01-05" } });
    const save = async (boxes: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ student: people.STUDENT.membership, year: "2026", studentOn: "2026-07-10", parentOn: "2026-07-11", how: "PAPER", portalRef: "", lodgingOn: "2026-07-20", ...boxes })) f.append(k, v);
      return saveUndertakingAction(FORM_IDLE, f);
    };
    // A day typed now for somebody who lives at home by what is stored is refused, at a box that the form has.
    expect(await save({ seen: row.updatedAt.toISOString(), lodgingOn: "2026-07-21" })).toMatchObject({ ok: false, field: "lodgingOn", message: t("undertakings.refuseBedEnded") });
    expect(await save({ seen: row.updatedAt.toISOString() })).toMatchObject({ ok: true });
    expect(await stored()).toMatchObject({ parentOn: "2026-07-11", livesWhere: "HOME", lodgingOn: "2026-07-20" });
    expect(await save({ seen: (await stored()).updatedAt.toISOString(), livesWhere: "", lodgingOn: "" })).toMatchObject({ ok: true });
    expect(await stored()).toMatchObject({ livesWhere: null, lodgingOn: null });
    await owner.hostel.delete({ where: { id: hostel } });
  });
});

describe("A15 and A16: requests about one's own data", () => {
  const ask = (who: Who, words: string) => as(who, (x) => askAboutData(x, { schoolId: ids.college, kind: "CORRECTION", words }));
  const told = async (key = "dataPrivacy.noticeAsked") => (await owner.notification.findMany({ where: { userId: { in: users }, titleKey: key }, select: { userId: true } })).map((n) => (Object.keys(people) as Who[]).find((w) => people[w].user === n.userId)!).sort();

  it("asked and taken back again and again: every row stands, and the office and the principal hear once a day of one person", async () => {
    for (const n of [1, 2, 3]) {
      const { id } = await ask("STUDENT", `ZZ my name ${n}`);
      await as("STUDENT", (x) => withdrawRequest(x, id));
    }
    // The same words again after taking them back are a request of their own.
    await ask("STUDENT", "ZZ my name 1");
    const desk = await as("ADMIN", (x) => privacyDesk(x));
    expect([desk.open.length, desk.closed.total]).toEqual([1, 3]);
    expect(await told()).toEqual(["ADMIN", "CLERK", "PRINCIPAL"]);
    // Another person is told of; two at once are one notice.
    await Promise.all([ask("MEERA", "ZZ one"), ask("MEERA", "ZZ two")]);
    expect(await told()).toEqual(["ADMIN", "ADMIN", "CLERK", "CLERK", "PRINCIPAL", "PRINCIPAL"]);
    // Midnight at the college is half past six in the evening by the server's clock.
    await quiet();
    at("2027-01-05", "23:59");
    await ask("STUDENT", "ZZ late in the evening");
    expect(await told()).toEqual([]);
    at("2027-01-06", "00:01");
    await ask("STUDENT", "ZZ the next day");
    expect(await told()).toEqual(["ADMIN", "CLERK", "PRINCIPAL"]);
  });

  it("what a guardian asked before the eighteenth birthday is the student's to read from that day, with the answer; the guardian's copy leaves out what the page says", async () => {
    const guardian = (await owner.user.create({ data: { name: "ZZ Mother", email: MAIL("mother"), prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
    users.push(guardian);
    await owner.user.update({ where: { id: people.NEHA.user }, data: { birthdate: new Date("2009-01-20T00:00:00Z"), isMinor: true } });
    await owner.guardianship.create({ data: { parentUserId: guardian, studentMembershipId: people.NEHA.membership, studentSchoolId: ids.college, relation: "PARENT", status: "ACTIVE", consentSharingAt: new Date(), consentNotificationsAt: new Date() } });
    const mother = await signIn(guardian, null, "PARENT");
    const about = (words: string) => askAboutData(mother, { schoolId: ids.college, studentMembershipId: people.NEHA.membership, kind: "CORRECTION", words });
    const first = await about("ZZ her address");
    const second = await about("ZZ her second name");
    await askAboutData(mother, { schoolId: ids.college, kind: "CORRECTION", words: "ZZ my own number" });
    await as("ADMIN", (x) => enterRequest(x, { askedByName: "ZZ An uncle", kind: "ACCESS", words: "ZZ on paper", receivedOn: "2027-01-04", dueOn: null }));
    await owner.dataRequest.updateMany({ where: { schoolId: ids.college, askedByName: "ZZ An uncle" }, data: { aboutMembershipId: people.NEHA.membership } });
    const answer = async (id: string, note: string, day: string) => {
      const seen = (await owner.dataRequest.findUniqueOrThrow({ where: { id }, select: { updatedAt: true } })).updatedAt.toISOString();
      await as("PRINCIPAL", (x) => answerRequest(x, id, { outcome: "ANSWERED", note, answeredOn: day, seen }));
    };
    await answer(first.id, "ZZ the address is right now", "2027-01-05");
    expect(await told("dataPrivacy.noticeAnsweredAbout")).toEqual([]);

    // A12, while she is under eighteen: the settings page says what a college's copy holds and leaves out, and the copy is so.
    const here = await drawWhole(await ParentSettingsPage());
    expect(here).toContain(translator("en", "COLLEGE")("exports.childDataBody"));
    expect(here).toContain("What only your child reads is not in it: complaints and cases, unfair means, the mentor, minors and honours, and activity points.");
    const theirs = (await personExport(mother as never, people.NEHA.membership)).document;
    for (const left of ["grievances", "cases", "unfairMeans", "mentoring", "tracks", "activityPoints", "firstYear", "dataRequestsByGuardian"]) expect(theirs.sections).not.toContain(left);
    for (const held of ["profile", "record", "attendance", "marks", "assignments", "conversations", "health", "incidents", "fees", "scholarships", "placement", "certificates"]) expect(theirs.sections).toContain(held);

    at("2027-01-19");
    expect((await as("NEHA", (x) => myData(x))).askedAboutMe).toEqual([]);
    at("2027-01-20", "00:01");
    const mine = c.myDataSchema.parse(await as("NEHA", (x) => myData(x)));
    expect(mine.requests).toEqual([]);
    expect(mine.askedAboutMe!.map((r) => [r.words, r.askedBy, r.status, r.note]).sort()).toEqual([["ZZ her address", "ZZ Mother", "ANSWERED", "ZZ the address is right now"], ["ZZ her second name", "ZZ Mother", "OPEN", ""]]);
    expect((await as("MEERA", (x) => myData(x))).askedAboutMe).toEqual([]);
    // Answered since: she is told, as it is hers alone to read, and the guardian reads no answer and asks no more.
    await answer(second.id, "ZZ the name is right now", "2027-01-20");
    const words = await owner.notification.findMany({ where: { userId: people.NEHA.user }, select: { titleKey: true, url: true } });
    expect(words).toEqual([{ titleKey: "dataPrivacy.noticeAnsweredAbout", url: "/account/privacy" }]);
    const now = await myData(mother);
    expect(now.requests.map((r) => [r.words, r.note]).sort()).toEqual([["ZZ her address", null], ["ZZ her second name", null], ["ZZ my own number", ""]]);
    expect(now.askedAboutMe).toEqual([]);
    await expect(about("ZZ something new")).rejects.toThrow();
    // The guardian's account is gone when the college answers: she is told all the same; of a request on paper she is not.
    await quiet();
    const gone = await owner.dataRequest.create({ data: { schoolId: ids.college, aboutMembershipId: people.NEHA.membership, kind: "ACCESS", words: "ZZ no account", receivedOn: "2027-01-04", dueOn: "2027-02-04", byUserId: people.ADMIN.user }, select: { id: true } });
    const paper = await owner.dataRequest.findFirstOrThrow({ where: { schoolId: ids.college, askedByName: "ZZ An uncle" }, select: { id: true } });
    await answer(paper.id, "ZZ given on paper", "2027-01-20");
    expect(await told("dataPrivacy.noticeAnsweredAbout")).toEqual([]);
    await answer(gone.id, "ZZ handed over", "2027-01-20");
    expect(await told("dataPrivacy.noticeAnsweredAbout")).toEqual(["NEHA"]);
    await owner.dataRequest.delete({ where: { id: gone.id } });
    const neha = await signIn(people.NEHA.user, ids.college, "STUDENT");
    const page = await drawWhole(await MyDataPage());
    expect(page).toContain(t("dataPrivacy.guardianTitle"));
    expect(page).toContain("Asked by ZZ Mother");
    expect(page).toContain("Answer: ZZ the name is right now");
    expect(page).not.toContain("ZZ on paper");
    const copy = (await personExport(neha as never)).document as unknown as { dataRequestsByGuardian: { words: string }[] };
    expect(copy.dataRequestsByGuardian.map((r) => r.words).sort()).toEqual(["ZZ her address", "ZZ her second name"]);
  });

  it("A12: a school's guardian reads the sentence as it was, word for word", async () => {
    const [guardian, pupil] = [await owner.user.create({ data: { name: "ZZ Father", email: MAIL("father"), prefs: "{}", isTestFixture: true }, select: { id: true } }), await owner.user.create({ data: { name: "ZZ Pupil", email: MAIL("pupil"), prefs: "{}", isTestFixture: true, isMinor: true }, select: { id: true } })];
    users.push(guardian.id, pupil.id);
    const m = await owner.membership.create({ data: { userId: pupil.id, schoolId: ids.school, role: "STUDENT", status: "ACTIVE" }, select: { id: true } });
    await owner.guardianship.create({ data: { parentUserId: guardian.id, studentMembershipId: m.id, studentSchoolId: ids.school, relation: "PARENT", status: "ACTIVE", consentSharingAt: new Date(), consentNotificationsAt: new Date() } });
    await signIn(guardian.id, null, "PARENT");
    expect(await drawWhole(await ParentSettingsPage())).toContain("Your child's profile, record, attendance, marks, report cards, work, messages, health card, incidents, fees, consents and sessions, as one file you can keep, one child at a time.");
  });
});
