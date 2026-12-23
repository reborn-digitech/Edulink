/**
 * A committee's work on a harassment or ragging case (24 December 2026, src/lib/cases/work.ts and app/api/v1/cases).
 *
 *   on paper        a complaint entered by a member, once, whoever may not enter one, and who is told of it;
 *   the reader      the list with no name in it, one case as each seat reads it, and nothing at all for anybody else;
 *   the steps       the legal days worked by hand, the head's police clock, under eighteen, hearings and who sat;
 *   the finding     each only after what the rules want before it;
 *   stepping aside  a member's own word, and what becomes of the case when nobody is left.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security, as gap-keeper.test.ts does. One ZZ college of this
 * suite's own, removed at the end by its id.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
const signedIn = vi.hoisted(() => ({ as: null as unknown }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), getSession: async () => signedIn.as }));

import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { caseDetailSchema, caseEnterSchema, caseFindingSaveSchema, caseListSchema, caseStepSaveSchema, type CaseFinding, type CaseStepCode } from "@edulink/contracts";
import { GET as listDoor, POST as enterDoor } from "@/app/api/v1/cases/route";
import { GET as openDoor } from "@/app/api/v1/cases/[caseId]/route";
import { POST as stepDoor } from "@/app/api/v1/cases/[caseId]/steps/route";
import { POST as strikeDoor } from "@/app/api/v1/cases/[caseId]/steps/[stepId]/strike/route";
import { POST as removeDoor } from "@/app/api/v1/cases/[caseId]/people/[partyId]/remove/route";
import { POST as peopleDoor } from "@/app/api/v1/cases/[caseId]/people/route";
import { CASES } from "@/lib/api-catalog/cases";
import { addPerson, addStep, answerAbout, caseDetail, caseList, enterCase, enterFinding, findPeople, removePerson, strikeOut, writeLateReason } from "@/lib/cases/work";
import { caseFileFor, casePersonOf } from "@/lib/cases/access";
import { proposeOrder } from "@/lib/cases/orders";
import { db } from "@/lib/db";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";
import type { ActiveContext } from "@/lib/session";
import { forTenant, NO_TENANT } from "@/lib/tenant-context";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);
const NOW = at("2026-07-20");
const ROLE = { HEAD: "PRINCIPAL", OFFICE: "ADMIN", ICC1: "FACULTY", ICC2: "FACULTY", ICC3: "HOD", ICC4: "LIBRARIAN", RAG1: "FACULTY", RAG2: "WARDEN", PLAIN: "FACULTY", PUPIL: "STUDENT", MINOR: "STUDENT", EIGHTEEN: "STUDENT", OTHER: "STUDENT", WITNESS: "STUDENT", GONE: "STUDENT", OUTSIDE: "ADMIN" } as const;
type Who = keyof typeof ROLE;
const ALL = Object.keys(ROLE) as Who[];
const ICC: Who[] = ["ICC1", "ICC2", "ICC3", "ICC4"];
const BORN: Partial<Record<Who, string>> = { MINOR: "2008-08-02", EIGHTEEN: "2008-07-01" };
const people = {} as Record<Who, { schoolId: string; userId: string; membershipId: string; name: string }>;
const users: string[] = [];
const ids = { college: "", school: "", ICC: "", ANTI_RAGGING: "", department: "" };
const seats = {} as Record<string, string>;

const ctx = (who: Who): ActiveContext => ({
  sessionId: "test", membershipId: people[who].membershipId, schoolId: people[who].schoolId, role: ROLE[who] as ActiveContext["role"],
  user: { id: people[who].userId, name: "Test", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
const as = <T,>(who: Who, work: (c: ActiveContext) => Promise<T>) => forTenant({ ...NO_TENANT, schoolIds: [people[who].schoolId], userId: people[who].userId }, () => work(ctx(who)));
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => (e.key ?? e.message ?? "refused").replace("caseWork.", ""));

type PartIn = { part: string; who?: Who; typed?: string };
const personIn = (p: PartIn) => ({ part: p.part, membershipId: p.who ? people[p.who].membershipId : null, typedName: p.typed ?? null });
let words = 0;
const paper = (more: Record<string, unknown> = {}, parts: PartIn[] = [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }]) =>
  caseEnterSchema.parse({ kind: "HARASSMENT", receivedHow: "PAPER", receivedAt: at("2026-07-01").toISOString(), text: `ZZ words on paper, number ${++words}`, people: parts.map(personIn), ...more });
const enter = async (more: Record<string, unknown> = {}, parts?: PartIn[], now = at("2026-07-01", "12:00")) => (await as(more.kind === "RAGGING" ? "RAG1" : "ICC2", (c) => enterCase(c, paper(more, parts), now))).id;
const step = (who: Who, caseId: string, code: CaseStepCode, day: string, more: { time?: string; now?: Date; [k: string]: unknown } = {}) => {
  const { time, now, ...rest } = more;
  return as(who, (c) => addStep(c, caseId, caseStepSaveSchema.parse({ code, at: at(day, time).toISOString(), ...rest }), now ?? at(day, "23:00")));
};
const open = (who: Who, caseId: string, now = NOW) => as(who, async (c) => caseDetailSchema.parse(await caseDetail(c, caseId, now)));
const listed = async (who: Who, now = NOW) => as(who, async (c) => caseListSchema.parse(await caseList(c, 1, now)));
const seesIn = async (caseId: string, now = NOW, of: readonly Who[] = ALL.filter((w) => w !== "OUTSIDE")) => {
  const out: Who[] = [];
  for (const who of of) if ((await listed(who, now)).items.some((i) => i.id === caseId)) out.push(who);
  return out;
};
const finding = (who: Who, caseId: string, code: CaseFinding | null, day: string, note = "") => as(who, (c) => enterFinding(c, caseId, { finding: code, note }, at(day)));
const partyId = async (caseId: string, who: Who) => (await owner.caseParty.findFirstOrThrow({ where: { caseId, membershipId: people[who].membershipId } })).id;
const stateOf = async (caseId: string) => (await owner.caseFile.findUniqueOrThrow({ where: { id: caseId }, select: { grievance: { select: { status: true } } } })).grievance!.status;
const openings = (caseId: string) => owner.caseRead.count({ where: { caseId } });
const told = async () => {
  const rows = await owner.notification.findMany({ where: { schoolId: ids.college } });
  await owner.notification.deleteMany({ where: { schoolId: ids.college } });
  return { who: ALL.filter((w) => rows.some((r) => r.userId === people[w].userId)), text: JSON.stringify(rows.map((r) => ({ ...r, userId: "", schoolId: "", id: "" }))), count: rows.length };
};
const inEngineering = async (work: () => Promise<void>) => {
  const p = await owner.programme.create({ data: { schoolId: ids.college, departmentId: ids.department, code: "ZZBE", name: "ZZ BE", level: "UG", durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" } });
  try {
    await work();
  } finally {
    await owner.programme.delete({ where: { id: p.id } });
  }
};

beforeAll(async () => {
  for (const [key, kind] of [["college", "COLLEGE"], ["school", "SCHOOL"]] as const)
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap hearing ${key} ${STAMP}`, slug: `zz-gap-hearing-${key}-${STAMP}`, code: `ZGH${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-hearing-${key}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true } as never, select: { id: true } })).id;
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids.college, module })) });
  ids.department = (await owner.department.create({ data: { schoolId: ids.college, code: "ZZ", name: "ZZ Arts" } })).id;
  for (const who of ALL) {
    const name = `Zzhearing ${who.toLowerCase()}`;
    const userId = (await owner.user.create({ data: { name, email: `zz-gap-hearing-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", birthdate: new Date(`${BORN[who] ?? "1990-01-01"}T00:00:00Z`), isTestFixture: true }, select: { id: true } })).id;
    users.push(userId);
    const schoolId = who === "OUTSIDE" ? ids.school : ids.college;
    people[who] = { schoolId, userId, name, membershipId: (await owner.membership.create({ data: { userId, schoolId, role: ROLE[who], status: "ACTIVE", ...(who === "GONE" ? { leftAt: at("2026-06-15") } : {}) }, select: { id: true } })).id };
  }
  for (const kind of ["ICC", "ANTI_RAGGING"] as const) ids[kind] = (await owner.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
}, 60_000);
beforeEach(async () => {
  signedIn.as = null;
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.caseFile.deleteMany({ where: { schoolId: ids.college } });
  await owner.grievance.deleteMany({ where: { schoolId: ids.college } });
  await owner.committeeMember.deleteMany({ where: { committeeId: { in: [ids.ICC, ids.ANTI_RAGGING] } } });
  for (const [kind, who] of [...ICC.map((w) => ["ICC", w] as const), ["ANTI_RAGGING", "RAG1"] as const, ["ANTI_RAGGING", "RAG2"] as const])
    seats[who] = (await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids[kind], membershipId: people[who].membershipId, name: people[who].name, seat: who === "ICC1" ? "PRESIDING" : "TEACHER", confirmedAt: at("2026-06-01"), confirmedByUserId: people.HEAD.userId } })).id;
});
afterAll(async () => {
  const schools = [ids.college, ids.school].filter(Boolean);
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("a complaint that came on paper", () => {
  it("is entered by a member of its committee, is one complaint like any other, and its committee sees it at once", async () => {
    const answer = await as("ICC2", (c) => enterCase(c, paper(), at("2026-07-01", "12:00")));
    expect(answer).toMatchObject({ ok: true, warnings: [] });
    const f = await owner.caseFile.findUniqueOrThrow({ where: { id: answer.id }, include: { grievance: true, parties: { orderBy: { part: "asc" } } } });
    expect(f).toMatchObject({ kind: "HARASSMENT", receivedHow: "PAPER", receivedAt: at("2026-07-01"), reference: answer.reference, createdByUserId: people.ICC2.userId, grievance: { committeeKind: "ICC", status: "OPEN", dueOn: "2026-09-29", filedAt: at("2026-07-01"), byMembershipId: people.PUPIL.membershipId } });
    expect(f.aboutAnsweredAt).not.toBeNull();
    expect(f.parties.map((p) => [p.part, p.membershipId])).toEqual([["COMPLAINANT", people.PUPIL.membershipId], ["COMPLAINED_OF", people.OTHER.membershipId]]);
    expect(await seesIn(answer.id)).toEqual(ICC);
    const lines = await owner.auditLog.findMany({ where: { schoolId: ids.college, createdAt: { gte: new Date(STAMP) }, targetId: answer.reference } });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ action: "case.open", actorUserId: null });
  });

  it("tells the committee, less whoever entered it and whoever is named, with no name, kind or day; the head hears nothing of harassment and is told of ragging", async () => {
    await as("ICC2", (c) => enterCase(c, paper({}, [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "ICC3" }]), at("2026-07-01", "12:00")));
    const first = await told();
    expect(first).toMatchObject({ who: ["ICC1", "ICC4"], count: 2 });
    for (const word of ["Zzhearing", "ZZ words", "HARASS", "harass", "2026-07", "Internal"]) expect(first.text).not.toContain(word);
    await enter({ kind: "RAGGING" });
    const second = await told();
    expect(second.who).toEqual(["HEAD", "RAG2"]);
    expect(second.text.toLowerCase()).not.toContain("ragging");
  });

  it("sent twice, or twice at the same moment, is one complaint and is told once; another person's own entry is another", async () => {
    const same = paper();
    const send = (who: Who) => as(who, (c) => enterCase(c, same, at("2026-07-01", "12:00")));
    const [a, b] = await Promise.all([send("ICC2"), send("ICC2")]);
    expect(b.id).toBe(a.id);
    expect((await send("ICC2")).id).toBe(a.id);
    expect(await owner.grievance.count({ where: { schoolId: ids.college } })).toBe(1);
    expect((await told()).count).toBe(3);
    expect((await send("ICC1")).id).not.toBe(a.id);
  });

  it("from somebody with no account names no person on the complaint, and the answer says that a typed name shuts nobody out", async () => {
    const parts = [{ part: "COMPLAINANT", typed: "ZZ Applicant" }, { part: "COMPLAINED_OF", typed: "ZZ Somebody" }];
    const answer = await as("ICC2", (c) => enterCase(c, paper({ receivedHow: "HELPLINE" }, parts), at("2026-07-01", "12:00")));
    expect(answer.warnings).toEqual(["TYPED_NAME"]);
    expect((await owner.caseFile.findUniqueOrThrow({ where: { id: answer.id }, include: { grievance: true } })).grievance!.byMembershipId).toBeNull();
    expect((await open("ICC1", answer.id)).people).toMatchObject([{ name: "ZZ Applicant", hasAccount: false, student: null }, { name: "ZZ Somebody", hasAccount: false }]);
    expect((await as("ICC2", (c) => enterCase(c, paper({}, [{ part: "AFFECTED", who: "PUPIL" }]), at("2026-07-01", "12:00")))).warnings).toEqual(["NOBODY_COMPLAINED_OF"]);
  });

  it("is refused to everybody else, for another committee's kind, and with a day or a person that cannot be", async () => {
    const send = (who: Who, more: Record<string, unknown> = {}, parts?: PartIn[]) => refusal(as(who, (c) => enterCase(c, paper(more, parts), at("2026-07-01", "12:00"))));
    for (const who of ["HEAD", "OFFICE", "RAG1", "PLAIN", "PUPIL"] as const) expect(await send(who), who).toBe("access.wrongRoleForThisAction");
    expect(await send("ICC1", { kind: "RAGGING" })).toBe("access.wrongRoleForThisAction");
    expect(await send("OUTSIDE")).not.toBe("taken");
    expect(await send("HEAD", { kind: "RAGGING" })).toBe("taken");
    expect(await send("ICC1", { receivedAt: at("2026-07-02").toISOString() })).toBe("refuseFuture");
    expect(await send("ICC1", { incidentOn: "2026-07-02" })).toBe("refuseIncident");
    expect(await send("ICC1", {}, [{ part: "COMPLAINED_OF", who: "OUTSIDE" }])).toBe("refuseNotHere");
    expect(await send("ICC1", {}, [{ part: "STEPPED_ASIDE", who: "ICC2" }])).toBe("refuseNotYours");
    // With nobody sitting on the committee the head takes it in, and still not the office.
    await owner.committeeMember.updateMany({ where: { committeeId: ids.ICC }, data: { leftAt: at("2026-06-30") } });
    expect([await send("HEAD"), await send("OFFICE"), await send("ICC1")]).toEqual(["taken", "access.wrongRoleForThisAction", "access.wrongRoleForThisAction"]);
    expect((await listed("HEAD")).canEnter).toEqual(["HARASSMENT", "RAGGING"]);
  });

  it("needs the quality module, which a case already open does not", async () => {
    const id = await enter();
    await owner.schoolModule.deleteMany({ where: { schoolId: ids.college, module: "IQAC" } });
    try {
      expect(await refusal(enter())).toBe("modules.refuseOff");
      expect((await listed("ICC1")).canEnter).toEqual([]);
      expect((await open("ICC1", id)).id).toBe(id);
    } finally {
      await owner.schoolModule.create({ data: { schoolId: ids.college, module: "IQAC" } });
    }
  });
});

describe("the list", () => {
  it("holds a reference, a state and the next legal day, and no name; each committee its own kind", async () => {
    const [harassment, ragging] = [await enter(), await enter({ kind: "RAGGING", receivedAt: at("2026-07-01", "10:15").toISOString() })];
    const mine = await listed("ICC1");
    expect(mine).toMatchObject({ seats: ["ICC"], canEnter: ["HARASSMENT"], more: false, items: [{ id: harassment, kind: "HARASSMENT", state: "OPEN", receivedOn: "2026-07-01", closedOn: null, waitsForAbout: false, next: { code: "COPY", dueOn: "2026-07-08", late: true } }] });
    expect(JSON.stringify(mine)).not.toMatch(/Zzhearing|ZZ words/);
    expect((await listed("RAG2")).items.map((i) => [i.id, i.next?.code, i.next?.dueAt])).toEqual([[ragging, "POLICE", at("2026-07-02", "10:15").toISOString()]]);
    expect(await seesIn(ragging)).toEqual(["HEAD", "RAG1", "RAG2"]);
    expect(await listed("PLAIN")).toEqual({ items: [], seats: [], canEnter: [], more: false });
    expect((await listed("OFFICE")).items).toEqual([]);
  });

  it("before the report the head sees of a harassment case only that two people should be kept apart", async () => {
    const id = await enter();
    expect((await listed("HEAD")).items).toEqual([]);
    await told();
    const { id: partyId } = await owner.caseParty.findFirstOrThrow({ where: { schoolId: ids.college, caseId: id, part: "COMPLAINED_OF" } });
    await as("ICC1", (c) => proposeOrder(casePersonOf(c)!, id, { partyId, actionCode: "RELIEF_OTHER", fromOn: null, toOn: null, reasons: "ZZ Move her", note: "ZZ to the other batch" }, at("2026-07-03")));
    expect((await told()).who).toEqual(["HEAD"]);
    expect((await listed("HEAD")).items).toMatchObject([{ id, relief: true, next: null }]);
    expect(await refusal(open("HEAD", id))).toBe("access.entryNotFound");
    expect(await openings(id)).toBe(0);
  });

  it("a page is filled with what the reader may see, so that nothing tells a named member of a case kept from them", async () => {
    const made = await owner.caseFile.createManyAndReturn({ data: Array.from({ length: 52 }, (_, i) => ({ schoolId: ids.college, kind: "HARASSMENT", reference: `HEAR${String(i).padStart(4, "0")}`, receivedAt: new Date(at("2026-06-01").getTime() + i * 60_000), receivedHow: "PAPER", aboutAnsweredAt: NOW })), select: { id: true } });
    await owner.caseParty.createMany({ data: made.slice(50).map((f) => ({ schoolId: ids.college, caseId: f.id, part: "WITNESS", membershipId: people.ICC3.membershipId })) });
    const page = (who: Who, n: number) => as(who, (c) => caseList(c, n, NOW)).then((l) => [l.items.length, l.more]);
    expect([await page("ICC1", 1), await page("ICC1", 2), await page("ICC3", 1)]).toEqual([[50, true], [2, false], [50, false]]);
  }, 60_000);
});

describe("one case", () => {
  it("opens for the committee whole, each opening written first, and for nobody else, who leave no trace", async () => {
    const id = await enter({}, [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }, { part: "WITNESS", who: "WITNESS" }, { part: "WITNESS", who: "ICC4" }]);
    for (const who of ALL.filter((w) => !["ICC1", "ICC2", "ICC3"].includes(w))) expect(await refusal(open(who, id)), who).toBe("access.entryNotFound");
    expect(await openings(id)).toBe(0);
    const seen = await open("ICC2", id);
    expect(await openings(id)).toBe(1);
    expect(seen).toMatchObject({ seat: "ICC", receivedHow: "PAPER", finding: null, warnings: [] });
    expect(seen.text).toContain("ZZ words on paper");
    expect(seen.people.map((p) => p.part)).toEqual(["COMPLAINANT", "COMPLAINED_OF", "WITNESS", "WITNESS"]);
    expect(seen.reads).toBeUndefined();
    expect((await open("ICC1", id)).reads?.map((r) => [r.by, r.seat, r.what])).toEqual([[people.ICC1.name, "ICC", "CASE"], [people.ICC2.name, "ICC", "CASE"]].sort());
    expect(seen.may).toEqual(expect.arrayContaining(["COPY_SENT", "HEARING", "STEPPED_ASIDE", "people", "finding", "strike"]));
    for (const code of ["ORDER", "APPEAL", "RELIEF_GIVEN", "HOLD_PUT", "SHOW_CAUSE", "MEMBER_LET_IN", "CONCILIATION_SETTLED", "NO_CHILD_OFFENCE"]) expect(seen.may).not.toContain(code);
  });

  it("the head reads it from the report on, without its witnesses and without what was said at a hearing", async () => {
    const id = await enter({}, [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }, { part: "WITNESS", who: "WITNESS" }]);
    const witness = await partyId(id, "WITNESS");
    await step("ICC1", id, "HEARING_NOTICE", "2026-07-08", { note: "ZZ to the witness", partyId: witness });
    await step("ICC1", id, "HEARING", "2026-07-10", { note: "ZZ what the witness said", memberIds: [seats.ICC1, seats.ICC2, seats.ICC3] });
    await step("ICC1", id, "REPORT", "2026-07-15", { note: "ZZ the report" });
    expect((await told()).who).toContain("HEAD");
    const head = await open("HEAD", id);
    expect(JSON.stringify(head)).not.toMatch(new RegExp(`${people.WITNESS.name}|ZZ to the witness|ZZ what the witness said|${witness}`));
    expect(head.people.map((p) => p.part)).toEqual(["COMPLAINANT", "COMPLAINED_OF"]);
    expect(head.steps.map((s) => [s.code, s.note, s.withheld ?? false])).toEqual([["HEARING_NOTICE", "", true], ["HEARING", "", true], ["REPORT", "ZZ the report", false]]);
    expect(head.may).toEqual(["POLICE_REPORT", "SHOW_CAUSE", "ANSWER", "NOTE", "strike"]);
    expect(head.reads).toHaveLength(1);
    expect(JSON.stringify(await open("ICC2", id))).toContain("ZZ what the witness said");
  });

  it("gives the legal days of 1 July worked by hand, and an inquiry that ended is late no more", async () => {
    const id = await enter({ incidentOn: "2026-06-20" });
    const days = async (now: string) => Object.fromEntries((await open("ICC1", id, at(now))).days.map((d) => [d.code, [d.dueOn, d.doneOn, d.late]]));
    expect(await days("2026-07-02")).toMatchObject({ COPY: ["2026-07-08", null, false], INQUIRY: ["2026-09-29", null, false] });
    await step("ICC1", id, "COPY_SENT", "2026-07-03");
    expect(await stateOf(id)).toBe("ACKNOWLEDGED");
    await step("ICC1", id, "COPY_RECEIVED", "2026-07-06");
    await step("ICC1", id, "INQUIRY_ENDED", "2026-09-18");
    await step("ICC1", id, "REPORT", "2026-09-22");
    await step("ICC1", id, "REPORT_SENT", "2026-09-24");
    await step("HEAD", id, "SHOW_CAUSE", "2026-10-12");
    expect(await days("2026-09-30")).toMatchObject({ COPY: ["2026-07-08", "2026-07-03", false], REPLY: ["2026-07-16", null, false], INQUIRY: ["2026-09-29", "2026-09-18", false], REPORT: ["2026-09-28", "2026-09-22", false], APPEAL: ["2026-10-22", null, false], COLLEGE: ["2026-10-24", null, false], ANSWER: ["2026-10-22", null, false] });
  });

  it("a complaint of 10 March is in time to 10 June, wants the committee's reasons to 10 September, and is taken after that", async () => {
    const late = async (day: string) => {
      const answer = await as("ICC2", (c) => enterCase(c, paper({ incidentOn: "2026-03-10", receivedAt: at(day).toISOString() }), at(day, "12:00")));
      return { id: answer.id, said: answer.warnings, shown: (await open("ICC1", answer.id, at(day, "13:00"))).warnings };
    };
    expect(await late("2026-06-10")).toMatchObject({ said: [], shown: [] });
    const eleventh = await late("2026-06-11");
    expect(eleventh).toMatchObject({ said: ["LATE_REASON"], shown: ["LATE_REASON"] });
    expect(await late("2026-09-10")).toMatchObject({ said: ["LATE_REASON"] });
    const after = await late("2026-09-11");
    expect(after).toMatchObject({ said: ["LATE_AFTER"], shown: ["LATE_AFTER"] });
    const write = (id: string, reason: string) => as("ICC1", (c) => writeLateReason(c, id, reason, at("2026-09-12")));
    await write(eleventh.id, "ZZ she was in hospital");
    await write(eleventh.id, "ZZ she was in hospital");
    expect(await refusal(write(eleventh.id, "ZZ another reason"))).toBe("refuseAnswered");
    expect(await refusal(write(after.id, "ZZ too late"))).toBe("refuseNotYours");
    expect(await open("ICC1", eleventh.id, at("2026-09-12"))).toMatchObject({ lateReason: "ZZ she was in hospital", warnings: [] });
  });
});

describe("the steps", () => {
  it("pressed twice, or twice at once, a step is one; two different steps at one moment both stand", async () => {
    const id = await enter();
    const copy = () => step("ICC1", id, "COPY_SENT", "2026-07-03");
    const [a, b] = await Promise.all([copy(), copy()]);
    expect([b.id, (await copy()).id]).toEqual([a.id, a.id]);
    await Promise.all([step("ICC1", id, "INQUIRY_BEGUN", "2026-07-04"), step("ICC2", id, "NOTE", "2026-07-04", { note: "ZZ" })]);
    expect((await owner.caseStep.findMany({ where: { caseId: id } })).map((s) => s.code).sort()).toEqual(["COPY_SENT", "INQUIRY_BEGUN", "NOTE"]);
  });

  it("is refused for a day to come, a day before the complaint, without its words, and to whoever it is not for", async () => {
    const [id, ragging] = [await enter(), await enter({ kind: "RAGGING" })];
    expect(await refusal(step("ICC1", id, "COPY_SENT", "2026-07-03", { now: at("2026-07-03", "09:59") }))).toBe("refuseFuture");
    expect(await refusal(step("ICC1", id, "COPY_SENT", "2026-06-30", { now: NOW }))).toBe("refuseBeforeReceived");
    expect(await refusal(step("ICC1", id, "NOTE", "2026-07-03"))).toBe("refuseNoWords");
    // An order, relief, an appeal and a hold have doors of their own; the rest are the head's.
    for (const code of ["ORDER", "RELIEF_ASKED", "RELIEF_GIVEN", "RELIEF_ENDED", "APPEAL", "APPEAL_RESULT", "HOLD_PUT", "HOLD_LIFTED", "SHOW_CAUSE", "SUSPENSION", "NO_CRIME_SHOWN"] as const) expect(await refusal(step("ICC1", id, code, "2026-07-03", { note: "ZZ" })), code).toBe("refuseNotYours");
    expect(await refusal(step("RAG1", ragging, "SUSPENSION", "2026-07-03"))).toBe("refuseNotYours");
    expect(await refusal(step("HEAD", ragging, "HEARING", "2026-07-03", { memberIds: [seats.RAG1] }))).toBe("refuseNotYours");
    for (const who of ["HEAD", "OFFICE", "RAG1", "PLAIN", "OUTSIDE"] as const) expect(await refusal(step(who, id, "NOTE", "2026-07-03", { note: "ZZ" })), who).toBe("access.entryNotFound");
    expect(await owner.caseStep.count({ where: { caseId: { in: [id, ragging] } } })).toBe(0);
  });

  it("a copy goes to the person complained of: the only one by itself, one of two by name, and is received by whoever it was sent to", async () => {
    const id = await enter({}, [{ part: "COMPLAINANT", who: "PUPIL" }]);
    expect(await refusal(step("ICC1", id, "COPY_SENT", "2026-07-03"))).toBe("refuseNobody");
    const add = (who: Who) => as("ICC1", (c) => addPerson(c, id, personIn({ part: "COMPLAINED_OF", who }), NOW));
    const [one, two] = [(await add("OTHER")).id, (await add("EIGHTEEN")).id];
    expect(await refusal(step("ICC1", id, "COPY_SENT", "2026-07-03"))).toBe("refuseWhom");
    expect(await refusal(step("ICC1", id, "COPY_SENT", "2026-07-03", { partyId: await partyId(id, "PUPIL") }))).toBe("refuseWhom");
    await step("ICC1", id, "COPY_SENT", "2026-07-03", { partyId: one });
    expect(await refusal(step("ICC1", id, "COPY_RECEIVED", "2026-07-06", { partyId: two }))).toBe("refuseCopyFirst");
    expect((await step("ICC1", id, "COPY_RECEIVED", "2026-07-06", { partyId: one })).ok).toBe(true);
  });

  it("a paper is the caller's own fresh upload, hangs on its step alone, and stays unspent where the step is refused", async () => {
    const id = await enter();
    const upload = async (who: Who) => (await owner.uploadTicket.create({ data: { userId: people[who].userId, fileId: `${randomUUID()}.pdf`, mime: "application/pdf", size: 10 } })).fileId;
    const [mine, theirs] = [await upload("ICC1"), await upload("ICC2")];
    expect(await refusal(step("ICC1", id, "REPLY", "2026-07-10", { fileId: theirs }))).toBe("iqac.refuseFile");
    expect(await refusal(step("ICC1", id, "HEARING", "2026-07-10", { fileId: mine }))).toBe("refuseSat");
    expect((await owner.uploadTicket.findUniqueOrThrow({ where: { fileId: mine } })).consumedAt).toBeNull();
    const first = await step("ICC1", id, "REPLY", "2026-07-10", { fileId: mine });
    expect((await step("ICC1", id, "REPLY", "2026-07-10", { fileId: mine })).id).toBe(first.id);
    expect(await refusal(step("ICC1", id, "NOTE", "2026-07-11", { fileId: mine, note: "ZZ" }))).toBe("iqac.refuseFile");
    expect(await owner.iqacFile.count({ where: { fileId: mine } })).toBe(0);
    expect((await open("ICC2", id)).steps[0]!.fileId).toBe(mine);
  });

  it("a wrong one is struck out with its reason by somebody who could have entered it, and stays to be read", async () => {
    const id = await enter();
    const sent = (await step("ICC1", id, "REPORT", "2026-07-10")).id;
    const strike = (who: Who, stepId: string, reason = "ZZ on the wrong case") => as(who, (c) => strikeOut(c, id, stepId, reason, NOW));
    expect(await refusal(strike("HEAD", sent))).toBe("refuseStrike");
    expect(await refusal(strike("PLAIN", sent))).toBe("access.entryNotFound");
    expect(await stateOf(id)).toBe("ACKNOWLEDGED");
    await strike("ICC2", sent);
    await strike("ICC1", sent, "ZZ again");
    expect(await stateOf(id)).toBe("OPEN");
    expect((await open("ICC3", id)).steps).toMatchObject([{ id: sent, struck: { by: people.ICC2.name, reason: "ZZ on the wrong case" } }]);
    expect(await refusal(open("HEAD", id))).toBe("access.entryNotFound");
    const other = (await step("ICC1", await enter(), "NOTE", "2026-07-10", { note: "ZZ" })).id;
    expect(await refusal(strike("ICC1", other))).toBe("access.entryNotFound");
    // What stands with an order or a hold is struck by nobody here; an appeal typed on the wrong case is.
    const [order, appeal] = [await owner.caseStep.create({ data: { schoolId: ids.college, caseId: id, code: "ORDER", at: NOW } }), await owner.caseStep.create({ data: { schoolId: ids.college, caseId: id, code: "APPEAL", at: NOW } })];
    expect([await refusal(strike("ICC1", order.id)), await refusal(strike("ICC1", appeal.id))]).toEqual(["refuseStrike", "taken"]);
    // One whose result is entered stands with it.
    const decided = await owner.caseStep.create({ data: { schoolId: ids.college, caseId: id, code: "APPEAL", at: NOW } });
    await owner.caseStep.create({ data: { schoolId: ids.college, caseId: id, code: "APPEAL_RESULT", at: NOW } });
    expect(await refusal(strike("ICC1", decided.id))).toBe("refuseStrike");
  });

  it("the end of an inquiry is not struck out from under the finding: that is taken back first", async () => {
    const id = await enter();
    const ended = (await step("ICC1", id, "INQUIRY_ENDED", "2026-07-20")).id;
    const strike = (stepId: string) => refusal(as("ICC1", (c) => strikeOut(c, id, stepId, "ZZ another day", NOW)));
    await finding("ICC1", id, "NOT_PROVED", "2026-07-21");
    expect(await strike(ended)).toBe("refuseStrikeFinding");
    expect((await owner.caseStep.findUniqueOrThrow({ where: { id: ended } })).struckAt).toBeNull();
    // Entered again with the right day, the finding stands on that one and the wrong one goes.
    const right = (await step("ICC1", id, "INQUIRY_ENDED", "2026-07-21")).id;
    expect([await strike(ended), await strike(right)]).toEqual(["taken", "refuseStrikeFinding"]);
    await finding("ICC1", id, null, "2026-07-22", "ZZ wrong case");
    expect(await strike(right)).toBe("taken");
  });
});

describe("the head's clocks in a ragging case", () => {
  const received = { kind: "RAGGING", receivedAt: at("2026-07-01", "10:15").toISOString() };
  const clock = async (id: string, now: Date) => Object.fromEntries((await open("HEAD", id, now)).days.map((d) => [d.code, [d.dueAt ?? d.dueOn, d.late]]));

  it("the police by 10.15 the next day and the inquiry within seven days, both stopped by what was done", async () => {
    const id = await enter(received);
    expect(await clock(id, at("2026-07-02", "10:15"))).toEqual({ POLICE: [at("2026-07-02", "10:15").toISOString(), false], INQUIRY: ["2026-07-08", false] });
    expect((await clock(id, at("2026-07-02", "10:16"))).POLICE![1]).toBe(true);
    expect((await clock(id, at("2026-07-09"))).INQUIRY![1]).toBe(true);
    await step("HEAD", id, "POLICE_REPORT", "2026-07-02", { time: "10:15", note: "ZZ Station, number 12" });
    await step("HEAD", id, "DISTRICT_TOLD", "2026-07-02");
    await step("HEAD", id, "UNIVERSITY_TOLD", "2026-07-02");
    expect((await step("HEAD", id, "SUSPENSION", "2026-07-02")).ok).toBe(true);
    await step("RAG1", id, "INQUIRY_ENDED", "2026-07-08");
    expect(await clock(id, at("2026-07-20"))).toMatchObject({ POLICE: [at("2026-07-02", "10:15").toISOString(), false], INQUIRY: ["2026-07-08", false] });
  });

  it("'no crime shown' is refused where the college has a course under AICTE, and taken with a reason in an arts college", async () => {
    const id = await enter(received);
    await inEngineering(async () => {
      expect((await open("HEAD", id)).may).not.toContain("NO_CRIME_SHOWN");
      expect(await refusal(step("HEAD", id, "NO_CRIME_SHOWN", "2026-07-01", { time: "18:00", note: "ZZ why" }))).toBe("refuseNoCrime");
    });
    expect((await open("HEAD", id)).may).toContain("NO_CRIME_SHOWN");
    expect(await refusal(step("HEAD", id, "NO_CRIME_SHOWN", "2026-07-01", { time: "18:00" }))).toBe("refuseNoWords");
    expect(await refusal(step("RAG1", id, "NO_CRIME_SHOWN", "2026-07-01", { time: "18:00", note: "ZZ why" }))).toBe("refuseNotYours");
    await step("HEAD", id, "NO_CRIME_SHOWN", "2026-07-01", { time: "18:00", note: "ZZ why" });
    expect((await clock(id, at("2026-07-09"))).POLICE![1]).toBe(false);
  });

  it("where the head is named the committee enters what the head would, and the head learns nothing", async () => {
    const id = await enter(received, [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "HEAD" }]);
    expect((await told()).who).toEqual(["RAG2"]);
    expect(await seesIn(id)).toEqual(["RAG1", "RAG2"]);
    expect((await open("RAG1", id)).may).toEqual(expect.arrayContaining(["NO_CRIME_SHOWN", "SUSPENSION"]));
    expect(await refusal(step("RAG1", id, "NO_CRIME_SHOWN", "2026-07-01", { time: "18:00", note: "ZZ why" }))).toBe("taken");
    const harassment = await enter({}, [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "HEAD" }]);
    expect(await refusal(step("ICC1", harassment, "SHOW_CAUSE", "2026-07-03"))).toBe("refuseNotYours");
    await step("ICC1", harassment, "REPORT", "2026-07-10");
    expect(await refusal(step("ICC1", harassment, "SHOW_CAUSE", "2026-07-11"))).toBe("taken");
    expect(await refusal(open("HEAD", harassment))).toBe("access.entryNotFound");
  });
});

describe("a complainant under eighteen", () => {
  it("is told to the head at once, and the copy and a hearing wait for the police report", async () => {
    const id = await enter({}, [{ part: "COMPLAINANT", who: "MINOR" }, { part: "COMPLAINED_OF", who: "OTHER" }]);
    expect((await told()).who).toEqual(["HEAD", "ICC1", "ICC3", "ICC4"]);
    const sat = { memberIds: [seats.ICC1, seats.ICC2, seats.ICC3] };
    expect(await refusal(step("ICC1", id, "COPY_SENT", "2026-07-03"))).toBe("refusePoliceFirst");
    expect(await refusal(step("ICC1", id, "HEARING", "2026-07-03", sat))).toBe("refusePoliceFirst");
    const waiting = await open("ICC1", id);
    expect(waiting.warnings).toEqual(["POLICE_FIRST"]);
    expect(waiting.may).not.toContain("COPY_SENT");
    const report = await step("HEAD", id, "POLICE_REPORT", "2026-07-03", { time: "09:00", note: "ZZ Station" });
    expect(await refusal(step("ICC1", id, "COPY_SENT", "2026-07-03"))).toBe("taken");
    await as("HEAD", (c) => strikeOut(c, id, report.id, "ZZ another matter", NOW));
    expect(await refusal(step("ICC1", id, "HEARING", "2026-07-04", sat))).toBe("refusePoliceFirst");
  });

  it("a reason why it is no such offence stands in the report's place, and only for a child", async () => {
    const child = await enter({}, [{ part: "AFFECTED", who: "MINOR" }, { part: "COMPLAINED_OF", who: "OTHER" }]);
    expect(await refusal(step("ICC1", child, "NO_CHILD_OFFENCE", "2026-07-03"))).toBe("refuseNoWords");
    await step("ICC1", child, "NO_CHILD_OFFENCE", "2026-07-03", { time: "09:00", note: "ZZ why" });
    expect(await refusal(step("ICC1", child, "COPY_SENT", "2026-07-03"))).toBe("taken");
    // Born on 1 July 2008 she is eighteen that day.
    const grown = await enter({}, [{ part: "COMPLAINANT", who: "EIGHTEEN" }, { part: "COMPLAINED_OF", who: "OTHER" }]);
    expect(await refusal(open("HEAD", grown))).toBe("access.entryNotFound");
    expect(await refusal(step("ICC1", grown, "NO_CHILD_OFFENCE", "2026-07-03", { note: "ZZ why" }))).toBe("refuseNotUnder18");
    expect(await refusal(step("ICC1", grown, "COPY_SENT", "2026-07-03"))).toBe("taken");
  });

  it("a child named later opens the case to the head from then on", async () => {
    const id = await enter({}, [{ part: "COMPLAINANT", typed: "ZZ Parent" }, { part: "COMPLAINED_OF", who: "OTHER" }]);
    await told();
    await as("ICC1", (c) => addPerson(c, id, personIn({ part: "AFFECTED", who: "MINOR" }), NOW));
    expect((await told()).who).toEqual(["HEAD"]);
    expect(await refusal(step("ICC1", id, "COPY_SENT", "2026-07-03"))).toBe("refusePoliceFirst");
  });
});

describe("a hearing", () => {
  it("names who sat: with fewer than three, or without the presiding member, it says so; ragging has no such rule", async () => {
    const id = await enter();
    const hearing = (day: string, ...who: Who[]) => step("ICC2", id, "HEARING", day, { memberIds: who.map((w) => seats[w]) }).then((r) => r.warnings);
    expect(await hearing("2026-07-10", "ICC1", "ICC2", "ICC3")).toEqual([]);
    expect(await hearing("2026-07-11", "ICC1", "ICC2")).toEqual(["FEWER_THAN_THREE"]);
    expect(await hearing("2026-07-12", "ICC2", "ICC3", "ICC4")).toEqual(["NO_PRESIDING"]);
    const seen = await open("ICC1", id);
    expect(seen.steps.map((s) => [s.sat.length, s.warnings])).toEqual([[3, []], [2, ["FEWER_THAN_THREE"]], [3, ["NO_PRESIDING"]]]);
    expect(seen.steps[0]!.sat).toEqual([people.ICC1.name, people.ICC2.name, people.ICC3.name]);
    expect((await step("RAG1", await enter({ kind: "RAGGING" }), "HEARING", "2026-07-03", { memberIds: [seats.RAG1] })).warnings).toEqual([]);
  });

  it("nobody sat who held no seat that day, sits on the other committee, or is named in the case", async () => {
    const id = await enter({}, [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }, { part: "WITNESS", who: "ICC4" }]);
    const hearing = (...who: Who[]) => refusal(step("ICC1", id, "HEARING", "2026-07-10", { memberIds: who.map((w) => seats[w]) }));
    expect([await hearing(), await hearing("ICC1", "ICC4"), await hearing("ICC1", "RAG1")]).toEqual(["refuseSat", "refuseSat", "refuseSat"]);
    await owner.committeeMember.update({ where: { id: seats.ICC3! }, data: { leftAt: at("2026-07-10", "09:00") } });
    expect(await hearing("ICC1", "ICC3")).toBe("refuseSat");
    await owner.committeeMember.update({ where: { id: seats.ICC3! }, data: { leftAt: at("2026-07-10", "11:00") } });
    expect(await hearing("ICC1", "ICC3")).toBe("taken");
  });

  it("once the presiding member has stepped aside no hearing counts, until the college nominates another", async () => {
    const id = await enter();
    await step("ICC1", id, "HEARING", "2026-07-05", { memberIds: [seats.ICC1, seats.ICC2, seats.ICC3] });
    await step("ICC1", id, "STEPPED_ASIDE", "2026-07-06", { note: "ZZ my cousin", now: at("2026-07-06") });
    expect((await open("ICC2", id)).warnings).toEqual(["NO_PRESIDING"]);
    expect(await refusal(open("ICC1", id))).toBe("access.entryNotFound");
    expect(await refusal(step("ICC2", id, "HEARING", "2026-07-07", { memberIds: [seats.ICC1, seats.ICC2, seats.ICC3] }))).toBe("refuseSat");
    expect((await step("ICC2", id, "HEARING", "2026-07-07", { memberIds: [seats.ICC2, seats.ICC3, seats.ICC4] })).warnings).toEqual(["NO_PRESIDING"]);
    // The hearing before they stepped aside keeps who sat, and counts.
    expect((await open("ICC2", id)).steps.find((s) => s.code === "HEARING")!.warnings).toEqual([]);
    const next = await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids.ICC, membershipId: people.PLAIN.membershipId, name: people.PLAIN.name, seat: "PRESIDING", confirmedAt: at("2026-07-08"), confirmedByUserId: people.HEAD.userId } });
    expect((await step("ICC2", id, "HEARING", "2026-07-09", { memberIds: [next.id, seats.ICC2, seats.ICC3] })).warnings).toEqual([]);
    expect((await open("ICC2", id)).warnings).toEqual([]);
  });
});

describe("stepping aside, and being named", () => {
  it("ends that member's access at once and is their own word alone; pressed twice it is once", async () => {
    const id = await enter();
    const aside = () => step("ICC3", id, "STEPPED_ASIDE", "2026-07-06", { now: at("2026-07-06") });
    const twice = await Promise.allSettled([aside(), aside()]);
    expect(twice.some((r) => r.status === "fulfilled")).toBe(true);
    expect(await refusal(aside())).toBe("access.entryNotFound");
    expect(await owner.caseParty.count({ where: { caseId: id, part: "STEPPED_ASIDE" } })).toBe(1);
    expect(await owner.caseStep.count({ where: { caseId: id, code: "STEPPED_ASIDE" } })).toBe(1);
    expect(await seesIn(id)).toEqual(["ICC1", "ICC2", "ICC4"]);
    expect(await refusal(as("ICC1", (c) => addPerson(c, id, personIn({ part: "STEPPED_ASIDE", who: "ICC2" }), NOW)))).toBe("refuseNotYours");
    const word = (await owner.caseStep.findFirstOrThrow({ where: { caseId: id, code: "STEPPED_ASIDE" } })).id;
    expect(await refusal(as("ICC1", (c) => strikeOut(c, id, word, "ZZ come back", NOW)))).toBe("refuseStrike");
  });

  it("a member named while their own step was waiting for the case is refused it", async () => {
    const id = await enter();
    const waited = await owner.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "CaseFile" WHERE "id" = ${id} FOR UPDATE`;
      const late = refusal(step("ICC2", id, "NOTE", "2026-07-06", { note: "ZZ" }));
      await new Promise((done) => setTimeout(done, 1500));
      await tx.caseParty.create({ data: { schoolId: ids.college, caseId: id, part: "COMPLAINED_OF", membershipId: people.ICC2.membershipId } });
      return { late };
    }, { timeout: 15_000 });
    expect(await waited.late).toBe("access.entryNotFound");
    expect(await owner.caseStep.count({ where: { caseId: id } })).toBe(0);
  });

  it("when the last of them has gone the head alone sees it, and is told", async () => {
    const id = await enter();
    for (const who of ["ICC2", "ICC3", "ICC4"] as const) await as("ICC1", (c) => addPerson(c, id, personIn({ part: "WITNESS", who }), NOW));
    await told();
    await step("ICC1", id, "STEPPED_ASIDE", "2026-07-06", { now: at("2026-07-06") });
    expect((await told()).who).toEqual(["HEAD"]);
    expect(await seesIn(id)).toEqual(["HEAD"]);
    expect(await open("HEAD", id)).toMatchObject({ seat: "HEAD" });
    expect(await refusal(open("OFFICE", id))).toBe("access.entryNotFound");
  });

  it("a person is added by the committee alone, once, and a typed name says that it shuts nobody out", async () => {
    const id = await enter();
    const add = (who: Who, p: PartIn) => as(who, (c) => addPerson(c, id, personIn(p), NOW));
    const [a, b] = await Promise.all([add("ICC1", { part: "WITNESS", who: "WITNESS" }), add("ICC2", { part: "WITNESS", who: "WITNESS" })]);
    expect(b.id).toBe(a.id);
    expect(a.warnings).toEqual([]);
    const typed = await add("ICC1", { part: "WITNESS", typed: "ZZ Guard" });
    expect(typed.warnings).toEqual(["TYPED_NAME"]);
    expect((await add("ICC1", { part: "WITNESS", typed: "zz guard" })).id).toBe(typed.id);
    expect(await refusal(add("ICC1", { part: "WITNESS", who: "OUTSIDE" }))).toBe("refuseNotHere");
    for (const who of ["HEAD", "OFFICE", "RAG1", "PLAIN"] as const) expect(await refusal(add(who, { part: "WITNESS", typed: "ZZ" })), who).toBe("access.entryNotFound");
    expect(await seesIn(id)).toEqual(ICC);
    await add("ICC1", { part: "COMPLAINED_OF", who: "ICC2" });
    expect(await seesIn(id)).toEqual(["ICC1", "ICC3", "ICC4"]);
  });

  it("somebody entered by mistake is taken off with a note of their name and why; whoever complained in the app and whom they named stay, and so does anybody a step rests on", async () => {
    const id = await enter();
    const off = (who: Who, party: string) => as(who, (c) => removePerson(c, id, party, "ZZ another person of that name", NOW));
    await as("ICC1", (c) => addPerson(c, id, personIn({ part: "WITNESS", who: "ICC2" }), NOW));
    expect(await seesIn(id)).toEqual(["ICC1", "ICC3", "ICC4"]);
    const wrong = await partyId(id, "ICC2");
    for (const who of ["ICC2", "HEAD", "OFFICE", "RAG1"] as const) expect(await refusal(off(who, wrong)), who).toBe("access.entryNotFound");
    await told();
    await off("ICC1", wrong);
    expect(await seesIn(id)).toEqual(ICC);
    expect((await told()).who).toEqual(["ICC2"]);
    expect((await open("ICC3", id)).steps).toMatchObject([{ code: "NOTE", note: `${people.ICC2.name}: ZZ another person of that name`, by: people.ICC1.name }]);
    expect(await refusal(off("ICC1", wrong))).toBe("access.entryNotFound");

    // Entered on paper under the wrong account, the complaint is that account's no more.
    const complaintOf = async () => (await owner.caseFile.findUniqueOrThrow({ where: { id }, select: { grievance: { select: { byMembershipId: true } } } })).grievance!.byMembershipId;
    expect(await complaintOf()).toBe(people.PUPIL.membershipId);
    await off("ICC1", await partyId(id, "PUPIL"));
    expect(await complaintOf()).toBeNull();

    // The copy was sent to the person complained of: from then on they stay. So does whoever the student named themselves, whose row names nobody of the college as its writer.
    const mayGo = async () => (await open("ICC1", id)).people.map((p) => [p.part, p.mayGo ?? false]);
    await as("ICC1", (c) => addPerson(c, id, personIn({ part: "WITNESS", who: "WITNESS" }), NOW));
    expect(await mayGo()).toEqual([["COMPLAINED_OF", true], ["WITNESS", true]]);
    await step("ICC1", id, "COPY_SENT", "2026-07-03");
    await owner.caseParty.update({ where: { id: await partyId(id, "WITNESS") }, data: { addedByUserId: null } });
    expect(await mayGo()).toEqual([["COMPLAINED_OF", false], ["WITNESS", false]]);
    for (const who of ["OTHER", "WITNESS"] as const) expect(await refusal(off("ICC1", await partyId(id, who))), who).toBe("refuseStays");

    // With the finding entered nobody goes.
    await as("ICC1", (c) => addPerson(c, id, personIn({ part: "WITNESS", typed: "ZZ Guard" }), NOW));
    expect((await mayGo()).at(-1)).toEqual(["WITNESS", true]);
    await owner.caseFile.update({ where: { id }, data: { findingCode: "NOT_PROVED" } });
    expect((await mayGo()).at(-1)).toEqual(["WITNESS", false]);
  });

  it("a member confirmed by somebody named in the case waits until the presiding member, and no other, lets them in", async () => {
    const id = await enter({}, [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "HEAD" }]);
    const added = (await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids.ICC, membershipId: people.PLAIN.membershipId, name: people.PLAIN.name, seat: "TEACHER", confirmedAt: at("2026-07-05"), confirmedByUserId: people.HEAD.userId } })).id;
    expect((await open("ICC1", id)).members?.filter((m) => m.waits).map((m) => m.id)).toEqual([added]);
    expect(await refusal(open("PLAIN", id))).toBe("access.entryNotFound");
    expect(await refusal(step("ICC2", id, "MEMBER_LET_IN", "2026-07-06", { memberIds: [added] }))).toBe("refuseNotPresiding");
    await told();
    await step("ICC1", id, "MEMBER_LET_IN", "2026-07-06", { memberIds: [added] });
    expect((await told()).who).toEqual(["PLAIN"]);
    expect((await open("PLAIN", id)).seat).toBe("ICC");
  });

  it("the college's accounts are found by name for whoever works cases, and for nobody else", async () => {
    const find = (who: Who, q: string) => as(who, (c) => findPeople(c, q, NOW));
    expect((await find("ICC4", "zzhearing w")).items).toEqual([{ membershipId: people.WITNESS.membershipId, name: people.WITNESS.name, role: "STUDENT", detail: null }]);
    expect((await find("HEAD", "zzhearing")).items.map((i) => i.name)).not.toContain(people.GONE.name);
    expect((await find("HEAD", "zzhearing")).items.map((i) => i.name)).not.toContain(people.OUTSIDE.name);
    expect((await find("RAG1", "%%")).items).toEqual([]);
    // A rank that was stored as its code is read in words.
    await owner.staffRecord.create({ data: { schoolId: ids.college, membershipId: people.PLAIN.membershipId, designation: "ASSISTANT_PROFESSOR" } });
    expect((await find("HEAD", people.PLAIN.name)).items).toMatchObject([{ detail: "Assistant professor" }]);
    await owner.staffRecord.deleteMany({ where: { membershipId: people.PLAIN.membershipId } });
    for (const who of ["OFFICE", "PLAIN", "PUPIL"] as const) expect(await refusal(find(who, "zzhearing")), who).toBe("access.entryNotFound");
  });
});

describe("whom an old complaint is about", () => {
  const old = async (by: Who, more: Record<string, unknown> = {}) => {
    const g = await owner.grievance.create({ data: { schoolId: ids.college, byMembershipId: people[by].membershipId, kind: "HARASSMENT", committeeKind: "ICC", text: "ZZ old words", filedAt: at("2026-06-10"), dueOn: "2026-09-08", ...more } });
    return (await owner.caseFile.create({ data: { schoolId: ids.college, kind: "HARASSMENT", reference: `OLD${String(++words).padStart(5, "0")}`, grievanceId: g.id, receivedAt: at("2026-06-10"), receivedHow: "APP", parties: { create: { schoolId: ids.college, part: "COMPLAINANT", membershipId: people[by].membershipId } }, ...(more.status ? { findingCode: "NOT_RECORDED", closedAt: NOW } : {}) } })).id;
  };
  const say = (who: Who, id: string, about: Partial<{ membershipIds: string[]; typedNames: string[]; noneOfThese: boolean }>) => as(who, (c) => answerAbout(c, id, { membershipIds: [], typedNames: [], noneOfThese: false, ...about }, NOW));

  it("where the student has left the head answers from the words, once; until then the committee never sees it", async () => {
    const id = await old("GONE");
    expect(await seesIn(id)).toEqual(["HEAD", "OFFICE"]);
    expect((await listed("HEAD")).items[0]).toMatchObject({ id, waitsForAbout: true });
    expect((await open("HEAD", id)).may).toContain("about");
    expect((await open("OFFICE", id)).may).toEqual([]);
    expect(await refusal(say("OFFICE", id, { noneOfThese: true }))).toBe("refuseNotYours");
    expect(await refusal(say("ICC1", id, { noneOfThese: true }))).toBe("access.entryNotFound");
    await told();
    const answer = await say("HEAD", id, { membershipIds: [people.ICC2.membershipId, people.ICC2.membershipId], typedNames: ["ZZ Visitor"] });
    expect(answer.warnings).toEqual(["TYPED_NAME"]);
    expect((await told()).who).toEqual(["ICC1", "ICC3", "ICC4"]);
    expect(await seesIn(id)).toEqual(["ICC1", "ICC3", "ICC4"]);
    expect(await owner.caseParty.count({ where: { caseId: id, part: "COMPLAINED_OF" } })).toBe(2);
    expect(await refusal(say("HEAD", id, { noneOfThese: true }))).toBe("access.entryNotFound");
  });

  it("a student still at the college answers for themselves, and a complaint decided long ago is asked of nobody", async () => {
    const [here, decided] = [await old("PUPIL"), await old("GONE", { status: "RESOLVED", resolvedAt: NOW })];
    expect(await refusal(say("HEAD", here, { noneOfThese: true }))).toBe("refuseStudentAnswers");
    expect(await refusal(say("HEAD", decided, { noneOfThese: true }))).toBe("refuseAnswered");
    expect([await seesIn(here), await seesIn(decided)]).toEqual([["HEAD", "OFFICE"], ["HEAD", "OFFICE"]]);
  });
});

describe("the finding", () => {
  it("is the committee's, after the inquiry has ended, and settles the complaint where it asks for no order", async () => {
    const id = await enter();
    expect(await refusal(finding("ICC1", id, "NOT_PROVED", "2026-08-20"))).toBe("refuseInquiryFirst");
    await step("ICC1", id, "INQUIRY_ENDED", "2026-08-19");
    await step("ICC1", id, "REPORT", "2026-08-20");
    expect(await refusal(finding("HEAD", id, "NOT_PROVED", "2026-08-21"))).toBe("refuseNotYours");
    for (const who of ["OFFICE", "RAG1", "PLAIN"] as const) expect(await refusal(finding(who, id, "NOT_PROVED", "2026-08-21")), who).toBe("access.entryNotFound");
    expect(await finding("ICC1", id, "PROVED", "2026-08-21", "ZZ the reasons")).toMatchObject({ warnings: ["NO_HEARING"] });
    expect(await stateOf(id)).toBe("ACKNOWLEDGED");
    await finding("ICC1", id, "PROVED", "2026-08-21", "ZZ the reasons");
    await finding("ICC2", id, "NOT_PROVED", "2026-08-22", "ZZ put right");
    expect(await stateOf(id)).toBe("RESOLVED");
    const seen = await open("ICC1", id, at("2026-08-22", "12:00"));
    expect(seen.finding).toBe("NOT_PROVED");
    expect(seen.steps.filter((s) => s.code === "NOTE").map((s) => s.note)).toEqual(["Finding: proved.\nZZ the reasons", "Finding: not proved.\nZZ put right"]);
    await step("ICC1", id, "FINDINGS_SERVED", "2026-08-23");
    expect(await refusal(finding("ICC1", id, "PROVED", "2026-08-24"))).toBe("refuseFindingServed");
  });

  it("'false' needs an inquiry of its own, begun after the first had ended, and ended too", async () => {
    const id = await enter();
    const asFalse = (day: string) => refusal(finding("ICC1", id, "FALSE_OR_MALICIOUS", day));
    await step("ICC1", id, "INQUIRY_BEGUN", "2026-07-03");
    await step("ICC1", id, "INQUIRY_ENDED", "2026-08-01");
    expect(await asFalse("2026-08-02")).toBe("refuseFalseFirst");
    await finding("ICC1", id, "NOT_PROVED", "2026-08-02");
    await step("ICC1", id, "FINDINGS_SERVED", "2026-08-03");
    await step("ICC1", id, "INQUIRY_BEGUN", "2026-08-10");
    expect(await asFalse("2026-08-11")).toBe("refuseFalseFirst");
    await step("ICC1", id, "INQUIRY_ENDED", "2026-08-30");
    expect(await asFalse("2026-08-31")).toBe("taken");
  });

  it("three missed hearings end it only fifteen days after a written notice that followed the third", async () => {
    const id = await enter();
    const three = (day: string) => refusal(finding("ICC1", id, "ENDED_THREE_HEARINGS", day));
    const hearing = (day: string, ...who: Who[]) => step("ICC1", id, "HEARING", day, { memberIds: who.map((w) => seats[w]) });
    const complainant = await partyId(id, "PUPIL");
    await step("ICC1", id, "HEARING_NOTICE", "2026-07-05", { partyId: complainant });
    await hearing("2026-07-10", "ICC1", "ICC2", "ICC3");
    await hearing("2026-07-17", "ICC1", "ICC2", "ICC3");
    await hearing("2026-07-24", "ICC2", "ICC3", "ICC4");
    await step("ICC1", id, "HEARING_NOTICE", "2026-07-25", { partyId: complainant });
    // The third was without the presiding member, and does not count.
    expect(await three("2026-08-31")).toBe("refuseThreeHearings");
    await hearing("2026-07-31", "ICC1", "ICC2", "ICC3");
    expect(await three("2026-08-31")).toBe("refuseThreeHearings");
    await step("ICC1", id, "HEARING_NOTICE", "2026-08-01", { partyId: complainant });
    expect(await three("2026-08-15")).toBe("refuseThreeHearings");
    expect(await three("2026-08-16")).toBe("taken");
  });

  it("conciliation is entered only if the complainant asked, and only then is a case settled; ragging has neither", async () => {
    const [id, ragging] = [await enter(), await enter({ kind: "RAGGING" })];
    expect(await refusal(step("ICC1", id, "CONCILIATION_SETTLED", "2026-07-05"))).toBe("refuseConciliation");
    expect(await refusal(step("ICC1", id, "CONCILIATION_ASKED", "2026-07-03", { partyId: await partyId(id, "OTHER") }))).toBe("refuseWhom");
    await step("ICC1", id, "CONCILIATION_ASKED", "2026-07-03");
    expect((await owner.caseStep.findFirstOrThrow({ where: { caseId: id, code: "CONCILIATION_ASKED" } })).partyId).toBe(await partyId(id, "PUPIL"));
    expect(await refusal(finding("ICC1", id, "SETTLED", "2026-07-04"))).toBe("refuseNotSettled");
    await step("ICC1", id, "CONCILIATION_SETTLED", "2026-07-05");
    expect(await refusal(finding("ICC1", id, "SETTLED", "2026-07-06"))).toBe("taken");
    expect(await stateOf(id)).toBe("RESOLVED");
    expect(await refusal(step("RAG1", ragging, "CONCILIATION_ASKED", "2026-07-03"))).toBe("refuseNotYours");
    expect(await refusal(finding("RAG1", ragging, "SETTLED", "2026-07-06"))).toBe("refuseFindingKind");
    expect(await refusal(finding("ICC1", id, "NO_SUBSTANCE", "2026-07-06"))).toBe("refuseFindingKind");
    expect(await refusal(finding("RAG1", ragging, "NO_SUBSTANCE", "2026-07-06"))).toBe("taken");
  });
});

describe("what a second reader found", () => {
  const seat = (who: Who, more: Record<string, unknown> = {}) => owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids.ICC, membershipId: people[who].membershipId, name: people[who].name, seat: "TEACHER", confirmedAt: at("2026-07-08"), confirmedByUserId: people.HEAD.userId, ...more } });

  it("a presiding member nominated later sat at no hearing before that day, nor somebody who had left the college", async () => {
    const id = await enter();
    await step("ICC1", id, "STEPPED_ASIDE", "2026-07-06", { now: at("2026-07-06") });
    const next = await seat("PLAIN", { seat: "PRESIDING" });
    const hearing = (day: string, ...sat: string[]) => refusal(step("ICC2", id, "HEARING", day, { memberIds: [...sat, seats.ICC2!, seats.ICC3!] }));
    expect([await hearing("2026-07-07", next.id), await hearing("2026-07-08", next.id)]).toEqual(["refuseSat", "taken"]);
    // The office may say that they began before the principal pressed the button.
    await owner.committeeMember.update({ where: { id: next.id }, data: { joinedOn: "2026-07-07" } });
    expect(await hearing("2026-07-07", next.id)).toBe("taken");
    await owner.membership.update({ where: { id: people.ICC4.membershipId }, data: { leftAt: at("2026-07-09") } });
    try {
      expect([await hearing("2026-07-10", seats.ICC4!), await hearing("2026-07-08", seats.ICC4!)]).toEqual(["refuseSat", "taken"]);
    } finally {
      await owner.membership.update({ where: { id: people.ICC4.membershipId }, data: { leftAt: null } });
    }
  });

  it("nobody whom a person named in the case confirmed sits on it before they are let in; a student member waits for nothing", async () => {
    const id = await enter({}, [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "HEAD" }]);
    const added = await seat("PLAIN");
    const hearing = () => refusal(step("ICC1", id, "HEARING", "2026-07-10", { memberIds: [seats.ICC1, seats.ICC2, added.id] }));
    expect(await hearing()).toBe("refuseWaits");
    await step("ICC1", id, "MEMBER_LET_IN", "2026-07-09", { memberIds: [added.id] });
    expect(await hearing()).toBe("taken");
    const other = await enter();
    await seat("WITNESS", { seat: "STUDENT" });
    expect((await open("ICC1", other)).members?.filter((m) => m.waits)).toEqual([]);
  });

  it("the same complaint sent again with an account in place of a typed name is refused, and not quietly left as it was", async () => {
    const first = paper({}, [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", typed: "ZZ Hearing Three" }]);
    const send = (people: PartIn[]) => refusal(as("ICC2", (c) => enterCase(c, { ...first, people: people.map(personIn) } as typeof first, at("2026-07-01", "12:00"))));
    expect(await send([{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", typed: "ZZ Hearing Three" }])).toBe("taken");
    expect(await send([{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "ICC3" }])).toBe("refuseEntered");
    expect(await owner.caseFile.count({ where: { schoolId: ids.college } })).toBe(1);
  });

  it("the head strikes out no step whose words are kept from them, nor opens its paper; and nobody a party's own answer", async () => {
    const id = await enter();
    const paperId = `${randomUUID()}.pdf`;
    await owner.uploadTicket.create({ data: { userId: people.ICC1.userId, fileId: paperId, mime: "application/pdf", size: 10 } });
    const note = (await step("ICC1", id, "NOTE", "2026-07-05", { note: "ZZ for us", fileId: paperId })).id;
    await step("ICC1", id, "REPORT", "2026-07-10");
    const strike = (who: Who, stepId: string) => refusal(as(who, (c) => strikeOut(c, id, stepId, "ZZ away with it", NOW)));
    expect(await strike("HEAD", note)).toBe("refuseStrike");
    expect(await as("HEAD", (c) => caseFileFor(paperId, c, NOW))).toBe("NO");
    expect(await openings(id)).toBe(0);
    expect(await as("ICC2", (c) => caseFileFor(paperId, c, NOW))).toBe("YES");
    // Discipline has no committee: what the office files, the principal opens.
    const charge = `${randomUUID()}.pdf`;
    await owner.caseFile.create({ data: { schoolId: ids.college, kind: "DISCIPLINE", reference: "ZZDISC02", receivedAt: at("2026-07-01"), receivedHow: "INCIDENT", charge: "ZZ", steps: { create: { schoolId: ids.college, code: "REPLY", at: NOW, fileId: charge, byUserId: people.OFFICE.userId } } } });
    expect(await as("HEAD", (c) => caseFileFor(charge, c, NOW))).toBe("YES");
    const own = (code: string, who: Who) => partyId(id, "OTHER").then((party) => owner.caseStep.create({ data: { schoolId: ids.college, caseId: id, code, at: NOW, partyId: party, byUserId: people[who].userId } }));
    for (const code of ["REPLY", "APPEAL"]) expect([await strike("ICC1", (await own(code, "OTHER")).id), await strike("ICC1", (await own(code, "ICC2")).id)], code).toEqual(["refuseStrike", "taken"]);
  });

  it("a finding entered by mistake is taken back with its reason, and the complaint is open again; not once it has been given out", async () => {
    const id = await enter({ kind: "RAGGING" });
    await finding("RAG1", id, "NO_SUBSTANCE", "2026-07-06");
    expect(await stateOf(id)).toBe("RESOLVED");
    expect([caseFindingSaveSchema.safeParse({ finding: null }).success, caseFindingSaveSchema.safeParse({ finding: null, note: "ZZ wrong case" }).success]).toEqual([false, true]);
    expect(await refusal(finding("HEAD", id, null, "2026-07-07", "ZZ wrong case"))).toBe("refuseNotYours");
    await finding("RAG2", id, null, "2026-07-07", "ZZ wrong case");
    await finding("RAG2", id, null, "2026-07-07", "ZZ wrong case");
    expect(await stateOf(id)).toBe("OPEN");
    expect(await owner.caseFile.findUniqueOrThrow({ where: { id }, select: { findingCode: true, grievance: { select: { resolvedAt: true } } } })).toEqual({ findingCode: null, grievance: { resolvedAt: null } });
    expect((await open("RAG1", id)).steps.map((s) => s.note)).toEqual(["Finding: no substance at first sight.", "The finding was taken back.\nZZ wrong case"]);
    await finding("RAG1", id, "NO_SUBSTANCE", "2026-07-08");
    await step("RAG1", id, "FINDINGS_SERVED", "2026-07-08");
    expect(await refusal(finding("RAG1", id, null, "2026-07-09", "ZZ wrong case"))).toBe("refuseFindingServed");
  });

  it("a support worker, whose login opens no case, is told of none and keeps none from the head", async () => {
    await owner.committeeMember.deleteMany({ where: { committeeId: ids.ICC } });
    await seat("PLAIN", { confirmedAt: at("2026-06-01") });
    await owner.membership.update({ where: { id: people.PLAIN.membershipId }, data: { role: "SUPPORT" } });
    try {
      const id = (await as("HEAD", (c) => enterCase(c, paper(), at("2026-07-01", "12:00")))).id;
      // Confirmed as a colleague and a support worker since: the committee had a member, so the office does not stand in.
      expect((await told()).who).toEqual([]);
      expect(await seesIn(id)).toEqual(["HEAD"]);
    } finally {
      await owner.membership.update({ where: { id: people.PLAIN.membershipId }, data: { role: "FACULTY" } });
    }
  });
});

describe("the doors", () => {
  const send = (body: unknown) => new Request("http://localhost/api/v1/cases", { method: "POST", body: JSON.stringify(body) });
  const through = async (who: Who, work: () => Promise<Response>) => {
    signedIn.as = ctx(who);
    const answer = await as(who, work);
    return { status: answer.status, body: (await answer.json()) as Record<string, unknown> };
  };

  it("every one names every staff role that signs in to work, the support worker not, and nobody else", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(10);
    const work = CASES.filter((e) => e.path.startsWith("/api/v1/cases"));
    for (const e of work) expect([...(e.access as string[])].sort(), e.path).toEqual([...SIGNED_IN_STAFF_ROLES].sort());
  });

  it("answer the committee and are 'not found' for the rest, a student being refused at the door", async () => {
    const id = await enter();
    const params = { params: Promise.resolve({ caseId: id }) };
    const note = { code: "NOTE", at: at("2026-07-03").toISOString(), note: "ZZ" };
    expect(await through("ICC1", () => listDoor(new Request("http://localhost/api/v1/cases")))).toMatchObject({ status: 200, body: { items: [{ id }] } });
    expect(await through("ICC1", () => openDoor(new Request("http://localhost"), params))).toMatchObject({ status: 200, body: { seat: "ICC" } });
    const written = await through("ICC1", () => stepDoor(send(note), params));
    expect(written.status).toBe(200);
    expect(await through("ICC1", () => strikeDoor(send({ reason: "ZZ wrong" }), { params: Promise.resolve({ caseId: id, stepId: written.body.id as string }) }))).toMatchObject({ status: 200 });
    expect(await through("ICC1", () => stepDoor(send({ code: "NONSENSE" }), params))).toMatchObject({ status: 422 });
    const party = { params: Promise.resolve({ caseId: id, partyId: await partyId(id, "OTHER") }) };
    expect((await through("OTHER", () => removeDoor(send({ reason: "ZZ not me" }), party))).status).toBe(403);
    expect(await through("HEAD", () => removeDoor(send({ reason: "ZZ not them" }), party))).toMatchObject({ status: 404 });
    expect(await through("ICC1", () => removeDoor(send({ reason: "" }), party))).toMatchObject({ status: 422 });
    expect(await through("ICC1", () => removeDoor(send({ reason: "ZZ not them" }), party))).toMatchObject({ status: 200, body: { id } });
    expect(await through("ICC1", () => stepDoor(send({ ...note, code: "HEARING" }), params))).toMatchObject({ status: 422, body: { issues: { memberIds: expect.stringContaining("Choose who sat") } } });
    for (const who of ["HEAD", "PLAIN", "OUTSIDE"] as const) {
      const [real, none] = [await through(who, () => openDoor(new Request("http://localhost"), params)), await through(who, () => openDoor(new Request("http://localhost"), { params: Promise.resolve({ caseId: "czzcasenone0000000000001" }) }))];
      expect(real, who).toEqual(none);
      expect(real.status).toBe(404);
    }
    expect((await through("PUPIL", () => openDoor(new Request("http://localhost"), params))).status).toBe(403);
    expect((await through("PUPIL", () => enterDoor(send(paper())))).status).toBe(403);
    expect((await through("OTHER", () => peopleDoor(send(personIn({ part: "WITNESS", typed: "ZZ Me" })), params))).status).toBe(403);
  });

  it("a matter of discipline is in no list of complaints, and no complaint's door opens it", async () => {
    const f = await owner.caseFile.create({ data: { schoolId: ids.college, kind: "DISCIPLINE", reference: "ZZDISC01", receivedAt: at("2026-07-01"), receivedHow: "INCIDENT", charge: "ZZ" } });
    expect((await listed("OFFICE")).items).toEqual([]);
    expect(await refusal(open("OFFICE", f.id))).toBe("access.entryNotFound");
    // The steps' door is discipline's too (tests/gap-rulebook.test.ts): there the office writes, and the principal decides.
    expect(await refusal(step("HEAD", f.id, "NOTE", "2026-07-03", { note: "ZZ" }))).toBe("refuseNotYours");
    expect(await refusal(step("ICC1", f.id, "NOTE", "2026-07-03", { note: "ZZ" }))).toBe("access.entryNotFound");
    expect(await openings(f.id)).toBe(0);
  });
});
