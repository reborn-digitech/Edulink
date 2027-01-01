/**
 * Every committee the rules ask for, with seats and terms (WELFARE-09, 24 December 2026).
 *
 *   the list      every kind the rules name, each with the day of its order; every member with a seat,
 *                 a first and a last day; whoever leaves stays on record;
 *   the rules     what each kind asks and the list does not show, to the office and the head, and nothing is refused;
 *   the morning   a term that ends within thirty days is told once, for every committee;
 *   the survey    reads the cells it asks about, and the quality cell's day, from the same list;
 *   the meetings  called with a notice, or held and minuted with who came, the quorum and the decisions; what is only
 *                 called, or was called off, is counted, printed and cited nowhere as held;
 *   the council   one for each year, with the seats of the Act and how it was chosen; last year's stays, and only
 *                 today's members post for it;
 *   complaints    an ordinary one is withdrawn, added to and answered by its student, every reply is kept, and an appeal
 *                 to the Ombudsperson is followed to the order and its carrying out (WELFARE-05, EXTRA-K12);
 *   the bench     the grievance committee's confirmed members read and decide them, and whoever one is about, the office
 *                 and the head included, reads and writes nothing of it (WELFARE-04).
 *
 * src/lib/db.ts connects here as the APPLICATION'S role, under row security, as gap-sitting.test.ts does; the fixtures are
 * written and read back by a second client as the owner. ZZ colleges of this suite's own, removed at the end by their ids.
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
import { renderToStaticMarkup } from "react-dom/server";
import type { z } from "zod";
import * as c from "@edulink/contracts";
import { db } from "@/lib/db";
import { forTenant } from "@/lib/tenant-context";
import * as iqac from "@/lib/iqac";
import { aisheSurvey } from "@/lib/aishe-answers";
import { remindCases } from "@/lib/cases/reminders";
import { createSession, type ActiveContext } from "@/lib/session";
import { ROUTE_HEADER } from "@/lib/route-header";
import { FORM_IDLE } from "@/lib/form-state";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import CommitteesPage from "@/app/(app)/admin/committees/page";
import CellMeetingsPage from "@/app/(app)/iqac/committees/page";
import CouncilPage from "@/app/(app)/bulletin/council/page";
import { removeCouncilAction, saveCouncilAction } from "@/app/(app)/bulletin/council/actions";
import { councilRecord, councilView, postCouncilNotice, removeCouncil, saveCouncil } from "@/lib/council-notices";
import { GET as recordDoor, POST as councilDoor } from "@/app/api/v1/office/council/route";
import { POST as removeCouncilDoor } from "@/app/api/v1/office/council/[councilId]/remove/route";
import { NEVER_DOORS } from "@/lib/assistant/doors";
import { addMeetingAction, callMeetingAction, changeCallAction, changeCommitteeAction, changeMeetingAction, changeMemberAction, removeMemberAction, saveCommitteeAction } from "@/app/(app)/iqac/actions";
import { meetingWarnings, monthsBefore, ruleOf } from "@/lib/committee-rules";
import { committees as grievanceFacts } from "@/lib/iqac-facts/committees";
import { governance } from "@/lib/iqac-facts/governance";
import { POST as meetingDoor } from "@/app/api/v1/iqac/committees/[committeeId]/meetings/route";
import { POST as meetingChangeDoor } from "@/app/api/v1/iqac/committees/[committeeId]/meetings/[meetingId]/route";
import { POST as saveDoor } from "@/app/api/v1/iqac/committees/route";
import { POST as pickDoor } from "@/app/api/v1/committees/[committeeId]/members/route";
import { POST as changeDoor } from "@/app/api/v1/committees/[committeeId]/members/[memberId]/route";
import { POST as removeDoor } from "@/app/api/v1/committees/[committeeId]/members/[memberId]/remove/route";
import GrievancesPage from "@/app/(app)/iqac/grievances/page";
import StudentVoicePage from "@/app/(app)/student/voice/page";
import { actGrievanceAction, addToGrievanceAction, escalateGrievanceAction, fileGrievanceAction, saveOmbudspersonAction, takeBackGrievanceStepAction, withdrawGrievanceAction } from "@/app/(app)/iqac/actions";
import { POST as actDoor } from "@/app/api/v1/iqac/grievances/[grievanceId]/route";
import { POST as ombudspersonDoor } from "@/app/api/v1/iqac/ombudsperson/route";
import { GET as voiceDoor } from "@/app/api/v1/voice/route";
import { POST as withdrawDoor } from "@/app/api/v1/voice/grievances/[grievanceId]/withdraw/route";
import { POST as addDoor } from "@/app/api/v1/voice/grievances/[grievanceId]/add/route";
import { POST as takeBackDoor } from "@/app/api/v1/voice/grievances/[grievanceId]/take-back/route";
import { GET as paperDoor } from "@/app/api/v1/voice/grievances/[grievanceId]/steps/[stepId]/paper/route";
import { openComplaints, settledInTime } from "@/lib/cases/totals";
import { authorizeFileRead } from "@/lib/files";
import { listAudit } from "@/lib/safety";
import { grievanceBench, workAsCommittee } from "@/lib/grievance-committee";
import { caseLinesHidden } from "@/lib/cases/desk";
import BenchPage from "@/app/(app)/iqac/grievances/committee/page";
import { benchGrievanceAction, sayWhomGrievanceAction } from "@/app/(app)/iqac/actions";
import { GET as benchDoor } from "@/app/api/v1/iqac/grievances/committee/route";
import { POST as benchActDoor } from "@/app/api/v1/iqac/grievances/[grievanceId]/committee/route";
import { POST as aboutDoor } from "@/app/api/v1/voice/grievances/[grievanceId]/about/route";
import { deleteStoredFile, storeFile } from "@/lib/storage";
import { ticketForStored } from "@/lib/fresh-file";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

// The page is compiled here with the classic JSX call, which reads React from the global scope.
(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(HOISTED.admin ? { datasourceUrl: HOISTED.admin } : undefined);
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gap-committee-${who.toLowerCase()}-${STAMP}@test.invalid`;
const ROLE = { ADMIN: "ADMIN", PRINCIPAL: "PRINCIPAL", IQAC: "IQAC", HOD: "HOD", PROF: "FACULTY", ASHA: "FACULTY", RAVI: "FACULTY", SUNIL: "FACULTY", KIRAN: "FACULTY", STUDENT: "STUDENT", MEERA: "STUDENT", IMRAN: "STUDENT", FARADMIN: "ADMIN", FAR: "FACULTY" } as const;
type Who = keyof typeof ROLE;
const people = {} as Record<Who, { user: string; membership: string; school: string }>;
const users: string[] = [];
/** The files the cases of complaints keep on disk. */
const stored: string[] = [];
const ids = { college: "", far: "" };
const both = () => [ids.college, ids.far].filter(Boolean);
const TODAY = "2026-12-24";
type Committees = z.infer<typeof c.committeesSchema>;

const ctx = (who: Who): ActiveContext => ({
  sessionId: "test",
  membershipId: people[who].membership,
  schoolId: people[who].school,
  role: ROLE[who] as ActiveContext["role"],
  user: { id: people[who].user, name: `ZZ ${who}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
/** As a request of this person binds the database: their school, themselves, and nothing wider. */
const as = <T,>(who: Who, work: (who: ActiveContext) => Promise<T>) => forTenant({ schoolIds: [people[who].school], userId: people[who].user, joinCode: null, isSuperuser: false }, () => work(ctx(who)));
/** The clock at a time of the college's own day. */
const at = (day: string, time = "10:00") => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T${time}:00+05:30`) });
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");
const list = (who: Who = "ADMIN") => as(who, (x) => iqac.listCommittees(x)) as Promise<Committees>;
const one = async (id: string, who: Who = "ADMIN") => (await list(who)).items.find((x) => x.id === id)!;
/** A committee of this kind with nobody on it, as the office makes one. */
const make = async (kind: c.CommitteeKind, orderedOn: string | null = null, name = `ZZ ${kind}`) => (await as("ADMIN", (x) => iqac.saveCommittee(x, { kind, name, members: [], orderedOn }))).items.find((x) => x.name === name)!.id;
type Seat = c.CommitteeMemberPick["seat"];
const pick = (id: string, who: Who | string, seat: Seat, more: Partial<c.CommitteeMemberPick> = {}) =>
  as("ADMIN", (x) => iqac.pickMember(x, id, { membershipId: who in ROLE ? people[who as Who].membership : null, name: who in ROLE ? "" : who, seat, role: "", joinedOn: null, termEndsOn: null, ...more }));
const member = async (id: string, name: string) => (await one(id)).members.find((m) => m.name === name)!;
const correct = async (id: string, name: string, more: Partial<c.CommitteeMemberChange>) => {
  const m = await member(id, name);
  return as("ADMIN", (x) => iqac.changeCommitteeMember(x, id, m.memberId!, { name: "", seat: m.seat as Seat, role: m.role, joinedOn: m.since ?? null, termEndsOn: m.termEndsOn ?? null, version: m.version!, ...more }));
};
const college = (data: Record<string, unknown>) => owner.school.update({ where: { id: ids.college }, data: data as never });
const asDoor = async (who: Who, route: string) => {
  __resetCookies();
  __setHeaders({ [ROUTE_HEADER]: route });
  await createSession(people[who].user, { schoolId: people[who].school, role: ROLE[who] as never });
};
const post = (body: unknown) => new Request("http://localhost/api/v1/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const page = async (who: Who, of: boolean | "council" = false) => {
  await asDoor(who, of === "council" ? "GET /bulletin/council" : of ? "GET /iqac/committees" : "GET /admin/committees");
  const none = { searchParams: Promise.resolve({}) };
  const el = of === "council" ? await CouncilPage(none) : of ? await CellMeetingsPage(none) : await CommitteesPage(none);
  return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, el))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
};

beforeAll(async () => {
  // The students' codes are fixed, and a code is one person's in the whole database: a run that was cut off keeps them, so they are freed first.
  await owner.membership.updateMany({ where: { studentCode: { in: (Object.keys(ROLE) as Who[]).filter((who) => ROLE[who] === "STUDENT").map((who) => `ZZ-${who}`) }, school: { slug: { startsWith: "zz-gap-committee-" }, isTestFixture: true } }, data: { studentCode: null } });
  for (const key of ["college", "far"] as const) {
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap committee ${key} ${STAMP}`, slug: `zz-gap-committee-${key}-${STAMP}`, code: `ZGC${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(["ENGINEERING"]) } as never, select: { id: true } })).id;
    await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids[key], module })) });
  }
  for (const who of Object.keys(ROLE) as Who[]) {
    const school = who.startsWith("FAR") ? ids.far : ids.college;
    const user = (await owner.user.create({ data: { name: `ZZ ${who}`, email: MAIL(who), prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
    users.push(user);
    people[who] = { user, school, membership: (await owner.membership.create({ data: { userId: user, schoolId: school, role: ROLE[who], status: "ACTIVE", studentCode: ROLE[who] === "STUDENT" ? `ZZ-${who}` : null }, select: { id: true } })).id };
  }
  await owner.staffRecord.create({ data: { schoolId: ids.college, membershipId: people.ASHA.membership, gender: "F" } });
  await owner.facultyRecord.create({ data: { schoolId: ids.college, membershipId: people.PROF.membership, designation: "PROFESSOR", appointment: "REGULAR", highestQualification: "PHD" } });
  await owner.department.createMany({ data: ["A", "B"].map((x) => ({ schoolId: ids.college, name: `ZZ Department ${x}`, code: `ZZ${x}` })) });
}, 60_000);

beforeEach(async () => {
  at(TODAY);
  await college({ kind: "COLLEGE", region: null, identityJson: "{}" });
});

afterEach(async () => {
  at(TODAY);
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.collegeFiling.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.post.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.committee.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.grievance.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.collegeOfficeSettings.deleteMany({ where: { schoolId: { in: both() } } });
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await Promise.all(stored.splice(0).map((id) => deleteStoredFile(id)));
  await owner.schoolModule.createMany({ data: [{ schoolId: ids.college, module: "IQAC" }], skipDuplicates: true });
});

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  await owner.session.deleteMany({ where: { userId: { in: users } } });
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: both() } }, { actorUserId: { in: users } }] } });
  await owner.school.deleteMany({ where: { id: { in: both() } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("the office keeps every committee with its seats and days", () => {
  it("a kind the rules name is saved with the day of its order, once however often it is sent, and a day to come is refused", async () => {
    for (const kind of ["ACADEMIC_COUNCIL", "BOARD_OF_STUDIES", "FINANCE", "SC_ST", "MINORITY", "WOMEN", "EQUAL_OPPORTUNITY", "STAFF_GRIEVANCE"] as const) expect(await one(await make(kind, "2026-06-15"))).toMatchObject({ kind, orderedOn: "2026-06-15", members: [] });
    await Promise.all([1, 2].map(() => as("ADMIN", (x) => iqac.saveCommittee(x, { kind: "FINANCE", name: "ZZ Twice", members: [] }))));
    expect((await list()).items.filter((x) => x.name === "ZZ Twice")).toHaveLength(1);
    expect(await refusal(make("CDC", "2026-12-25"))).toBe("approvals.refuseAhead");
    expect(await refusal(make("CDC", TODAY))).toBe("taken");
  });

  it("a member has a seat, a first and a last day; a colleague is told once, and a student's or an outsider's seat takes a name", async () => {
    const id = await make("FINANCE");
    await pick(id, "RAVI", "TEACHER", { joinedOn: "2026-07-01", termEndsOn: "2028-06-30", role: "Senior teacher" });
    expect((await one(id, "IQAC")).members).toMatchObject([{ name: "ZZ RAVI", seat: "TEACHER", role: "Senior teacher", since: "2026-07-01", termEndsOn: "2028-06-30", account: true }]);
    // Whoever sits by their post has no last day.
    expect(await refusal(pick(id, "PRINCIPAL", "CHAIR"))).toBe("taken");
    expect(await refusal(pick(id, "RAVI", "MEMBER"))).toBe("iqac.refuseSitsAlready");
    expect(await refusal(pick(id, "ASHA", "UNIVERSITY"))).toBe("iqac.refuseSeat");
    expect(await refusal(pick(id, "ZZ Auditor", "POLICE"))).toBe("iqac.refuseSeat");
    expect(await refusal(pick(id, "FAR", "TEACHER"))).toBe("iqac.refuseNotStaff");
    const told = await owner.notification.findMany({ where: { userId: people.RAVI.user }, select: { titleKey: true, titleVars: true, url: true } });
    expect(told.map((n) => [n.titleKey, JSON.parse(n.titleVars), n.url])).toEqual([["iqac.notifySeatGiven", { name: "ZZ FINANCE" }, null]]);
    expect(await refusal(as("FARADMIN", async (x) => iqac.pickMember(x, id, { membershipId: null, name: "ZZ Far", seat: "MEMBER", role: "", joinedOn: null, termEndsOn: null })))).toBe("iqac.refuseNoItem");
    await owner.schoolModule.deleteMany({ where: { schoolId: ids.college, module: "IQAC" } });
    expect(await refusal(pick(id, "ASHA", "TEACHER"))).not.toBe("taken");
  });

  it("whoever leaves stays on record with the day, and a new list written over the old one takes no seat and no day from those who stay", async () => {
    const id = await make("CDC");
    await pick(id, "RAVI", "TEACHER", { joinedOn: "2026-07-01", termEndsOn: "2028-06-30" });
    await pick(id, "ZZ Elder", "ALUMNUS", { joinedOn: "2026-07-01" });
    const m = await member(id, "ZZ Elder");
    await as("ADMIN", (x) => iqac.memberLeft(x, id, m.memberId!));
    expect((await one(id)).past).toEqual([{ memberId: m.memberId, name: "ZZ Elder", seat: "ALUMNUS", role: "", from: "2026-07-01", to: TODAY }]);
    const named = (name: string, role = "") => ({ name, role, membershipId: null });
    await as("ADMIN", (x) => iqac.changeCommittee(x, id, { name: "ZZ CDC", members: [named("zz ravi", "Elected"), named("ZZ New")] }));
    expect((await one(id)).members).toHaveLength(2);
    expect(await member(id, "zz ravi")).toMatchObject({ seat: "TEACHER", role: "Elected", since: "2026-07-01", termEndsOn: "2028-06-30", membershipId: people.RAVI.membership });
    expect(await member(id, "ZZ New")).toMatchObject({ seat: "MEMBER", since: TODAY });
    await as("ADMIN", (x) => iqac.changeCommittee(x, id, { name: "ZZ CDC", members: [named("ZZ New")] }));
    expect((await one(id)).past!.map((p) => p.name).sort()).toEqual(["ZZ Elder", "zz ravi"]);
  });

  it("a member is put right or taken off as a mistake, an older page overwrites nothing, and neither is open for the two that work cases", async () => {
    const id = await make("GRIEVANCE");
    await pick(id, "ZZ Studnt", "MEMBER");
    const old = await member(id, "ZZ Studnt");
    await correct(id, "ZZ Studnt", { name: "ZZ Student", seat: "STUDENT", joinedOn: "2026-07-01", termEndsOn: "2027-06-30" });
    expect(await member(id, "ZZ Student")).toMatchObject({ seat: "STUDENT", since: "2026-07-01", termEndsOn: "2027-06-30" });
    expect(await refusal(correct(id, "ZZ Student", { version: old.version!, role: "Topper" }))).toBe("iqac.refuseMemberChanged");
    expect(await refusal(correct(id, "ZZ Student", { version: old.version! }))).toBe("taken");
    expect(await refusal(as("FARADMIN", (x) => iqac.removeCommitteeMember(x, id, old.memberId!)))).toBe("iqac.refuseNoItem");
    await as("ADMIN", (x) => iqac.removeCommitteeMember(x, id, old.memberId!));
    expect(await one(id)).toMatchObject({ members: [] });
    expect((await one(id)).past).toBeUndefined();
    const ragging = await make("ANTI_RAGGING");
    await pick(ragging, "ZZ Inspector", "POLICE");
    expect(await refusal(correct(ragging, "ZZ Inspector", { role: "Inspector" }))).toBe("iqac.refuseMembersOneByOne");
    const row = await member(ragging, "ZZ Inspector");
    expect(await refusal(as("ADMIN", (x) => iqac.removeCommitteeMember(x, ragging, row.memberId!)))).toBe("iqac.refuseMembersOneByOne");
    const log = await owner.auditLog.findMany({ where: { schoolId: ids.college, action: { in: ["iqac.member.change", "iqac.member.remove"] } }, orderBy: { createdAt: "asc" }, select: { action: true } });
    expect(log.map((l) => l.action)).toEqual(["iqac.member.change", "iqac.member.remove"]);
  });

  it("a list kept from before the seats becomes rows with its accounts, and does not come back when its last name is taken off", async () => {
    const id = (await owner.committee.create({ data: { schoolId: ids.college, kind: "ADVISORY", name: "ZZ Old", membersJson: JSON.stringify([{ name: "ZZ RAVI", role: "Convener", membershipId: people.RAVI.membership }]) }, select: { id: true } })).id;
    expect((await one(id)).members).toEqual([{ name: "ZZ RAVI", role: "Convener", membershipId: people.RAVI.membership }]);
    await as("ADMIN", (x) => iqac.changeCommittee(x, id, { name: "ZZ Old", orderedOn: "2020-07-01" }));
    const m = await member(id, "ZZ RAVI");
    expect(m).toMatchObject({ role: "Convener", account: true, since: null, seat: "MEMBER" });
    await as("ADMIN", (x) => iqac.removeCommitteeMember(x, id, m.memberId!));
    expect((await one(id)).members).toEqual([]);
  });

  it("two people at one committee's name: the second is told, and not taken", async () => {
    const id = await make("ADVISORY");
    const { version } = await one(id);
    await as("ADMIN", (x) => iqac.changeCommittee(x, id, { name: "ZZ Board", orderedOn: "2026-01-05", version }));
    expect(await refusal(as("ADMIN", (x) => iqac.changeCommittee(x, id, { name: "ZZ Another", version })))).toBe("iqac.refuseCommitteeChanged");
    // The door's older callers name neither the day nor the version: the day stays.
    await as("ADMIN", (x) => iqac.changeCommittee(x, id, { name: "ZZ Third" }));
    expect(await one(id)).toMatchObject({ name: "ZZ Third", orderedOn: "2026-01-05" });
  });

  it("who sat on the quality cell in a year whose yearly report is with the principal stays as the report prints it", async () => {
    const id = await make("IQAC");
    await pick(id, "RAVI", "COORDINATOR", { joinedOn: "2025-07-01" });
    await pick(id, "ZZ Later", "INDUSTRY", { joinedOn: "2026-07-01" });
    at(TODAY, "11:00");
    await owner.collegeFiling.create({ data: { schoolId: ids.college, kind: "AQAR", year: 2025, format: "PDF", body: "{}", hash: "zz", status: "FILED" } });
    expect(await refusal(correct(id, "ZZ RAVI", { joinedOn: "2026-07-01" }))).toBe("iqac.refuseCellHeld");
    const m = await member(id, "ZZ RAVI");
    expect(await refusal(as("ADMIN", (x) => iqac.removeCommitteeMember(x, id, m.memberId!)))).toBe("iqac.refuseCellHeld");
    expect(await refusal(as("ADMIN", (x) => iqac.changeCommittee(x, id, { name: "ZZ IQAC", members: [{ name: "ZZ RAVI", role: "Retired", membershipId: null }, { name: "ZZ Later", role: "", membershipId: null }] })))).toBe("iqac.refuseCellHeld");
    expect(await refusal(correct(id, "ZZ Later", { role: "Employer" }))).toBe("taken");
    expect(await refusal(as("ADMIN", (x) => iqac.removeCommittee(x, id)))).toBe("iqac.refuseCellHeld");
    // Another committee's members are in no yearly report's list of the cell.
    const cdc = await make("CDC");
    await pick(cdc, "RAVI", "TEACHER", { joinedOn: "2025-07-01" });
    expect(await refusal(correct(cdc, "ZZ RAVI", { role: "Elected" }))).toBe("taken");
  });
});

describe("what the rules ask and the list does not show", () => {
  const warned = async (id: string, who: Who = "ADMIN") => (await one(id, who)).warnings;
  const short = async (id: string) => (await warned(id))?.find((w) => w.code === "SEATS")?.seats?.map((s) => `${s.seat} ${s.has}/${s.needs}`) ?? [];

  it("the grievance committee: a professor in the chair, four teachers, a student, a woman, and two years at most", async () => {
    const id = await make("GRIEVANCE");
    expect(await one(id)).toMatchObject({ ruled: true });
    expect(await warned(id)).toBeUndefined();
    await pick(id, "RAVI", "CHAIR", { joinedOn: "2026-07-01", termEndsOn: "2028-06-30" });
    await pick(id, "SUNIL", "TEACHER", { joinedOn: "2026-07-01", termEndsOn: "2029-06-30" });
    await pick(id, "ZZ Student", "STUDENT", { joinedOn: "2026-07-01", termEndsOn: "2028-06-30" });
    expect(await warned(id, "PRINCIPAL")).toEqual([{ code: "SEATS", seats: [{ seat: "TEACHER", has: 1, needs: 4 }] }, { code: "PROFESSOR" }, { code: "WOMAN" }, { code: "TERM", n: 2, names: ["ZZ SUNIL"] }, { code: "TERM", n: 1, names: ["ZZ Student"] }]);
    // Whom it is about is the office's and the head's to mend.
    expect(await one(id, "IQAC")).not.toHaveProperty("warnings");
    const chair = await member(id, "ZZ RAVI");
    await as("ADMIN", (x) => iqac.memberLeft(x, id, chair.memberId!));
    for (const [who, seat] of [["PROF", "CHAIR"], ["ASHA", "TEACHER"], ["KIRAN", "TEACHER"], ["HOD", "TEACHER"]] as const) await pick(id, who, seat, { termEndsOn: "2028-12-23" });
    await correct(id, "ZZ SUNIL", { termEndsOn: "2028-06-30" });
    await correct(id, "ZZ Student", { name: "ZZ Student", termEndsOn: "2027-06-30" });
    expect(await warned(id)).toBeUndefined();
  });

  it("the anti-ragging committee: the head, the police, the press, the administration, an outside body, parents, students of two years", async () => {
    const id = await make("ANTI_RAGGING");
    await pick(id, "PRINCIPAL", "HEAD", { termEndsOn: "2028-12-23" });
    await pick(id, "ZZ Fresher", "STUDENT");
    expect(await warned(id)).toEqual([{ code: "SEATS", seats: ["ADMINISTRATION", "POLICE", "PRESS", "OUTSIDE", "TEACHER", "PARENT", "STUDENT", "NON_TEACHING"].map((seat) => ({ seat, has: seat === "STUDENT" ? 1 : 0, needs: seat === "STUDENT" ? 2 : 1, ...(seat === "OUTSIDE" ? { called: "YOUTH_BODY" } : seat === "STUDENT" ? { called: "FIRST_AND_SENIOR" } : {}) })) }, { code: "WOMAN" }]);
  });

  it("the college development committee is Maharashtra's, and the State's own college has another", async () => {
    const id = await make("CDC");
    await pick(id, "PRINCIPAL", "SECRETARY");
    expect(await one(id)).toMatchObject({ ruled: false });
    expect(await warned(id)).toBeUndefined();
    expect((await list()).missingKinds).toEqual(["GRIEVANCE", "ANTI_RAGGING", "ICC"]);
    await college({ region: "Maharashtra" });
    expect(await short(id)).toEqual(["CHAIR 0/1", "MANAGEMENT 0/1", "DEPARTMENT_HEAD 0/1", "TEACHER 0/3", "NON_TEACHING 0/1", "OUTSIDE 0/4", "ALUMNUS 0/1", "COORDINATOR 0/1", "STUDENT 0/2"]);
    await college({ identityJson: JSON.stringify({ ownership: "STATE" }) });
    expect(await short(id)).toEqual(["CHAIR 0/1", "GOVERNMENT 0/1", "TEACHER 0/3", "NON_TEACHING 0/1", "OUTSIDE 0/4", "ALUMNUS 0/1", "COORDINATOR 0/1", "STUDENT 0/2"]);
    await pick(id, "RAVI", "TEACHER", { termEndsOn: "2031-12-25" });
    expect((await warned(id))!.map((w) => w.code)).toEqual(["SEATS", "TERM"]);
    await college({ identityJson: "{}" });
    expect((await warned(id))!.map((w) => w.code)).toEqual(["SEATS", "WOMAN_TEACHER", "TERM"]);
  });

  it("an autonomous college is asked for four more, with every head of department on the academic council", async () => {
    await college({ kind: "AUTONOMOUS_COLLEGE" });
    expect((await list("PRINCIPAL")).missingKinds).toEqual(["GRIEVANCE", "ANTI_RAGGING", "ICC", "GOVERNING_BODY", "ACADEMIC_COUNCIL", "BOARD_OF_STUDIES", "FINANCE"]);
    expect(await list("IQAC")).not.toHaveProperty("missingKinds");
    const asked = {} as Record<string, string[]>;
    for (const kind of ["GOVERNING_BODY", "ACADEMIC_COUNCIL", "BOARD_OF_STUDIES", "FINANCE"] as const) {
      const id = await make(kind);
      await pick(id, "PRINCIPAL", "MEMBER");
      asked[kind] = await short(id);
    }
    expect(asked).toEqual({
      GOVERNING_BODY: ["CHAIR 0/1", "MANAGEMENT 0/5", "EXPERT 0/1", "TEACHER 0/2", "NON_TEACHING 0/1", "GOVERNMENT 0/1", "UNIVERSITY 0/1", "SECRETARY 0/1"],
      ACADEMIC_COUNCIL: ["CHAIR 0/1", "DEPARTMENT_HEAD 0/2", "TEACHER 0/4", "EXPERT 0/4", "UNIVERSITY 0/3", "CONTROLLER 0/1", "SECRETARY 0/1"],
      BOARD_OF_STUDIES: ["CHAIR 0/1", "TEACHER 0/1", "EXPERT 0/2", "UNIVERSITY 0/1", "INDUSTRY 0/1", "ALUMNUS 0/1"],
      FINANCE: ["CHAIR 0/1", "MANAGEMENT 0/1", "TEACHER 0/1", "SECRETARY 0/1"],
    });
    expect((await list()).missingKinds).toEqual(["GRIEVANCE", "ANTI_RAGGING", "ICC"]);
    // A kind whose rule was not read is not checked, and says so.
    const cell = await make("SC_ST");
    await pick(cell, "RAVI", "MEMBER");
    expect(await one(cell)).toMatchObject({ ruled: false });
  });
});

describe("the morning's reminder", () => {
  it("a term that ends within thirty days is told once to the office and the head, for any committee, and not while its page is shut", async () => {
    const id = await make("BOARD_OF_STUDIES");
    await pick(id, "ZZ Expert", "EXPERT", { termEndsOn: "2027-01-23" });
    await pick(id, "RAVI", "TEACHER", { termEndsOn: "2027-01-24" });
    // The job runs on the owner's connection; here row security stands, and the platform's own reach takes its place.
    const run = () => forTenant({ schoolIds: [], userId: null, joinCode: null, isSuperuser: true }, () => remindCases(new Date(), { schoolIds: [ids.college] }));
    const heard = async () => (await owner.notification.findMany({ where: { userId: { in: users }, titleKey: "iqac.notifyTermTitle" }, select: { userId: true } })).map((n) => (Object.keys(people) as Who[]).find((w) => people[w].user === n.userId)).sort();
    await owner.schoolModule.deleteMany({ where: { schoolId: ids.college, module: "IQAC" } });
    await run();
    expect(await heard()).toEqual([]);
    await owner.schoolModule.create({ data: { schoolId: ids.college, module: "IQAC" } });
    await run();
    await run();
    expect(await heard()).toEqual(["ADMIN", "PRINCIPAL"]);
    // The next morning the teacher's is due as well.
    at("2026-12-25", "08:10");
    await run();
    expect(await heard()).toEqual(["ADMIN", "ADMIN", "PRINCIPAL", "PRINCIPAL"]);
  });
});

describe("the national survey reads the cells from the list", () => {
  const cells = async () => (await as("IQAC", (x) => aisheSurvey(x, 2025))).blocks.find((b) => b.code === "CELLS")!;
  const lines = async () => Object.fromEntries((await cells()).lines.map((l) => [l.fact || l.field, l.value]));

  it("Yes for a cell that stood in the year, the quality cell's own day, and what is still open", async () => {
    expect(new Set(Object.values(await lines()))).toEqual(new Set([c.FILING_TEXT.notAnswered]));
    expect((await cells()).missing.map((m) => m.text)).toEqual(["Questions not answered: 6."]);
    const quality = await make("IQAC");
    await pick(quality, "IQAC", "COORDINATOR", { joinedOn: "2024-07-01" });
    await pick(await make("GRIEVANCE", "2026-03-15"), "PROF", "CHAIR", { joinedOn: "2026-03-16" });
    // Made after the year ended, so it did not stand in it.
    await pick(await make("EQUAL_OPPORTUNITY", "2026-06-15"), "RAVI", "MEMBER");
    // On the page with nobody on it.
    await make("ICC", "2025-08-01");
    // With no day at all: it counts, and the day is asked for.
    const ragging = await make("ANTI_RAGGING");
    await pick(ragging, "ZZ Inspector", "POLICE");
    // From today on, a member of this year alone.
    expect((await lines())["Is there an anti-ragging cell?"]).toBe(c.FILING_TEXT.notAnswered);
    await owner.committeeMember.updateMany({ where: { committeeId: ragging }, data: { joinedOn: null } });
    const q = { grievance: "Is there a grievance redressal mechanism?", equal: "Is there an equal opportunity cell?", harassment: "Is there a cell against sexual harassment?", ragging: "Is there an anti-ragging cell?", quality: "Is there an internal quality assurance cell?" };
    expect(await lines()).toMatchObject({ [q.grievance]: "Yes", [q.equal]: c.FILING_TEXT.notAnswered, [q.harassment]: c.FILING_TEXT.notAnswered, [q.ragging]: "Yes", [q.quality]: "Yes", [c.FILING_TEXT.surveyCellDay]: c.FILING_TEXT.notRecorded });
    expect((await cells()).missing.map((m) => m.text)).toEqual([
      "Questions not answered: 3.",
      "A committee asked about here is on the committees page without the day of its order, so it is not known whether it stood in this year. The office writes the day there.",
      "The day the quality cell was established is not recorded, or the day on the committees page is later than this year. The office writes it there, as the day of the order.",
    ]);
    const { version, name } = await one(quality);
    await as("ADMIN", (x) => iqac.changeCommittee(x, quality, { name, version, orderedOn: "2019-07-01" }));
    expect((await lines())[c.FILING_TEXT.surveyCellDay]).toMatch(/2019/);
  });
});

describe("the page, its forms and the doors", () => {
  it("shows the kinds, the seats, the days, what is missing and what is not checked, and takes a correction", async () => {
    await pick(await make("GRIEVANCE", "2026-06-15"), "RAVI", "CHAIR", { joinedOn: "2026-07-01", termEndsOn: "2028-06-30" });
    await make("MINORITY");
    const seen = await page("ADMIN");
    for (const words of ["Equal opportunity cell", "Staff grievance committee", "order of 15 Jun 2026", "Chairperson · from 1 Jul 2026 · last day 30 Jun 2028", "Seats that are not filled: Teacher: 0 of 4; Student: 0 of 1.", "check this seat on paper", "Who must sit on this committee is not checked here", "they are not on this page", "Nobody is on this committee's list now.", "Entered by mistake", "Correct this member"]) expect(seen).toContain(words);
    const head = await page("PRINCIPAL");
    expect([head.includes("Seats that are not filled"), head.includes("Correct this member"), head.includes("Add a colleague")]).toEqual([true, false, false]);
    await asDoor("ADMIN", "POST /admin/committees");
    const id = (await list()).items.find((x) => x.kind === "GRIEVANCE")!.id;
    const m = await member(id, "ZZ RAVI");
    const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries({ back: "/admin/committees", committeeId: id, memberId: m.memberId!, ...fields })) f.set(k, v); return f; };
    expect(await saveCommitteeAction(FORM_IDLE, form({ kind: "WOMEN", name: "ZZ Women", members: "", orderedOn: "2026-12-25" }))).toMatchObject({ ok: false, field: "orderedOn" });
    expect(await changeMemberAction(FORM_IDLE, form({ seat: "TEACHER", role: "", joinedOn: "2026-07-01", termEndsOn: "2026-06-30", version: m.version! }))).toMatchObject({ ok: false, field: "termEndsOn" });
    expect(await changeMemberAction(FORM_IDLE, form({ seat: "TEACHER", role: "", joinedOn: "2026-07-01", termEndsOn: "2027-06-30", version: m.version! }))).toMatchObject({ ok: true, message: "The member is corrected." });
    expect(await changeCommitteeAction(FORM_IDLE, form({ name: "ZZ Cell", orderedOn: "", version: (await one(id)).version! }))).toMatchObject({ ok: true });
    expect(await one(id)).toMatchObject({ name: "ZZ Cell", orderedOn: null, members: [{ seat: "TEACHER", termEndsOn: "2027-06-30" }] });
    expect(await removeMemberAction(FORM_IDLE, form({}))).toMatchObject({ ok: true, message: "The entry is taken off." });
    expect((await one(id)).members).toEqual([]);
  });

  it("the doors do the same for the office alone", async () => {
    await asDoor("ADMIN", "POST /api/v1/iqac/committees");
    const saved = (await (await saveDoor(post({ kind: "ACADEMIC_COUNCIL", name: "ZZ Council", orderedOn: "2026-06-15" }))).json()) as Committees;
    const committeeId = saved.items[0]!.id;
    const at = (memberId = "none") => ({ params: Promise.resolve({ committeeId, memberId }) });
    const picked = await pickDoor(post({ name: "ZZ Expert", seat: "EXPERT", termEndsOn: "2029-12-23" }), at());
    const m = ((await picked.json()) as Committees).items[0]!.members[0]!;
    expect((await changeDoor(post({}), at(m.memberId))).status).toBe(422);
    expect((await changeDoor(post({ name: "ZZ Expert", seat: "INDUSTRY", termEndsOn: "2029-12-23", version: "old" }), at(m.memberId))).status).toBe(409);
    const changed = await changeDoor(post({ name: "ZZ Expert", seat: "INDUSTRY", termEndsOn: "2029-12-23", version: m.version }), at(m.memberId));
    expect(((await changed.json()) as Committees).items[0]!.members[0]).toMatchObject({ seat: "INDUSTRY", since: null });
    expect((await removeDoor(post({}), at())).status).toBe(404);
    await asDoor("PRINCIPAL", "POST /api/v1/committees/{committeeId}/members/{memberId}");
    for (const door of [changeDoor, removeDoor]) expect((await door(post({}), at(m.memberId))).status).toBe(403);
    await asDoor("ADMIN", "POST /api/v1/committees/{committeeId}/members/{memberId}/remove");
    expect((await removeDoor(post({}), at(m.memberId))).status).toBe(200);
    expect(await owner.committeeMember.count({ where: { committeeId } })).toBe(0);
  });
});

type CallIn = Partial<z.input<typeof c.committeeMeetingSaveSchema>>;
const NOTICE = { time: "15:30", place: "ZZ Hall", agenda: ["The year's plan", "The library"] };
/** A meeting called, or with `call: false` recorded as held, by the office or somebody else who may. */
const meet = (id: string, day: string, more: CallIn = {}, who: Who = "ADMIN") => as(who, (x) => iqac.addMeeting(x, id, c.committeeMeetingSaveSchema.parse({ at: day, call: true, ...NOTICE, ...more }))) as Promise<Committees>;
const hold = (id: string, day: string, more: CallIn = {}, who: Who = "ADMIN") => as(who, (x) => iqac.addMeeting(x, id, c.committeeMeetingSaveSchema.parse({ at: day, ...more }))) as Promise<Committees>;
const change = (id: string, meetingId: string, day: string, more: Partial<z.input<typeof c.committeeMeetingChangeSchema>> = {}, who: Who = "ADMIN") => as(who, (x) => iqac.changeMeeting(x, id, meetingId, c.committeeMeetingChangeSchema.parse({ at: day, ...more })));
/** Who heard of a meeting, by the sentence they got. */
const heard = async () => (await owner.notification.findMany({ where: { userId: { in: users }, titleKey: { startsWith: "iqac.notifyMeeting" } }, orderBy: [{ createdAt: "asc" }], select: { userId: true, titleKey: true, title: true, body: true, url: true } })).map((n) => ({ who: (Object.keys(people) as Who[]).find((w) => people[w].user === n.userId), what: n.titleKey!.replace("iqac.notifyMeeting", ""), title: n.title, body: n.body, url: n.url }));

describe("a meeting is called with a notice", () => {
  it("every member who sits that day hears once, the page names the rest, and it is not on record as held", async () => {
    const id = await make("FINANCE");
    await pick(id, "RAVI", "TEACHER");
    await pick(id, "ASHA", "TEACHER", { joinedOn: "2027-01-05" });
    await pick(id, "KIRAN", "TEACHER", { termEndsOn: "2027-01-09" });
    await pick(id, "ZZ Auditor", "EXPERT");
    await Promise.all([1, 2].map(() => meet(id, "2027-01-10")));
    const x = await one(id);
    expect(x.meetings).toEqual([]);
    expect(x.called).toMatchObject([{ at: "2027-01-10", state: "CALLED", ...NOTICE, noticeOn: TODAY, notReached: ["ZZ Auditor"] }]);
    // The one whose last day is before the meeting is not called to it; the one who begins before it is.
    expect(await heard()).toEqual(expect.arrayContaining(["ASHA", "RAVI"].map((who) => ({ who, what: "Called", title: "Meeting of ZZ FINANCE on 10/01/2027 at 15:30", body: "Place: ZZ Hall. Agenda: 1. The year's plan 2. The library", url: null }))));
    expect(await heard()).toHaveLength(2);
    // Another hour of that day is another meeting.
    expect((await meet(id, "2027-01-10", { time: "17:00" })).items[0]!.called).toHaveLength(2);
  });

  it("today is the first day it may be, and the hour, the place and the agenda are asked for", async () => {
    const id = await make("FINANCE");
    expect(await refusal(meet(id, "2026-12-23"))).toBe("iqac.refuseCallPast");
    expect(await refusal(meet(id, TODAY, { time: null }))).toBe("iqac.refuseCallTime");
    expect(await refusal(meet(id, TODAY, { place: "" }))).toBe("iqac.refuseCallPlace");
    expect(await refusal(meet(id, TODAY, { agenda: [] }))).toBe("iqac.refuseCallAgenda");
    expect(await refusal(meet(id, TODAY))).toBe("taken");
  });

  it("a new day is told and a repair of nothing the notice says is not; called off, it says why, stays off and may be removed", async () => {
    const id = await make("ADVISORY");
    await pick(id, "RAVI", "MEMBER");
    const m = (await meet(id, "2027-01-10")).items[0]!.called![0]!;
    await change(id, m.id, "2027-01-10", { version: m.version });
    expect(await heard()).toHaveLength(1);
    await change(id, m.id, "2027-01-12", { version: m.version });
    expect(await refusal(change(id, m.id, "2027-01-13", { version: m.version }))).toBe("iqac.refuseMeetingChanged");
    expect((await heard()).at(-1)).toMatchObject({ what: "Moved", title: "The meeting of ZZ ADVISORY has changed: it is now on 12/01/2027 at 15:30" });
    expect(await refusal(as("ADMIN", (x) => iqac.removeMeeting(x, id, m.id)))).toBe("iqac.refuseRemoveCalled");
    await Promise.all([1, 2].map(() => change(id, m.id, "2027-01-12", { state: "CALLED_OFF", calledOffWhy: "The hall is taken" })));
    expect(await heard()).toHaveLength(3);
    expect((await heard()).at(-1)).toMatchObject({ what: "Off", body: "The hall is taken" });
    expect(await refusal(change(id, m.id, TODAY, { state: "HELD" }))).toBe("iqac.refuseCalledOff");
    expect((await one(id)).called).toMatchObject([{ state: "CALLED_OFF", at: "2027-01-12", calledOffWhy: "The hall is taken" }]);
    expect((await as("ADMIN", (x) => iqac.removeMeeting(x, id, m.id))).items[0]!.called).toBeUndefined();
  });

  it("of the committee that works cases the notice holds no agenda, and the agenda, the place and who came are its readers' alone", async () => {
    const id = await make("ICC");
    await pick(id, "ASHA", "PRESIDING", { termEndsOn: "2028-12-23" });
    const m = await member(id, "ZZ ASHA");
    await as("PRINCIPAL", (x) => iqac.confirmMember(x, id, m.memberId!));
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    await meet(id, TODAY, { agenda: ["ZZ secret"] }, "ASHA");
    expect(await refusal(meet(id, TODAY, {}, "ADMIN"))).toBe("iqac.refuseMembersMinutes");
    await pick(id, "KIRAN", "TEACHER", { termEndsOn: "2028-12-23" });
    const row = (await one(id, "ASHA")).called![0]!;
    await change(id, row.id, TODAY, { time: "16:00" }, "ASHA");
    const told = (await heard()).filter((h) => h.who === "KIRAN");
    expect(told).toMatchObject([{ what: "Moved", body: "Place: ZZ Hall.", url: null }]);
    await change(id, row.id, TODAY, { state: "HELD", present: [m.memberId!], decisions: [{ text: "ZZ secret decision" }] }, "ASHA");
    for (const who of ["ADMIN", "PRINCIPAL", "IQAC"] as const) {
      const seen = await one(id, who);
      expect(seen.meetings).toEqual([{ id: row.id, at: TODAY, minutesFileId: null, actionTaken: "" }]);
      expect(JSON.stringify(seen)).not.toMatch(/secret|ZZ Hall/);
    }
    expect((await one(id, "ASHA")).meetings).toMatchObject([{ agenda: ["ZZ secret"], place: "ZZ Hall", present: [{ name: "ZZ ASHA" }], decisions: [{ text: "ZZ secret decision" }] }]);
    const log = await owner.auditLog.findMany({ where: { schoolId: ids.college, targetType: "CommitteeMeeting" }, select: { action: true, meta: true } });
    expect(log.map((l) => l.action).sort()).toEqual(["iqac.meeting.add", "iqac.meeting.call", "iqac.meeting.change"]);
    expect(JSON.stringify(log)).not.toMatch(/secret|ASHA/);
  });
});

describe("a meeting that was held", () => {
  it("the grievance committee needs three, the chairperson counted and the student not", async () => {
    const id = await make("GRIEVANCE");
    for (const [who, seat] of [["PROF", "CHAIR"], ["RAVI", "TEACHER"], ["ASHA", "TEACHER"], ["ZZ Student", "STUDENT"]] as const) await pick(id, who, seat);
    const row = async (name: string) => (await member(id, name)).memberId!;
    const came = [await row("ZZ PROF"), await row("ZZ RAVI"), await row("ZZ Student")];
    const m = (await hold(id, TODAY, { present: came, others: ["ZZ Guest"], quorumNeeded: 1 })).items[0]!.meetings[0]!;
    expect(m).toMatchObject({ present: [{ name: "ZZ PROF" }, { name: "ZZ RAVI" }, { name: "ZZ Student" }], others: ["ZZ Guest"], quorum: { needed: 3, came: 2, met: false } });
    await change(id, m.id, TODAY, { present: [...came, await row("ZZ ASHA")] });
    expect((await one(id)).meetings[0]).toMatchObject({ quorum: { needed: 3, came: 3, met: true }, others: ["ZZ Guest"] });
    // With nobody ticked nothing is said of a quorum.
    await change(id, m.id, TODAY, { present: [], others: [] });
    for (const key of ["quorum", "present", "others"]) expect((await one(id)).meetings[0]).not.toHaveProperty(key);
  });

  it("half of those who sat that day for an autonomous college's governing body; a number of its own where no rule says one", async () => {
    const id = await make("GOVERNING_BODY");
    for (const name of ["ZZ A", "ZZ B", "ZZ C"]) await pick(id, name, "MANAGEMENT", { joinedOn: "2026-07-01" });
    await pick(id, "ZZ Late", "MANAGEMENT", { joinedOn: "2026-12-20" });
    const [a, b, late] = await Promise.all(["ZZ A", "ZZ B", "ZZ Late"].map(async (n) => (await member(id, n)).memberId!));
    expect(await refusal(hold(id, "2026-12-19", { quorumNeeded: 2 }))).toBe("iqac.refuseQuorumAlone");
    expect((await hold(id, "2026-12-18", { present: [a!], quorumNeeded: 2 })).items[0]!.meetings[0]).toMatchObject({ quorum: { needed: 2, came: 1, met: false } });
    await college({ kind: "AUTONOMOUS_COLLEGE" });
    expect(await refusal(hold(id, "2026-12-19", { present: [late!] }))).toBe("iqac.refuseNotSitting");
    const half = (await hold(id, "2026-12-19", { present: [a!, b!] })).items[0]!;
    expect(half).toMatchObject({ quorumRule: { half: true }, meetings: [{ at: "2026-12-19", quorum: { needed: 2, came: 2, met: true } }, { at: "2026-12-18" }] });
    // Of an earlier day, who sat then is offered, also after they left.
    await as("ADMIN", (x) => iqac.memberLeft(x, id, a!));
    expect((await one(id)).meetings[0]!.sat!.map((s) => s.name)).toEqual(["ZZ A", "ZZ B", "ZZ C"]);
  });

  it("each decision has who does it, by when and when it was done; what an older form does not send stays; twice at once is one", async () => {
    const id = await make("CDC");
    const decisions = [{ text: "Buy books", who: "Librarian", by: "2026-12-20" }, { text: "Open the gate", who: "", by: null, doneOn: TODAY }];
    await Promise.all([1, 2].map(() => hold(id, TODAY, { ...NOTICE, decisions })));
    const [m, ...more] = (await one(id)).meetings;
    expect(more).toEqual([]);
    expect(m).toMatchObject({ ...NOTICE, decisions: [{ text: "Buy books", who: "Librarian", by: "2026-12-20", doneOn: null }, { text: "Open the gate", doneOn: TODAY }] });
    expect(await refusal(change(id, m!.id, TODAY, { decisions: [{ text: "Buy books", doneOn: "2026-12-25" }] }))).toBe("approvals.refuseAhead");
    await change(id, m!.id, TODAY, { actionTaken: "Books bought" });
    expect((await one(id)).meetings[0]).toMatchObject({ actionTaken: "Books bought", agenda: NOTICE.agenda, decisions: [{ who: "Librarian" }, {}] });
    expect(await refusal(change(id, m!.id, TODAY, { state: "CALLED_OFF" }))).toBe("iqac.refuseHeldAlready");
    expect(await refusal(change(id, m!.id, "2026-12-25"))).toBe("approvals.refuseAhead");
  });

  it("one that was called is recorded on its own entry, on its day and not before", async () => {
    const id = await make("ADVISORY");
    const m = (await meet(id, "2026-12-26")).items[0]!.called![0]!;
    expect(await refusal(change(id, m.id, "2026-12-26", { state: "HELD" }))).toBe("approvals.refuseAhead");
    at("2026-12-26", "18:00");
    expect(await refusal(hold(id, "2026-12-26"))).toBe("iqac.refuseRecordCalled");
    await change(id, m.id, "2026-12-26", { state: "HELD", decisions: [{ text: "Agreed" }] });
    const x = await one(id);
    // Nobody sits on this committee, so its notice went to nobody and has no day.
    expect(x.called).toBeUndefined();
    expect(x.meetings).toMatchObject([{ id: m.id, at: "2026-12-26", ...NOTICE, noticeOn: null, decisions: [{ text: "Agreed" }] }]);
  });

  it("the quality cell calls and minutes its own meetings and no other's, and the head none", async () => {
    const [cell, cdc] = [await make("IQAC"), await make("CDC")];
    expect(await refusal(meet(cell, TODAY, {}, "IQAC"))).toBe("taken");
    expect(await refusal(meet(cdc, TODAY, {}, "IQAC"))).toBe("iqac.refuseOnlyIqacMinutes");
    expect(await refusal(meet(cell, TODAY, {}, "PRINCIPAL"))).toBe("access.wrongRoleForThisAction");
    expect(await refusal(meet(cell, TODAY, {}, "RAVI"))).toBe("iqac.refuseNoItem");
    expect(await refusal(as("FARADMIN", (x) => iqac.addMeeting(x, cell, c.committeeMeetingSaveSchema.parse({ at: TODAY }))))).toBe("iqac.refuseNoItem");
  });
});

describe("what is only called is nowhere counted as held", () => {
  it("not in the facts of the self-study, not as evidence, and a counted meeting keeps its day while the report holds it", async () => {
    const cell = await make("IQAC");
    const [grievance, ragging, icc] = [await make("GRIEVANCE"), await make("ANTI_RAGGING"), await make("ICC")];
    for (const id of [cell, grievance, ragging, icc]) await meet(id, TODAY);
    const read = async () => {
      const window = { schoolId: ids.college, zone: "Asia/Kolkata", years: [2026], windowFrom: "2026-06-01", windowTo: "2027-05-31", begun: [2026], latest: 2026, over: [], activities: [], entered: {}, now: new Date() };
      const evidence: string[] = [];
      for (const group of [grievanceFacts, governance]) for (const of of Object.values((await as("IQAC", () => group.gather(window as never))).evidence ?? {})) evidence.push(...of.filter((e) => e.type === "CommitteeMeeting").map((e) => e.id));
      return [...new Set(evidence)].length;
    };
    expect(await read()).toBe(0);
    for (const id of [cell, grievance, ragging, icc]) await change(id, (await one(id)).called![0]!.id, TODAY, { state: "HELD" });
    expect(await read()).toBe(4);
    const m = (await one(cell)).meetings[0]!;
    at(TODAY, "11:00");
    await owner.collegeFiling.create({ data: { schoolId: ids.college, kind: "AQAR", year: 2026, format: "PDF", body: "{}", hash: "zz", status: "FILED" } });
    expect(await refusal(change(cell, m.id, "2026-12-20"))).toBe("iqac.refuseMeetingCounted");
    expect(await refusal(as("ADMIN", (x) => iqac.removeMeeting(x, cell, m.id)))).toBe("iqac.refuseMeetingCounted");
    // The words may still be put right: the report prints the days alone.
    expect(await refusal(change(cell, m.id, TODAY, { actionTaken: "Read again" }))).toBe("taken");
  });

  it("a meeting the rule asks for and nobody recorded is said, from the day it is late", async () => {
    const auto = { kind: "AUTONOMOUS_COLLEGE", region: "Maharashtra", ownership: null, departments: 0 };
    const [board, cdc] = [ruleOf("BOARD_OF_STUDIES", auto), ruleOf("CDC", auto)];
    expect(monthsBefore("2026-08-31", 6)).toBe("2026-02-28");
    // Once every six months: on the last day it is not late, the day after it is.
    expect(meetingWarnings(board, ["2026-06-24"], "2020-01-01", TODAY)).toEqual([]);
    expect(meetingWarnings(board, ["2026-06-23"], "2020-01-01", TODAY)).toEqual([{ code: "MEETING_GAP", n: 6, on: "2026-06-23" }]);
    expect(meetingWarnings(board, [], "2026-06-24", TODAY)).toEqual([]);
    expect(meetingWarnings(board, [], "2026-06-23", TODAY)).toEqual([{ code: "MEETING_NONE", n: 6 }]);
    // Four a year: a committee nine months old is asked for three.
    expect(meetingWarnings(cdc, ["2026-05-01", "2026-08-01", "2026-11-01"], "2026-03-24", TODAY)).toEqual([]);
    expect(meetingWarnings(cdc, ["2026-05-01", "2026-08-01"], "2026-03-24", TODAY)).toEqual([{ code: "MEETINGS_YEAR", n: 2, of: 4 }]);
    expect(meetingWarnings(cdc, ["2025-12-24", "2026-05-01", "2026-08-01", "2026-11-01"], "2020-01-01", TODAY)).toEqual([{ code: "MEETINGS_YEAR", n: 3, of: 4 }]);
    expect(meetingWarnings(ruleOf("GRIEVANCE", auto), [], "2020-01-01", TODAY)).toEqual([]);
    // On the page a meeting that is only called does not take the warning away.
    await college({ region: "Maharashtra" });
    const id = await make("CDC", "2020-01-01");
    for (const day of ["2026-05-01", "2026-08-01", "2026-11-01"]) await hold(id, day);
    await meet(id, TODAY);
    expect((await one(id)).warnings).toEqual([{ code: "MEETINGS_YEAR", n: 3, of: 4 }]);
    expect(await page("PRINCIPAL")).toContain("Fewest meetings the rules allow in a year: 4. Meetings on record in the last twelve months: 3.");
  });
});

describe("the meetings on the pages, their forms and the doors", () => {
  it("the cell's page calls, records and shows; the head reads it; the forms answer at the box", async () => {
    const id = await make("IQAC");
    await pick(id, "RAVI", "COORDINATOR");
    await pick(id, "ZZ Employer", "INDUSTRY");
    await asDoor("IQAC", "POST /iqac/committees");
    const form = (fields: Record<string, string | string[]>) => { const f = new FormData(); for (const [k, v] of Object.entries({ back: "/iqac/committees", committeeId: id, ...fields })) for (const x of [v].flat()) f.append(k, x); return f; };
    const call = { at: "2026-12-24", time: "15:30", place: "ZZ Hall", agenda: "Plan\r\n\r\nLibrary\r\n" };
    expect(await callMeetingAction(FORM_IDLE, form({ ...call, time: "" }))).toMatchObject({ ok: false, field: "time" });
    expect(await callMeetingAction(FORM_IDLE, form(call))).toMatchObject({ ok: true, message: "The meeting is called and the notice is sent." });
    let m = (await one(id, "IQAC")).called![0]!;
    expect(m.agenda).toEqual(["Plan", "Library"]);
    const seen = await page("IQAC", true);
    for (const words of ["Meetings of the quality cell", "Called", "Notice sent on 24 Dec 2026", "Members entered by name only, whom the notice did not reach: 1.", "Notice: a meeting of ZZ IQAC on 24 Dec 2026 at 15:30. Place: ZZ Hall.", "Record it as held", "Call the meeting off", "Members who must come (quorum)"]) expect(seen).toContain(words);
    const ravi = (await member(id, "ZZ RAVI")).memberId!;
    const held = { meetingId: m.id, version: m.version!, state: "HELD", at: "2026-12-24", time: "15:30", place: "ZZ Hall", agenda: "Plan", attendance: "1", present: [ravi], others: "ZZ Guest", quorumNeeded: "2", decisionRows: "4", decision0: "", decision1: "Buy books", who1: "Librarian", by1: "2026-12-23", decision2: "", who2: "Nobody", actionTaken: "" };
    // A row with a name and no decision: the sentence stands at that row's own box.
    expect(await changeMeetingAction(FORM_IDLE, form(held))).toMatchObject({ ok: false, field: "decision2" });
    expect(await changeMeetingAction(FORM_IDLE, form({ ...held, who2: "" }))).toMatchObject({ ok: true });
    const read = await page("PRINCIPAL", true);
    for (const words of ["Members who came: ZZ RAVI", "Others who came: ZZ Guest", "Quorum: 1 came of the 2 who must", "Quorum not met", "Buy books · Librarian · by 23 Dec 2026", "Decisions still to be done", "Late"]) expect(read).toContain(words);
    for (const words of ["Call a meeting", "Change this meeting"]) expect(read).not.toContain(words);
    await asDoor("IQAC", "POST /iqac/committees");
    m = (await one(id, "IQAC")).meetings[0]! as never;
    expect(await addMeetingAction(FORM_IDLE, form({ at: "2026-12-25", attendance: "1" }))).toMatchObject({ ok: false, field: "at" });
    expect(await callMeetingAction(FORM_IDLE, form({ ...call, at: "2027-01-05" }))).toMatchObject({ ok: true });
    const next = (await one(id, "IQAC")).called![0]!;
    expect(await changeCallAction(FORM_IDLE, form({ meetingId: next.id, version: next.version!, state: "CALLED_OFF", at: next.at, calledOffWhy: "" }))).toMatchObject({ ok: true, message: "The meeting is called off and the members are told." });
    // With no cell on the list the page says who adds it.
    await owner.committee.deleteMany({ where: { id } });
    expect(await page("IQAC", true)).toContain("No quality cell on the committees page yet");
  });

  it("the doors call, record and refuse as the page does, and an older caller sends a day and words alone", async () => {
    const committeeId = await make("CDC");
    await asDoor("ADMIN", "POST /api/v1/iqac/committees/{committeeId}/meetings");
    const at = (meetingId = "none") => ({ params: Promise.resolve({ committeeId, meetingId }) });
    expect((await meetingDoor(post({ at: "2026-12-25", call: true, time: "25:00" }), at())).status).toBe(422);
    const older = (await (await meetingDoor(post({ at: "2026-12-01", actionTaken: "Done" }), at())).json()) as Committees;
    expect(older.items[0]!.meetings).toMatchObject([{ at: "2026-12-01", actionTaken: "Done", minutesFileId: null, noticeOn: null }]);
    const called = (await (await meetingDoor(post({ at: "2026-12-25", call: true, ...NOTICE }), at())).json()) as Committees;
    expect(called.items[0]).toMatchObject({ meetings: [{ at: "2026-12-01" }], called: [{ at: "2026-12-25", state: "CALLED" }] });
    const m = called.items[0]!.called![0]!;
    expect((await meetingChangeDoor(post({ at: m.at, version: "old", time: "10:00" }), at(m.id))).status).toBe(409);
    expect((await meetingChangeDoor(post({ at: m.at, version: m.version, state: "CALLED_OFF" }), at(m.id))).status).toBe(200);
    expect((await meetingChangeDoor(post({ at: m.at }), at())).status).toBe(404);
    await asDoor("RAVI", "POST /api/v1/iqac/committees/{committeeId}/meetings");
    expect((await meetingDoor(post({ at: "2026-12-01" }), at())).status).toBe(404);
  });
});

type CouncilIn = Partial<z.input<typeof c.studentCouncilSaveSchema>>;
const THIS_YEAR = { termFrom: "2026-08-01", termTo: "2027-05-31" };
const LAST_YEAR = { termFrom: "2025-08-01", termTo: "2026-05-31" };
const council = (more: CouncilIn = {}, who: Who = "ADMIN") => as(who, (x) => saveCouncil(x, c.studentCouncilSaveSchema.parse({ name: "ZZ Council", members: [{ code: "ZZ-MEERA", role: "President" }], ...more })));
const years = async (who: Who = "ADMIN") => (await as(who, (x) => councilRecord(x))).years;
const notice = (who: Who) => as(who, (x) => postCouncilNotice(x, c.studentCouncilNoticeSaveSchema.parse({ title: "ZZ Notice", body: "ZZ" })));

describe("the student council has a year", () => {
  it("a new year is a new council: last year's keeps its members, its notices and its election, and only today's members post", async () => {
    at("2026-05-20");
    await council({ ...LAST_YEAR, members: [{ code: "zz-student", role: "President" }], election: { heldOn: "2025-08-01", how: "VOTE", posts: [{ post: "President", candidates: [{ code: "ZZ-STUDENT", votes: 90, elected: true }, { name: "ZZ Gone", votes: 41 }] }] } });
    expect((await notice("STUDENT")).status).toBe("PENDING");
    // Between two years nobody sits.
    at("2026-06-15");
    expect(await as("STUDENT", councilView)).toMatchObject({ council: null, canPost: false });
    expect(await refusal(notice("STUDENT"))).toBe("councilNotices.refuseNoCouncil");
    expect(await refusal(council())).toBe("councilNotices.refuseSayYear");
    at(TODAY);
    await Promise.all([1, 2].map(() => council(THIS_YEAR)));
    const [now, then, ...more] = await years();
    expect(more).toEqual([]);
    expect(now).toMatchObject({ ...THIS_YEAR, current: true, election: null, members: [{ code: "ZZ-MEERA", name: "ZZ MEERA", role: "President", left: false }] });
    expect(then).toMatchObject({ ...LAST_YEAR, current: false, members: [{ name: "ZZ STUDENT", role: "President" }], election: { how: "VOTE", heldOn: "2025-08-01", posts: [{ post: "President", candidates: [{ code: "ZZ-STUDENT", votes: 90, elected: true }, { code: null, name: "ZZ Gone", votes: 41, elected: false }] }] } });
    expect(await owner.post.findMany({ where: { schoolId: ids.college }, select: { authorCommitteeId: true } })).toEqual([{ authorCommitteeId: then!.id }]);
    expect(await refusal(notice("STUDENT"))).toBe("councilNotices.refuseNotMember");
    expect(await refusal(notice("MEERA"))).toBe("taken");
    // Told once, on being named to the council that sits or will sit.
    expect(await owner.notification.count({ where: { userId: people.MEERA.user, titleKey: "councilNotices.notifyNamed" } })).toBe(1);
    // The last day still sits, the day after it does not.
    at("2027-05-31", "23:00");
    expect((await as("MEERA", councilView)).canPost).toBe(true);
    at("2027-06-01");
    expect((await as("MEERA", councilView)).canPost).toBe(false);
  });

  it("two years never meet, one first day is one council, a day to come is no election, and a council from before is given its year", async () => {
    const old = (await owner.committee.create({ data: { schoolId: ids.college, kind: "STUDENT_COUNCIL", name: "ZZ Council", membersJson: JSON.stringify([{ name: "ZZ MEERA", role: "President", membershipId: people.MEERA.membership }]) }, select: { id: true } })).id;
    // It stands until a year is known, and an older caller corrects it as before.
    expect((await as("MEERA", councilView)).canPost).toBe(true);
    expect((await council({ members: [{ code: "ZZ-MEERA", role: "Chair" }] })).council).toMatchObject({ id: old, members: [{ role: "Chair" }] });
    const [was] = await years();
    expect(was).toMatchObject({ id: old, termFrom: null, current: true });
    await council({ ...THIS_YEAR, councilId: old, version: was!.version, members: [{ code: "ZZ-MEERA", role: "Chair" }] });
    expect(await years()).toMatchObject([{ id: old, ...THIS_YEAR }]);
    expect(await refusal(council({ ...THIS_YEAR, councilId: old, version: was!.version }))).toBe("councilNotices.refuseChanged");
    expect(await refusal(council({ ...THIS_YEAR, name: "ZZ Another" }))).toBe("councilNotices.refuseYearTaken");
    expect(await refusal(council({ termFrom: "2027-05-31", termTo: "2028-05-31" }))).toBe("councilNotices.refuseYearsMeet");
    expect(await refusal(council({ termFrom: "2027-06-01", termTo: "2028-05-31" }))).toBe("taken");
    expect(await refusal(council({ ...LAST_YEAR, election: { heldOn: "2026-12-25", how: "VOTE" } }))).toBe("approvals.refuseAhead");
    expect(await refusal(as("FARADMIN", (x) => saveCouncil(x, c.studentCouncilSaveSchema.parse({ ...THIS_YEAR, councilId: old, version: "x", name: "ZZ Far", members: [{ name: "ZZ Far" }] }))))).toBe("iqac.refuseNoItem");
    expect(await refusal(council({ termFrom: "2024-08-01", termTo: "2025-05-31" }, "PRINCIPAL"))).not.toBe("taken");
  });

  it("who has left the college stays on last year's list and is not named to today's; one seat for each student", async () => {
    await council({ ...LAST_YEAR, members: [{ code: "ZZ-IMRAN", role: "Secretary", seat: "OFFICE_BEARER" }] });
    await council({ ...THIS_YEAR, members: [{ code: "ZZ-MEERA", role: "", seat: "BY_LOT" }, { code: "ZZ-IMRAN", role: "", seat: "NSS" }] });
    await owner.membership.update({ where: { id: people.IMRAN.membership }, data: { leftAt: new Date() } });
    try {
      const [now, then] = await years();
      expect(then!.members).toMatchObject([{ name: "ZZ IMRAN", seat: "OFFICE_BEARER", left: true }]);
      const again = { name: "ZZ Council", members: [{ code: "ZZ-IMRAN", role: "Joint secretary" }] };
      expect(await refusal(council({ ...again, ...LAST_YEAR, councilId: then!.id, version: then!.version }))).toBe("taken");
      // The seat nobody said anything of stays.
      expect((await years())[1]!.members).toMatchObject([{ role: "Joint secretary", seat: "OFFICE_BEARER" }]);
      expect(await refusal(council({ ...again, termFrom: "2027-08-01", termTo: "2028-05-31" }))).toBe("councilNotices.refuseUnknownCode");
      expect(await refusal(council({ ...THIS_YEAR, councilId: now!.id, version: now!.version, members: [{ code: "ZZ-MEERA", seat: "NSS" }, { code: "zz-meera", seat: "CLASS" }] }))).toBe("councilNotices.refuseTwoSeats");
      // The seat drawn by lot would say that its student is of a reserved group: the students are not told of it.
      expect(now!.members[0]).toMatchObject({ seat: "BY_LOT" });
      for (const who of ["STUDENT", "ADMIN"] as const) expect(JSON.stringify(await as(who, councilView))).not.toContain("BY_LOT");
      expect(await as("IMRAN", councilView)).toMatchObject({ canPost: false });
    } finally {
      await owner.membership.update({ where: { id: people.IMRAN.membership }, data: { leftAt: null } });
    }
  });

  it("in Maharashtra the empty seats of the Act are said, elsewhere none, and of a year that is over none", async () => {
    await council({ ...THIS_YEAR, members: [{ code: "ZZ-MEERA", role: "President", seat: "OFFICE_BEARER" }, { name: "ZZ Runner", role: "", seat: "SPORTS" }] });
    await council(LAST_YEAR);
    expect((await years()).map((y) => y.emptySeats)).toEqual([undefined, undefined]);
    await college({ region: "Maharashtra" });
    expect((await years()).map((y) => y.emptySeats)).toEqual([["CLASS", "BY_LOT", "NSS", "NCC", "CULTURE"], undefined]);
  });

  it("the students on the other committees are listed for the office and the principal alone", async () => {
    const id = await make("GRIEVANCE");
    await pick(id, "ZZ Asked", "STUDENT", { joinedOn: "2026-07-01", termEndsOn: "2027-06-30" });
    await pick(id, "ZZ Went", "STUDENT", { joinedOn: "2026-07-01" });
    await pick(id, "RAVI", "TEACHER");
    await as("ADMIN", async (x) => iqac.memberLeft(x, id, (await one(id)).members.find((m) => m.name === "ZZ Went")!.memberId!));
    const { otherBodies } = await as("PRINCIPAL", (x) => councilRecord(x));
    expect(otherBodies).toHaveLength(2);
    expect(otherBodies).toEqual(expect.arrayContaining([{ committee: "ZZ GRIEVANCE", kind: "GRIEVANCE", name: "ZZ Asked", from: "2026-07-01", to: "2027-06-30" }, { committee: "ZZ GRIEVANCE", kind: "GRIEVANCE", name: "ZZ Went", from: "2026-07-01", to: TODAY }]));
    for (const who of ["STUDENT", "IQAC", "RAVI"] as const) expect(await refusal(as(who, (x) => councilRecord(x)))).not.toBe("taken");
  });

  it("one entered by mistake is removed and one that posted stays; a school keeps the one council it had", async () => {
    await council(LAST_YEAR);
    await council(THIS_YEAR);
    await notice("MEERA");
    const [now, then] = await years();
    expect(await refusal(as("ADMIN", (x) => removeCouncil(x, now!.id)))).toBe("councilNotices.refuseOnRecord");
    expect(await refusal(as("PRINCIPAL", (x) => removeCouncil(x, then!.id)))).not.toBe("taken");
    await as("ADMIN", (x) => removeCouncil(x, then!.id));
    expect((await years()).map((y) => y.id)).toEqual([now!.id]);
    const log = await owner.auditLog.findMany({ where: { schoolId: ids.college, action: { startsWith: "council." } }, orderBy: { createdAt: "asc" }, select: { action: true, meta: true } });
    expect(log.map((l) => l.action)).toEqual(["council.save", "council.save", "council.remove"]);
    expect(JSON.stringify(log)).not.toContain("MEERA");
    await owner.post.deleteMany({ where: { schoolId: ids.college } });
    await owner.committee.deleteMany({ where: { schoolId: ids.college } });
    await college({ kind: "SCHOOL" });
    for (const more of [THIS_YEAR, { members: [{ name: "ZZ Name" }] }, { election: null }] as CouncilIn[]) expect(await refusal(council(more)), JSON.stringify(more)).not.toBe("taken");
    expect((await council()).council).toMatchObject({ name: "ZZ Council", members: [{ role: "President" }] });
    expect(await refusal(as("ADMIN", (x) => councilRecord(x)))).not.toBe("taken");
    const seen = await page("ADMIN", "council");
    for (const words of ["Name the council", "One student per line: their student code"]) expect(seen).toContain(words);
    for (const words of ["The councils, year by year", "First day", "Students on other committees"]) expect(seen).not.toContain(words);
    expect(await owner.notification.count({ where: { userId: people.MEERA.user, titleKey: "councilNotices.notifyNamed" } })).toBe(1);
  });

  it("the office's page names a council by its boxes and answers at the box; the principal reads; a student sees today's", async () => {
    await college({ region: "Maharashtra" });
    await asDoor("ADMIN", "POST /bulletin/council");
    const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries({ seats: "1", name: "ZZ Council", ...THIS_YEAR, heldOn: "", how: "VOTE", postRows: "3", ...fields })) f.append(k, v); return f; };
    const boxes = { seat_OFFICE_BEARER: "ZZ-MEERA, President\r\n* ZZ Guest, Secretary", seat_CLASS: "ZZ-IMRAN", heldOn: "2026-07-30", post1: "President", elected1: "ZZ-MEERA, 118", others1: "ZZ-IMRAN, 97\r\n* ZZ Third" };
    expect(await saveCouncilAction(FORM_IDLE, form({ ...boxes, heldOn: "" }))).toMatchObject({ ok: false, field: "heldOn" });
    expect(await saveCouncilAction(FORM_IDLE, form({ ...boxes, elected1: "ZZ-MEERA, many" }))).toMatchObject({ ok: false, field: "elected1" });
    expect(await saveCouncilAction(FORM_IDLE, form({ ...boxes, termTo: "2026-07-01" }))).toMatchObject({ ok: false, field: "termTo" });
    const wrong = await saveCouncilAction(FORM_IDLE, form({ ...boxes, seat_NSS: "ZZ-NOBODY" }));
    expect(wrong).toMatchObject({ ok: false, message: "No student on the roll here has the code ZZ-NOBODY.", values: { seat_CLASS: "ZZ-IMRAN" } });
    expect(await saveCouncilAction(FORM_IDLE, form(boxes))).toMatchObject({ ok: true, message: "The council is saved." });
    const seen = await page("ADMIN", "council");
    for (const words of ["1 Aug 2026 to 31 May 2027", "Sits today", "ZZ MEERA · President", "ZZ Guest · Secretary", "No account here", "Chosen by vote on 30 Jul 2026", "ZZ MEERA, votes: 118, elected; ZZ IMRAN, votes: 97; ZZ Third", "Under the Maharashtra Public Universities Act 2016", "The seat the university draws by lot; NSS volunteer; NCC cadet; Sports; Cultural activities", "* ZZ Guest, Secretary", "ZZ-MEERA, 118", "Name the council of another year"]) expect(seen).toContain(words);
    // "President" says the seat already (30 Dec 2026).
    expect(seen).not.toContain("President · Office bearer");
    const head = await page("PRINCIPAL", "council");
    expect(head).toContain("ZZ IMRAN, votes: 97");
    for (const words of ["Change this council", "Name the council of another year", "Remove this council"]) expect(head).not.toContain(words);
    const student = await page("STUDENT", "council");
    for (const words of ["ZZ MEERA", "ZZ Guest", "1 Aug 2026 to 31 May 2027"]) expect(student).toContain(words);
    for (const words of ["votes", "ZZ Third", "The councils, year by year"]) expect(student).not.toContain(words);
    expect(await page("PRINCIPAL")).toContain("1 Aug 2026 to 31 May 2027");
    // Saved again as the page gave it: nothing changes, nobody is told twice.
    await asDoor("ADMIN", "POST /bulletin/council");
    const [y] = await years();
    expect(await saveCouncilAction(FORM_IDLE, form({ ...boxes, councilId: y!.id, version: y!.version }))).toMatchObject({ ok: true });
    expect((await years())[0]!.version).toBe(y!.version);
    const f = new FormData();
    f.append("councilId", y!.id);
    expect(await removeCouncilAction(FORM_IDLE, f)).toMatchObject({ ok: true });
    expect(await page("STUDENT", "council")).toContain("No student council sits today");
  });

  it("the doors: the office writes, the office and the principal read, the assistant never does", async () => {
    await asDoor("ADMIN", "POST /api/v1/office/council");
    expect((await councilDoor(post({ name: "ZZ Council", members: [{ code: "ZZ-MEERA" }], termFrom: "2026-08-01" }))).status).toBe(422);
    expect((await councilDoor(post({ name: "ZZ Council", members: [{ code: "ZZ-MEERA" }], councilId: "x" }))).status).toBe(422);
    const made = await councilDoor(post({ name: "ZZ Council", members: [{ code: "ZZ-MEERA", role: "President", seat: "NCC" }], ...THIS_YEAR }));
    expect(await made.json()).toMatchObject({ council: { ...THIS_YEAR, members: [{ role: "President", seat: "NCC" }] } });
    const got = c.councilRecordSchema.parse(await (await recordDoor()).json());
    expect(got.years).toHaveLength(1);
    const to = (councilId: string) => removeCouncilDoor(post({}), { params: Promise.resolve({ councilId }) });
    expect((await to("none")).status).toBe(404);
    expect((await to(got.years[0]!.id)).status).toBe(200);
    await asDoor("STUDENT", "GET /api/v1/office/council");
    expect((await recordDoor()).status).toBe(403);
    expect((await councilDoor(post({ name: "ZZ Council", members: [{ code: "ZZ-MEERA" }] }))).status).toBe(403);
    expect(NEVER_DOORS.some((d) => d.path.test("/api/v1/office/council"))).toBe(true);
    // The councils of every year are a college's: at a school the two doors are not there, and the council's own door is.
    await college({ kind: "SCHOOL" });
    await asDoor("ADMIN", "GET /api/v1/office/council");
    expect((await recordDoor()).status).toBe(404);
    await asDoor("ADMIN", "POST /api/v1/office/council/{councilId}/remove");
    expect((await to("none")).status).toBe(404);
    await asDoor("ADMIN", "POST /api/v1/office/council");
    expect((await councilDoor(post({ name: "ZZ Council", members: [{ code: "ZZ-MEERA" }] }))).status).toBe(200);
  });
});

/* An ordinary complaint, step by step -------------------------------------------- */

type Act = z.input<typeof c.grievanceActionSchema>;
const PDF = Buffer.from("%PDF-1.4\n% ZZ complaint\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n");
const pdf = () => new File([PDF], "zz.pdf", { type: "application/pdf" });
const upload = async (who: Who) => {
  const f = await storeFile(pdf());
  stored.push(f.fileId);
  return ticketForStored(people[who].user, f);
};
const complain = async (text = "ZZ The scholarship is not in my ledger.", kind: c.CommitteeKind | string = "FEES", who: Who = "STUDENT") => {
  await as(who, (x) => iqac.fileGrievance(x, { kind: kind as "FEES", text, fileId: null, anonymousToStaff: false }));
  return (await owner.grievance.findFirstOrThrow({ where: { schoolId: ids.college, text }, select: { id: true } })).id;
};
const act = (id: string, action: Act["action"], note: string, more: Partial<Act> = {}, who: Who = "ADMIN") => as(who, (x) => iqac.actOnGrievance(x, id, c.grievanceActionSchema.parse({ action, note, ...more })));
const withdraw = (id: string, note = "", who: Who = "STUDENT") => as(who, (x) => iqac.withdrawMyGrievance(x, id, note));
const add = (id: string, text: string, more: { fileId?: string; answer?: boolean } = {}, who: Who = "STUDENT") => as(who, (x) => iqac.addToMyGrievance(x, id, { text, fileId: more.fileId ?? null, answer: more.answer ?? false }));
const appeal = (id: string, note = "ZZ I do not accept it.", who: Who = "STUDENT") => as(who, (x) => iqac.escalateMyGrievance(x, id, note));
const back = (id: string, stepId: string, who: Who = "STUDENT") => as(who, (x) => iqac.takeBackMyGrievanceStep(x, id, stepId, ""));
const mine = async (id: string, who: Who = "STUDENT") => c.voiceSchema.parse(await as(who, (x) => iqac.myVoice(x))).grievances.find((g) => g.id === id)!;
const onDesk = async (id: string, who: Who = "ADMIN") => c.grievanceDeskSchema.parse(await as(who, (x) => iqac.grievanceDesk(x))).items.find((g) => g.id === id)!;
const row = (id: string) => owner.grievance.findUniqueOrThrow({ where: { id } });
const stepsAre = (g: { steps?: c.GrievanceStepView[] }) => g.steps!.map((s) => [s.decision ? "DECISION" : s.code, s.on, s.note]);
const told = async (who: Who) => (await owner.notification.findMany({ where: { userId: people[who].user }, orderBy: { createdAt: "asc" }, select: { titleKey: true } })).map((n) => n.titleKey);
const zone = "Asia/Kolkata";
const inTime = async () => as("ADMIN", () => settledInTime({ schoolId: ids.college, zone, now: new Date() }, { gte: new Date("2026-06-01T00:00:00Z"), lt: new Date("2027-06-01T00:00:00Z") }));

describe("a student and an ordinary complaint", () => {
  it("withdrawn once however often it is pressed, it waits for nobody and is no late one; it opens again until the day the committee had", async () => {
    const id = await complain();
    const { dueOn } = await row(id);
    expect(dueOn).toBe("2027-01-11");
    at("2026-12-28");
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    await Promise.all([withdraw(id, "ZZ We talked."), withdraw(id, "ZZ We talked.")]);
    expect(await owner.grievanceStep.count({ where: { grievanceId: id } })).toBe(1);
    for (const who of ["ADMIN", "PRINCIPAL"] as const) expect(await told(who)).toEqual(["iqac.notifyGrievanceWithdrawn"]);
    // An installed phone knows four states, so it is sent as decided with its day beside it.
    expect(await mine(id)).toMatchObject({ status: "RESOLVED", withdrawnOn: "2026-12-28", overdue: false, open: false, mayAppeal: false, steps: [{ code: "WITHDRAWN", note: "ZZ We talked.", canTakeBack: true }] });
    expect(await refusal(act(id, "RESOLVE", "ZZ late"))).toBe("iqac.refuseWithdrawn");
    expect(await refusal(act(id, "ESCALATE", "ZZ late"))).toBe("iqac.refuseWithdrawn");
    expect(await refusal(add(id, "ZZ more"))).toBe("iqac.refuseWithdrawn");
    expect(await refusal(appeal(id))).toBe("iqac.refuseWithdrawn");
    expect((await as("ADMIN", (x) => iqac.grievanceDesk(x, "2026-12"))).summary).toMatchObject({ filed: 1, withdrawn: 1, resolved: 0, open: 0, overdue: 0 });
    at("2027-02-01");
    expect(await as("ADMIN", () => openComplaints({ schoolId: ids.college, zone, now: new Date() }, "WHOLE"))).toEqual({ open: 0, late: 0 });
    // Withdrawn inside its days: neither in time nor late, so NAAC's nine in ten do not count it.
    expect(await inTime()).toEqual({ filed: 1, judged: 0, inTime: 0 });
    const step = (await mine(id)).steps![0]!;
    expect(step.canTakeBack).toBe(false);
    expect(await refusal(back(id, step.id!))).toBe("iqac.refuseReopenLate");
    at(dueOn);
    await back(id, step.id!);
    expect(await mine(id)).toMatchObject({ status: "OPEN", withdrawnOn: null, open: true });
    expect(await told("ADMIN")).toEqual(["iqac.notifyGrievanceWithdrawn", "iqac.notifyGrievanceReopened"]);
    // Withdrawn after its day: it had been late, and stays so in the count.
    at("2027-01-12");
    await withdraw(id);
    expect(await inTime()).toEqual({ filed: 1, judged: 1, inTime: 0 });
  });

  it("adds facts and a paper, answers the office's question, and each is kept once; nothing after the decision", async () => {
    const id = await complain();
    const fileId = await upload("STUDENT");
    await Promise.all([add(id, "ZZ The receipt.", { fileId }), add(id, "ZZ The receipt.", { fileId: await upload("STUDENT") })]);
    expect((await mine(id)).steps).toMatchObject([{ code: "ADDED", side: "STUDENT", paper: true, note: "ZZ The receipt." }]);
    // Somebody else's upload is no paper of this student's.
    expect(await refusal(add(id, "ZZ another", { fileId: await upload("MEERA") }))).toBe("iqac.refuseFile");
    expect(await refusal(act(id, "ASK", "ZZ Which term?", { on: "2026-12-23" }))).toBe("iqac.refuseAnswerPast");
    await act(id, "ASK", "ZZ Which term?", { on: "2026-12-30" });
    expect(await mine(id)).toMatchObject({ question: { text: "ZZ Which term?", answerBy: "2026-12-30" }, status: "OPEN" });
    await add(id, "ZZ The second.", { answer: true });
    expect(await mine(id)).toMatchObject({ question: null, steps: [{ code: "ADDED" }, { code: "ASKED", canTakeBack: false }, { code: "ANSWERED", note: "ZZ The second.", canTakeBack: true }] });
    expect(await told("STUDENT")).toEqual(["iqac.notifyGrievanceAsked"]);
    expect(await told("ADMIN")).toEqual(["iqac.notifyGrievanceTitle", "iqac.notifyGrievanceAdded", "iqac.notifyGrievanceAnswered"]);
    // Nobody else's, by its number or by their role.
    expect(await Promise.all([withdraw(id, "", "MEERA"), add(id, "ZZ x", {}, "MEERA"), appeal(id, "ZZ x", "MEERA")].map(refusal))).toEqual(Array(3).fill("iqac.refuseNoItem"));
    for (const who of ["ADMIN", "PROF", "IQAC"] as const) expect(await refusal(withdraw(id, "", who))).not.toBe("taken");
    expect(await refusal(act(id, "ACKNOWLEDGE", "ZZ x", {}, "FARADMIN"))).toBe("iqac.refuseNoItem");
    expect(await refusal(act(id, "ACKNOWLEDGE", "ZZ x", {}, "IQAC"))).not.toBe("taken");
    await act(id, "RESOLVE", "ZZ Paid.");
    expect(await refusal(add(id, "ZZ more"))).toBe("iqac.refuseAddDecided");
    expect(await refusal(withdraw(id))).toBe("iqac.refuseWithdrawDecided");
    // The page was open before the decision: the student cannot take the decision back first, so the refusal does not ask it.
    const { steps } = await mine(id);
    for (const code of ["ADDED", "ANSWERED"]) expect([code, await refusal(back(id, steps!.find((s) => s.code === code)!.id!))]).toEqual([code, "iqac.refuseTakeBackDecided"]);
    // Nor is a student who has appealed told to enter the order.
    await appeal(id);
    expect(await refusal(add(id, "ZZ more"))).toBe("iqac.refuseWithdrawAppealed");
    expect(await refusal(back(id, steps!.find((s) => s.code === "ADDED")!.id!))).toBe("iqac.refuseWithdrawAppealed");
    // The log holds the kind of step and no word of it.
    const log = await owner.auditLog.findMany({ where: { schoolId: ids.college, targetId: id }, select: { action: true, meta: true } });
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["iqac.grievance.add", "iqac.grievance.answer", "iqac.grievance.ask"]));
    expect(JSON.stringify(log)).not.toMatch(/ZZ/);
  });

  it("a paper forgotten the first time comes with the same words, a question with another day, and both are kept", async () => {
    const id = await complain();
    await add(id, "ZZ The receipt.");
    await add(id, "ZZ The receipt.", { fileId: await upload("STUDENT") });
    await add(id, "ZZ The receipt.");
    expect((await mine(id)).steps!.map((s) => s.paper)).toEqual([false, true]);
    for (const on of ["2026-12-30", "2027-01-04", "2027-01-04"]) await act(id, "ASK", "ZZ Which term?", { on });
    expect((await mine(id)).steps!.flatMap((s) => (s.code === "ASKED" ? [s.forOn] : []))).toEqual(["2026-12-30", "2027-01-04"]);
    expect((await mine(id)).question).toMatchObject({ answerBy: "2027-01-04" });
  });

  it("harassment and ragging are never worked by steps", async () => {
    for (const kind of ["HARASSMENT", "RAGGING"]) {
      const { id } = await owner.grievance.create({ data: { schoolId: ids.college, byMembershipId: people.STUDENT.membership, kind, committeeKind: "ICC", text: "ZZ words", dueOn: "2027-01-11" } });
      expect(await refusal(withdraw(id))).toBe("iqac.refuseStepOfCase");
      expect(await refusal(add(id, "ZZ more"))).toBe("iqac.refuseStepOfCase");
      expect(await refusal(act(id, "ASK", "ZZ what?"))).toBe("voiceCase.refuseDesk");
      expect(await owner.grievanceStep.count({ where: { grievanceId: id } })).toBe(0);
      expect((await mine(id)).steps).toBeUndefined();
      expect((await onDesk(id)).steps).toBeUndefined();
    }
  });

  it("the same words sent twice are one complaint, with the first paper", async () => {
    const send = async (fileId: string | null) => as("STUDENT", (x) => iqac.fileGrievance(x, { kind: "FEES", text: "ZZ sent twice over", fileId, anonymousToStaff: false }));
    await Promise.all([send(await upload("STUDENT")), send(await upload("STUDENT"))]);
    expect(await owner.grievance.count({ where: { schoolId: ids.college } })).toBe(1);
    expect(await told("ADMIN")).toEqual(["iqac.notifyGrievanceTitle"]);
  });
});

describe("what the college writes on a complaint", () => {
  it("every reply stays with its day, the first of an older complaint too", async () => {
    const id = await complain();
    at("2026-12-26");
    await act(id, "ACKNOWLEDGE", "ZZ We are asking the bank.");
    at("2026-12-29");
    await act(id, "ACKNOWLEDGE", "ZZ The bank has answered.", {}, "PRINCIPAL");
    at("2027-01-02");
    await Promise.all([act(id, "RESOLVE", "ZZ It is in your ledger."), act(id, "RESOLVE", "ZZ It is in your ledger.")]);
    const g = await mine(id);
    expect(stepsAre(g)).toEqual([["REPLY", "2026-12-26", "ZZ We are asking the bank."], ["REPLY", "2026-12-29", "ZZ The bank has answered."], ["DECISION", "2027-01-02", "ZZ It is in your ledger."]]);
    expect(g).toMatchObject({ response: "ZZ It is in your ledger.", status: "RESOLVED", appealBy: "2027-01-17", mayAppeal: true });
    expect((await row(id)).acknowledgedAt?.toISOString()).toBe("2026-12-26T04:30:00.000Z");
    expect(await told("STUDENT")).toEqual(["iqac.notifyGrievanceAck", "iqac.notifyGrievanceReply", "iqac.notifyGrievanceResolved"]);
    expect(await refusal(act(id, "ACKNOWLEDGE", "ZZ again"))).toBe("iqac.refuseGrievanceClosed");
    // From before the steps: the first reply stands in the complaint's own column alone, and the decision does not wipe it out.
    const old = (await owner.grievance.create({ data: { schoolId: ids.college, byMembershipId: people.STUDENT.membership, kind: "HOSTEL", text: "ZZ old", dueOn: "2027-01-11", status: "ACKNOWLEDGED", response: "ZZ first words", acknowledgedAt: new Date("2026-12-20T06:00:00Z"), decidedByUserId: people.ADMIN.user, filedAt: new Date("2026-12-19T06:00:00Z") } })).id;
    expect(stepsAre(await mine(old))).toEqual([["REPLY", "2026-12-20", "ZZ first words"]]);
    await act(old, "RESOLVE", "ZZ last words");
    expect(stepsAre(await onDesk(old))).toEqual([["REPLY", "2026-12-20", "ZZ first words"], ["DECISION", "2027-01-02", "ZZ last words"]]);
  });

  it("a wrong decision is taken back with a reason, its words are gone, and it stays once a report that counts it is signed", async () => {
    const id = await complain();
    await act(id, "ACKNOWLEDGE", "ZZ We are looking.");
    await act(id, "RESOLVE", "ZZ Meant for another.");
    const decision = (await onDesk(id)).steps!.at(-1)!;
    expect(decision).toMatchObject({ decision: true, canTakeBack: true });
    // The report made since the decision counts it.
    at("2026-12-24", "12:00");
    const filing = await owner.collegeFiling.create({ data: { schoolId: ids.college, kind: "AQAR", year: 2026, status: "SIGNED_OFF", format: "PDF", body: "{}", hash: "zz" } });
    expect(await refusal(act(id, "TAKE_BACK", "ZZ wrong student", { stepId: decision.id! }))).toBe("iqac.refuseDecisionCounted");
    await owner.collegeFiling.delete({ where: { id: filing.id } });
    expect(await refusal(back(id, decision.id!))).toBe("iqac.refuseNoItem");
    await act(id, "TAKE_BACK", "ZZ wrong student", { stepId: decision.id! });
    const g = await mine(id);
    expect(g).toMatchObject({ status: "ACKNOWLEDGED", response: "ZZ We are looking.", open: true, appealBy: null });
    expect(g.steps!.at(-1)).toMatchObject({ note: "", decision: false, struck: { on: TODAY, reason: "ZZ wrong student" }, canTakeBack: false });
    expect(await row(id)).toMatchObject({ resolvedAt: null });
    expect(await told("STUDENT")).toEqual(["iqac.notifyGrievanceAck", "iqac.notifyGrievanceResolved", "iqac.notifyStepTakenBack"]);
  });

  it("nobody decides on words they have not seen, and of a withdrawal and a decision at once one stands", async () => {
    const id = await complain();
    const { version } = await onDesk(id);
    await add(id, "ZZ It was the second term.");
    expect(await refusal(act(id, "RESOLVE", "ZZ No fault found.", { version }))).toBe("iqac.refuseGrievanceChanged");
    const both = await Promise.all([refusal(act(id, "RESOLVE", "ZZ Found.")), refusal(withdraw(id))]);
    expect(both.filter((r) => r === "taken")).toHaveLength(1);
    const two = await complain("ZZ two offices at once");
    expect((await Promise.all([refusal(act(two, "RESOLVE", "ZZ one", {}, "ADMIN")), refusal(act(two, "RESOLVE", "ZZ other", {}, "PRINCIPAL"))])).sort()).toEqual(["iqac.refuseGrievanceClosed", "taken"]);
  });

  it("a step's paper is opened at its own door by the office, the head and its student alone", async () => {
    const id = await complain();
    const fileId = await upload("STUDENT");
    await add(id, "ZZ The receipt.", { fileId });
    const step = (await mine(id)).steps![0]!;
    const open = async (who: Who, of = id) => {
      await asDoor(who, "GET /api/v1/voice/grievances/x/steps/x/paper");
      return paperDoor(new Request("http://localhost/x"), { params: Promise.resolve({ grievanceId: of, stepId: step.id! }) });
    };
    for (const who of ["ADMIN", "PRINCIPAL", "STUDENT"] as const) {
      const got = await open(who);
      expect([who, got.status, got.headers.get("cache-control")]).toEqual([who, 200, "no-store"]);
      expect(Buffer.from(await got.arrayBuffer()).equals(PDF)).toBe(true);
    }
    for (const who of ["MEERA", "FARADMIN"] as const) expect([who, (await open(who)).status]).toEqual([who, 404]);
    // The door names every role a member of the grievance committee may have; the cell's post opens nothing.
    expect((await open("IQAC")).status).toBe(404);
    expect(await onDesk(id, "IQAC")).toMatchObject({ steps: [{ note: "ZZ The receipt.", paper: false, canTakeBack: false }] });
    expect(await as("ADMIN", (x) => authorizeFileRead(fileId, x))).toMatchObject({ allowed: false });
    // Taken back: the day stays, the words and the paper are nobody's.
    await back(id, step.id!);
    expect((await open("ADMIN")).status).toBe(404);
    expect((await onDesk(id)).steps).toMatchObject([{ code: "ADDED", note: "", paper: false, struck: { reason: "" } }]);
    expect(await told("ADMIN")).toContain("iqac.notifyWordsTakenBack");
  });
});

describe("the appeal to the Ombudsperson", () => {
  it("fifteen days from the decision, the last one counted; after them the office may still send it", async () => {
    const id = await complain();
    expect(await refusal(appeal(id))).toBe("iqac.refuseEscalateEarly");
    await act(id, "RESOLVE", "ZZ Nothing is owed.");
    at("2027-01-09");
    expect(await mine(id)).toMatchObject({ appealBy: "2027-01-08", mayAppeal: false });
    expect(await refusal(appeal(id))).toBe("iqac.refuseAppealLate");
    at("2027-01-08", "23:30");
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    await Promise.all([appeal(id), appeal(id)]);
    for (const who of ["ADMIN", "PRINCIPAL"] as const) expect(await told(who)).toEqual(["iqac.notifyGrievanceAppealed"]);
    expect(await mine(id)).toMatchObject({ status: "ESCALATED", overdue: false, appeal: { dueOn: "2027-02-07", late: false, orderOn: null, compliedOn: null } });
    // Decided in time, and the appeal does not make it late.
    expect(await inTime()).toEqual({ filed: 1, judged: 1, inTime: 1 });
    // Pressed by mistake: it goes back to where it stood while nobody has heard it.
    await back(id, (await mine(id)).steps!.at(-1)!.id!);
    expect(await row(id)).toMatchObject({ status: "RESOLVED", escalatedAt: null, ombudspersonNote: "" });
    at("2027-01-20");
    await act(id, "ESCALATE", "ZZ Sent at the student's wish.");
    expect((await mine(id)).steps!.at(-1)).toMatchObject({ code: "APPEAL", side: "COLLEGE", canTakeBack: false });
    // One nobody decided may be appealed however long after its day.
    const late = await complain("ZZ never answered");
    at("2027-05-03");
    expect((await mine(late)).mayAppeal).toBe(true);
    expect(await refusal(appeal(late))).toBe("taken");
  });

  it("the office types the hearing, the order and what was carried out, in that order; thirty days are the Ombudsperson's aim", async () => {
    const id = await complain();
    await act(id, "RESOLVE", "ZZ Nothing is owed.");
    expect(await refusal(act(id, "APPEAL_ORDER", "ZZ x", { on: TODAY }))).toBe("iqac.refuseNoAppeal");
    at("2026-12-28");
    await appeal(id);
    expect(await refusal(act(id, "RESOLVE", "ZZ x"))).toBe("iqac.refuseWithOmbudsperson");
    expect(await refusal(act(id, "COMPLIED", "ZZ x", { on: "2026-12-28" }))).toBe("iqac.refuseNoOrder");
    expect(await refusal(act(id, "APPEAL_HEARING", "ZZ x"))).toBe("refusal.required");
    expect(await refusal(act(id, "APPEAL_HEARING", "ZZ x", { on: "2026-12-27" }))).toBe("iqac.refuseBeforeAppeal");
    await act(id, "APPEAL_HEARING", "ZZ Room 4 of the university.", { on: "2027-01-12", time: "11:30" });
    expect((await mine(id)).steps!.at(-1)).toMatchObject({ code: "APPEAL_HEARING", forOn: "2027-01-12", forTime: "11:30", note: "ZZ Room 4 of the university.", canTakeBack: false });
    // A second hearing in the same words is another day, and the same one sent again is not.
    await act(id, "APPEAL_HEARING", "ZZ Room 4 of the university.", { on: "2027-01-19", time: "11:30" });
    await act(id, "APPEAL_HEARING", "ZZ Room 4 of the university.", { on: "2027-01-19", time: "11:30" });
    expect((await mine(id)).steps!.filter((s) => s.code === "APPEAL_HEARING").map((s) => s.forOn)).toEqual(["2027-01-12", "2027-01-19"]);
    // Once it is heard, the appeal is taken back by nobody here.
    expect(await refusal(back(id, (await mine(id)).steps!.find((s) => s.code === "APPEAL")!.id!))).toBe("iqac.refuseTakeBack");
    at("2027-01-27");
    expect((await onDesk(id)).appeal).toMatchObject({ dueOn: "2027-01-27", late: false });
    at("2027-01-28");
    expect((await onDesk(id)).appeal).toMatchObject({ late: true });
    expect(await refusal(act(id, "APPEAL_ORDER", "ZZ x", { on: "2027-01-29" }))).toBe("approvals.refuseAhead");
    await act(id, "APPEAL_ORDER", "ZZ Pay it back.", { on: "2027-01-25", fileId: await upload("ADMIN") });
    expect(await mine(id)).toMatchObject({ status: "ESCALATED", appeal: { orderOn: "2027-01-25", late: false, compliedOn: null } });
    expect((await mine(id)).steps!.at(-1)).toMatchObject({ code: "APPEAL_ORDER", paper: true, note: "ZZ Pay it back." });
    expect(await refusal(act(id, "APPEAL_ORDER", "ZZ y", { on: "2027-01-26" }))).toBe("iqac.refuseOrderStands");
    expect(await refusal(act(id, "COMPLIED", "ZZ y", { on: "2027-01-24" }))).toBe("iqac.refuseBeforeOrder");
    const order = (await onDesk(id)).steps!.at(-1)!;
    await act(id, "COMPLIED", "ZZ Paid back.", { on: "2027-01-28" });
    expect(await refusal(act(id, "COMPLIED", "ZZ Again.", { on: "2027-01-28" }))).toBe("iqac.refuseCompliedAlready");
    expect(await refusal(act(id, "TAKE_BACK", "ZZ typed wrong", { stepId: order.id! }))).toBe("iqac.refuseTakeBack");
    expect((await mine(id)).appeal).toMatchObject({ compliedOn: "2027-01-28" });
    expect(await told("STUDENT")).toEqual(["iqac.notifyGrievanceResolved", "iqac.notifyAppealHearing", "iqac.notifyAppealHearing", "iqac.notifyAppealOrder", "iqac.notifyAppealComplied"]);
    // One sent there before the steps were kept is followed the same way.
    const old = (await owner.grievance.create({ data: { schoolId: ids.college, byMembershipId: people.STUDENT.membership, kind: "HOSTEL", text: "ZZ old", dueOn: "2026-12-01", status: "ESCALATED", escalatedAt: new Date("2026-12-10T06:00:00Z"), ombudspersonNote: "ZZ why", filedAt: new Date("2026-11-10T06:00:00Z") } })).id;
    expect(await mine(old)).toMatchObject({ appeal: { dueOn: "2027-01-09", late: true }, steps: [{ id: null, code: "APPEAL", on: "2026-12-10", note: "ZZ why" }] });
    expect(await refusal(act(old, "APPEAL_ORDER", "ZZ Dismissed.", { on: "2027-01-05" }))).toBe("taken");
  });

  it("the office or the head types who the Ombudsperson is, an older page overwrites nothing, and students read it", async () => {
    const save = (more: Partial<z.input<typeof c.ombudspersonSaveSchema>> = {}, who: Who = "ADMIN") => as(who, (x) => iqac.saveOmbudsperson(x, c.ombudspersonSaveSchema.parse({ name: "ZZ Dr Rao", contact: "ombuds@zz.invalid", university: "ZZ University", ...more })));
    expect(await as("STUDENT", async (x) => (await iqac.myVoice(x) as { ombudsperson?: unknown }).ombudsperson)).toBeNull();
    expect(await refusal(save({ contact: "" }))).toBe("refusal.required");
    expect(await refusal(save({ termFrom: "2026-07-01", termTo: "2026-06-30" }))).toBe("iqac.refuseTermOrder");
    for (const who of ["IQAC", "STUDENT", "PROF"] as const) expect(await refusal(save({}, who))).not.toBe("taken");
    const first = await save({ termTo: "2027-06-30" });
    expect(first.ombudsperson).toEqual({ name: "ZZ Dr Rao", contact: "ombuds@zz.invalid", university: "ZZ University", termFrom: null, termTo: "2027-06-30" });
    await save({ name: "ZZ Dr Iyer", version: first.version }, "PRINCIPAL");
    expect(await refusal(save({ name: "ZZ Dr Rao", contact: "x@zz.invalid", version: first.version }))).toBe("iqac.refuseOmbudspersonChanged");
    // The dial that stands in the same row is not touched.
    expect(await owner.collegeOfficeSettings.findUniqueOrThrow({ where: { schoolId: ids.college } })).toMatchObject({ concessionLimitPaise: 500000 });
    expect(await as("STUDENT", async (x) => (await iqac.myVoice(x) as { ombudsperson?: unknown }).ombudsperson)).toMatchObject({ name: "ZZ Dr Iyer", termTo: null });
    expect((await save({ name: "", contact: "", university: "" })).ombudsperson).toBeNull();
  });
});

describe("the complaints on the pages, their forms and the doors", () => {
  const voicePage = async (who: Who) => {
    await asDoor(who, who === "STUDENT" ? "GET /student/voice" : "GET /iqac/grievances");
    const el = await (who === "STUDENT" ? StudentVoicePage : GrievancesPage)({ searchParams: Promise.resolve({}) });
    return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, el))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
  };
  const form = (fields: Record<string, string>, file?: File) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); if (file) f.append("file", file); return f; };

  it("a student files, adds, answers, withdraws and appeals on their page, and the office works it on its own", async () => {
    await asDoor("STUDENT", "POST /student/voice");
    expect(await fileGrievanceAction(FORM_IDLE, form({ kind: "FEES", text: "ZZ from the page itself", noneOfThese: "on" }, pdf()))).toMatchObject({ ok: true });
    const g = await owner.grievance.findFirstOrThrow({ where: { schoolId: ids.college } });
    stored.push(g.fileId!);
    const id = g.id;
    expect(await addToGrievanceAction(FORM_IDLE, form({ grievanceId: id, text: "ZZ my receipt" }, pdf()))).toMatchObject({ ok: true, message: "Sent, and the office is told." });
    stored.push((await owner.grievanceStep.findFirstOrThrow({ where: { grievanceId: id } })).fileId!);
    let seen = await voicePage("STUDENT");
    for (const words of ["Added to the complaint · 24 Dec 2026", "ZZ my receipt", "Open the paper", "Add facts or a paper", "Withdraw this complaint", "You can open it again until 11 Jan 2027", "The college has not entered the Ombudsperson's name yet"]) expect(seen).toContain(words);
    for (const words of ["You may appeal", "The college waits"]) expect(seen).not.toContain(words);

    let desk = await voicePage("ADMIN");
    for (const words of ["Enter the Ombudsperson's name: without it", "Ask the student a question", "Acknowledge", "Withdrawn", "ZZ my receipt"]) expect(desk).toContain(words);
    const { version } = await onDesk(id);
    await asDoor("ADMIN", "POST /iqac/grievances");
    expect(await actGrievanceAction(FORM_IDLE, form({ grievanceId: id, action: "ASK", note: "ZZ Which term?", on: "2026-12-20", version: version! }))).toMatchObject({ ok: false, field: "on", values: { note: "ZZ Which term?" } });
    expect(await actGrievanceAction(FORM_IDLE, form({ grievanceId: id, action: "ASK", note: "ZZ Which term?", on: "2026-12-30", version: version! }))).toMatchObject({ ok: true });
    expect(await saveOmbudspersonAction(FORM_IDLE, form({ name: "ZZ Dr Rao", contact: "", university: "ZZ University" }))).toMatchObject({ ok: false, field: "contact" });
    expect(await saveOmbudspersonAction(FORM_IDLE, form({ name: "ZZ Dr Rao", contact: "ombuds@zz.invalid", university: "ZZ University", termTo: "2026-12-01" }))).toMatchObject({ ok: true });
    seen = await voicePage("STUDENT");
    for (const words of ["The college waits for an answer by 30 Dec 2026", "Send the answer", "ZZ Dr Rao, ZZ University", "This term ended on 1 Dec 2026"]) expect(seen).toContain(words);

    await asDoor("ADMIN", "POST /iqac/grievances");
    expect(await actGrievanceAction(FORM_IDLE, form({ grievanceId: id, action: "RESOLVE", note: "ZZ Nothing is owed." }))).toMatchObject({ ok: true });
    seen = await voicePage("STUDENT");
    for (const words of ["The decision · 24 Dec 2026", "You may appeal to the Ombudsperson until 8 Jan 2027"]) expect(seen).toContain(words);
    for (const words of ["Add facts or a paper", "Withdraw this complaint"]) expect(seen).not.toContain(words);
    await asDoor("STUDENT", "POST /student/voice");
    expect(await escalateGrievanceAction(FORM_IDLE, form({ grievanceId: id, note: "ZZ It is owed." }))).toMatchObject({ ok: true });
    desk = await voicePage("ADMIN");
    for (const words of ["Appeal to the Ombudsperson · 24 Dec 2026", "The Ombudsperson aims to decide by 23 Jan 2027", "Enter a hearing", "Enter the order", "With the Ombudsperson"]) expect(desk).toContain(words);
    expect(desk).not.toContain("Enter that the order is carried out");
    const cell = await voicePage("IQAC");
    expect(cell).toContain("ZZ my receipt");
    for (const words of ["Enter the order", "Open the paper", "Take this back", "Ask the student a question"]) expect(cell).not.toContain(words);
    await asDoor("ADMIN", "POST /iqac/grievances");
    expect(await actGrievanceAction(FORM_IDLE, form({ grievanceId: id, action: "APPEAL_ORDER", note: "ZZ Pay it.", on: TODAY }))).toMatchObject({ ok: true });
    desk = await voicePage("ADMIN");
    for (const words of ["The Ombudsperson decided on 24 Dec 2026", "Enter that the order is carried out", "Decided by the Ombudsperson"]) expect(desk).toContain(words);

    const other = await complain("ZZ settled by a talk");
    await asDoor("STUDENT", "POST /student/voice");
    expect(await withdrawGrievanceAction(FORM_IDLE, form({ grievanceId: other, note: "" }))).toMatchObject({ ok: true });
    seen = await voicePage("STUDENT");
    for (const words of ["Complaint withdrawn", "Open it again"]) expect(seen).toContain(words);
    const step = (await mine(other)).steps![0]!.id!;
    await asDoor("STUDENT", "POST /student/voice");
    expect(await takeBackGrievanceStepAction(FORM_IDLE, form({ grievanceId: other, stepId: step }))).toMatchObject({ ok: true });
    expect((await mine(other)).open).toBe(true);
  });

  it("the doors do the same, each for its own role, and the assistant reads none of them", async () => {
    const id = await complain();
    const at_ = { params: Promise.resolve({ grievanceId: id }) };
    await asDoor("STUDENT", "POST /api/v1/voice/grievances/x/add");
    expect((await addDoor(post({}), at_)).status).toBe(422);
    const added = c.voiceSchema.parse(await (await addDoor(post({ text: "ZZ by the phone" }), at_)).json());
    const stepId = added.grievances[0]!.steps![0]!.id!;
    expect((await takeBackDoor(post({}), at_)).status).toBe(422);
    expect((await takeBackDoor(post({ stepId }), at_)).status).toBe(200);
    expect((await withdrawDoor(post({}), at_)).status).toBe(200);
    expect(c.voiceSchema.parse(await (await voiceDoor()).json()).grievances[0]).toMatchObject({ status: "RESOLVED", withdrawnOn: TODAY });
    expect((await actDoor(post({ action: "ASK", note: "ZZ" }), at_)).status).toBe(403);
    await asDoor("ADMIN", "POST /api/v1/iqac/grievances/x");
    expect((await actDoor(post({ action: "ASK", note: "ZZ" }), at_)).status).toBe(409);
    expect((await withdrawDoor(post({}), at_)).status).toBe(403);
    expect((await ombudspersonDoor(post({}))).status).toBe(422);
    expect((await ombudspersonDoor(post({ name: "ZZ Dr Rao", contact: "x@zz.invalid", university: "ZZ U" }))).status).toBe(200);
    for (const path of ["/api/v1/voice", "/api/v1/iqac/grievances", `/api/v1/voice/grievances/${id}/steps/x/paper`]) expect(NEVER_DOORS.some((d) => d.path.test(path))).toBe(true);
  });
});

/* The grievance committee works a complaint itself ------------------------------- */

const YEAR = { joinedOn: "2026-07-01", termEndsOn: "2028-06-30" };
type BenchAct = z.input<typeof c.grievanceBenchActionSchema>;
const confirmSeat = async (id: string, who: Who, by: Who = "PRINCIPAL") => {
  const { memberId } = await member(id, `ZZ ${who}`);
  return as(by, (x) => iqac.confirmMember(x, id, memberId!));
};
/** A grievance committee of these people, each seat confirmed. */
const seat = async (...who: Who[]) => {
  const id = await make("GRIEVANCE");
  for (const [i, w] of who.entries()) {
    await pick(id, w, i === 0 ? "CHAIR" : "TEACHER", YEAR);
    await confirmSeat(id, w);
  }
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  return id;
};
/** A complaint whose student said whom it is about; nobody where no name is given. */
const about = async (names: Who[] = [], more: Partial<z.input<typeof c.grievanceFileSchema>> = {}, text = "ZZ My papers are held back.") => {
  await as("STUDENT", (x) => iqac.fileGrievance(x, c.grievanceFileSchema.parse({ kind: "FEES", text, about: names.map((n) => ({ membershipId: people[n].membership, name: "" })), noneOfThese: names.length === 0, ...more })));
  return (await owner.grievance.findFirstOrThrow({ where: { schoolId: ids.college, text }, select: { id: true } })).id;
};
const bench = async (who: Who) => c.grievanceBenchSchema.parse(await as(who, (x) => grievanceBench(x)));
const before = async (id: string, who: Who = "PROF") => (await bench(who)).items.find((g) => g.id === id);
const sit = (id: string, action: BenchAct["action"], note: string, more: Partial<BenchAct> = {}, who: Who = "PROF") => as(who, (x) => workAsCommittee(x, id, c.grievanceBenchActionSchema.parse({ action, note, ...more })));
const seats = async (id: string, ...who: string[]) => Promise.all(who.map(async (w) => (await member(id, `ZZ ${w}`)).memberId!));

describe("the grievance committee reads and decides a complaint", () => {
  it("a seat opens the complaints once the principal has confirmed it, for a term with an end, and closes the minute it ends", async () => {
    const committee = await make("GRIEVANCE");
    const id = await about();
    await pick(committee, "PROF", "CHAIR", { joinedOn: "2026-07-01" });
    expect((await one(committee, "PRINCIPAL")).members[0]).toMatchObject({ confirmed: false });
    expect(await refusal(bench("PROF"))).toBe("access.entryNotFound");
    expect(await refusal(confirmSeat(committee, "PROF"))).toBe("iqac.refuseConfirmNoLastDay");
    await correct(committee, "ZZ PROF", { termEndsOn: "2027-06-30" });
    expect(await refusal(confirmSeat(committee, "PROF", "ADMIN"))).not.toBe("taken");
    await confirmSeat(committee, "PROF");
    expect(await told("PROF")).toEqual(["iqac.notifySeatGiven", "iqac.notifySeatConfirmed"]);
    expect((await before(id))?.text).toBe("ZZ My papers are held back.");
    // A longer term than the one confirmed waits for the principal again; a shorter one does not.
    await correct(committee, "ZZ PROF", { termEndsOn: "2027-03-31" });
    expect(await refusal(bench("PROF"))).toBe("taken");
    await correct(committee, "ZZ PROF", { termEndsOn: "2028-06-30" });
    expect(await refusal(bench("PROF"))).toBe("access.entryNotFound");
    await confirmSeat(committee, "PROF");
    // Confirmed, the seat stays on record: it ends, and is not taken off.
    const { memberId } = await member(committee, "ZZ PROF");
    expect(await refusal(as("ADMIN", (x) => iqac.removeCommitteeMember(x, committee, memberId!)))).toBe("iqac.refuseTakeOffSat");
    expect(await refusal(as("ADMIN", (x) => iqac.removeCommittee(x, committee)))).toBe("iqac.refuseCommitteeOnRecord");
    at("2028-07-01");
    expect(await refusal(bench("PROF"))).toBe("access.entryNotFound");
    at(TODAY);
    await as("ADMIN", (x) => iqac.memberLeft(x, committee, memberId!));
    expect(await refusal(bench("PROF"))).toBe("access.entryNotFound");
    expect(await refusal(sit(id, "ASK", "ZZ Which?"))).toBe("access.entryNotFound");
  });

  it("from the complaint to the report: comments, a question, a hearing told to all, who sat, and the student's copy", async () => {
    const committee = await seat("PROF", "ASHA", "RAVI");
    await pick(committee, "ZZ Student member", "STUDENT", YEAR);
    const id = await about();
    for (const who of ["PROF", "ASHA", "RAVI", "ADMIN", "PRINCIPAL"] as const) expect(await told(who)).toEqual(["iqac.notifyGrievanceTitle"]);
    // The office and the head write to the committee, and do not decide in its place.
    expect(await onDesk(id)).toMatchObject({ committeeSits: true, aboutAsked: true, comments: { dueOn: "2027-01-08", sentOn: null, late: false } });
    for (const who of ["ADMIN", "PRINCIPAL"] as const) expect(await refusal(act(id, "RESOLVE", "ZZ Closed.", {}, who))).toBe("iqac.refuseCommitteeDecides");
    expect(await refusal(act(id, "ESCALATE", "ZZ Take it."))).toBe("iqac.refuseCommitteeHasTime");
    await act(id, "COMMENTS", "ZZ The fees are due.", { fileId: await upload("ADMIN") });
    expect((await before(id))!.comments).toEqual({ dueOn: "2027-01-08", sentOn: TODAY, late: false });
    expect((await mine(id)).steps).toMatchObject([{ code: "COMMENTS", side: "COLLEGE", note: "ZZ The fees are due.", paper: true }]);

    const { version } = (await before(id))!;
    await sit(id, "ASK", "ZZ Which papers?", { on: "2026-12-28", version }, "ASHA");
    expect(await refusal(sit(id, "ASK", "ZZ And when?", { version }))).toBe("iqac.refuseGrievanceChanged");
    expect(await mine(id)).toMatchObject({ question: { text: "ZZ Which papers?" }, committeeSits: true });
    expect((await mine(id)).steps![1]).toMatchObject({ code: "ASKED", side: "COMMITTEE", canTakeBack: false });
    // The office takes back its own steps, and the committee's are not its own.
    expect((await onDesk(id)).steps!.map((s) => s.canTakeBack)).toEqual([true, false]);
    await add(id, "ZZ The migration certificate.", { answer: true });
    expect(await told("PROF")).toEqual(["iqac.notifyGrievanceTitle", "iqac.notifyGrievanceComments", "iqac.notifyGrievanceAnswered"]);

    expect(await refusal(sit(id, "HEARING_NOTICE", "ZZ Room 4.", { on: "2026-12-29" }))).toBe("refusal.required");
    expect(await refusal(sit(id, "HEARING_NOTICE", "ZZ Room 4.", { on: TODAY, time: "09:00" }))).toBe("iqac.refuseHearingPast");
    await Promise.all([1, 2].map(() => sit(id, "HEARING_NOTICE", "ZZ Room 4.", { on: "2026-12-29", time: "11:30" })));
    expect((await mine(id)).steps!.filter((s) => s.code === "HEARING_NOTICE")).toMatchObject([{ forOn: "2026-12-29", forTime: "11:30", note: "ZZ Room 4." }]);
    expect((await told("STUDENT")).at(-1)).toBe("iqac.notifyHearingYours");
    for (const who of ["ADMIN", "PRINCIPAL", "ASHA"] as const) expect((await told(who)).at(-1)).toBe("iqac.notifyHearingSet");
    expect(await told("PROF")).not.toContain("iqac.notifyHearingSet");
    await as("STUDENT", (x) => iqac.addToMyGrievance(x, id, { text: "ZZ My brother.", fileId: null, answer: false, representative: true }));
    expect((await before(id))!.steps!.at(-1)).toMatchObject({ code: "REPRESENTATIVE", side: "STUDENT", note: "ZZ My brother." });
    expect((await told("RAVI")).at(-1)).toBe("iqac.notifyRepresentative");

    at("2026-12-30");
    const [prof, asha, ravi, student] = await seats(committee, "PROF", "ASHA", "RAVI", "Student member");
    expect((await before(id))!.maySit.map((m) => m.memberId).sort()).toEqual([prof, asha, ravi, student].sort());
    expect(await refusal(sit(id, "HEARING", "ZZ Heard.", { on: "2026-12-31", memberIds: [prof!] }))).toBe("approvals.refuseAhead");
    expect(await refusal(sit(id, "HEARING", "ZZ Heard.", { on: "2026-12-29" }))).toBe("iqac.refuseNobodySat");
    expect(await refusal(sit(id, "HEARING", "ZZ Heard.", { on: "2026-12-29", memberIds: ["cnobody000000000000000001"] }))).toBe("iqac.refuseMayNotSit");
    await sit(id, "HEARING", "ZZ Heard.", { on: "2026-12-29", memberIds: [prof!, asha!] });
    expect((await mine(id)).steps!.at(-1)).toMatchObject({ code: "HEARING", on: "2026-12-29", sat: ["ZZ PROF", "ZZ ASHA"] });

    // Three must sit, and a student member is not one of the three.
    expect(await refusal(sit(id, "REPORT", "ZZ Give the papers.", { memberIds: [prof!, asha!, student!] }))).toBe("iqac.refuseTooFewSat");
    expect((await mine(id)).status).not.toBe("RESOLVED");
    await sit(id, "REPORT", "ZZ Give the papers.", { memberIds: [prof!, asha!, ravi!], fileId: await upload("PROF") });
    const decided = await mine(id);
    expect(decided).toMatchObject({ status: "RESOLVED", response: "ZZ Give the papers.", mayAppeal: true, appealBy: "2027-01-14", open: false });
    expect(decided.steps!.slice(-2)).toMatchObject([{ code: "REPORT", decision: true, paper: true, sat: ["ZZ PROF", "ZZ ASHA", "ZZ RAVI"] }, { code: "COPY_SENT", on: "2026-12-30" }]);
    expect(await before(id)).toMatchObject({ copyOwed: false, status: "RESOLVED" });
    expect((await told("STUDENT")).at(-1)).toBe("iqac.notifyReportYours");
    expect(await inTime()).toMatchObject({ judged: 1, inTime: 1 });
    expect(await refusal(sit(id, "ASK", "ZZ More?"))).toBe("iqac.refuseGrievanceClosed");

    // Taken back it is decided no more, and its copy goes with it.
    const report = (await before(id))!.steps!.find((s) => s.code === "REPORT")!;
    await sit(id, "TAKE_BACK", "ZZ The wrong paper.", { stepId: report.id! });
    expect(await row(id)).toMatchObject({ status: "OPEN", response: "", resolvedAt: null });
    expect((await mine(id)).steps!.slice(-2)).toMatchObject([{ note: "", struck: { reason: "ZZ The wrong paper." } }, { struck: { reason: "ZZ The wrong paper." } }]);
    const log = await owner.auditLog.findMany({ where: { schoolId: ids.college, targetId: id }, select: { action: true, meta: true } });
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["comments", "ask", "hearingNotice", "representative", "heard", "report", "takeBack"].map((x) => `iqac.grievance.${x}`)));
    expect(JSON.stringify(log)).not.toMatch(/ZZ/);
  });

  it("whoever it is about, the office and the head included, finds neither it nor its number, writes nothing and is told nothing", async () => {
    at(TODAY, "09:00");
    const committee = await seat("PROF", "ASHA", "RAVI", "SUNIL");
    at(TODAY);
    const fileId = await upload("STUDENT");
    const id = await about(["ADMIN", "PRINCIPAL", "PROF"], { fileId });
    for (const who of ["ADMIN", "PRINCIPAL", "PROF"] as const) expect(await told(who)).toEqual([]);
    for (const who of ["ASHA", "RAVI", "SUNIL"] as const) expect(await told(who)).toEqual(["iqac.notifyGrievanceTitle"]);
    const g = await row(id);
    for (const who of ["ADMIN", "PRINCIPAL"] as const) {
      const desk = await as(who, (x) => iqac.grievanceDesk(x));
      expect([desk.items, desk.summary.filed, desk.summary.open]).toEqual([[], 0, 0]);
      for (const action of ["ACKNOWLEDGE", "RESOLVE", "COMMENTS", "ASK"] as const) expect(await refusal(act(id, action, "ZZ mine", {}, who))).toBe("iqac.refuseNoItem");
      expect(await as(who, (x) => authorizeFileRead(g.fileId!, x))).toMatchObject({ allowed: false });
    }
    // The log would say who complained: the office reads no row of it there, and of another complaint it does.
    const other = await about([], {}, "ZZ Of the canteen, about nobody.");
    const log = await as("ADMIN", (x) => listAudit(x));
    expect([JSON.stringify(log).includes(id), JSON.stringify(log).includes(other)]).toEqual([false, true]);
    await owner.grievance.delete({ where: { id: other } });
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    expect(await before(id, "PROF")).toBeUndefined();
    expect(await refusal(sit(id, "ASK", "ZZ Who?"))).toBe("iqac.refuseNoItem");
    expect(await as("PROF", (x) => authorizeFileRead(g.fileId!, x))).toMatchObject({ allowed: false });
    expect(await as("ASHA", (x) => authorizeFileRead(g.fileId!, x))).toMatchObject({ allowed: true });
    expect(await as("KIRAN", (x) => authorizeFileRead(g.fileId!, x))).toMatchObject({ allowed: false });
    // The members who may sit are the others, and the cell reads that it is here without a name of those it is about.
    const [prof, asha, ravi, sunil] = await seats(committee, "PROF", "ASHA", "RAVI", "SUNIL");
    expect((await before(id, "ASHA"))!).toMatchObject({ closedTo: ["ZZ ADMIN", "ZZ PRINCIPAL", "ZZ PROF"] });
    expect((await before(id, "ASHA"))!.maySit.map((m) => m.memberId)).not.toContain(prof);
    expect((await onDesk(id, "IQAC")).closedTo).toBeUndefined();
    expect(await refusal(sit(id, "REPORT", "ZZ Done.", { memberIds: [prof!, asha!, ravi!] }, "ASHA"))).toBe("iqac.refuseMayNotSit");
    await add(id, "ZZ more");
    // Nobody it is about chooses who judges it: a member the principal confirms now does not work this one.
    await pick(committee, "KIRAN", "TEACHER", YEAR);
    at(TODAY, "12:00");
    await confirmSeat(committee, "KIRAN");
    expect(await before(id, "KIRAN")).toBeUndefined();
    await sit(id, "REPORT", "ZZ Done.", { memberIds: [asha!, ravi!, sunil!] }, "ASHA");
    for (const who of ["ADMIN", "PRINCIPAL", "PROF"] as const) expect((await told(who)).filter((k) => !k?.startsWith("iqac.notifySeat"))).toEqual([]);
    expect((await mine(id)).status).toBe("RESOLVED");
  });

  it("the person is shut out and not the post: named under one membership, a second post of the same person reads nothing", async () => {
    await seat("ASHA", "RAVI");
    const second = await owner.membership.create({ data: { userId: people.ADMIN.user, schoolId: ids.college, role: "HOD", status: "ACTIVE" }, select: { id: true } });
    try {
      const text = "ZZ The head of department.";
      await as("STUDENT", (x) => iqac.fileGrievance(x, c.grievanceFileSchema.parse({ kind: "ACADEMIC", text, about: [{ membershipId: second.id, name: "" }] })));
      const { id } = await owner.grievance.findFirstOrThrow({ where: { schoolId: ids.college, text } });
      expect(await onDesk(id)).toBeUndefined();
      expect(await refusal(act(id, "ACKNOWLEDGE", "ZZ mine"))).toBe("iqac.refuseNoItem");
      expect(await onDesk(id, "PRINCIPAL")).toMatchObject({ closedTo: ["ZZ ADMIN"] });
    } finally {
      await owner.membership.delete({ where: { id: second.id } });
    }
  });

  it("a complaint whose student was never asked stays with the office until they answer, and is the committee's from then on", async () => {
    await seat("PROF", "ASHA", "RAVI");
    const id = await complain();
    expect(await row(id)).toMatchObject({ againstIdsJson: null });
    expect(await before(id)).toBeUndefined();
    expect(await onDesk(id)).toMatchObject({ aboutAsked: false, committeeSits: false });
    expect(await refusal(act(id, "COMMENTS", "ZZ See here."))).toBe("iqac.refuseAboutNotAsked");
    const asked = c.voiceSchema.parse(await as("STUDENT", (x) => iqac.myVoice(x)));
    expect(asked.grievances[0]!.about).toEqual({ asked: false, membershipIds: [] });
    expect(asked.aboutPeople!.map((p) => [p.name, p.post, p.reads])).toEqual([["ZZ PRINCIPAL", "PRINCIPAL", true], ["ZZ PROF", "COMMITTEE", true], ["ZZ ASHA", "COMMITTEE", true], ["ZZ RAVI", "COMMITTEE", true], ["ZZ ADMIN", "OFFICE", true], ["ZZ IQAC", "CELL", false]]);
    const say = (membershipIds: string[], who: Who = "STUDENT") => as(who, (x) => iqac.sayWhomMyGrievanceIsAbout(x, id, { membershipIds, noneOfThese: membershipIds.length === 0 }));
    expect(await refusal(say([], "MEERA"))).toBe("iqac.refuseNoItem");
    expect(await refusal(say([people.FAR.membership]))).toBe("caseWork.refuseNotHere");
    expect(await refusal(say([people.MEERA.membership]))).toBe("caseWork.refuseNotHere");
    await say([people.ASHA.membership]);
    expect(await before(id)).toMatchObject({ closedTo: ["ZZ ASHA"] });
    expect(await before(id, "ASHA")).toBeUndefined();
    // Told to whoever could not read it before, and to nobody twice.
    expect([await told("PROF"), await told("ASHA"), await told("ADMIN")]).toEqual([["iqac.notifyGrievanceTitle"], [], ["iqac.notifyGrievanceTitle"]]);
    await say([]);
    expect(await before(id, "ASHA")).toBeDefined();
    expect([await told("PROF"), await told("ASHA")]).toEqual([["iqac.notifyGrievanceTitle"], ["iqac.notifyGrievanceTitle"]]);
  });

  it("with everybody on the committee named or gone, the office and the head decide as before", async () => {
    const committee = await seat("PROF");
    const id = await about(["PROF"]);
    expect(await onDesk(id)).toMatchObject({ committeeSits: false, closedTo: ["ZZ PROF"] });
    expect(await refusal(act(id, "COMMENTS", "ZZ See here."))).toBe("iqac.refuseNoCommitteeSits");
    expect(await refusal(act(id, "RESOLVE", "ZZ Given back."))).toBe("taken");
    const next = await about([], {}, "ZZ A second one, about nobody.");
    // PROF is free for this one, and one member makes no report.
    expect((await onDesk(next)).committeeSits).toBe(false);
    await as("ADMIN", async (x) => iqac.memberLeft(x, committee, (await seats(committee, "PROF"))[0]!));
    expect(await refusal(act(next, "RESOLVE", "ZZ Settled."))).toBe("taken");
  });

  it("with fewer members free than a report takes, the office and the head decide and the members still read; with enough of them, those entered by name counted, the committee does", async () => {
    const committee = await seat("PROF", "ASHA", "RAVI");
    const text = "ZZ About one of the three.";
    const id = await about(["RAVI"], {}, text);
    expect(await onDesk(id)).toMatchObject({ committeeSits: false, closedTo: ["ZZ RAVI"] });
    expect(await before(id)).toMatchObject({ committeeSits: false });
    expect(await refusal(sit(id, "REPORT", "ZZ Two of us.", { memberIds: await seats(committee, "PROF", "ASHA") }))).toBe("iqac.refuseTooFewSat");
    expect(await refusal(act(id, "COMMENTS", "ZZ See here."))).toBe("iqac.refuseNoCommitteeSits");
    // A student on the committee is not counted, and somebody of the name it is about does not sit.
    await pick(committee, "ZZ Pupil member", "STUDENT");
    await pick(committee, "zz ravi", "TEACHER");
    expect((await onDesk(id)).committeeSits).toBe(false);
    await pick(committee, "ZZ Outside", "TEACHER");
    expect((await onDesk(id)).committeeSits).toBe(true);
    expect(await refusal(act(id, "RESOLVE", "ZZ Given back."))).toBe("iqac.refuseCommitteeDecides");
    await as("ADMIN", async (x) => iqac.memberLeft(x, committee, (await seats(committee, "Outside"))[0]!));
    expect(await refusal(act(id, "RESOLVE", "ZZ Given back."))).toBe("taken");
  });

  it("a person who holds two seats sits once", async () => {
    const first = await seat("PROF", "ASHA");
    const second = await make("GRIEVANCE", null, "ZZ A second committee");
    await pick(second, "PROF", "CHAIR", YEAR);
    await confirmSeat(second, "PROF");
    const id = await about();
    expect((await onDesk(id)).committeeSits).toBe(false);
    expect(await refusal(sit(id, "REPORT", "ZZ Two of us.", { memberIds: [...(await seats(first, "PROF", "ASHA")), ...(await seats(second, "PROF"))] }))).toBe("iqac.refuseTooFewSat");
  });

  it("a name withheld is the office's to know and not the committee's, and no answer holds an account", async () => {
    await seat("PROF", "ASHA", "RAVI");
    const id = await about([], { anonymousToStaff: true });
    await add(id, "ZZ more");
    const seen = await bench("PROF");
    expect(seen.items[0]!.by).toBe("Name withheld");
    expect(JSON.stringify(seen)).not.toMatch(new RegExp(`ZZ STUDENT|${people.STUDENT.user}|${people.STUDENT.membership}`));
    expect((await onDesk(id)).by).toBe("ZZ STUDENT");
    expect((await before(await about([], {}, "ZZ With my name on it.")))!.by).toBe("ZZ STUDENT");
  });

  it("papers held back and a refund are kinds of their own, and an installed phone reads a kind it knows", async () => {
    await seat("PROF");
    for (const kind of ["PAPERS_WITHHELD", "REFUND"] as const) {
      const id = await about([], { kind }, `ZZ ${kind} from the form`);
      expect((await row(id)).kind).toBe(kind);
      for (const g of [await mine(id), await onDesk(id), (await before(id))!]) expect(g).toMatchObject({ kind: "OTHER", kindExact: kind });
    }
    expect(await mine(await about([], {}, "ZZ Only the fees."))).not.toHaveProperty("kindExact");
  });

  it("a student who has left the college gets their copy by hand, once", async () => {
    const committee = await seat("PROF", "ASHA", "RAVI");
    const id = await about();
    await owner.membership.update({ where: { id: people.STUDENT.membership }, data: { leftAt: new Date(), status: "LEFT" } });
    try {
      expect(await refusal(sit(id, "COPY_SENT", "ZZ By post.", { on: TODAY }))).toBe("iqac.refuseNoReport");
      await sit(id, "REPORT", "ZZ Give the papers.", { memberIds: await seats(committee, "PROF", "ASHA", "RAVI") });
      expect((await before(id))!).toMatchObject({ copyOwed: true });
      expect(await refusal(sit(id, "COPY_SENT", "ZZ By post.", { on: "2026-12-23" }))).toBe("iqac.refuseBeforeReport");
      await sit(id, "COPY_SENT", "ZZ By post.", { on: TODAY });
      expect((await before(id))!.copyOwed).toBe(false);
      expect(await refusal(sit(id, "COPY_SENT", "ZZ Again.", { on: TODAY }))).toBe("iqac.refuseCopySent");
    } finally {
      await owner.membership.update({ where: { id: people.STUDENT.membership }, data: { leftAt: null, status: "ACTIVE" } });
    }
  });

  it("harassment and ragging never come here, nor anything of another college", async () => {
    await seat("PROF");
    const id = await complain("ZZ A complaint of ragging here.", "RAGGING");
    expect((await bench("PROF")).items).toEqual([]);
    expect(await refusal(sit(id, "ASK", "ZZ Who?"))).toBe("iqac.refuseNoItem");
    expect(await refusal(as("STUDENT", (x) => iqac.sayWhomMyGrievanceIsAbout(x, id, { membershipIds: [], noneOfThese: true })))).toBe("iqac.refuseStepOfCase");
    expect(await refusal(bench("FAR"))).toBe("access.entryNotFound");
  });
});

describe("the committee's page, its forms and the doors", () => {
  const render = async (who: Who, route: string, of: (p: { searchParams: Promise<Record<string, never>> }) => Promise<React.ReactElement>) => {
    await asDoor(who, route);
    return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await of({ searchParams: Promise.resolve({}) })))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
  };
  const benchPage = (who: Who) => render(who, "GET /iqac/grievances/committee", BenchPage);
  const form = (fields: Record<string, string | string[]>, file?: File) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) f.append(k, x); if (file) f.append("file", file); return f; };

  it("the student says whom it is about in the form, a member works it on the committee's page, and the office reads what it may do", async () => {
    const committee = await seat("PROF", "ASHA", "RAVI");
    let seen = await render("STUDENT", "GET /student/voice", StudentVoicePage);
    for (const words of ["Is it about one of these people?", "Quality cell", "None of these"]) expect(seen).toContain(words);
    await asDoor("STUDENT", "POST /student/voice");
    expect(await fileGrievanceAction(FORM_IDLE, form({ kind: "REFUND", text: "ZZ No refund came." }))).toMatchObject({ ok: false, field: "about", values: { text: "ZZ No refund came." } });
    expect(await fileGrievanceAction(FORM_IDLE, form({ kind: "REFUND", text: "ZZ No refund came.", about: people.RAVI.membership }))).toMatchObject({ ok: true });
    const { id } = await owner.grievance.findFirstOrThrow({ where: { schoolId: ids.college } });
    expect(await sayWhomGrievanceAction(FORM_IDLE, form({ grievanceId: id, noneOfThese: "on" }))).toMatchObject({ ok: true });
    seen = await render("STUDENT", "GET /student/voice", StudentVoicePage);
    for (const words of ["Fees not given back", "Change whom it is about", "Say who speaks for you at a hearing"]) expect(seen).toContain(words);

    seen = await benchPage("PROF");
    for (const words of ["ZZ No refund came.", "Fix a hearing", "Enter a hearing that was held", "Make the committee's report", "a student member not counted: 3", "No hearing is entered yet", "The college's comments must reach the committee by"]) expect(seen).toContain(words);
    // Without a seat the page opens to nobody, and to the office and the cell with a sentence alone.
    expect(await benchPage("KIRAN").catch((e: Error) => e.message)).toBe("NEXT_REDIRECT");
    for (const who of ["IQAC", "ADMIN"] as const) {
      const none = await benchPage(who);
      expect(none).toContain("You do not sit on the grievance committee");
      expect(none).not.toContain("ZZ No refund came.");
    }
    const desk = await render("ADMIN", "GET /iqac/grievances", GrievancesPage);
    for (const words of ["The grievance committee decides this one", "Send the college's comments to the committee", "Acknowledge"]) expect(desk).toContain(words);
    for (const words of ['value="RESOLVE"', 'value="ESCALATE"']) expect(desk).not.toContain(words);

    await asDoor("PROF", "POST /iqac/grievances/committee");
    expect(await benchGrievanceAction(FORM_IDLE, form({ grievanceId: id, action: "REPORT", note: "ZZ Pay it back." }))).toMatchObject({ ok: false, field: "memberIds", values: { note: "ZZ Pay it back." } });
    expect(await benchGrievanceAction(FORM_IDLE, form({ grievanceId: id, action: "REPORT", note: "ZZ Pay it back.", memberIds: await seats(committee, "PROF", "ASHA", "RAVI") }))).toMatchObject({ ok: true });
    seen = await render("STUDENT", "GET /student/voice", StudentVoicePage);
    for (const words of ["The committee's report and decision", "Members who sat: ZZ PROF, ZZ ASHA, ZZ RAVI", "You may appeal to the Ombudsperson until"]) expect(seen).toContain(words);
  });

  it("with too few members free the committee's page says who decides and has no form for a report, and the office has its buttons", async () => {
    await seat("PROF", "ASHA");
    await about();
    const seen = await benchPage("PROF");
    for (const words of ["Too few members can sit on this complaint for a report", "Enter a hearing that was held"]) expect(seen).toContain(words);
    expect(seen).not.toContain('value="REPORT"');
    const desk = await render("ADMIN", "GET /iqac/grievances", GrievancesPage);
    for (const words of ['value="RESOLVE"', 'value="ESCALATE"']) expect(desk).toContain(words);
    expect(desk).not.toContain("Send the college's comments to the committee");
  });

  it("the menu shows the page to whoever sits, the doors ask for the seat, and the assistant reads neither", async () => {
    const hidden = async (who: Who) => (await as(who, (x) => caseLinesHidden(x))).includes("/iqac/grievances/committee");
    expect(await hidden("PROF")).toBe(true);
    await seat("PROF", "ASHA", "RAVI");
    expect([await hidden("PROF"), await hidden("KIRAN")]).toEqual([false, true]);
    const id = await about();
    const at_ = { params: Promise.resolve({ grievanceId: id }) };
    await asDoor("PROF", "GET /api/v1/iqac/grievances/committee");
    expect(c.grievanceBenchSchema.parse(await (await benchDoor()).json()).items.map((g) => g.id)).toEqual([id]);
    expect((await benchActDoor(post({}), at_)).status).toBe(422);
    expect((await benchActDoor(post({ action: "ASK", note: "ZZ Which?" }), at_)).status).toBe(200);
    await asDoor("KIRAN", "GET /api/v1/iqac/grievances/committee");
    expect((await benchDoor()).status).toBe(404);
    expect((await benchActDoor(post({ action: "ASK", note: "ZZ Which?" }), at_)).status).toBe(404);
    await asDoor("STUDENT", "POST /api/v1/voice/grievances/x/about");
    expect((await benchDoor()).status).toBe(403);
    expect((await aboutDoor(post({ membershipIds: [], noneOfThese: false }), at_)).status).toBe(422);
    expect((await aboutDoor(post({ membershipIds: [people.PROF.membership] }), at_)).status).toBe(200);
    await asDoor("PROF", "GET /api/v1/iqac/grievances/committee");
    expect(c.grievanceBenchSchema.parse(await (await benchDoor()).json()).items).toEqual([]);
    expect(NEVER_DOORS.some((d) => d.path.test("/api/v1/iqac/grievances/committee"))).toBe(true);
  });
});
