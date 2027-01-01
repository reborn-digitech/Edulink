/**
 * Who sits on the internal committee and on the anti-ragging committee (24 December 2026).
 *
 *   the list       the office picks a colleague by account or somebody else by name; the rules' bars and the last day;
 *   the principal  confirms once, and not before the case desk is open (committee-confirm.ts);
 *   the seat       opens the committee, its minutes and its page to any staff role, and shuts at the minute of leaving and
 *                  the day after the last day;
 *   the minutes    are the members' from the first confirmed member on, for good;
 *   the names      stay public, and are the rows' and no longer the old list's.
 *
 * src/lib/db.ts connects here as the APPLICATION'S role, under row security, as gap-footing.test.ts does; the fixtures are
 * written and read back by a second client as the owner. Two ZZ colleges of this suite's own, removed at the end by their ids.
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
  return { admin, open: true };
});
vi.mock("@/lib/committee-confirm", () => ({ get MEMBER_CONFIRM_OPEN() { return HOISTED.open; } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/" }));

import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as c from "@edulink/contracts";
import { db } from "@/lib/db";
import { forTenant } from "@/lib/tenant-context";
import * as iqac from "@/lib/iqac";
import { committeeSeatsOf, iccWarnings, listedMembers, namesOf } from "@/lib/committee-members";
import { antiRaggingRegister } from "@/lib/anti-ragging";
import { disclosureDocument } from "@/lib/iqac-filings";
import { ticketForStored } from "@/lib/fresh-file";
import { gateRequest } from "@/lib/role-gate";
import { createSession, type ActiveContext } from "@/lib/session";
import { ROUTE_HEADER } from "@/lib/route-header";
import { actionKey } from "@/lib/safety-labels";
import { FORM_IDLE } from "@/lib/form-state";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import CommitteesPage from "@/app/(app)/admin/committees/page";
import { addMeetingAction, confirmMemberAction, pickMemberAction } from "@/app/(app)/iqac/actions";
import { GET as committeesDoor } from "@/app/api/v1/iqac/committees/route";
import { POST as pickDoor } from "@/app/api/v1/committees/[committeeId]/members/route";
import { POST as confirmDoor } from "@/app/api/v1/committees/[committeeId]/members/[memberId]/confirm/route";
import { POST as leaveDoor } from "@/app/api/v1/committees/[committeeId]/members/[memberId]/leave/route";
import { GET as meDoor } from "@/app/api/v1/me/route";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

// The page is compiled here with the classic JSX call, which reads React from the global scope.
(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(HOISTED.admin ? { datasourceUrl: HOISTED.admin } : undefined);
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gap-sitting-${who.toLowerCase()}-${STAMP}@test.invalid`;
const ROLE = { ADMIN: "ADMIN", PRINCIPAL: "PRINCIPAL", IQAC: "IQAC", HOD: "HOD", FACULTY: "FACULTY", FACULTY2: "FACULTY", HEADING: "FACULTY", DOUBLE: "FACULTY", WARDEN: "WARDEN", LIBRARIAN: "LIBRARIAN", SUPPORT: "SUPPORT", STUDENT: "STUDENT", FAR: "FACULTY", FARADMIN: "ADMIN" } as const;
type Who = keyof typeof ROLE;
const people = {} as Record<Who, { user: string; membership: string; school: string }>;
const users: string[] = [];
const ids = { college: "", far: "", icc: "", ragging: "" };
const TODAY = "2026-12-24";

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
const seat = (who: Who | null, more: Partial<c.CommitteeMemberPick> = {}): c.CommitteeMemberPick => ({ membershipId: who && people[who].membership, name: "", seat: "MEMBER", role: "", joinedOn: null, termEndsOn: who ? "2028-12-23" : null, ...more });
const pick = (committee: string, m: c.CommitteeMemberPick) => as("ADMIN", (x) => iqac.pickMember(x, committee, m));
const rowOf = (committee: string, who: Who) => owner.committeeMember.findFirstOrThrow({ where: { committeeId: committee, membershipId: people[who].membership }, orderBy: { createdAt: "desc" } });
const confirm = async (committee: string, who: Who) => as("PRINCIPAL", async (x) => iqac.confirmMember(x, committee, (await rowOf(committee, who)).id));
const left = async (committee: string, who: Who) => as("ADMIN", async (x) => iqac.memberLeft(x, committee, (await rowOf(committee, who)).id));
const sit = async (committee: string, who: Who, more: Partial<c.CommitteeMemberPick> = {}) => { await pick(committee, seat(who, more)); await confirm(committee, who); };
const seats = (who: Who) => as(who, () => committeeSeatsOf({ schoolId: people[who].school, membershipId: people[who].membership }));
const seen = async (who: Who, id: string) => (await as(who, (x) => iqac.listCommittees(x))).items.find((x) => x.id === id);
const fresh = (who: Who) => as(who, () => ticketForStored(people[who].user, { fileId: `${randomUUID()}.pdf`, mime: "application/pdf", size: 10 }));
const meet = (who: Who, committee: string, more: Record<string, unknown> = {}) => as(who, (x) => iqac.addMeeting(x, committee, { at: "2026-12-01", minutesFileId: null, actionTaken: "ZZ what was decided", ...more }));
const asDoor = async (who: Who, route: string) => {
  __resetCookies();
  __setHeaders({ [ROUTE_HEADER]: route });
  await createSession(people[who].user, { schoolId: people[who].school, role: ROLE[who] as never });
};
const post = (body: unknown) => new Request("http://localhost/api/v1/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const page = async (who: Who) => {
  await asDoor(who, "GET /admin/committees");
  const el = await CommitteesPage({ searchParams: Promise.resolve({}) });
  return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, el))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
};

beforeAll(async () => {
  for (const key of ["college", "far"] as const) {
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap sitting ${key} ${STAMP}`, slug: `zz-gap-sitting-${key}-${STAMP}`, code: `ZGS${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(["ENGINEERING"]) } as never, select: { id: true } })).id;
    await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "HOSTEL", "LIBRARY"].map((module) => ({ schoolId: ids[key], module })) });
  }
  for (const who of Object.keys(ROLE) as Who[]) {
    const school = who.startsWith("FAR") ? ids.far : ids.college;
    const user = (await owner.user.create({ data: { name: `ZZ ${who}`, email: MAIL(who), prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
    users.push(user);
    people[who] = { user, school, membership: (await owner.membership.create({ data: { userId: user, schoolId: school, role: ROLE[who], status: "ACTIVE" }, select: { id: true } })).id };
  }
  // One teacher heads a department by the department's own row, another by a second post at the same college.
  await owner.department.create({ data: { schoolId: ids.college, name: "ZZ Computer", code: "ZZC", hodMembershipId: people.HEADING.membership } });
  await owner.membership.create({ data: { userId: people.DOUBLE.user, schoolId: ids.college, role: "HOD", status: "ACTIVE" } });
}, 60_000);

beforeEach(async () => {
  HOISTED.open = true;
  at(TODAY);
  for (const [key, kind, name] of [["icc", "ICC", "ZZ Internal Committee"], ["ragging", "ANTI_RAGGING", "ZZ Anti-ragging Committee"]] as const)
    ids[key] = (await owner.committee.create({ data: { schoolId: ids.college, kind, name }, select: { id: true } })).id;
});

afterEach(async () => {
  at(TODAY);
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { schoolId: { in: [ids.college, ids.far] } } });
  await owner.grievance.deleteMany({ where: { schoolId: ids.college } });
  await owner.committee.deleteMany({ where: { schoolId: { in: [ids.college, ids.far] } } });
  await owner.membership.updateMany({ where: { id: people.WARDEN.membership }, data: { status: "ACTIVE", leftAt: null } });
});

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  const schools = [ids.college, ids.far].filter(Boolean);
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await owner.session.deleteMany({ where: { userId: { in: users } } });
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("the office picks a member", () => {
  it("the internal committee takes no principal, head of department or office account, however they hold the post", async () => {
    for (const who of ["PRINCIPAL", "HOD", "ADMIN", "HEADING", "DOUBLE"] as Who[]) expect([who, await refusal(pick(ids.icc, seat(who)))]).toEqual([who, "iqac.refuseBarredFromIcc"]);
    expect(await refusal(pick(ids.icc, seat("FACULTY", { seat: "PRESIDING" })))).toBe("taken");
    // The anti-ragging committee has the head of the institution on it.
    expect(await refusal(pick(ids.ragging, seat("PRINCIPAL", { seat: "HEAD" })))).toBe("taken");
  });

  it("an account is a colleague of this college with a last day; a student, a support worker and another college's teacher are not picked", async () => {
    for (const who of ["STUDENT", "SUPPORT", "FAR"] as Who[]) expect([who, await refusal(pick(ids.icc, seat(who)))]).toEqual([who, "iqac.refuseNotStaff"]);
    await owner.membership.update({ where: { id: people.WARDEN.membership }, data: { leftAt: new Date("2026-12-01T00:00:00Z") } });
    expect(await refusal(pick(ids.icc, seat("WARDEN")))).toBe("iqac.refuseNotStaff");
    expect(await refusal(pick(ids.icc, seat("FACULTY", { termEndsOn: null })))).toBe("iqac.refuseNoLastDay");
    expect(await refusal(pick(ids.icc, seat("FACULTY", { termEndsOn: "2026-12-23" })))).toBe("iqac.refuseTermOver");
    expect(await refusal(pick(ids.icc, seat("FACULTY", { termEndsOn: TODAY })))).toBe("taken");
  });

  it("a seat is one of that committee's, and a student's or an outsider's seat is a name's", async () => {
    expect(await refusal(pick(ids.icc, seat(null, { name: "ZZ Inspector", seat: "POLICE" })))).toBe("iqac.refuseSeat");
    expect(await refusal(pick(ids.icc, seat("FACULTY", { seat: "OUTSIDE" })))).toBe("iqac.refuseSeat");
    expect(await refusal(pick(ids.ragging, seat(null, { name: "ZZ Inspector", seat: "POLICE" })))).toBe("taken");
    const other = (await owner.committee.create({ data: { schoolId: ids.college, kind: "CDC", name: "ZZ CDC" } })).id;
    // A committee that works no cases has seats too, of its own, and a member who sits by their post has no last day.
    expect(await refusal(pick(other, seat("FACULTY", { seat: "PRESIDING" })))).toBe("iqac.refuseSeat");
    expect(await refusal(pick(other, seat("FACULTY", { seat: "TEACHER", termEndsOn: null })))).toBe("taken");
  });

  it("the office alone picks and marks as left, and another college's committee is not on its records", async () => {
    for (const who of ["PRINCIPAL", "IQAC", "FACULTY"] as Who[]) expect(await refusal(as(who, (x) => iqac.pickMember(x, ids.icc, seat("FACULTY"))))).toBe("access.wrongRoleForThisAction");
    expect(await refusal(as("FARADMIN", (x) => iqac.pickMember(x, ids.icc, seat("FAR"))))).toBe("iqac.refuseNoItem");
    await pick(ids.icc, seat("FACULTY"));
    const row = await rowOf(ids.icc, "FACULTY");
    expect(await refusal(as("FARADMIN", (x) => iqac.memberLeft(x, ids.icc, row.id)))).toBe("iqac.refuseNoItem");
    expect(await refusal(as("ADMIN", (x) => iqac.memberLeft(x, ids.ragging, row.id)))).toBe("iqac.refuseNoItem");
    expect((await rowOf(ids.icc, "FACULTY")).leftAt).toBeNull();
  });

  it("nobody sits twice in the same days, also when two press at once; the next term may be entered beside the one that runs", async () => {
    const two = await Promise.all([refusal(pick(ids.icc, seat("FACULTY"))), refusal(pick(ids.icc, seat("FACULTY")))]);
    expect(two.sort()).toEqual(["iqac.refuseSitsAlready", "taken"]);
    expect(await refusal(pick(ids.icc, seat("FACULTY", { joinedOn: "2028-12-23", termEndsOn: "2030-12-22" })))).toBe("iqac.refuseSitsAlready");
    expect(await refusal(pick(ids.icc, seat("FACULTY", { joinedOn: "2028-12-24", termEndsOn: "2030-12-22" })))).toBe("taken");
    expect((await seen("ADMIN", ids.icc))!.members.map((m) => m.startsOn)).toEqual([null, "2028-12-24"]);
    await pick(ids.icc, seat(null, { name: "ZZ Advocate  Rao", seat: "OUTSIDE" }));
    expect(await refusal(pick(ids.icc, seat(null, { name: "zz advocate rao", seat: "OUTSIDE" })))).toBe("iqac.refuseSitsAlready");
  });

  it("the names a committee had before stay when the first member is added, and a colleague on the list by name gets the account in that place", async () => {
    await owner.committee.update({ where: { id: ids.icc }, data: { membersJson: JSON.stringify([{ name: "ZZ Old Chair", role: "Chair" }, { name: "ZZ FACULTY", role: "Member" }]) } });
    await pick(ids.icc, seat("FACULTY", { seat: "TEACHER" }));
    const list = (await seen("ADMIN", ids.icc))!.members;
    expect(list.map((m) => [m.name, m.seat, m.account])).toEqual([["ZZ Old Chair", "MEMBER", false], ["ZZ FACULTY", "TEACHER", true]]);
  });
});

describe("the list keeps apart who is not the same person", () => {
  it("a colleague who shares a name with a member from outside, a student or a parent takes no place of theirs", async () => {
    await pick(ids.icc, seat(null, { name: "ZZ FACULTY", seat: "OUTSIDE", role: "Women's organisation" }));
    await pick(ids.icc, seat("FACULTY", { seat: "TEACHER" }));
    expect((await seen("ADMIN", ids.icc))!.members.map((m) => [m.name, m.seat, m.account])).toEqual([["ZZ FACULTY", "OUTSIDE", false], ["ZZ FACULTY", "TEACHER", true]]);
  });

  it("a colleague who left the college and came back in another post is picked again, and the old seat is closed", async () => {
    await sit(ids.icc, "FACULTY2");
    const old = await rowOf(ids.icc, "FACULTY2");
    await owner.membership.update({ where: { id: people.FACULTY2.membership }, data: { leftAt: new Date(`${TODAY}T09:00:00+05:30`) } });
    const back = (await owner.membership.create({ data: { userId: people.FACULTY2.user, schoolId: ids.college, role: "LIBRARIAN", status: "ACTIVE" }, select: { id: true } })).id;
    try {
      expect(await refusal(pick(ids.icc, seat(null, { membershipId: back, termEndsOn: "2028-12-23" })))).toBe("taken");
      expect(await refusal(pick(ids.icc, seat(null, { membershipId: back, termEndsOn: "2028-12-23" })))).toBe("iqac.refuseSitsAlready");
      expect((await seen("ADMIN", ids.icc))!.members).toMatchObject([{ name: "ZZ FACULTY2", confirmed: false }]);
      await owner.membership.update({ where: { id: people.FACULTY2.membership }, data: { leftAt: null } });
      expect([(await owner.committeeMember.findUniqueOrThrow({ where: { id: old.id } })).leftAt !== null, await seats("FACULTY2")]).toEqual([true, []]);
    } finally {
      await owner.membership.update({ where: { id: people.FACULTY2.membership }, data: { leftAt: null } });
      await owner.membership.delete({ where: { id: back } });
    }
  });
});

describe("the principal confirms", () => {
  it("by the product's own switch, which is on; were it off, the act is refused and no button is drawn", async () => {
    expect((await vi.importActual<typeof import("@/lib/committee-confirm")>("@/lib/committee-confirm")).MEMBER_CONFIRM_OPEN).toBe(true);
    HOISTED.open = false;
    await pick(ids.icc, seat("FACULTY"));
    expect(await refusal(confirm(ids.icc, "FACULTY"))).toBe("iqac.confirmNotOpen");
    const drawn = await page("PRINCIPAL");
    expect(drawn).toContain("Members cannot be confirmed yet");
    expect(drawn).not.toContain("Confirm this member");
    expect(await seats("FACULTY")).toEqual([]);
  });

  it("the office cannot confirm whom it picked; the first confirmation stands, and a second press changes and tells nothing", async () => {
    await pick(ids.icc, seat("FACULTY"));
    const row = await rowOf(ids.icc, "FACULTY");
    expect(await refusal(as("ADMIN", (x) => iqac.confirmMember(x, ids.icc, row.id)))).toBe("access.wrongRoleForThisAction");
    expect(await seats("FACULTY")).toEqual([]);
    await confirm(ids.icc, "FACULTY");
    const first = await rowOf(ids.icc, "FACULTY");
    expect(first).toMatchObject({ confirmedByUserId: people.PRINCIPAL.user, confirmedAt: new Date(`${TODAY}T10:00:00+05:30`) });
    at(TODAY, "11:00");
    await confirm(ids.icc, "FACULTY");
    expect((await rowOf(ids.icc, "FACULTY")).confirmedAt).toEqual(first.confirmedAt);
    expect(await owner.auditLog.count({ where: { schoolId: ids.college, action: "iqac.member.confirmed" } })).toBe(1);
    expect(await seats("FACULTY")).toEqual(["ICC"]);
  });

  it("a typed name, a member who has left and a colleague made head of department since are not confirmed", async () => {
    await pick(ids.icc, seat(null, { name: "ZZ Advocate", seat: "OUTSIDE" }));
    const typed = await owner.committeeMember.findFirstOrThrow({ where: { committeeId: ids.icc } });
    expect(await refusal(as("PRINCIPAL", (x) => iqac.confirmMember(x, ids.icc, typed.id)))).toBe("iqac.refuseNoAccountToConfirm");
    await pick(ids.icc, seat("FACULTY"));
    await left(ids.icc, "FACULTY");
    expect(await refusal(confirm(ids.icc, "FACULTY"))).toBe("iqac.refuseNoItem");
    await pick(ids.icc, seat("FACULTY2"));
    const post2 = await owner.membership.create({ data: { userId: people.FACULTY2.user, schoolId: ids.college, role: "HOD", status: "ACTIVE" }, select: { id: true } });
    expect(await refusal(confirm(ids.icc, "FACULTY2"))).toBe("iqac.refuseBarredFromIcc");
    await owner.membership.delete({ where: { id: post2.id } });
    expect(await refusal(confirm(ids.icc, "FACULTY2"))).toBe("taken");
  });
});

describe("the seat, for any staff role", () => {
  it("a warden who sits opens the page, that committee and its minutes, and nothing of them from the minute of leaving", async () => {
    const gate = () => as("WARDEN", () => gateRequest("GET /admin/committees", { role: "WARDEN", schoolId: ids.college, userId: people.WARDEN.user, membershipId: people.WARDEN.membership }));
    expect(await gate()).toBe("no-context");
    await pick(ids.icc, seat("WARDEN"));
    expect(await gate()).toBe("no-context");
    await confirm(ids.icc, "WARDEN");
    expect(await gate()).toBe("pass");
    // The seat opens its own pages and no other desk's.
    expect(await as("WARDEN", () => gateRequest("GET /admin/people", { role: "WARDEN", schoolId: ids.college, userId: people.WARDEN.user, membershipId: people.WARDEN.membership }))).toBe("no-context");
    const fileId = await fresh("WARDEN");
    await meet("WARDEN", ids.icc, { minutesFileId: fileId });
    const mine = await as("WARDEN", (x) => iqac.listCommittees(x));
    expect(mine.items.map((x) => x.id)).toEqual([ids.icc]);
    expect(mine).toMatchObject({ canEdit: false, items: [{ canMinute: true, meetings: [{ actionTaken: "ZZ what was decided", minutesFileId: fileId }] }] });
    const drawn = await page("WARDEN");
    expect(drawn).toContain("ZZ what was decided");
    for (const no of ["ZZ Anti-ragging Committee", "Add a committee", "Add a colleague", "Has left the committee", "Not confirmed yet", "/iqac/grievances"]) expect(drawn).not.toContain(no);
    at(TODAY, "15:00");
    await left(ids.icc, "WARDEN");
    at(TODAY, "15:01");
    expect([await seats("WARDEN"), await gate(), (await as("WARDEN", (x) => iqac.listCommittees(x))).items]).toEqual([[], "no-context", []]);
    expect(await refusal(meet("WARDEN", ids.icc))).toBe("iqac.refuseNoItem");
    // The row stays, with whoever confirmed it.
    expect(await rowOf(ids.icc, "WARDEN")).toMatchObject({ leftAt: new Date(`${TODAY}T15:00:00+05:30`), confirmedByUserId: people.PRINCIPAL.user });
  });

  it("a term ends the day after its last day, a seat begins on its first, and a colleague who left the college sits nowhere", async () => {
    await sit(ids.icc, "FACULTY", { joinedOn: "2026-12-26", termEndsOn: "2027-06-30" });
    expect(await seats("FACULTY")).toEqual([]);
    at("2026-12-26", "00:05");
    expect(await seats("FACULTY")).toEqual(["ICC"]);
    at("2027-06-30", "23:55");
    expect(await seats("FACULTY")).toEqual(["ICC"]);
    at("2027-07-01", "00:05");
    expect(await seats("FACULTY")).toEqual([]);
    expect((await seen("ADMIN", ids.icc))!.members).toEqual([]);
    at(TODAY);
    await sit(ids.icc, "WARDEN");
    await owner.membership.update({ where: { id: people.WARDEN.membership }, data: { leftAt: new Date(`${TODAY}T09:00:00+05:30`) } });
    expect((await seen("ADMIN", ids.icc))!.members.map((m) => m.name)).toEqual(["ZZ FACULTY"]);
  });
});

describe("the minutes of the two committees", () => {
  it("the office and the head go on until the first member is confirmed; from then on harassment is the members' alone, and the head reads ragging", async () => {
    for (const id of [ids.icc, ids.ragging]) await meet("ADMIN", id);
    await pick(ids.icc, seat("FACULTY"));
    for (const who of ["ADMIN", "PRINCIPAL"] as Who[]) expect((await seen(who, ids.icc))!.meetings[0]!.actionTaken).toBe("ZZ what was decided");
    expect(await seen("IQAC", ids.icc)).toMatchObject({ minutesShut: true, canMinute: false, meetings: [{ at: "2026-12-01", actionTaken: "", minutesFileId: null }] });
    await confirm(ids.icc, "FACULTY");
    for (const who of ["ADMIN", "PRINCIPAL", "IQAC"] as Who[]) expect([who, await seen(who, ids.icc)]).toMatchObject([who, { minutesShut: true, canMinute: false, meetings: [{ at: "2026-12-01", actionTaken: "", minutesFileId: null }] }]);
    // One committee's first member shuts the other's papers to nobody.
    expect((await seen("ADMIN", ids.ragging))!.meetings[0]!.actionTaken).toBe("ZZ what was decided");
    await sit(ids.ragging, "WARDEN");
    expect((await seen("PRINCIPAL", ids.ragging))).toMatchObject({ canMinute: false, meetings: [{ actionTaken: "ZZ what was decided" }] });
    expect((await seen("ADMIN", ids.ragging))!.minutesShut).toBe(true);
    expect(await refusal(meet("ADMIN", ids.icc))).toBe("iqac.refuseMembersMinutes");
    expect(await refusal(meet("PRINCIPAL", ids.ragging))).toBe("access.wrongRoleForThisAction");
    // The member of one is nobody at the other.
    expect(await refusal(meet("FACULTY", ids.ragging))).toBe("iqac.refuseNoItem");
    expect(await seen("FACULTY", ids.ragging)).toBeUndefined();
  });

  it("the office does not get them back by marking everybody as left, nor by a new committee of the kind", async () => {
    await sit(ids.icc, "FACULTY");
    await meet("FACULTY", ids.icc);
    await left(ids.icc, "FACULTY");
    expect(await seen("ADMIN", ids.icc)).toMatchObject({ minutesShut: true, canMinute: false, meetings: [{ actionTaken: "" }] });
    expect(await refusal(as("ADMIN", (x) => iqac.removeCommittee(x, ids.icc)))).toBe("iqac.refuseCommitteeOnRecord");
    const second = (await as("ADMIN", (x) => iqac.saveCommittee(x, { kind: "ICC", name: "ZZ Second", members: [] }))).items.find((x) => x.name === "ZZ Second")!;
    expect(second).toMatchObject({ canMinute: false, minutesShut: true });
  });

  it("minutes are taken only from whoever has just uploaded them, kept when named again, and the other committees' stay as they were", async () => {
    await sit(ids.icc, "FACULTY");
    const others = await fresh("ADMIN");
    const held = (await owner.iqacFile.create({ data: { schoolId: ids.college, fileId: `${randomUUID()}.pdf`, title: "ZZ evidence", purpose: "EVIDENCE", uploadedByUserId: people.IQAC.user, uploadedByMembershipId: people.IQAC.membership } })).fileId;
    for (const minutesFileId of [others, held]) expect(await refusal(meet("FACULTY", ids.icc, { minutesFileId }))).toBe("iqac.refuseFile");
    expect(await owner.committeeMeeting.count({ where: { committeeId: ids.icc } })).toBe(0);
    const mine = await fresh("FACULTY");
    await meet("FACULTY", ids.icc, { minutesFileId: mine });
    const m = await owner.committeeMeeting.findFirstOrThrow({ where: { committeeId: ids.icc } });
    const change = (minutesFileId?: string) => as("FACULTY", (x) => iqac.changeMeeting(x, ids.icc, m.id, { at: "2026-12-02", actionTaken: "ZZ put right", minutesFileId }));
    await change(mine);
    expect(await refusal(change(held))).toBe("iqac.refuseFile");
    expect(await owner.committeeMeeting.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ at: "2026-12-02", minutesFileId: mine });
    const cdc = (await owner.committee.create({ data: { schoolId: ids.college, kind: "CDC", name: "ZZ CDC" } })).id;
    await meet("ADMIN", cdc, { minutesFileId: held });
    expect((await seen("ADMIN", cdc))!.meetings[0]!.minutesFileId).toBe(held);
  });

  it("a file already named in the predictor loses its link there once it is an internal committee's minutes", async () => {
    const fileId = (await owner.iqacFile.create({ data: { schoolId: ids.college, fileId: `${randomUUID()}.pdf`, title: "ZZ minutes", purpose: "MINUTES", uploadedByUserId: people.ADMIN.user, uploadedByMembershipId: people.ADMIN.membership } })).fileId;
    const cycle = await owner.accreditationCycle.create({ data: { schoolId: ids.college, framework: "AFFILIATED_UG", institutionType: "COLLEGE", windowFrom: "2021-06-01", windowTo: "2026-05-31", createdByUserId: people.IQAC.user, enteredJson: JSON.stringify({ options: { RULES: { AWARENESS: { on: true, fileId } } } }) } });
    const tick = async () => (await as("IQAC", (x) => iqac.predictorFor(x, cycle.id))).options!.map((o) => [o.code, o.on, o.fileId]);
    const metricCode = (await as("IQAC", (x) => iqac.predictorFor(x, cycle.id))).criteria.flatMap((k) => k.kis.flatMap((i) => i.metrics)).find((m) => m.kind === "QL")!.code;
    await owner.metricScore.create({ data: { schoolId: ids.college, cycleId: cycle.id, metricCode, kind: "QL", runId: "zz", score: 3, evidenceJson: JSON.stringify({ rows: [], files: [fileId], inputs: [] }) } });
    const files = async (who: Who) => (await as(who, (x) => iqac.predictorFor(x, cycle.id))).criteria.flatMap((k) => k.kis.flatMap((i) => i.metrics)).find((m) => m.code === metricCode)!.files.map((f) => f.fileId);
    expect([await files("IQAC"), await tick()]).toEqual([[fileId], [["AWARENESS", true, fileId]]]);
    await owner.committeeMeeting.create({ data: { schoolId: ids.college, committeeId: ids.icc, at: "2026-12-01", minutesFileId: fileId, createdByUserId: people.ADMIN.user } });
    expect([await files("IQAC"), await files("PRINCIPAL")]).toEqual([[], []]);
    expect(await tick()).toEqual([["AWARENESS", true, null]]);
    await owner.accreditationCycle.delete({ where: { id: cycle.id } });
  });
});

describe("the list itself", () => {
  it("the names are public with their seats, without whose account it is or who confirmed; the register and the disclosure read the rows", async () => {
    await sit(ids.ragging, "WARDEN", { seat: "NON_TEACHING", role: "Hostel in charge" });
    await pick(ids.ragging, seat("FACULTY", { seat: "TEACHER" }));
    await pick(ids.ragging, seat("FACULTY2", { joinedOn: "2027-06-01" }));
    await left(ids.ragging, "WARDEN");
    await pick(ids.ragging, seat(null, { name: "ZZ Inspector", seat: "POLICE", role: "Local police" }));
    expect(await as("ADMIN", () => namesOf(ids.college, [ids.ragging, ids.icc]))).toEqual(new Map([[ids.ragging, [{ name: "ZZ FACULTY", seat: "TEACHER", role: "" }, { name: "ZZ Inspector", seat: "POLICE", role: "Local police" }]]]));
    expect((await as("ADMIN", (x) => antiRaggingRegister(x))).committee!.members).toEqual(["ZZ FACULTY", "ZZ Inspector (Local police)"]);
    const paper = JSON.stringify((await as("ADMIN", () => disclosureDocument(ids.college, 2026))).document);
    expect([paper.includes("ZZ Inspector"), paper.includes("ZZ WARDEN")]).toEqual([true, false]);
    // The quality cell sees names and seats; the account, the last day and the confirmation are the office's and the head's.
    expect((await seen("IQAC", ids.ragging))!.members[0]).toEqual({ name: "ZZ FACULTY", role: "", seat: "TEACHER", startsOn: null, membershipId: null, memberId: expect.any(String) });
    expect((await seen("PRINCIPAL", ids.ragging))!.members[0]).toMatchObject({ account: true, confirmed: false, termEndsOn: "2028-12-23" });
  });

  it("a committee that works no cases may be written as one list still; the two are not, and their name alone changes", async () => {
    const saved = await as("ADMIN", (x) => iqac.saveCommittee(x, { kind: "CDC", name: "ZZ CDC", members: [{ name: "ZZ One", role: "Chair", membershipId: null }, { name: "ZZ Two", role: "", membershipId: people.FACULTY.membership }] }));
    const cdc = saved.items.find((x) => x.kind === "CDC")!;
    const changed = await as("ADMIN", (x) => iqac.changeCommittee(x, cdc.id, { name: "ZZ CDC", members: [{ name: "ZZ Two", role: "Chair", membershipId: null }] }));
    expect(changed.items.find((x) => x.id === cdc.id)!.members).toMatchObject([{ name: "ZZ Two", role: "Chair", membershipId: people.FACULTY.membership }]);
    await sit(ids.icc, "FACULTY");
    expect(await refusal(as("ADMIN", (x) => iqac.changeCommittee(x, ids.icc, { name: "ZZ New name", members: [{ name: "ZZ One", role: "", membershipId: null }] })))).toBe("iqac.refuseMembersOneByOne");
    await as("ADMIN", (x) => iqac.changeCommittee(x, ids.icc, { name: "ZZ New name" }));
    expect(await seen("ADMIN", ids.icc)).toMatchObject({ name: "ZZ New name", members: [{ name: "ZZ FACULTY", confirmed: true }] });
    // Any may start with nobody: the members are added one at a time.
    for (const kind of ["CDC", "ICC"]) expect(c.committeeSaveSchema.safeParse({ kind, name: "ZZ Name", members: [] }).success).toBe(true);
  });

  it("a committee with members, or the only one a complaint of its kind has, stays, and the refusal does not say which", async () => {
    await pick(ids.icc, seat("FACULTY"));
    expect(await refusal(as("ADMIN", (x) => iqac.removeCommittee(x, ids.icc)))).toBe("iqac.refuseCommitteeOnRecord");
    await owner.grievance.create({ data: { schoolId: ids.college, byMembershipId: people.STUDENT.membership, kind: "RAGGING", committeeKind: "ANTI_RAGGING", text: "ZZ", filedAt: new Date(), dueOn: "2026-12-31" } });
    expect(await refusal(as("ADMIN", (x) => iqac.removeCommittee(x, ids.ragging)))).toBe("iqac.refuseCommitteeOnRecord");
    await left(ids.icc, "FACULTY");
    expect(await refusal(as("ADMIN", (x) => iqac.removeCommittee(x, ids.icc)))).toBe("taken");
  });

  it("every change is told to those who remain, and logged in words", async () => {
    await sit(ids.icc, "FACULTY");
    await sit(ids.icc, "WARDEN");
    const told = async (who: Who) => (await owner.notification.findMany({ where: { userId: people[who].user }, orderBy: { createdAt: "asc" }, select: { titleKey: true, titleVars: true, url: true } })).map((n) => `${n.titleKey} ${(JSON.parse(n.titleVars) as { name: string }).name} ${n.url}`);
    await left(ids.icc, "WARDEN");
    await left(ids.icc, "WARDEN");
    expect(await told("FACULTY")).toEqual(["iqac.notifyMemberConfirmed ZZ FACULTY", "iqac.notifyMemberPicked ZZ WARDEN", "iqac.notifyMemberConfirmed ZZ WARDEN", "iqac.notifyMemberLeft ZZ WARDEN"].map((x) => `${x} /admin/committees`));
    expect(await told("LIBRARIAN")).toEqual([]);
    const actions = (await owner.auditLog.findMany({ where: { schoolId: ids.college }, select: { action: true } })).map((r) => r.action);
    expect(actions.filter((a) => a === "iqac.member.left")).toHaveLength(1);
    for (const a of actions) expect([a, actionKey(a)]).not.toEqual([a, null]);
  });

  it("a member marked as left hears of it, and so does the principal, also when it was the last one and nobody sits any more", async () => {
    await sit(ids.icc, "FACULTY");
    await sit(ids.icc, "WARDEN");
    await owner.membership.update({ where: { id: people.WARDEN.membership }, data: { leftAt: new Date("2026-12-01T00:00:00Z") } });
    await owner.notification.deleteMany({ where: { schoolId: ids.college } });
    await left(ids.icc, "WARDEN");
    await left(ids.icc, "FACULTY");
    expect(await seats("FACULTY")).toEqual([]);
    const told = async (who: Who) => (await owner.notification.findMany({ where: { userId: people[who].user }, orderBy: { createdAt: "asc" }, select: { titleKey: true, titleVars: true, url: true } })).map((n) => `${n.titleKey} ${(JSON.parse(n.titleVars) as { name: string }).name} ${n.url}`);
    // Of the last one the principal hears, too, that nobody is left who can open the cases.
    expect(await told("PRINCIPAL")).toEqual(["iqac.notifyMemberLeft ZZ WARDEN /admin/committees", "iqac.notifyLastMemberLeft ZZ FACULTY /admin/committees"]);
    // Whoever still sat hears of the first; of their own leaving with no link, as the page of the committee has shut for them.
    expect(await told("FACULTY")).toEqual(["iqac.notifyMemberLeft ZZ WARDEN /admin/committees", "iqac.notifyMemberLeft ZZ FACULTY null"]);
    // Nobody is told at a college they have left.
    expect(await told("WARDEN")).toEqual([]);
  });

  it("a member whose first day is still to come is told of the confirmation, though the seat is not open yet", async () => {
    await sit(ids.icc, "LIBRARIAN", { joinedOn: "2027-01-01" });
    expect(await seats("LIBRARIAN")).toEqual([]);
    expect((await owner.notification.findMany({ where: { userId: people.LIBRARIAN.user }, select: { titleKey: true } })).map((n) => n.titleKey)).toEqual(["iqac.notifyMemberConfirmed"]);
  });

  it("a term over three years is counted from the day the member was added, and warned of as long as it runs", async () => {
    await pick(ids.icc, seat("FACULTY", { termEndsOn: "2030-01-01" }));
    const long = async () => ((await seen("ADMIN", ids.icc))!.warnings ?? []).find((w) => w.code === "TERM")?.names;
    expect(await long()).toEqual(["ZZ FACULTY"]);
    at("2028-06-01");
    expect(await long()).toEqual(["ZZ FACULTY"]);
  });

  it("names a member who was made head of department or given an office account after they were picked, until the office marks them as left", async () => {
    await sit(ids.icc, "FACULTY");
    const barred = async () => ((await seen("ADMIN", ids.icc))!.warnings ?? []).find((w) => w.code === "BARRED")?.names;
    expect(await barred()).toBeUndefined();
    await owner.membership.update({ where: { id: people.FACULTY.membership }, data: { role: "HOD" } });
    try {
      expect(await barred()).toEqual(["ZZ FACULTY"]);
      expect(await page("ADMIN")).toContain("ZZ FACULTY may not sit on this committee any longer");
      await left(ids.icc, "FACULTY");
      expect(await barred()).toBeUndefined();
    } finally {
      await owner.membership.update({ where: { id: people.FACULTY.membership }, data: { role: "FACULTY" } });
    }
  });

  it("the page warns what the rules ask and refuses nothing: presiding, half women, staff, outside, term", async () => {
    await pick(ids.icc, seat("FACULTY", { seat: "TEACHER", termEndsOn: "2030-01-01" }));
    const codes = async () => ((await seen("ADMIN", ids.icc))!.warnings ?? []).map((w) => w.code);
    expect(await codes()).toEqual(c.ICC_WARNINGS.filter((w) => w !== "BARRED"));
    expect((await seen("IQAC", ids.icc))!.warnings).toBeUndefined();
    await owner.staffRecord.createMany({ data: (["FACULTY2", "LIBRARIAN", "WARDEN"] as Who[]).map((w) => ({ schoolId: ids.college, membershipId: people[w].membership, gender: "F" })) });
    await owner.facultyRecord.create({ data: { schoolId: ids.college, membershipId: people.FACULTY2.membership, designation: "ASSOCIATE_PROFESSOR", appointment: "REGULAR", highestQualification: "PHD" } });
    await left(ids.icc, "FACULTY");
    await pick(ids.icc, seat("FACULTY2", { seat: "PRESIDING", termEndsOn: "2029-12-23" }));
    for (const w of ["LIBRARIAN", "WARDEN"] as Who[]) await pick(ids.icc, seat(w, { seat: "NON_TEACHING", termEndsOn: "2029-12-23" }));
    for (const [name, s] of [["ZZ T1", "TEACHER"], ["ZZ T2", "TEACHER"], ["ZZ NGO", "OUTSIDE"]] as const) await pick(ids.icc, seat(null, { name, seat: s, termEndsOn: "2029-12-23" }));
    expect(await as("ADMIN", async () => iccWarnings(ids.college, (await listedMembers(ids.college, [ids.icc])).get(ids.icc)!))).toEqual([]);
    await pick(ids.icc, seat(null, { name: "ZZ Student", seat: "STUDENT" }));
    expect((await seen("PRINCIPAL", ids.icc))!.warnings).toEqual([{ code: "HALF_WOMEN", n: 3, of: 7 }, { code: "TERM", names: ["ZZ Student"] }]);
    const drawn = await page("ADMIN");
    expect(drawn).toContain("The staff records show 3 of 7");
    expect(drawn).toContain("Without a last day, or longer: ZZ Student.");
    expect(drawn).toContain("two accounts that were never joined counts as two people");
    // Whom the rule bars is not offered for the internal committee, and is for the other.
    const [icc, ragging] = [drawn.slice(drawn.indexOf("ZZ Internal Committee")), drawn.slice(drawn.indexOf("ZZ Anti-ragging Committee"), drawn.indexOf("ZZ Internal Committee"))];
    expect([icc.includes("ZZ HEADING ("), ragging.includes("ZZ HEADING ("), icc.includes("ZZ IQAC (")]).toEqual([false, true, true]);
  });
});

describe("the doors and the forms", () => {
  it("pick, confirm and leave answer the list; a wrong role is 403, another college's member 404, a body without the act 422", async () => {
    const at2 = (memberId = "") => ({ params: Promise.resolve({ committeeId: ids.icc, memberId }) });
    await asDoor("ADMIN", `POST /api/v1/committees/${ids.icc}/members`);
    expect((await pickDoor(post({}), at2())).status).toBe(422);
    expect((await pickDoor(post(seat("LIBRARIAN")), at2())).status).toBe(200);
    const id = (await rowOf(ids.icc, "LIBRARIAN")).id;
    await asDoor("PRINCIPAL", `POST /api/v1/committees/${ids.icc}/members`);
    expect((await pickDoor(post(seat("FACULTY")), at2())).status).toBe(403);
    await asDoor("PRINCIPAL", `POST /api/v1/committees/${ids.icc}/members/${id}/confirm`);
    expect((await confirmDoor(post({}), at2(id))).status).toBe(422);
    const ok = await confirmDoor(post({ confirm: true }), at2(id));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as Awaited<ReturnType<typeof iqac.listCommittees>>).items.find((x) => x.id === ids.icc)!.members).toMatchObject([{ name: "ZZ LIBRARIAN", confirmed: true }]);
    await asDoor("LIBRARIAN", "GET /api/v1/me");
    expect(((await (await meDoor()).json()) as c.Me).committeeSeats).toEqual(["ICC"]);
    await asDoor("LIBRARIAN", "GET /api/v1/iqac/committees");
    expect(((await (await committeesDoor(new Request("http://localhost/api/v1/iqac/committees"))).json()) as Awaited<ReturnType<typeof iqac.listCommittees>>).items.map((x) => x.id)).toEqual([ids.icc]);
    await asDoor("FARADMIN", `POST /api/v1/committees/${ids.icc}/members/${id}/leave`);
    expect((await leaveDoor(post({}), at2(id))).status).toBe(404);
    await asDoor("ADMIN", `POST /api/v1/committees/${ids.icc}/members/${id}/leave`);
    expect((await leaveDoor(post({ note: "ZZ transferred" }), at2(id))).status).toBe(200);
    // Why somebody left can be a case: what a caller adds is not kept.
    expect((await owner.auditLog.findMany({ where: { schoolId: ids.college, action: "iqac.member.left" }, select: { meta: true } })).map((r) => r.meta).join()).not.toContain("transferred");
    expect(await seats("LIBRARIAN")).toEqual([]);
    await asDoor("STUDENT", "GET /api/v1/me");
    expect(((await (await meDoor()).json()) as c.Me).committeeSeats).toBeUndefined();
  });

  it("the page's forms add and confirm, answer beside the box, and a member's minutes go up from the page", async () => {
    const form = (x: Record<string, string | File>) => { const f = new FormData(); for (const [k, v] of Object.entries({ back: "/admin/committees", committeeId: ids.icc, ...x })) f.set(k, v); return f; };
    await asDoor("ADMIN", "POST /admin/committees");
    expect(await pickMemberAction(FORM_IDLE, form({ membershipId: people.FACULTY.membership, seat: "TEACHER" }))).toMatchObject({ ok: false, field: "termEndsOn" });
    expect(await pickMemberAction(FORM_IDLE, form({ membershipId: people.FACULTY.membership, seat: "TEACHER", termEndsOn: "2028-12-23" }))).toMatchObject({ ok: true, message: "The member is added." });
    await asDoor("PRINCIPAL", "POST /admin/committees");
    expect(await page("PRINCIPAL")).toContain("Confirm this member");
    expect(await confirmMemberAction(FORM_IDLE, form({ memberId: (await rowOf(ids.icc, "FACULTY")).id }))).toMatchObject({ ok: true, message: "The member is confirmed." });
    await asDoor("FACULTY", "POST /admin/committees");
    const pdf = new File([`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`], "minutes.pdf", { type: "application/pdf" });
    expect(await addMeetingAction(FORM_IDLE, form({ at: "2026-12-20", actionTaken: "ZZ heard", file: pdf }))).toMatchObject({ ok: true });
    const m = await owner.committeeMeeting.findFirstOrThrow({ where: { committeeId: ids.icc } });
    expect(await owner.iqacFile.findFirst({ where: { fileId: m.minutesFileId! }, select: { purpose: true, title: true } })).toEqual({ purpose: "MINUTES", title: "ZZ Internal Committee 2026-12-20" });
    expect(await page("ADMIN")).not.toContain("ZZ heard");
  });
});
