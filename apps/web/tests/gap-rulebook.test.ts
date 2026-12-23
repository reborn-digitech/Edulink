/**
 * Discipline and the code of conduct (24 December 2026, src/lib/cases/discipline.ts, src/lib/conduct.ts and their doors).
 *
 *   who may       the office opens and proposes, the principal decides; whoever is named, a committee's member, another
 *                 student and a school learn that there is nothing;
 *   the course    notice, reply, hearing, finding, order, appeal, each only after what it stands on, and never twice;
 *   the student   reads nothing before the notice, and then no witness, no note, no proposal, and nothing said at a hearing;
 *   untouched     the incident a matter names, the student's place in the college, and the guardian;
 *   the code      versions, the first day that asks everybody again, one signature each, and a class marked on paper.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security, as gap-orders.test.ts does. Two ZZ institutions of
 * this suite's own, removed at the end by their ids.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) process.env.DATABASE_URL = app;
  } catch {
    // One role alone: the suite then runs as the owner.
  }
  return { admin };
});
const signedIn = vi.hoisted(() => ({ as: null as unknown }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), getSession: async () => signedIn.as }));

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (work: unknown) => work }));
import * as React from "react";
import { renderToReadableStream } from "react-dom/server.edge";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { caseDetailSchema, caseDisciplineOpenSchema, caseListSchema, caseStepSaveSchema, conductSchema, conductSignersSchema, partyCasesSchema, type CaseFinding, type CaseStepCode } from "@edulink/contracts";
import ListPage from "@/app/(app)/cases/discipline/page";
import NewPage from "@/app/(app)/cases/discipline/new/page";
import CasePage from "@/app/(app)/cases/discipline/[caseId]/page";
import CodePage from "@/app/(app)/cases/conduct/page";
import OwnPage from "@/app/(app)/student/conduct/page";
import Home from "@/app/(app)/student/page";
import { addStepAction, decideAction, findingAction, openDisciplineAction, proposeAction } from "@/app/(app)/cases/discipline/actions";
import { markPaperAction, saveVersionAction } from "@/app/(app)/cases/conduct/actions";
import { appealAction, replyAction, signConductAction } from "@/app/(app)/student/conduct/actions";
import { GET as listDoor, POST as openDoor } from "@/app/api/v1/cases/discipline/route";
import { GET as oneDoor } from "@/app/api/v1/cases/discipline/[caseId]/route";
import { GET as mineDoor } from "@/app/api/v1/cases/discipline/mine/route";
import { POST as replyDoor } from "@/app/api/v1/cases/discipline/[caseId]/reply/route";
import { POST as appealDoor } from "@/app/api/v1/cases/discipline/[caseId]/appeal/route";
import { GET as codeDoor, POST as versionDoor } from "@/app/api/v1/conduct/route";
import { POST as signDoor } from "@/app/api/v1/conduct/sign/route";
import { GET as signersDoor, POST as paperDoor } from "@/app/api/v1/conduct/signatures/route";
import { CONDUCT } from "@/lib/api-catalog/conduct";
import { caseFileFor } from "@/lib/cases/access";
import { appealDiscipline, disciplineDetail, disciplineList, disciplinePage, findForDiscipline, incidentsToName, myDiscipline, openDiscipline, replyDiscipline } from "@/lib/cases/discipline";
import { caseDoor, decideOrder, enterAppealResult, proposeOrder, takeBackOrder } from "@/lib/cases/orders";
import { addPerson, addStep, caseDetail, enterFinding, removePerson, strikeOut } from "@/lib/cases/work";
import { conductClasses, conductFor, conductSigners, markPaper, mustSignConduct, signConduct, writeVersion } from "@/lib/conduct";
import { ToastProvider } from "@/components/ui/toast";
import { todayKey } from "@/lib/dates";
import { FORM_IDLE, type FormState } from "@/lib/form-state";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider } from "@/lib/i18n/provider";
import { db } from "@/lib/db";
import { authorizeFileRead } from "@/lib/files";
import type { ActiveContext } from "@/lib/session";
import { forTenant, NO_TENANT } from "@/lib/tenant-context";

// The pages' own JSX is compiled for a React in scope here.
(globalThis as { React?: unknown }).React = React;
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);
const NOW = at("2026-07-20");
const ROLE = { HEAD: "PRINCIPAL", OFFICE: "ADMIN", OFFICE2: "ADMIN", SEATED: "FACULTY", PUPIL: "STUDENT", OTHER: "STUDENT", THIRD: "STUDENT", LOOSE: "STUDENT", SCHOOLHEAD: "ADMIN", SCHOOLPUPIL: "STUDENT" } as const;
type Who = keyof typeof ROLE;
const ALL = Object.keys(ROLE) as Who[];
const AT_SCHOOL: Who[] = ["SCHOOLHEAD", "SCHOOLPUPIL"];
const people = {} as Record<Who, { schoolId: string; userId: string; membershipId: string; name: string }>;
const users: string[] = [];
const ids = { college: "", school: "", klass: "", klass2: "", incident: "", illness: "", elsewhere: "", guardian: "" };
const NOT_FOUND = "access.entryNotFound";
const WRONG = "access.wrongRoleForThisAction";

const ctx = (who: Who): ActiveContext => ({
  sessionId: "test", membershipId: people[who].membershipId, schoolId: people[who].schoolId, role: ROLE[who] as ActiveContext["role"],
  user: { id: people[who].userId, name: "Test", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
const as = <T,>(who: Who, work: (c: ActiveContext) => Promise<T>) => forTenant({ ...NO_TENANT, schoolIds: [people[who].schoolId], userId: people[who].userId }, () => work(ctx(who)));
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");

let words = 0;
const matter = (more: Record<string, unknown> = {}) => caseDisciplineOpenSchema.parse({ studentMembershipId: people.PUPIL.membershipId, charge: `ZZ broke the laboratory window, matter ${++words}`, ...more });
const begin = async (more: Record<string, unknown> = {}, who: Who = "OFFICE", now = at("2026-07-01")) => (await as(who, (c) => openDiscipline(c, matter(more), now))).id;
const step = (who: Who, caseId: string, code: CaseStepCode, day: string, more: Record<string, unknown> = {}) => as(who, (c) => addStep(c, caseId, caseStepSaveSchema.parse({ code, at: at(day).toISOString(), ...more }), at(day, "18:00")));
const notice = (caseId: string, day = "2026-07-02") => step("OFFICE", caseId, "SHOW_CAUSE", day, { note: "ZZ explain this within a week" });
const find = (who: Who, caseId: string, finding: CaseFinding | null, note = "ZZ why", day = "2026-07-10") => as(who, (c) => enterFinding(c, caseId, { finding, note }, at(day)));
const partyId = async (caseId: string, who: Who) => (await owner.caseParty.findFirstOrThrow({ where: { caseId, membershipId: people[who].membershipId } })).id;
const propose = async (who: Who, caseId: string, actionCode: string, more: Record<string, unknown> = {}, day = "2026-07-11") => {
  const p = await partyId(caseId, "PUPIL");
  return as(who, (c) => proposeOrder(caseDoor(c), caseId, { partyId: p, actionCode, fromOn: null, toOn: null, reasons: "ZZ the reasons", note: "", ...more }, at(day)));
};
const decide = (who: Who, caseId: string, orderId: string, more: Record<string, unknown> = {}, day = "2026-07-12") => as(who, (c) => decideOrder(caseDoor(c), caseId, orderId, { approve: true, inNameOf: "PRINCIPAL", reasons: "ZZ decided", ...more }, at(day)));
const open = (who: Who, caseId: string, now = NOW) => as(who, async (c) => caseDetailSchema.parse(await disciplineDetail(c, caseId, now)));
const listed = (who: Who, now = NOW) => as(who, async (c) => caseListSchema.parse(await disciplineList(c, 1, now)));
const mine = (who: Who, now = NOW) => as(who, async (c) => partyCasesSchema.parse(await myDiscipline(c, now)).items);
const reply = (who: Who, caseId: string, text = "ZZ it was already broken", day = "2026-07-04", fileId: string | null = null) => as(who, (c) => replyDiscipline(c, caseId, { text, fileId }, at(day)));
const appeal = (who: Who, caseId: string, note = "ZZ too harsh", day = "2026-07-15") => as(who, (c) => appealDiscipline(c, caseId, { note, fileId: null }, at(day)));
const paperOf = async (who: Who) => (await owner.uploadTicket.create({ data: { userId: people[who].userId, fileId: `${randomUUID()}.pdf`, mime: "application/pdf", size: 10 } })).fileId;
const openings = (caseId: string) => owner.caseRead.count({ where: { caseId } });
const told = async () => {
  const rows = await owner.notification.findMany({ where: { schoolId: ids.college } });
  await owner.notification.deleteMany({ where: { schoolId: ids.college } });
  return { who: ALL.filter((w) => rows.some((r) => r.userId === people[w].userId)), all: new Set(rows.map((r) => r.userId)), text: JSON.stringify(rows.map((r) => ({ ...r, userId: "", schoolId: "", id: "" }))) };
};
/** A matter decided: suspended from 15 to 17 July. */
const decided = async () => {
  const id = await begin();
  await notice(id);
  await find("OFFICE", id, "PROVED");
  const o = await propose("OFFICE", id, "SUSPENSION", { fromOn: "2026-07-15", toOn: "2026-07-17" });
  await decide("HEAD", id, o.id);
  return { id, orderId: o.id };
};

beforeAll(async () => {
  for (const [key, kind] of [["college", "COLLEGE"], ["school", "SCHOOL"]] as const)
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap rulebook ${key} ${STAMP}`, slug: `zz-gap-rulebook-${key}-${STAMP}`, code: `ZGR${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-rulebook-${key}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true } as never, select: { id: true } })).id;
  for (const who of ALL) {
    const name = `Zzrulebook ${who.toLowerCase()}`;
    const userId = (await owner.user.create({ data: { name, email: `zz-gap-rulebook-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", birthdate: at("2005-01-01"), isTestFixture: true }, select: { id: true } })).id;
    users.push(userId);
    const schoolId = AT_SCHOOL.includes(who) ? ids.school : ids.college;
    people[who] = { schoolId, userId, name, membershipId: (await owner.membership.create({ data: { userId, schoolId, role: ROLE[who], status: "ACTIVE" }, select: { id: true } })).id };
  }
  ids.guardian = (await owner.user.create({ data: { name: "Zzrulebook guardian", email: `zz-gap-rulebook-guardian-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
  users.push(ids.guardian);
  await owner.guardianship.create({ data: { parentUserId: ids.guardian, studentMembershipId: people.PUPIL.membershipId, studentSchoolId: ids.college } });
  ids.klass = (await owner.class.create({ data: { schoolId: ids.college, name: "ZZ First year", joinCode: `ZR${String(STAMP).slice(-7)}` }, select: { id: true } })).id;
  ids.klass2 = (await owner.class.create({ data: { schoolId: ids.college, name: "ZZ Second year", joinCode: `ZS${String(STAMP).slice(-7)}` }, select: { id: true } })).id;
  await owner.enrollment.createMany({ data: [["PUPIL", ids.klass], ["OTHER", ids.klass], ["THIRD", ids.klass2]].map(([who, classId]) => ({ schoolId: ids.college, classId: classId!, studentMembershipId: people[who as Who].membershipId })) });
  const incident = (schoolId: string, who: Who, by: Who, kind: string, title: string) => owner.incident.create({ data: { schoolId, studentMembershipId: people[who].membershipId, reportedByMembershipId: people[by].membershipId, kind, severity: "MINOR", occurredAt: at("2026-06-30"), title, body: "ZZ words of the incident" } as never, select: { id: true } });
  ids.incident = (await incident(ids.college, "PUPIL", "SEATED", "BEHAVIOUR", "ZZ window")).id;
  ids.illness = (await incident(ids.college, "PUPIL", "SEATED", "ILLNESS", "ZZ fever")).id;
  ids.elsewhere = (await incident(ids.school, "SCHOOLPUPIL", "SCHOOLHEAD", "BEHAVIOUR", "ZZ elsewhere")).id;
  // Somebody who sits on both committees: a seat there opens nothing here.
  for (const kind of ["ICC", "ANTI_RAGGING"]) {
    const committee = await owner.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ ${kind}` }, select: { id: true } });
    await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: committee.id, membershipId: people.SEATED.membershipId, name: people.SEATED.name, seat: "PRESIDING", confirmedAt: at("2026-06-01"), confirmedByUserId: people.HEAD.userId } });
  }
}, 60_000);
beforeEach(async () => {
  signedIn.as = null;
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.caseFile.deleteMany({ where: { schoolId: ids.college } });
  await owner.conductCode.deleteMany({ where: { schoolId: ids.college } });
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

describe("a matter is opened by the office", () => {
  it("about one student, in words of its own; the principal, a committee's member, a student and a school do not open one", async () => {
    const id = await begin();
    expect(await owner.caseFile.findUniqueOrThrow({ where: { id }, select: { kind: true, grievanceId: true, receivedHow: true, incidentId: true, parties: { select: { part: true, membershipId: true } } } })).toEqual({ kind: "DISCIPLINE", grievanceId: null, receivedHow: "PAPER", incidentId: null, parties: [{ part: "COMPLAINED_OF", membershipId: people.PUPIL.membershipId }] });
    for (const who of ["HEAD", "SEATED", "PUPIL"] as const) expect(await refusal(begin({}, who)), who).toBe(WRONG);
    expect(await refusal(begin({ studentMembershipId: people.SCHOOLPUPIL.membershipId }, "SCHOOLHEAD"))).not.toBe("taken");
    expect(await owner.caseFile.count({ where: { schoolId: ids.school } })).toBe(0);
  });

  it("the post is asked afresh: an office account that was made a teacher since opens none", async () => {
    await owner.membership.update({ where: { id: people.OFFICE2.membershipId }, data: { role: "FACULTY" } });
    try {
      expect(await refusal(begin({}, "OFFICE2"))).toBe(WRONG);
    } finally {
      await owner.membership.update({ where: { id: people.OFFICE2.membershipId }, data: { role: "ADMIN" } });
    }
  });

  it("only about a student who is here, on a day that has come, and once", async () => {
    for (const who of ["SEATED", "SCHOOLPUPIL"] as const) expect(await refusal(begin({ studentMembershipId: people[who].membershipId })), who).toBe("discipline.refuseStudent");
    expect(await refusal(begin({ receivedAt: at("2026-07-02").toISOString() }))).toBe("caseWork.refuseFuture");
    expect(await refusal(begin({ incidentOn: "2026-07-02" }))).toBe("discipline.refuseIncidentDay");
    const input = matter();
    const both = await Promise.all([1, 2].map(() => as("OFFICE", (c) => openDiscipline(c, input, at("2026-07-01")))));
    expect(both[0]!.id).toBe(both[1]!.id);
    expect(await owner.caseFile.count({ where: { schoolId: ids.college } })).toBe(1);
  });

  it("it may name an incident of the college: no words are copied, and nothing appears on the incident's side", async () => {
    const before = await owner.incident.findUniqueOrThrow({ where: { id: ids.incident }, include: { notes: true } });
    for (const incidentId of [ids.elsewhere, ids.illness, "czzincidentnone0000000001"]) expect(await refusal(begin({ incidentId }))).toBe("discipline.refuseIncident");
    const id = await begin({ incidentId: ids.incident });
    const { detail, incidentAt } = await as("OFFICE", (c) => disciplinePage(c, id, NOW));
    expect(detail).toMatchObject({ incidentId: ids.incident, receivedHow: "INCIDENT" });
    expect(incidentAt).toBe(at("2026-06-30").toISOString());
    expect(JSON.stringify(detail)).not.toContain("ZZ words of the incident");
    expect(JSON.stringify(detail)).not.toContain("ZZ window");
    expect(await owner.incident.findUniqueOrThrow({ where: { id: ids.incident }, include: { notes: true } })).toEqual(before);
    expect((await as("OFFICE", incidentsToName)).items.map((i) => i.title)).toEqual(["ZZ window"]);
  });

  it("the office finds a student by name; the principal has nothing to find here", async () => {
    const found = await as("OFFICE", (c) => findForDiscipline(c, "zzrulebook", true));
    expect(found.items.map((i) => i.name).sort()).toEqual(["LOOSE", "OTHER", "PUPIL", "THIRD"].map((w) => people[w as Who].name).sort());
    expect((await as("OFFICE", (c) => findForDiscipline(c, "zzrulebook seated", false))).items).toHaveLength(1);
    expect((await as("OFFICE", (c) => findForDiscipline(c, " z ", true))).items).toEqual([]);
    for (const who of ["HEAD", "PUPIL"] as const) expect(await refusal(as(who, (c) => findForDiscipline(c, "zzrulebook", true)))).toBe(WRONG);
  });
});

describe("who may see it", () => {
  it("the office and the principal, each opening written down once; nobody else, whatever their seat", async () => {
    const id = await begin();
    expect((await listed("OFFICE")).items).toMatchObject([{ id, kind: "DISCIPLINE", state: "OPEN" }]);
    expect((await listed("OFFICE")).canEnter).toEqual(["DISCIPLINE"]);
    expect((await listed("HEAD")).canEnter).toEqual([]);
    expect(JSON.stringify(await listed("HEAD"))).not.toMatch(/zzrulebook|window/i);
    for (const who of ["SEATED", "PUPIL", "OTHER"] as const) {
      expect((await listed(who)).items, who).toEqual([]);
      expect(await refusal(open(who, id)), who).toBe(NOT_FOUND);
      expect(await refusal(step(who, id, "SHOW_CAUSE", "2026-07-02", { note: "ZZ" })), who).toBe(NOT_FOUND);
      expect(await refusal(find(who, id, "NO_SUBSTANCE")), who).toBe(NOT_FOUND);
    }
    expect(await openings(id)).toBe(0);
    await as("HEAD", (c) => disciplinePage(c, id, NOW));
    expect(await openings(id)).toBe(1);
    expect((await open("HEAD", id)).reads).toHaveLength(2);
    expect((await open("OFFICE", id)).reads).toBeUndefined();
    // The complaints' own door has no such case.
    expect(await refusal(as("OFFICE", (c) => caseDetail(c, id, NOW)))).toBe(NOT_FOUND);
  });

  it("whoever is named is shut out from that minute: an office account, and the principal, whose decision then falls to another of the office", async () => {
    const id = await begin();
    const name = (who: Who, part = "WITNESS") => as("OFFICE", (c) => addPerson(c, id, { part: part as never, membershipId: people[who].membershipId, typedName: null }, NOW));
    expect(await refusal(open("OFFICE2", id))).toBe("taken");
    await name("OFFICE2");
    expect(await refusal(open("OFFICE2", id))).toBe(NOT_FOUND);
    expect((await listed("OFFICE2")).items).toEqual([]);
    expect(await refusal(notice(id).then(() => step("OFFICE2", id, "NOTE", "2026-07-03", { note: "ZZ" })))).toBe(NOT_FOUND);
    await owner.caseParty.deleteMany({ where: { caseId: id, part: "WITNESS" } });

    await name("HEAD", "AFFECTED");
    expect(await refusal(open("HEAD", id))).toBe(NOT_FOUND);
    await find("OFFICE", id, "PROVED");
    await told();
    const o = await propose("OFFICE", id, "WARNING");
    expect((await told()).who).toEqual(["OFFICE2"]);
    expect(await refusal(decide("HEAD", id, o.id))).toBe(NOT_FOUND);
    expect(await refusal(decide("OFFICE", id, o.id, { inNameOf: "GOVERNING_BODY", fileId: await paperOf("OFFICE") }))).toBe("caseOrders.refuseSecondPerson");
    await decide("OFFICE2", id, o.id, { inNameOf: "GOVERNING_BODY", fileId: await paperOf("OFFICE2") });
    expect((await owner.caseOrder.findUniqueOrThrow({ where: { id: o.id } })).state).toBe("APPROVED");
  });

  it("a principal entered as a witness by mistake is taken off, is told, and decides again; the student of the matter stays", async () => {
    const id = await begin();
    await as("OFFICE", (c) => addPerson(c, id, { part: "WITNESS", membershipId: people.HEAD.membershipId, typedName: null }, NOW));
    expect(await refusal(open("HEAD", id))).toBe(NOT_FOUND);
    const there = (await open("OFFICE2", id)).people;
    expect(there.map((p) => [p.part, p.mayGo ?? false])).toEqual([["COMPLAINED_OF", false], ["WITNESS", true]]);
    const off = (who: Who, party: string) => as(who, (c) => removePerson(c, id, party, "ZZ meant somebody else", NOW));
    expect(await refusal(off("OFFICE", there[0]!.id))).toBe("caseWork.refuseStays");
    await told();
    await off("OFFICE2", there[1]!.id);
    expect(await owner.notification.findMany({ where: { schoolId: ids.college }, select: { userId: true, url: true, bodyKey: true } })).toEqual([{ userId: people.HEAD.userId, url: "/cases/discipline", bodyKey: "discipline.notifyBody" }]);
    expect((await open("HEAD", id)).people.map((p) => [p.part, p.mayGo ?? false])).toEqual([["COMPLAINED_OF", false]]);
    // The principal decides and enters nothing: nobody is taken off by them.
    await as("OFFICE", (c) => addPerson(c, id, { part: "WITNESS", membershipId: people.OTHER.membershipId, typedName: null }, NOW));
    const witness = (await open("HEAD", id)).people.find((p) => p.part === "WITNESS")!;
    expect([witness.mayGo, await refusal(off("HEAD", witness.id))]).toEqual([undefined, "caseWork.refuseNotYours"]);
  });

  it("one student to a matter: another is refused, whatever the part's name", async () => {
    const id = await begin();
    for (const part of ["COMPLAINED_OF", "COMPLAINANT", "STEPPED_ASIDE"]) expect(await refusal(as("OFFICE", (c) => addPerson(c, id, { part: part as never, membershipId: people.OTHER.membershipId, typedName: null }, NOW))), part).toBe("caseWork.refuseNotYours");
    expect(await refusal(as("HEAD", (c) => addPerson(c, id, { part: "WITNESS", membershipId: people.OTHER.membershipId, typedName: null }, NOW)))).toBe("caseWork.refuseNotYours");
  });
});

describe("the course of a matter", () => {
  it("the office writes the steps and the finding, and the principal neither; a committee's step has no place here", async () => {
    const id = await begin();
    expect(await refusal(step("HEAD", id, "SHOW_CAUSE", "2026-07-02", { note: "ZZ" }))).toBe("caseWork.refuseNotYours");
    expect(await refusal(step("OFFICE", id, "INQUIRY_BEGUN", "2026-07-02"))).toBe("caseWork.refuseNotYours");
    expect(await refusal(step("OFFICE", id, "SHOW_CAUSE", "2026-07-02"))).toBe("caseWork.refuseNoWords");
    expect(await refusal(find("OFFICE", id, "PROVED"))).toBe("discipline.refuseNoticeFirst");
    expect(await refusal(find("OFFICE", id, "SETTLED"))).toBe("caseWork.refuseFindingKind");
    await notice(id);
    const same = await Promise.all([1, 2].map(() => step("OFFICE", id, "HEARING_NOTICE", "2026-07-05", { note: "ZZ room 4" })));
    expect(same[0]!.id).toBe(same[1]!.id);
    expect(await refusal(find("HEAD", id, "PROVED"))).toBe("caseWork.refuseNotYours");
    expect((await find("OFFICE", id, "PROVED")).warnings).toEqual(["NO_HEARING"]);
    await step("OFFICE", id, "HEARING", "2026-07-06", { note: "ZZ the student and two of the office" });
    expect((await find("OFFICE", id, "PROVED", "ZZ again")).warnings).toEqual([]);
    expect((await open("OFFICE", id)).state).toBe("ACKNOWLEDGED");
    expect((await open("HEAD", id)).may).toEqual([]);
  });

  it("a wrong step is struck out by the office and stays to be read; the notice a finding rests on is not", async () => {
    const id = await begin();
    const wrong = await step("OFFICE", id, "NOTE", "2026-07-02", { note: "ZZ another matter" });
    expect(await refusal(as("HEAD", (c) => strikeOut(c, id, wrong.id, "ZZ mistake", NOW)))).toBe("caseWork.refuseStrike");
    await as("OFFICE", (c) => strikeOut(c, id, wrong.id, "ZZ mistake", NOW));
    expect((await open("HEAD", id)).steps[0]).toMatchObject({ note: "ZZ another matter", struck: { by: people.OFFICE.name, reason: "ZZ mistake" } });
    const n = await notice(id);
    await find("OFFICE", id, "PROVED");
    expect(await refusal(as("OFFICE", (c) => strikeOut(c, id, n.id, "ZZ mistake", NOW)))).toBe("caseWork.refuseStrikeFinding");
  });

  it("nor is that notice struck out once an order rests on it: the student would lose sight of the order and could not appeal", async () => {
    const { id } = await decided();
    const n = await owner.caseStep.findFirstOrThrow({ where: { caseId: id, code: "SHOW_CAUSE" }, select: { id: true } });
    expect(await refusal(as("OFFICE", (c) => strikeOut(c, id, n.id, "ZZ mistake", NOW)))).toBe("caseWork.refuseStrikeFinding");
    expect((await mine("PUPIL"))[0]).toMatchObject({ id, mayAppeal: true });
  });

  it("a colleague of the office strikes out what another of them wrote, a note, a hearing or a step about a witness among them", async () => {
    const id = await begin();
    await notice(id);
    await as("OFFICE", (c) => addPerson(c, id, { part: "WITNESS", membershipId: people.OTHER.membershipId, typedName: null }, NOW));
    const wrong = [
      await step("OFFICE", id, "NOTE", "2026-07-02", { note: "ZZ another matter" }),
      await step("OFFICE", id, "HEARING", "2026-07-03", { note: "ZZ nobody came" }),
      await step("OFFICE", id, "HEARING_NOTICE", "2026-07-03", { note: "ZZ room 4", partyId: await partyId(id, "OTHER") }),
    ];
    for (const w of wrong) expect(await refusal(as("OFFICE2", (c) => strikeOut(c, id, w.id, "ZZ mistake", NOW)))).toBe("taken");
  });

  it("somebody under eighteen it was done to asks for no police report before a hearing: that is the complaints' rule", async () => {
    await owner.user.update({ where: { id: people.OTHER.userId }, data: { birthdate: at("2010-01-01") } });
    const id = await begin();
    await as("OFFICE", (c) => addPerson(c, id, { part: "AFFECTED", membershipId: people.OTHER.membershipId, typedName: null }, NOW));
    await notice(id);
    expect(await refusal(step("OFFICE", id, "HEARING", "2026-07-06", { note: "ZZ heard" }))).toBe("taken");
    expect((await open("OFFICE", id)).warnings).toEqual([]);
  });

  it("the office proposes once it is proved, from the four actions; the principal decides, and the proposer never", async () => {
    const id = await begin();
    await notice(id);
    expect(await refusal(propose("OFFICE", id, "WARNING"))).toBe("caseOrders.refuseNotProved");
    await find("OFFICE", id, "PROVED");
    expect(await refusal(propose("HEAD", id, "WARNING"))).toBe("caseOrders.refuseYouDecide");
    expect(await refusal(propose("OFFICE", id, "RUSTICATED"))).toBe("caseOrders.refuseAction");
    expect(await refusal(propose("OFFICE", id, "OTHER"))).toBe("caseOrders.refuseSayWhat");
    expect(await refusal(propose("OFFICE", id, "SUSPENSION", { fromOn: "2026-07-15" }))).toBe("caseOrders.refusePeriod");
    await told();
    const o = await propose("OFFICE", id, "SUSPENSION", { fromOn: "2026-07-15", toOn: "2026-07-17" });
    expect(await propose("OFFICE", id, "SUSPENSION", { fromOn: "2026-07-15", toOn: "2026-07-17" })).toEqual(o);
    expect((await told()).who).toEqual(["HEAD"]);
    expect((await listed("HEAD")).items[0]).toMatchObject({ waitsForDecision: true });
    expect(await refusal(decide("OFFICE", id, o.id))).toBe("caseOrders.refuseSecondPerson");
    expect(await refusal(decide("OFFICE2", id, o.id, { inNameOf: "GOVERNING_BODY", fileId: await paperOf("OFFICE2") }))).toBe("caseOrders.refuseAuthority");
    await Promise.all([decide("HEAD", id, o.id), decide("HEAD", id, o.id)]);
    expect(await owner.caseStep.count({ where: { caseId: id, code: "ORDER" } })).toBe(1);
    const notices = await told();
    expect(notices.who).toEqual(["OFFICE", "OFFICE2", "PUPIL"]);
    expect(notices.text).not.toMatch(/zzrulebook|window|suspen|disciplin[^e]|warning/i);
    expect((await listed("HEAD")).items[0]!.waitsForDecision).toBeUndefined();
    expect((await open("OFFICE", id)).orders[0]).toMatchObject({ actionCode: "SUSPENSION", fromOn: "2026-07-15", toOn: "2026-07-17", state: "APPROVED", decidedBy: people.HEAD.name });
    // Ordered upon, the finding stands.
    expect(await refusal(find("OFFICE", id, null))).toBe("caseWork.refuseFindingServed");
  });

  it("the order changes no post, class, attendance or result of the student, and tells their guardian nothing", async () => {
    const state = async () => ({
      member: await owner.membership.findUniqueOrThrow({ where: { id: people.PUPIL.membershipId } }),
      classes: await owner.enrollment.findMany({ where: { studentMembershipId: people.PUPIL.membershipId } }),
      attendance: await owner.attendanceRecord.count({ where: { studentMembershipId: people.PUPIL.membershipId } }),
    });
    const before = await state();
    await decided();
    expect(await state()).toEqual(before);
    const { all } = await told();
    expect(all.has(people.PUPIL.userId)).toBe(true);
    expect(all.has(ids.guardian)).toBe(false);
  });
});

describe("the student's own page", () => {
  it("nothing before the notice, and nothing of anybody else's", async () => {
    const id = await begin();
    expect(await mine("PUPIL")).toEqual([]);
    expect(await refusal(reply("PUPIL", id))).toBe(NOT_FOUND);
    // A call to a hearing entered before the notice is not shown, told or opened either, and lets nobody reply.
    const early = await paperOf("OFFICE");
    await step("OFFICE", id, "HEARING_NOTICE", "2026-07-02", { note: "ZZ room 4", fileId: early });
    expect(await mine("PUPIL")).toEqual([]);
    expect(await refusal(reply("PUPIL", id))).toBe(NOT_FOUND);
    expect(await as("PUPIL", (c) => caseFileFor(early, c, NOW))).toBe("NO");
    expect((await told()).who).toEqual([]);
    await notice(id);
    expect((await told()).who).toEqual(["PUPIL"]);
    expect(await mine("PUPIL", at("2026-07-01", "23:00"))).toEqual([]);
    expect((await mine("PUPIL")).map((c) => c.id)).toEqual([id]);
    expect(await mine("OTHER")).toEqual([]);
    expect(await refusal(reply("OTHER", id))).toBe(NOT_FOUND);
    expect(await refusal(appeal("OTHER", id))).toBe(NOT_FOUND);
    expect(await openings(id)).toBe(0);
  });

  it("then the charge, the notice, the replies and the decision; no witness, no note, nothing said at a hearing, and no proposal", async () => {
    const id = await begin();
    const paper = await paperOf("OFFICE");
    await step("OFFICE", id, "SHOW_CAUSE", "2026-07-02", { note: "ZZ explain", fileId: paper });
    await as("OFFICE", (c) => addPerson(c, id, { part: "WITNESS", membershipId: people.OTHER.membershipId, typedName: null }, NOW));
    await told();
    const heard = await paperOf("OFFICE");
    await step("OFFICE", id, "HEARING_NOTICE", "2026-07-05", { note: "ZZ the witness is called", partyId: await partyId(id, "OTHER") });
    expect((await told()).who).toEqual([]);
    await step("OFFICE", id, "HEARING_NOTICE", "2026-07-05", { note: "ZZ room 4 at ten" });
    expect((await told()).who).toEqual(["PUPIL"]);
    await step("OFFICE", id, "HEARING", "2026-07-06", { note: "ZZ the witness said so", fileId: heard });
    await step("OFFICE", id, "NOTE", "2026-07-07", { note: "ZZ between ourselves" });
    await find("OFFICE", id, "PROVED");
    const o = await propose("OFFICE", id, "WARNING", { reasons: "ZZ a first time" });
    const [c] = await mine("PUPIL");
    expect(c).toMatchObject({ kind: "DISCIPLINE", state: "ACKNOWLEDGED", finding: null, orders: [], mayReply: true, mayAppeal: false, appealTo: null });
    expect(c!.text).toContain("laboratory window");
    expect(c!.steps).toEqual([
      { code: "SHOW_CAUSE", on: "2026-07-02", note: "ZZ explain", fileId: paper },
      { code: "HEARING_NOTICE", on: "2026-07-05", note: "ZZ room 4 at ten", fileId: null },
      { code: "HEARING", on: "2026-07-06", note: "", fileId: null },
    ]);
    expect(JSON.stringify(c)).not.toMatch(/witness|between ourselves|first time|zzrulebook/i);
    // The papers go the same way: the notice is theirs to open, the hearing's record is not, and nobody else opens either.
    expect(await as("PUPIL", (s) => caseFileFor(paper, s, NOW))).toBe("YES");
    expect(await as("PUPIL", (s) => caseFileFor(heard, s, NOW))).toBe("NO");
    for (const who of ["OTHER", "SEATED"] as const) expect(await as(who, (s) => caseFileFor(paper, s, NOW)), who).toBe("NO");
    expect(await openings(id)).toBe(0);
    await decide("HEAD", id, o.id);
    expect((await mine("PUPIL"))[0]).toMatchObject({ state: "RESOLVED", finding: "PROVED", orders: [{ actionCode: "WARNING", state: "APPROVED", reasons: "ZZ a first time", inNameOf: "PRINCIPAL" }], mayReply: false, mayAppeal: true });
  });

  it("another action is read with what it is, and the principal's reasons are said once; of a named action a note stays the office's", async () => {
    const id = await begin();
    await notice(id);
    await find("OFFICE", id, "PROVED");
    const o = await propose("OFFICE", id, "OTHER", { note: "ZZ ten hours in the library" });
    expect((await mine("PUPIL"))[0]!.orders).toEqual([]);
    await decide("HEAD", id, o.id);
    const w = await propose("OFFICE", id, "WARNING", { note: "ZZ for the office" });
    await decide("HEAD", id, w.id, {}, "2026-07-13");
    const [c] = await mine("PUPIL");
    expect(c!.orders.map((x) => [x.actionCode, x.note])).toEqual([["OTHER", "ZZ ten hours in the library"], ["WARNING", undefined]]);
    expect(JSON.stringify(c)).not.toContain("for the office");
    expect(c!.steps.filter((s) => s.code === "ORDER").map((s) => s.note)).toEqual(["ZZ decided", "ZZ decided"]);
  });

  it("a notice struck out is no notice, and a proposal taken back was never a decision", async () => {
    const id = await begin();
    const n = await notice(id);
    await as("OFFICE", (c) => strikeOut(c, id, n.id, "ZZ wrong student", NOW));
    expect(await mine("PUPIL")).toEqual([]);
    await notice(id, "2026-07-03");
    await find("OFFICE", id, "PROVED");
    const o = await propose("OFFICE", id, "EXPULSION");
    await as("OFFICE", (c) => takeBackOrder(caseDoor(c), id, o.id, "ZZ too much", NOW));
    expect((await mine("PUPIL"))[0]).toMatchObject({ orders: [], finding: null });
  });

  it("the reply is theirs, once for the same words, with their own fresh paper alone, and until the decision", async () => {
    const id = await begin();
    await notice(id);
    await told();
    await Promise.all([reply("PUPIL", id), reply("PUPIL", id)]);
    expect((await told()).who).toEqual(["OFFICE", "OFFICE2"]);
    const rows = await owner.caseStep.findMany({ where: { caseId: id, code: "ANSWER" } });
    expect(rows).toMatchObject([{ note: "ZZ it was already broken", byUserId: people.PUPIL.userId }]);
    expect(await refusal(as("OFFICE", (c) => strikeOut(c, id, rows[0]!.id, "ZZ unwelcome", NOW)))).toBe("caseWork.refuseStrike");
    expect(await refusal(reply("PUPIL", id, "ZZ see this", "2026-07-05", await paperOf("OTHER")))).toBe("iqac.refuseFile");
    await reply("PUPIL", id, "ZZ see this", "2026-07-05", await paperOf("PUPIL"));
    await find("OFFICE", id, "NOT_PROVED");
    expect((await told()).who).toEqual(["OFFICE", "OFFICE2", "PUPIL"]);
    expect(await refusal(reply("PUPIL", id, "ZZ one more thing", "2026-07-11"))).toBe("discipline.refuseDecided");
    expect((await mine("PUPIL"))[0]).toMatchObject({ state: "RESOLVED", finding: "NOT_PROVED", mayReply: false, mayAppeal: false });
  });

  it("the appeal is against an order alone, runs once, and its result is entered by the office", async () => {
    const waiting = await begin();
    await notice(waiting);
    expect(await refusal(appeal("PUPIL", waiting))).toBe("caseOrders.refuseAppealNoOrder");
    await owner.caseFile.deleteMany({ where: { id: waiting } });

    const { id, orderId } = await decided();
    await told();
    await Promise.all([appeal("PUPIL", id), appeal("PUPIL", id)]);
    expect((await told()).who).toEqual(["HEAD", "OFFICE", "OFFICE2"]);
    expect(await owner.caseStep.count({ where: { caseId: id, code: "APPEAL" } })).toBe(1);
    expect((await mine("PUPIL"))[0]).toMatchObject({ state: "ESCALATED", mayAppeal: false });
    await as("OFFICE", (c) => enterAppealResult(caseDoor(c), id, { at: at("2026-07-18").toISOString(), orderStands: false, note: "ZZ set aside", fileId: null }, at("2026-07-18", "18:00")));
    expect((await told()).who).toEqual(["PUPIL"]);
    expect((await owner.caseOrder.findUniqueOrThrow({ where: { id: orderId } })).state).toBe("SET_ASIDE");
    expect((await mine("PUPIL"))[0]).toMatchObject({ state: "RESOLVED", orders: [{ state: "SET_ASIDE" }], mayAppeal: false });
  });

  it("with no principal free to decide, each of the office is told of an appeal once", async () => {
    const { id } = await decided();
    await as("OFFICE", (c) => addPerson(c, id, { part: "WITNESS", membershipId: people.HEAD.membershipId, typedName: null }, NOW));
    await told();
    await appeal("PUPIL", id);
    const rows = await owner.notification.findMany({ where: { schoolId: ids.college }, select: { userId: true } });
    expect(rows.map((r) => r.userId).sort()).toEqual([people.OFFICE.userId, people.OFFICE2.userId].sort());
  });
});

describe("the code of conduct", () => {
  const TEXT = "ZZ be kind, be on time, and break no windows.";
  const version = (who: Who, firstDay: string, text = TEXT, fileId: string | null = null) => as(who, (c) => writeVersion(c, { firstDay, text, fileId }));
  const code = (who: Who, now = NOW) => as(who, async (c) => conductSchema.parse(await conductFor(c, now)));
  const sign = (who: Who, codeId: string, now = NOW) => as(who, (c) => signConduct(c, codeId, now));
  const paper = (who: Who, codeId: string, whom: Who[], signedOn = "2026-07-18", now = NOW) => as(who, (c) => markPaper(c, { codeId, studentMembershipIds: whom.map((w) => people[w].membershipId), signedOn }, now));
  const signatures = (codeId: string) => owner.conductDeclaration.findMany({ where: { codeId }, orderBy: { createdAt: "asc" }, select: { studentMembershipId: true, signedOn: true, how: true, byUserId: true } });

  it("the office alone writes a version, numbered in turn, never before the one it follows, and once", async () => {
    for (const who of ["HEAD", "SEATED", "PUPIL"] as const) expect(await refusal(version(who, "2026-07-01")), who).toBe(WRONG);
    expect(await refusal(version("SCHOOLHEAD", "2026-07-01"))).not.toBe("taken");
    const both = await Promise.all([version("OFFICE", "2026-07-01"), version("OFFICE", "2026-07-01")]);
    expect(both[0]).toEqual(both[1]);
    expect(await refusal(version("OFFICE", "2026-06-30", "ZZ an earlier one, too late"))).toBe("conduct.refuseBeforeLast");
    await version("OFFICE", "2026-08-01", "ZZ a second version of the rules");
    const file = await paperOf("OFFICE2");
    expect(await refusal(version("OFFICE", "2026-09-01", "", file))).toBe("iqac.refuseFile");
    await version("OFFICE2", "2026-09-01", "", file);
    expect((await code("OFFICE")).versions.map((v) => [v.version, v.firstDay, v.signed])).toEqual([[3, "2026-09-01", 0], [2, "2026-08-01", 0], [1, "2026-07-01", 0]]);
    // The whole college may open the file; nobody of another one.
    for (const who of ["PUPIL", "SEATED", "HEAD"] as const) expect((await as(who, (c) => authorizeFileRead(file, c))).allowed, who).toBe(true);
    expect((await as("SCHOOLPUPIL", (c) => authorizeFileRead(file, c))).allowed).toBe(false);
  });

  it("a student signs the version in force, once; a new one asks again from its first day and leaves the old signature", async () => {
    const v1 = await version("OFFICE", "2026-07-01");
    const v2 = await version("OFFICE", "2026-08-01", "ZZ a second version of the rules");
    expect(await code("PUPIL")).toMatchObject({ current: { id: v1.id, version: 1, text: TEXT }, versions: [{ id: v2.id }], mine: null, mustSign: true, canWrite: false });
    expect((await code("PUPIL")).waiting).toBeUndefined();
    expect(await as("PUPIL", (c) => mustSignConduct(c.schoolId!, c.membershipId!, "2026-07-20"))).toBe(true);
    expect(await refusal(sign("PUPIL", v2.id))).toBe("conduct.refuseNotCurrent");
    await Promise.all([sign("PUPIL", v1.id), sign("PUPIL", v1.id)]);
    await sign("PUPIL", v1.id, at("2026-07-25"));
    expect(await signatures(v1.id)).toEqual([{ studentMembershipId: people.PUPIL.membershipId, signedOn: "2026-07-20", how: "APP", byUserId: people.PUPIL.userId }]);
    expect(await code("PUPIL")).toMatchObject({ mine: { signedOn: "2026-07-20", how: "APP" }, mustSign: false });
    expect(await code("HEAD")).toMatchObject({ mustSign: false, canWrite: false, waiting: 3 });

    // 31 July, eleven at night in the college, then its 1 August.
    expect((await code("PUPIL", at("2026-07-31", "23:00"))).mustSign).toBe(false);
    expect(await code("PUPIL", at("2026-08-01", "00:30"))).toMatchObject({ current: { id: v2.id }, versions: [], mine: null, mustSign: true });
    expect(await refusal(sign("PUPIL", v1.id, at("2026-08-02")))).toBe("conduct.refuseNotCurrent");
    await sign("PUPIL", v2.id, at("2026-08-02"));
    expect(await signatures(v1.id)).toHaveLength(1);
    expect((await signatures(v2.id)).map((s) => s.signedOn)).toEqual(["2026-08-02"]);
  });

  it("nobody but a student signs, and nobody the code of another college", async () => {
    const v1 = await version("OFFICE", "2026-07-01");
    for (const who of ["OFFICE", "HEAD", "SEATED"] as const) expect(await refusal(sign(who, v1.id)), who).toBe(WRONG);
    expect(await refusal(sign("SCHOOLPUPIL", v1.id))).not.toBe("taken");
    expect(await refusal(sign("PUPIL", "czzconductnone00000000001"))).toBe(NOT_FOUND);
    expect(await signatures(v1.id)).toEqual([]);
  });

  it("the office marks a class as signed on paper at once, by its own name; whoever signed before keeps that signature", async () => {
    const v1 = await version("OFFICE", "2026-07-01");
    await sign("PUPIL", v1.id);
    for (const who of ["HEAD", "SEATED", "PUPIL"] as const) expect(await refusal(paper(who, v1.id, ["OTHER"])), who).toBe(WRONG);
    expect(await refusal(paper("OFFICE", v1.id, ["OTHER"], "2026-07-21"))).toBe("conduct.refuseAhead");
    expect(await refusal(paper("OFFICE", v1.id, ["OTHER", "SCHOOLPUPIL"]))).toBe("conduct.refuseStudents");
    expect(await refusal(paper("OFFICE", v1.id, ["OTHER", "SEATED"]))).toBe("conduct.refuseStudents");
    expect(await signatures(v1.id)).toHaveLength(1);
    expect(await paper("OFFICE", v1.id, ["PUPIL", "OTHER"])).toEqual({ marked: 1 });
    expect(await paper("OFFICE2", v1.id, ["OTHER"], "2026-07-19")).toEqual({ marked: 0 });
    const list = async (who: Who, classId: string | null) => conductSignersSchema.parse(await as(who, (c) => conductSigners(c, v1.id, classId))).items.map((i) => [i.name, i.signedOn, i.how, i.markedBy]);
    expect(await list("HEAD", ids.klass)).toEqual([[people.OTHER.name, "2026-07-18", "PAPER", people.OFFICE.name], [people.PUPIL.name, "2026-07-20", "APP", null]]);
    expect(await list("OFFICE", ids.klass2)).toEqual([[people.THIRD.name, null, null, null]]);
    expect(await list("OFFICE", null)).toEqual([[people.LOOSE.name, null, null, null]]);
    for (const who of ["SEATED", "PUPIL"] as const) expect(await refusal(list(who, ids.klass)), who).toBe(WRONG);
    expect((await as("OFFICE", conductClasses)).map((k) => k.name)).toEqual(["ZZ First year", "ZZ Second year"]);
    expect(await code("OTHER")).toMatchObject({ mine: { signedOn: "2026-07-18", how: "PAPER" }, mustSign: false });
    const v2 = await version("OFFICE", "2026-08-01", "ZZ a second version of the rules");
    expect(await refusal(paper("OFFICE", v2.id, ["OTHER"]))).toBe("conduct.refuseNotBegun");
    const log = await owner.auditLog.findMany({ where: { schoolId: ids.college, action: "conduct.paper", targetId: v1.id } });
    expect(log).toHaveLength(1);
    expect(log[0]!.actorUserId).toBe(people.OFFICE.userId);
  });

  it("of a class too large for one list, those who have not signed come first, so that each can be marked", async () => {
    const v1 = await version("OFFICE", "2026-07-01");
    const n = 501;
    const made = Array.from({ length: n }, (_, i) => ({ userId: `zzrb${STAMP}u${String(i).padStart(4, "0")}`, id: `zzrb${STAMP}m${String(i).padStart(4, "0")}` }));
    users.push(...made.map((m) => m.userId));
    await owner.user.createMany({ data: made.map((m, i) => ({ id: m.userId, name: `Zz ${String(i).padStart(4, "0")}`, email: `${m.userId}@test.invalid`, prefs: "{}", isTestFixture: true })) });
    await owner.membership.createMany({ data: made.map((m) => ({ id: m.id, userId: m.userId, schoolId: ids.college, role: "STUDENT", status: "ACTIVE" })) });
    const { id: classId } = await owner.class.create({ data: { schoolId: ids.college, name: "ZZ Large", joinCode: `ZT${String(STAMP).slice(-7)}` }, select: { id: true } });
    try {
      await owner.enrollment.createMany({ data: made.map((m) => ({ schoolId: ids.college, classId, studentMembershipId: m.id })) });
      await as("OFFICE", (c) => markPaper(c, { codeId: v1.id, studentMembershipIds: made.slice(0, 500).map((m) => m.id), signedOn: "2026-07-18" }, NOW));
      // What the server does by itself within a minute of so many new rows: without it the list is planned blind, takes
      // seconds where it takes 26 ms, and on a busy machine reached the five-second limit of a read (23 December 2026).
      await owner.$executeRawUnsafe('ANALYZE "Membership", "Enrollment", "ConductDeclaration"');
      const list = await as("OFFICE", (c) => conductSigners(c, v1.id, classId));
      expect(list).toMatchObject({ more: true });
      expect(list.items).toHaveLength(500);
      expect(list.items[0]).toMatchObject({ studentMembershipId: made[500]!.id, signedOn: null });
    } finally {
      await owner.class.delete({ where: { id: classId } });
      await owner.membership.deleteMany({ where: { id: { in: made.map((m) => m.id) } } });
    }
  });
});

describe("the doors", () => {
  const send = (body: unknown) => new Request("http://localhost/api/v1/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const get = (query = "") => new Request(`http://localhost/api/v1/x${query}`);
  const through = async (who: Who, work: () => Promise<Response>) => {
    signedIn.as = ctx(who);
    const res = await as(who, work);
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const of = (caseId: string) => ({ params: Promise.resolve({ caseId }) });

  it("each answers its own people, and everybody else as if there were nothing", async () => {
    const made = await through("OFFICE", () => openDoor(send({ studentMembershipId: people.PUPIL.membershipId, charge: "ZZ broke a window of the library", receivedAt: at("2026-07-01").toISOString() })));
    expect(made).toMatchObject({ status: 200, body: { ok: true } });
    const id = made.body.id as string;
    expect(await through("HEAD", () => listDoor(get()))).toMatchObject({ status: 200, body: { items: [{ id }] } });
    expect((await through("HEAD", () => oneDoor(get(), of(id)))).status).toBe(200);
    expect((await through("HEAD", () => openDoor(send({})))).status).toBe(403);
    expect((await through("OFFICE", () => openDoor(send({})))).status).toBe(422);
    for (const who of ["SEATED", "PUPIL"] as const) {
      expect((await through(who, () => listDoor(get()))).status, who).toBe(403);
      expect((await through(who, () => oneDoor(get(), of(id)))).status, who).toBe(403);
    }
    // Before the notice their own matter answers the student as one that does not exist.
    const none = await through("PUPIL", () => replyDoor(send({ text: "ZZ no" }), of("czzcasenone0000000000001")));
    expect(none.status).toBe(404);
    expect(await through("PUPIL", () => replyDoor(send({ text: "ZZ no" }), of(id)))).toEqual(none);
    await notice(id);
    expect((await through("PUPIL", () => mineDoor())).body.items).toHaveLength(1);
    expect((await through("PUPIL", () => replyDoor(send({ text: "ZZ no" }), of(id)))).status).toBe(200);
    expect((await through("PUPIL", () => appealDoor(send({ note: "ZZ no" }), of(id)))).status).toBe(409);
    expect((await through("OFFICE", () => mineDoor())).status).toBe(403);
    expect((await through("OFFICE", () => replyDoor(send({ text: "ZZ no" }), of(id)))).status).toBe(403);
  });

  it("the code's four", async () => {
    expect((await through("HEAD", () => versionDoor(send({ firstDay: "2026-07-01", text: "ZZ the rules of this college" })))).status).toBe(403);
    expect((await through("OFFICE", () => versionDoor(send({ firstDay: "2026-07-01", text: "ZZ short" })))).status).toBe(422);
    const made = await through("OFFICE", () => versionDoor(send({ firstDay: "2026-07-01", text: "ZZ the rules of this college" })));
    const codeId = made.body.id as string;
    expect(await through("PUPIL", () => codeDoor())).toMatchObject({ status: 200, body: { mustSign: true } });
    expect((await through("PUPIL", () => signDoor(send({ codeId })))).status).toBe(200);
    expect((await through("SEATED", () => signDoor(send({ codeId })))).status).toBe(403);
    expect((await through("HEAD", () => signersDoor(get(`?codeId=${codeId}&classId=${ids.klass}`)))).body.items).toHaveLength(2);
    expect((await through("PUPIL", () => signersDoor(get(`?codeId=${codeId}`)))).status).toBe(403);
    expect(await through("OFFICE", () => paperDoor(send({ codeId, studentMembershipIds: [people.OTHER.membershipId], signedOn: "2026-07-18" })))).toMatchObject({ status: 200, body: { marked: 1 } });
    expect((await through("HEAD", () => paperDoor(send({})))).status).toBe(403);
  });

  it("no guardian is named by any of them, and every one is a college's", () => {
    for (const e of CONDUCT) {
      expect(e.access, e.path).not.toContain("PARENT");
      expect(e.kinds, e.path).not.toContain("SCHOOL");
    }
    expect(CONDUCT).toHaveLength(11);
  });
});

describe("the pages", () => {
  const words = async (who: Who, page: () => Promise<React.ReactNode>) => {
    signedIn.as = ctx(who);
    const node = await as(who, page);
    // As a stream, for the parts of a student's home that are themselves read from the database.
    const html = await as(who, async () => {
      const stream = await renderToReadableStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)));
      await stream.allReady;
      return new Response(stream).text();
    });
    return html.replaceAll("&#x27;", "'").replaceAll("<!-- -->", "");
  };
  const search = <T,>(q: T) => ({ searchParams: Promise.resolve(q) });
  const one = (caseId: string) => () => CasePage({ params: Promise.resolve({ caseId }) });
  const away = (work: Promise<unknown>) => work.then(() => "drawn", (e: { digest?: string }) => (e.digest ?? "").split(";")[0]);
  const form = (fields: Record<string, string | string[]>) => {
    const f = new FormData();
    for (const [name, value] of Object.entries(fields)) for (const v of [value].flat()) f.append(name, v);
    return f;
  };
  const press = (who: Who, action: (p: FormState, f: FormData) => Promise<FormState>, fields: Record<string, string | string[]>) => {
    signedIn.as = ctx(who);
    return as(who, () => action(FORM_IDLE, form(fields)));
  };

  it("the list holds no name; the office opens a matter from it and the principal does not", async () => {
    const id = await begin();
    const office = await words("OFFICE", () => ListPage(search({})));
    expect(office).toContain("Open a matter");
    expect(office).toContain(`/cases/discipline/${id}`);
    const head = await words("HEAD", () => ListPage(search({})));
    expect(head).not.toContain("Open a matter");
    for (const page of [office, head]) expect(page).not.toMatch(/Zzrulebook|laboratory/);
    expect(await words("OFFICE", () => NewPage())).toContain("ZZ window");
    expect(await openings(id)).toBe(0);
  });

  it("a school, a teacher and a student are turned away from the office's pages, and whoever is named from the matter", async () => {
    const id = await begin();
    await as("OFFICE", (c) => addPerson(c, id, { part: "WITNESS", membershipId: people.OFFICE2.membershipId, typedName: null }));
    for (const page of [() => ListPage(search({})), one(id), () => CodePage(search({}))]) expect(await away(words("SCHOOLHEAD", page))).toBe("NEXT_HTTP_ERROR_FALLBACK");
    expect(await away(words("SCHOOLPUPIL", () => OwnPage()))).toBe("NEXT_HTTP_ERROR_FALLBACK");
    for (const who of ["SEATED", "PUPIL"] as const) for (const page of [() => ListPage(search({})), () => NewPage(), one(id)]) expect(await away(words(who, page)), who).toBe("NEXT_REDIRECT");
    expect(await away(words("HEAD", () => NewPage()))).toBe("NEXT_REDIRECT");
    expect(await away(words("OFFICE2", one(id)))).toBe("NEXT_HTTP_ERROR_FALLBACK");
    expect(await openings(id)).toBe(0);
  });

  it("from the form to the appeal: each press does its part, a refusal stands at its field, and a second press makes no second step", async () => {
    const drawnAt = new Date().toISOString();
    const today = todayKey("Asia/Kolkata");
    signedIn.as = ctx("OFFICE");
    const sent = { studentMembershipId: people.PUPIL.membershipId, charge: "ZZ broke the window of the canteen", incidentId: "", incidentOn: "", on: today, drawnAt };
    expect(await press("OFFICE", openDisciplineAction, { ...sent, charge: "ZZ" })).toMatchObject({ ok: false, field: "charge" });
    expect(await away(press("OFFICE", openDisciplineAction, sent))).toBe("NEXT_REDIRECT");
    const { id: caseId } = await owner.caseFile.findFirstOrThrow({ where: { schoolId: ids.college, charge: sent.charge }, select: { id: true } });
    const notice = { caseId, drawnAt, on: today, code: "SHOW_CAUSE", note: "ZZ explain this" };
    expect(await press("OFFICE", addStepAction, { ...notice, on: "" })).toMatchObject({ ok: false, field: "on" });
    expect(await press("OFFICE", addStepAction, notice)).toMatchObject({ ok: true });
    await press("OFFICE", addStepAction, notice);
    expect(await owner.caseStep.count({ where: { caseId, code: "SHOW_CAUSE" } })).toBe(1);

    const own = await words("PUPIL", () => OwnPage());
    expect(own).toContain("ZZ explain this");
    expect(own).toContain("Send the reply");
    expect(await press("PUPIL", replyAction, { caseId, text: "ZZ it was the wind" })).toMatchObject({ ok: true });
    expect(await press("OFFICE", findingAction, { caseId, finding: "PROVED", note: "ZZ seen by two" })).toMatchObject({ ok: true, note: "No hearing is entered in this matter." });
    expect(await words("OFFICE", one(caseId))).toContain("Propose an order");
    expect(await press("OFFICE", proposeAction, { caseId, partyId: await partyId(caseId, "PUPIL"), actionCode: "SUSPENSION", fromOn: "", toOn: "", reasons: "ZZ", note: "" })).toMatchObject({ ok: false, field: "fromOn" });
    expect(await press("OFFICE", proposeAction, { caseId, partyId: await partyId(caseId, "PUPIL"), actionCode: "WARNING", fromOn: today, toOn: today, reasons: "ZZ first time", note: "" })).toMatchObject({ ok: true });
    const { id: orderId } = await owner.caseOrder.findFirstOrThrow({ where: { caseId }, select: { id: true } });
    expect(await words("OFFICE", one(caseId))).not.toContain("Save the decision");
    expect(await words("HEAD", one(caseId))).toContain("Save the decision");
    expect(await words("PUPIL", () => OwnPage())).not.toContain("ZZ first time");
    expect(await press("HEAD", decideAction, { caseId, orderId, approve: "yes", inNameOf: "PRINCIPAL", reasons: "", on: today, drawnAt: new Date().toISOString() })).toMatchObject({ ok: true });
    const after = await words("PUPIL", () => OwnPage());
    expect(after).toContain("ZZ first time");
    expect(after).toContain("Send the appeal");
    expect(after).not.toContain("Send the reply");
    expect(await press("PUPIL", appealAction, { caseId, note: "ZZ too harsh" })).toMatchObject({ ok: true });
    expect(await words("OFFICE", one(caseId))).toContain("The order does not stand");
  });

  it("the code: the office adds a version and marks a class on paper; a student signs, and is asked at home until then", async () => {
    const today = todayKey("Asia/Kolkata");
    expect(await words("PUPIL", () => OwnPage())).toContain("No code of conduct yet");
    expect(await press("OFFICE", saveVersionAction, { firstDay: today, text: "ZZ" })).toMatchObject({ ok: false, field: "text" });
    expect(await press("OFFICE", saveVersionAction, { firstDay: today, text: "ZZ the rules of this college" })).toMatchObject({ ok: true });
    const { id: codeId } = await owner.conductCode.findFirstOrThrow({ where: { schoolId: ids.college }, select: { id: true } });
    expect(await words("PUPIL", () => OwnPage())).toContain("I have read it and will follow it");
    expect(await words("PUPIL", () => Home())).toContain('href="/student/conduct"');
    expect(await press("PUPIL", signConductAction, { codeId })).toMatchObject({ ok: true });
    expect(await words("PUPIL", () => OwnPage())).toContain("You signed this on");
    expect(await words("PUPIL", () => Home())).not.toContain('href="/student/conduct"');
    const asked = { v: codeId, class: ids.klass };
    expect(await words("OFFICE", () => CodePage(search(asked)))).toContain(people.OTHER.name);
    expect(await press("OFFICE", markPaperAction, { codeId, signedOn: today })).toMatchObject({ ok: false });
    expect(await press("OFFICE", markPaperAction, { codeId, student: [people.OTHER.membershipId], signedOn: today })).toMatchObject({ ok: true, message: "Marked as signed: 1" });
    expect(await words("HEAD", () => CodePage(search(asked)))).toContain("Everybody in this class has signed.");
    // Two of one name are told apart by their number, signed or not.
    await owner.membership.update({ where: { id: people.OTHER.membershipId }, data: { studentCode: "ZZ-17" } });
    expect(await words("HEAD", () => CodePage(search(asked)))).toContain(`${people.OTHER.name} (ZZ-17)`);
    // A colleague reads the rules, and not who has signed.
    const colleague = await words("SEATED", () => CodePage(search(asked)));
    expect(colleague).toContain("ZZ the rules of this college");
    expect(colleague).not.toMatch(/Zzrulebook|Save the version|Signed:/);
  });

  it("a school's home for a pupil says nothing of a code", async () => {
    expect(await words("SCHOOLPUPIL", () => Home())).not.toContain("/student/conduct");
  });
});
