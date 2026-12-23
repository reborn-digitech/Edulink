/**
 * What is ordered in a case, its appeals, its hold and the day it closes (24 December 2026).
 *
 *   two people      whoever proposes does not decide, under a second post neither; in whose name each may decide;
 *   the rules       the actions of each kind and person, the squad's report, the notice to show cause and its ten days;
 *   the appeals     who, from when and until when; two that run at once; the punishment set aside;
 *   the refused     another committee's member, somebody named, one who left and the office learn 'not found' alone;
 *   the closing     the day a case closes, written by the morning's run and emptied when the case is open again.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security, as gap-keeper.test.ts does. One ZZ college of this
 * suite's own, removed at the end by its id.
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

import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { caseDays, caseOrderDecideSchema, caseOrdersSchema, type CaseOrderDecide, type CaseOrderPropose } from "@edulink/contracts";
import { GET as readDoor, POST as proposeDoor } from "@/app/api/v1/cases/[caseId]/orders/route";
import { POST as holdDoor } from "@/app/api/v1/cases/[caseId]/hold/route";
import type { CasePerson } from "@/lib/cases/access";
import { closeCasesDue, closingDay, type CaseToClose } from "@/lib/cases/closing";
import { appealRight, decideOrder, enterAppeal, enterAppealResult, proposeOrder, readOrders, setHold, takeBackOrder } from "@/lib/cases/orders";
import { writeStep } from "@/lib/cases/state";
import { db } from "@/lib/db";
import type { ActiveContext } from "@/lib/session";
import { forCaseDesk, forTenant, NO_TENANT } from "@/lib/tenant-context";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);
const iso = (day: string, time?: string) => at(day, time).toISOString();
const ROLE = { HEAD: "PRINCIPAL", OFFICE: "ADMIN", OFFICE2: "ADMIN", ICC1: "FACULTY", ICC2: "FACULTY", ICC3: "LIBRARIAN", RAG1: "FACULTY", RAG2: "WARDEN", PUPIL: "STUDENT", OTHER: "STUDENT", ELSE: "STUDENT", CLERK: "ACCOUNTS" } as const;
type Who = keyof typeof ROLE;
const ALL = Object.keys(ROLE) as Who[];
const people = {} as Record<Who, CasePerson>;
const users: string[] = [];
const ids = { college: "", ICC: "", ANTI_RAGGING: "" };
const seats = {} as Record<string, string>;

const as = <T,>(who: Who, work: () => Promise<T>) => forTenant({ ...NO_TENANT, schoolIds: [ids.college], userId: people[who].userId }, work);
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");
const NOT_FOUND = "access.entryNotFound";

type CaseInput = { kind?: string; parties?: { part: string; who?: Who; typedName?: string }[]; steps?: { code: string; day: string; who?: Who }[]; status?: string; [field: string]: unknown };
let made = 0;
/** A case whose people are known; a complaint of the two kinds has its row, by nobody who has an account. */
async function newCase({ kind = "HARASSMENT", parties = [], steps = [], status = "OPEN", told = false, ...more }: CaseInput = {}) {
  const g = kind === "DISCIPLINE" ? null : await owner.grievance.create({ data: { schoolId: ids.college, kind, committeeKind: kind === "RAGGING" ? "ANTI_RAGGING" : "ICC", text: "ZZ words", filedAt: at("2026-07-01"), dueOn: "2026-09-29", status } });
  const f = await owner.caseFile.create({
    data: {
      schoolId: ids.college, kind, reference: `ORDR${String(++made).padStart(4, "0")}`, grievanceId: g?.id ?? null, receivedAt: at("2026-07-01"), receivedHow: "PAPER", aboutAnsweredAt: at("2026-07-01"), ...more,
      parties: { create: parties.map((p, i) => ({ schoolId: ids.college, part: p.part, membershipId: p.who ? people[p.who].membershipId : null, typedName: p.typedName ?? null, createdAt: new Date(STAMP + i) })) },
    } as never,
    include: { parties: { orderBy: { createdAt: "asc" } } },
  });
  for (const s of steps) await owner.caseStep.create({ data: { schoolId: ids.college, caseId: f.id, code: s.code, at: at(s.day), partyId: s.who ? f.parties.find((p) => p.membershipId === people[s.who!].membershipId)!.id : null } });
  // Told, or sent the copy, on the day after it came in: each of those complained of, before any punishment.
  if (told && kind !== "DISCIPLINE") for (const p of f.parties.filter((x) => x.part === "COMPLAINED_OF")) await owner.caseStep.create({ data: { schoolId: ids.college, caseId: f.id, code: "COPY_SENT", at: at("2026-07-02"), partyId: p.id, note: "ZZ told" } });
  return { id: f.id, grievanceId: g?.id ?? "", party: (who: Who) => f.parties.find((p) => p.membershipId === people[who].membershipId)!.id, typed: f.parties.find((p) => p.typedName)?.id ?? "" };
}
/** A harassment case proved, its report of 22 September sent on the 24th, against a student and with a witness. */
const reported = (more: CaseInput = {}) => newCase({ told: true, findingCode: "PROVED", parties: [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }, { part: "WITNESS", who: "ELSE" }], ...more, steps: [{ code: "INQUIRY_ENDED", day: "2026-09-18" }, { code: "REPORT", day: "2026-09-22" }, { code: "REPORT_SENT", day: "2026-09-24" }, ...(more.steps ?? [])] });
/** A ragging case proved, against two students, with the squad's report of 5 July. */
const ragging = (more: CaseInput = {}) => newCase({ kind: "RAGGING", told: true, findingCode: "PROVED", parties: [{ part: "COMPLAINED_OF", who: "OTHER" }, { part: "COMPLAINED_OF", who: "ELSE" }], ...more, steps: [{ code: "SQUAD_REPORT", day: "2026-07-05" }, ...(more.steps ?? [])] });

const propose = (who: Who, caseId: string, i: Partial<CaseOrderPropose> & { actionCode: string }, day = "2026-10-01") => as(who, () => proposeOrder(people[who], caseId, { partyId: null, fromOn: null, toOn: null, reasons: "", note: "", ...i }, at(day)));
const decide = (who: Who, caseId: string, orderId: string, i: Partial<CaseOrderDecide> = {}, day = "2026-11-02") => as(who, () => decideOrder(people[who], caseId, orderId, { approve: true, inNameOf: "PRINCIPAL", reasons: "", ...i }, at(day)));
const byArc = (more: Partial<CaseOrderDecide> = {}): Partial<CaseOrderDecide> => ({ inNameOf: "ARC", memberIds: [seats.RAG1!, seats.RAG2!], ...more });
const appeal = (who: Who, caseId: string, partyId: string | null, day: string, more: Record<string, unknown> = {}) => as(who, () => enterAppeal(people[who], caseId, { partyId, at: iso(day), note: "ZZ why", fileId: null, ...more }, at(day, "18:00")));
const result = (who: Who, caseId: string, day: string, more: Record<string, unknown> = {}) => as(who, () => enterAppealResult(people[who], caseId, { at: iso(day), orderStands: true, note: "", fileId: null, ...more }, at(day, "18:00")));
const hold = (who: Who, caseId: string, code: "COURT" | "POLICE" | "COUNCIL" | null, day = "2026-10-05") => as(who, () => setHold(people[who], caseId, { hold: code, at: iso(day), note: "" }, at(day, "18:00")));
const read = (who: Who, caseId: string, day = "2026-11-02") => as(who, () => readOrders(people[who], caseId, at(day)));
const paperOf = async (who: Who) => (await owner.uploadTicket.create({ data: { userId: people[who].userId, fileId: `${randomUUID()}.pdf`, mime: "application/pdf", size: 10 } })).fileId;

const orderOf = (id: string) => owner.caseOrder.findUniqueOrThrow({ where: { id } });
/** All but the step every complaint here starts with. */
const stepsOf = async (caseId: string) => (await owner.caseStep.findMany({ where: { caseId, code: { not: "COPY_SENT" } }, orderBy: [{ at: "asc" }, { createdAt: "asc" }], select: { code: true } })).map((s) => s.code);
const statusOf = async (grievanceId: string) => (await owner.grievance.findUniqueOrThrow({ where: { id: grievanceId } })).status;
/** An order made, by whoever may: what the cases on appeals and closing start from. */
const ordered = (caseId: string, partyId: string, actionCode: string, day: string) => owner.caseOrder.create({ data: { schoolId: ids.college, caseId, partyId, actionCode, state: "APPROVED", proposedByUserId: people.RAG1.userId, proposedAt: at(day), decidedByUserId: people.RAG2.userId, decidedAt: at(day) } });

const seatEverybody = async () => {
  await owner.committeeMember.deleteMany({ where: { committeeId: { in: [ids.ICC, ids.ANTI_RAGGING] } } });
  for (const who of ["ICC1", "ICC2", "ICC3", "RAG1", "RAG2"] as const)
    seats[who] = (await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: who.startsWith("ICC") ? ids.ICC : ids.ANTI_RAGGING, membershipId: people[who].membershipId, name: `ZZ ${who}`, seat: who === "ICC1" ? "PRESIDING" : "TEACHER", confirmedAt: at("2026-06-01"), confirmedByUserId: people.HEAD.userId } })).id;
};

beforeAll(async () => {
  ids.college = (await owner.school.create({ data: { name: `ZZ Gap orders ${STAMP}`, slug: `zz-gap-orders-${STAMP}`, code: `ZGO${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-orders-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true } as never, select: { id: true } })).id;
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids.college, module })) });
  for (const who of ALL) {
    const userId = (await owner.user.create({ data: { name: `ZZ Gap orders ${who}`, email: `zz-gap-orders-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", birthdate: at("1990-01-01"), isTestFixture: true }, select: { id: true } })).id;
    users.push(userId);
    people[who] = { schoolId: ids.college, userId, role: ROLE[who], membershipId: (await owner.membership.create({ data: { userId, schoolId: ids.college, role: ROLE[who], status: "ACTIVE" }, select: { id: true } })).id };
  }
  for (const kind of ["ICC", "ANTI_RAGGING"] as const) ids[kind] = (await owner.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
}, 60_000);
beforeEach(async () => {
  signedIn.as = null;
  await seatEverybody();
});
afterAll(async () => {
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
  if (ids.college) {
    await owner.auditLog.deleteMany({ where: { schoolId: ids.college } });
    await owner.school.delete({ where: { id: ids.college } });
  }
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("interim relief in a harassment case", () => {
  it("one member asks, the head reads that request and nothing else before the report, and decides it", async () => {
    const f = await newCase({ parties: [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }, { part: "WITNESS", who: "ELSE" }] });
    expect(await refusal(read("HEAD", f.id, "2026-07-03"))).toBe(NOT_FOUND);
    const { id } = await propose("ICC1", f.id, { actionCode: "RELIEF_SEPARATE", partyId: f.party("OTHER"), reasons: "ZZ another division" }, "2026-07-02");
    expect(await stepsOf(f.id)).toEqual(["RELIEF_ASKED"]);
    // A punishment that stands beside it is not shown, and cannot be decided from here.
    const hidden = await owner.caseOrder.create({ data: { schoolId: ids.college, caseId: f.id, partyId: f.party("OTHER"), actionCode: "REFORMATIVE", proposedByUserId: people.ICC1.userId } });

    const seen = caseOrdersSchema.parse(await read("HEAD", f.id, "2026-07-03"));
    expect(seen).toMatchObject({ reliefOnly: true, may: [], hold: null, mayDecide: [id], mayTakeBack: [] });
    expect(seen.items.map((o) => [o.actionCode, o.reasons])).toEqual([["RELIEF_SEPARATE", "ZZ another division"]]);
    expect(seen.people.map((p) => p.part)).toEqual(["COMPLAINANT", "COMPLAINED_OF"]);
    expect(JSON.stringify(seen)).not.toContain("ZZ words");
    expect(await owner.caseRead.count({ where: { caseId: f.id, readerUserId: people.HEAD.userId } })).toBe(1);
    expect(await refusal(decide("HEAD", f.id, hidden.id, {}, "2026-07-03"))).toBe(NOT_FOUND);

    expect(await refusal(decide("ICC1", f.id, id, { inNameOf: "GOVERNING_BODY" }, "2026-07-03"))).toBe("caseOrders.refuseSecondPerson");
    await decide("HEAD", f.id, id, { reasons: "ZZ from Monday" }, "2026-07-03");
    expect(await orderOf(id)).toMatchObject({ state: "APPROVED", inNameOf: "PRINCIPAL", decidedByUserId: people.HEAD.userId, note: "ZZ from Monday" });
    expect(await stepsOf(f.id)).toEqual(["RELIEF_ASKED", "RELIEF_GIVEN"]);
    expect(await statusOf(f.grievanceId)).toBe("OPEN");
  });

  it("one refused is a note and decides nothing of the complaint; ragging and discipline know no such relief", async () => {
    const f = await newCase({ parties: [{ part: "COMPLAINED_OF", who: "OTHER" }] });
    const { id } = await propose("ICC1", f.id, { actionCode: "RELIEF_KEEP_DISTANCE", partyId: f.party("OTHER") }, "2026-07-02");
    await decide("HEAD", f.id, id, { approve: false, reasons: "ZZ they share no class" }, "2026-07-03");
    expect(await stepsOf(f.id)).toEqual(["RELIEF_ASKED", "NOTE"]);
    expect((await orderOf(id)).state).toBe("REFUSED");
    expect(await statusOf(f.grievanceId)).toBe("OPEN");
    const r = await ragging();
    expect(await refusal(propose("RAG1", r.id, { actionCode: "RELIEF_SEPARATE" }))).toBe("caseOrders.refuseAction");
  });

  it("the head is told once that a request waits, and with the last request taken back is shown nothing of the case; asked again, they are told again", async () => {
    const notices = () => owner.notification.findMany({ where: { userId: { in: users } }, orderBy: { createdAt: "asc" }, select: { userId: true, url: true, body: true } });
    const before = (await notices()).length;
    const f = await newCase({ parties: [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }] });
    const ask = async (day: string, actionCode: string) => (await propose("ICC1", f.id, { actionCode, partyId: f.party("OTHER"), reasons: "ZZ apart" }, day)).id;
    const back = (id: string) => as("ICC1", () => takeBackOrder(people.ICC1, f.id, id, "ZZ the wrong case", at("2026-07-04")));
    const [one, two] = [await ask("2026-07-02", "RELIEF_SEPARATE"), await ask("2026-07-02", "RELIEF_KEEP_DISTANCE")];
    const told = (await notices()).slice(before);
    expect(told.map((n) => [n.userId, n.url])).toEqual([[people.HEAD.userId, "/cases"]]);
    expect(JSON.stringify(told)).not.toMatch(/ZZ/);
    await back(one);
    expect([await stepsOf(f.id), (await read("HEAD", f.id, "2026-07-05")).mayDecide]).toEqual([["RELIEF_ASKED"], [two]]);
    await back(two);
    expect(await owner.caseStep.findMany({ where: { caseId: f.id }, select: { code: true, struckReason: true } })).toEqual([{ code: "RELIEF_ASKED", struckReason: "ZZ the wrong case" }]);
    expect(await refusal(read("HEAD", f.id, "2026-07-05"))).toBe(NOT_FOUND);
    const again = await ask("2026-07-06", "RELIEF_SEPARATE");
    expect((await read("HEAD", f.id, "2026-07-06")).mayDecide).toEqual([again]);
    expect((await notices()).length).toBe(before + 2);
  });
});

describe("a punishment for harassment", () => {
  it("is proposed after the finding, from the list of that person, and never against a witness or by the head", async () => {
    const f = await reported({ findingCode: null });
    expect(await refusal(propose("ICC1", f.id, { actionCode: "REFORMATIVE", partyId: f.party("OTHER") }))).toBe("caseOrders.refuseNotProved");
    const g = await reported();
    const other = g.party("OTHER");
    expect(await refusal(propose("HEAD", g.id, { actionCode: "REFORMATIVE", partyId: other }))).toBe("caseOrders.refuseYouDecide");
    for (const party of [null, g.party("ELSE"), g.party("PUPIL"), f.party("OTHER")]) expect(await refusal(propose("ICC1", g.id, { actionCode: "REFORMATIVE", partyId: party }))).toBe("caseOrders.refusePerson");
    for (const actionCode of ["DISMISSAL", "RUSTICATED", "WARNING"]) expect(await refusal(propose("ICC1", g.id, { actionCode, partyId: other })), actionCode).toBe("caseOrders.refuseAction");
    expect(await refusal(propose("ICC1", g.id, { actionCode: "CAMPUS_BARRED", partyId: other, fromOn: "2026-10-26" }))).toBe("caseOrders.refusePeriod");
    expect(await refusal(propose("ICC1", g.id, { actionCode: "CAMPUS_BARRED", partyId: other, fromOn: "2026-10-26", toOn: "2026-11-25" }))).toBe("taken");

    const staff = await reported({ parties: [{ part: "COMPLAINED_OF", who: "CLERK" }] });
    expect(await refusal(propose("ICC1", staff.id, { actionCode: "EXPELLED", partyId: staff.party("CLERK") }))).toBe("caseOrders.refuseAction");
    expect(await refusal(propose("ICC1", staff.id, { actionCode: "SERVICE_RULES", partyId: staff.party("CLERK") }))).toBe("caseOrders.refuseSayWhat");
    expect(await refusal(propose("ICC1", staff.id, { actionCode: "WARNING", partyId: staff.party("CLERK") }))).toBe("taken");
  });

  it("the head acts by 24 October on a report sent on 24 September; accepting asks for the notice first, whose ten days run from 12 to 22 October", async () => {
    const f = await reported();
    const zone = "Asia/Kolkata";
    const steps = () => owner.caseStep.findMany({ where: { caseId: f.id } });
    expect(caseDays({ kind: "HARASSMENT", receivedAt: at("2026-07-01") }, await steps(), zone).find((d) => d.code === "COLLEGE")?.dueOn).toBe("2026-10-24");
    const { id } = await propose("ICC1", f.id, { actionCode: "REFORMATIVE", partyId: f.party("OTHER"), reasons: "ZZ recommended" });
    expect(await refusal(decide("HEAD", f.id, id, {}, "2026-10-12"))).toBe("caseOrders.refuseNoNotice");
    await owner.caseStep.create({ data: { schoolId: ids.college, caseId: f.id, code: "SHOW_CAUSE", at: at("2026-10-12"), partyId: f.party("OTHER") } });
    const early = await decide("HEAD", f.id, id, {}, "2026-10-22").catch((e: unknown) => e);
    expect(early).toMatchObject({ key: "caseOrders.refuseAnswerDue", status: 409, vars: { date: "22/10/2026" } });
    // The day may be typed, but none that has not come and none before the complaint.
    expect(await refusal(decide("HEAD", f.id, id, { at: iso("2026-10-24") }, "2026-10-23"))).toBe("caseOrders.refuseAhead");
    expect(await refusal(decide("HEAD", f.id, id, { at: iso("2026-06-30") }, "2026-10-23"))).toBe("caseOrders.refuseBeforeCase");
    await decide("HEAD", f.id, id, {}, "2026-10-23");
    expect(await stepsOf(f.id)).toEqual(["INQUIRY_ENDED", "REPORT", "REPORT_SENT", "SHOW_CAUSE", "ORDER"]);
    expect(await statusOf(f.grievanceId)).toBe("RESOLVED");
    expect(await owner.grievance.findUniqueOrThrow({ where: { id: f.grievanceId } })).toMatchObject({ resolvedAt: at("2026-10-23") });
    expect(caseDays({ kind: "HARASSMENT", receivedAt: at("2026-07-01") }, await steps(), zone).find((d) => d.code === "COLLEGE")).toMatchObject({ dueOn: "2026-10-24", doneOn: "2026-10-23" });
  });

  it("an answer opens the way before the ten days, but only that person's own", async () => {
    const f = await reported({ parties: [{ part: "COMPLAINED_OF", who: "OTHER" }, { part: "COMPLAINED_OF", who: "ELSE" }], steps: [{ code: "SHOW_CAUSE", day: "2026-10-12", who: "OTHER" }, { code: "SHOW_CAUSE", day: "2026-10-12", who: "ELSE" }, { code: "ANSWER", day: "2026-10-15", who: "ELSE" }] });
    const [one, two] = [await propose("ICC1", f.id, { actionCode: "REFORMATIVE", partyId: f.party("OTHER") }), await propose("ICC1", f.id, { actionCode: "REFORMATIVE", partyId: f.party("ELSE") })];
    expect(await refusal(decide("HEAD", f.id, one.id, {}, "2026-10-16"))).toBe("caseOrders.refuseAnswerDue");
    expect(await refusal(decide("HEAD", f.id, two.id, {}, "2026-10-16"))).toBe("taken");
  });

  it("refusing needs written reasons and no notice, and answers the complaint; without the report nothing is decided", async () => {
    expect(caseOrderDecideSchema.safeParse({ approve: false, inNameOf: "PRINCIPAL", reasons: " " }).success).toBe(false);
    const f = await reported();
    const { id } = await propose("ICC1", f.id, { actionCode: "EXPELLED", partyId: f.party("OTHER") });
    await decide("HEAD", f.id, id, { approve: false, reasons: "ZZ the reasons" });
    expect(await orderOf(id)).toMatchObject({ state: "REFUSED", note: "ZZ the reasons" });
    expect(await owner.caseStep.findFirstOrThrow({ where: { caseId: f.id, code: "ORDER" } })).toMatchObject({ note: "ZZ the reasons", partyId: f.party("OTHER"), byUserId: people.HEAD.userId });
    expect(await statusOf(f.grievanceId)).toBe("RESOLVED");

    const g = await newCase({ findingCode: "PROVED", parties: [{ part: "COMPLAINED_OF", who: "OTHER" }] });
    const early = await propose("ICC1", g.id, { actionCode: "EXPELLED", partyId: g.party("OTHER") });
    expect(await refusal(decide("HEAD", g.id, early.id, { approve: false, reasons: "ZZ the reasons" }))).toBe(NOT_FOUND);
    expect(await refusal(decide("ICC2", g.id, early.id, { approve: false, reasons: "ZZ the reasons", inNameOf: "GOVERNING_BODY", fileId: await paperOf("ICC2") }))).toBe("caseOrders.refuseNoReport");
  });

  it("the principal named: a second member enters the governing body's decision with its paper, and the first may not", async () => {
    const f = await reported({ parties: [{ part: "COMPLAINED_OF", who: "HEAD" }], steps: [{ code: "SHOW_CAUSE", day: "2026-10-12" }] });
    const { id } = await propose("ICC1", f.id, { actionCode: "CENSURE", partyId: f.party("HEAD") });
    expect(await refusal(decide("HEAD", f.id, id))).toBe(NOT_FOUND);
    expect(await refusal(decide("ICC1", f.id, id, { inNameOf: "GOVERNING_BODY", fileId: await paperOf("ICC1") }))).toBe("caseOrders.refuseSecondPerson");
    for (const inNameOf of ["PRINCIPAL", "ARC"] as const) expect(await refusal(decide("ICC2", f.id, id, { inNameOf }))).toBe("caseOrders.refuseAuthority");
    expect(await refusal(decide("ICC2", f.id, id, { inNameOf: "GOVERNING_BODY" }))).toBe("caseOrders.refusePaper");
    expect(await refusal(decide("ICC2", f.id, id, { inNameOf: "GOVERNING_BODY", fileId: await paperOf("ICC1") }))).toBe("iqac.refuseFile");
    expect((await orderOf(id)).state).toBe("PROPOSED");
    const fileId = await paperOf("ICC2");
    await decide("ICC2", f.id, id, { inNameOf: "GOVERNING_BODY", fileId });
    expect(await orderOf(id)).toMatchObject({ state: "APPROVED", inNameOf: "GOVERNING_BODY" });
    expect(await owner.caseStep.findFirstOrThrow({ where: { caseId: f.id, code: "ORDER" } })).toMatchObject({ fileId });
  });
});

describe("a punishment for ragging", () => {
  it("only the nine of regulation 9.1(b), and none for somebody who is no student", async () => {
    const f = await ragging({ parties: [{ part: "COMPLAINED_OF", who: "OTHER" }, { part: "COMPLAINED_OF", who: "CLERK" }] });
    for (const actionCode of ["EXPULSION", "WARNING", "SUSPENSION", "EXPELLED", "OTHER"]) expect(await refusal(propose("RAG1", f.id, { actionCode, partyId: f.party("OTHER") })), actionCode).toBe("caseOrders.refuseAction");
    expect(await refusal(propose("RAG1", f.id, { actionCode: "RESULTS_WITHHELD", partyId: f.party("CLERK") }))).toBe("caseOrders.refuseAction");
    for (const actionCode of ["CLASSES_SUSPENDED", "SCHOLARSHIP_WITHHELD", "EXAMINATION_DEBARRED", "RESULTS_WITHHELD", "REPRESENTING_DEBARRED", "HOSTEL_SUSPENDED", "ADMISSION_CANCELLED", "RUSTICATED", "EXPELLED_AND_DEBARRED"])
      expect(await refusal(propose("RAG1", f.id, { actionCode, partyId: f.party("OTHER"), fromOn: "2026-10-05", toOn: "2026-10-19" })), actionCode).toBe("taken");
  });

  it("the principal proposes and is refused the decision; another member enters the committee's, with its day and who was there", async () => {
    const f = await ragging();
    const { id } = await propose("HEAD", f.id, { actionCode: "RESULTS_WITHHELD", partyId: f.party("OTHER") }, "2026-07-06");
    expect(await refusal(decide("HEAD", f.id, id, byArc()))).toBe("caseOrders.refuseSecondPerson");
    for (const inNameOf of ["PRINCIPAL", "GOVERNING_BODY"] as const) expect(await refusal(decide("RAG1", f.id, id, { inNameOf }))).toBe("caseOrders.refuseAuthority");
    expect(await refusal(decide("RAG1", f.id, id, byArc({ memberIds: [] })))).toBe("caseOrders.refuseWhoSat");
    expect(await refusal(decide("RAG1", f.id, id, byArc({ memberIds: [seats.RAG1!, seats.ICC1!] })))).toBe(NOT_FOUND);
    expect((await orderOf(id)).state).toBe("PROPOSED");
    expect((await read("HEAD", f.id)).mayDecide).toEqual([]);
    expect((await read("RAG1", f.id))).toMatchObject({ mayDecide: [id], inNameOf: ["ARC"] });
    await decide("RAG1", f.id, id, byArc({ at: iso("2026-07-07") }), "2026-07-09");
    expect(await orderOf(id)).toMatchObject({ state: "APPROVED", inNameOf: "ARC", decidedAt: at("2026-07-07"), decidedByUserId: people.RAG1.userId });
    const step = await owner.caseStep.findFirstOrThrow({ where: { caseId: f.id, code: "ORDER" } });
    expect([step.at, JSON.parse(step.membersJson)]).toEqual([at("2026-07-07"), [seats.RAG1, seats.RAG2]]);
    expect(await statusOf(f.grievanceId)).toBe("RESOLVED");
  });

  it("is decided on the squad's report, and by nobody who is named in the case", async () => {
    const bare = await newCase({ kind: "RAGGING", findingCode: "PROVED", parties: [{ part: "COMPLAINED_OF", who: "OTHER" }] });
    const { id } = await propose("RAG1", bare.id, { actionCode: "RESULTS_WITHHELD", partyId: bare.party("OTHER") });
    expect(await refusal(decide("RAG2", bare.id, id, byArc()))).toBe("caseOrders.refuseNoSquad");
    const f = await ragging({ parties: [{ part: "COMPLAINED_OF", who: "OTHER" }, { part: "WITNESS", who: "RAG2" }] });
    const second = await propose("RAG1", f.id, { actionCode: "RESULTS_WITHHELD", partyId: f.party("OTHER") });
    expect(await refusal(decide("HEAD", f.id, second.id, byArc()))).toBe("caseOrders.refuseMayNotSit");
    expect(await refusal(decide("HEAD", f.id, second.id, byArc({ memberIds: [seats.RAG1!] })))).toBe("taken");
  });

  it("one person under two posts is one person", async () => {
    const post = await owner.membership.create({ data: { userId: people.RAG1.userId, schoolId: ids.college, role: "HOD", status: "ACTIVE" }, select: { id: true } });
    await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids.ANTI_RAGGING, membershipId: post.id, name: "ZZ", seat: "TEACHER", confirmedAt: at("2026-06-01"), confirmedByUserId: people.HEAD.userId } });
    const f = await ragging();
    const { id } = await propose("RAG1", f.id, { actionCode: "RESULTS_WITHHELD", partyId: f.party("OTHER") });
    const second: CasePerson = { ...people.RAG1, membershipId: post.id, role: "HOD" };
    expect((await as("RAG1", () => readOrders(second, f.id, at("2026-11-02")))).mayDecide).toEqual([]);
    expect(await refusal(as("RAG1", () => decideOrder(second, f.id, id, { approve: true, reasons: "", inNameOf: "ARC", memberIds: [seats.RAG1!] }, at("2026-11-02"))))).toBe("caseOrders.refuseSecondPerson");
    await owner.membership.delete({ where: { id: post.id } });
  });

  it("nobody is punished who was never told: the step comes first, and it is their own", async () => {
    const tell = (caseId: string, partyId: string | null, day: string) => owner.caseStep.create({ data: { schoolId: ids.college, caseId, code: "COPY_SENT", at: at(day), partyId, note: "ZZ told" } });
    const f = await ragging({ told: false });
    const { id } = await propose("RAG1", f.id, { actionCode: "REPRESENTING_DEBARRED", partyId: f.party("OTHER") });
    expect(await refusal(decide("RAG2", f.id, id, byArc()))).toBe("caseOrders.refuseNotTold");
    // Not another's, nor one that names nobody where two are complained of, nor one of a later day.
    await tell(f.id, f.party("ELSE"), "2026-07-03");
    await tell(f.id, null, "2026-07-03");
    await tell(f.id, f.party("OTHER"), "2026-11-03");
    expect(await refusal(decide("RAG2", f.id, id, byArc()))).toBe("caseOrders.refuseNotTold");
    expect(await orderOf(id)).toMatchObject({ state: "PROPOSED" });
    await tell(f.id, f.party("OTHER"), "2026-07-04");
    await decide("RAG2", f.id, id, byArc());
    expect(await orderOf(id)).toMatchObject({ state: "APPROVED" });

    // One person alone complained of: a step that names nobody is theirs, as it is on their own page.
    const one = await ragging({ told: false, parties: [{ part: "COMPLAINED_OF", who: "OTHER" }] });
    const o = await propose("RAG1", one.id, { actionCode: "REPRESENTING_DEBARRED", partyId: one.party("OTHER") });
    await tell(one.id, null, "2026-07-03");
    await decide("RAG2", one.id, o.id, byArc());
    expect(await orderOf(o.id)).toMatchObject({ state: "APPROVED" });

    // In harassment it is the copy; and what is refused needs none.
    const steps = [{ code: "SHOW_CAUSE", day: "2026-10-12", who: "OTHER" as const }, { code: "ANSWER", day: "2026-10-13", who: "OTHER" as const }];
    const h = await reported({ told: false, steps });
    const p = await propose("ICC1", h.id, { actionCode: "REFORMATIVE", partyId: h.party("OTHER") });
    expect(await refusal(decide("HEAD", h.id, p.id))).toBe("caseOrders.refuseNoCopy");
    await tell(h.id, h.party("OTHER"), "2026-07-03");
    await decide("HEAD", h.id, p.id);
    expect(await orderOf(p.id)).toMatchObject({ state: "APPROVED" });
    const g = await reported({ told: false, steps });
    const q = await propose("ICC1", g.id, { actionCode: "REFORMATIVE", partyId: g.party("OTHER") });
    await decide("HEAD", g.id, q.id, { approve: false, reasons: "ZZ not this" });
    expect(await orderOf(q.id)).toMatchObject({ state: "REFUSED" });
  });

  it("the head's own suspension is a step of the head alone: no order, no second person, and the complaint stays open", async () => {
    const f = await ragging({ told: false });
    await as("HEAD", () => forCaseDesk(() => db.$tenantTransaction((tx) => writeStep(tx as typeof db, { schoolId: ids.college, caseId: f.id }, { code: "SUSPENSION", at: at("2026-07-02"), partyId: f.party("OTHER"), byUserId: people.HEAD.userId }))));
    expect(await owner.caseOrder.count({ where: { caseId: f.id } })).toBe(0);
    expect(await statusOf(f.grievanceId)).toBe("OPEN");
  });
});

describe("discipline", () => {
  const matter = (more: CaseInput = {}) => newCase({ kind: "DISCIPLINE", findingCode: "PROVED", parties: [{ part: "COMPLAINED_OF", who: "OTHER" }], ...more });

  it("the office proposes and the principal decides; a second person of the office only where the principal is named", async () => {
    const f = await matter();
    const other = f.party("OTHER");
    expect(await refusal(propose("HEAD", f.id, { actionCode: "WARNING", partyId: other }))).toBe("caseOrders.refuseYouDecide");
    expect(await refusal(propose("OFFICE", f.id, { actionCode: "SUSPENSION", partyId: other }))).toBe("caseOrders.refusePeriod");
    expect(await refusal(propose("OFFICE", f.id, { actionCode: "OTHER", partyId: other }))).toBe("caseOrders.refuseSayWhat");
    const { id } = await propose("OFFICE", f.id, { actionCode: "SUSPENSION", partyId: other, fromOn: "2026-10-05", toOn: "2026-10-09" });
    expect(await refusal(decide("OFFICE2", f.id, id, { inNameOf: "GOVERNING_BODY", fileId: await paperOf("OFFICE2") }))).toBe("caseOrders.refuseAuthority");
    expect(await read("OFFICE2", f.id)).toMatchObject({ mayDecide: [], inNameOf: [] });
    await decide("HEAD", f.id, id);
    expect(await orderOf(id)).toMatchObject({ state: "APPROVED", inNameOf: "PRINCIPAL", fromOn: "2026-10-05", toOn: "2026-10-09" });

    const g = await matter({ parties: [{ part: "COMPLAINED_OF", who: "OTHER" }, { part: "WITNESS", who: "HEAD" }] });
    const p = await propose("OFFICE", g.id, { actionCode: "WARNING", partyId: g.party("OTHER") });
    expect(await refusal(decide("HEAD", g.id, p.id))).toBe(NOT_FOUND);
    expect(await refusal(decide("OFFICE", g.id, p.id, { inNameOf: "GOVERNING_BODY", fileId: await paperOf("OFFICE") }))).toBe("caseOrders.refuseSecondPerson");
    expect(await refusal(decide("OFFICE2", g.id, p.id, { inNameOf: "GOVERNING_BODY", fileId: await paperOf("OFFICE2") }))).toBe("taken");
  });
});

describe("two at once, twice, and a proposal taken back", () => {
  it("the same proposal sent twice is one, and of two who decide at once one does", async () => {
    const f = await ragging();
    const again = () => propose("RAG1", f.id, { actionCode: "RESULTS_WITHHELD", partyId: f.party("OTHER") });
    const [a, b] = await Promise.all([again(), again()]);
    expect(a).toEqual(b);
    expect(await owner.caseOrder.count({ where: { caseId: f.id } })).toBe(1);
    const said = await Promise.all([refusal(decide("RAG2", f.id, a.id, byArc())), refusal(decide("HEAD", f.id, a.id, byArc({ approve: false, reasons: "ZZ the reasons" })))]);
    expect(said.sort()).toEqual(["caseOrders.refuseDecided", "taken"]);
    expect((await stepsOf(f.id)).filter((c) => c === "ORDER")).toHaveLength(1);
    // The same person pressing twice is answered as the first time.
    const { decidedByUserId, state } = await orderOf(a.id);
    const by = decidedByUserId === people.HEAD.userId ? "HEAD" : "RAG2";
    expect(await refusal(decide(by, f.id, a.id, byArc({ approve: state === "APPROVED", reasons: "ZZ the reasons" })))).toBe("taken");
    expect((await stepsOf(f.id)).filter((c) => c === "ORDER")).toHaveLength(1);
  });

  it("whoever proposed takes their own back while it waits: it answers nothing and stays readable", async () => {
    const f = await reported();
    const { id } = await propose("ICC1", f.id, { actionCode: "EXPELLED", partyId: f.party("OTHER") });
    const back = (who: Who) => as(who, () => takeBackOrder(people[who], f.id, id, "ZZ the wrong person", at("2026-10-02")));
    expect(await refusal(back("ICC2"))).toBe("caseOrders.refuseNotYours");
    expect(await refusal(back("RAG1"))).toBe(NOT_FOUND);
    await back("ICC1");
    await back("ICC1");
    expect(await orderOf(id)).toMatchObject({ state: "SET_ASIDE", note: "ZZ the wrong person" });
    expect(await statusOf(f.grievanceId)).toBe("ACKNOWLEDGED");
    expect(await refusal(decide("HEAD", f.id, id))).toBe("caseOrders.refuseDecided");
    expect(await stepsOf(f.id)).not.toContain("ORDER");
  });
});

describe("who is told that there is nothing here", () => {
  it("the other committee, whoever is named, a member who left, the office and a student: not found, no opening, nothing written", async () => {
    const f = await reported({ parties: [{ part: "COMPLAINED_OF", who: "OTHER" }, { part: "WITNESS", who: "ICC3" }] });
    const { id } = await propose("ICC1", f.id, { actionCode: "EXPELLED", partyId: f.party("OTHER") });
    await owner.committeeMember.update({ where: { id: seats.ICC2! }, data: { leftAt: at("2026-10-01") } });
    const before = JSON.stringify([await orderOf(id), await stepsOf(f.id)]);
    for (const who of ["RAG1", "ICC3", "ICC2", "OFFICE", "OTHER", "CLERK"] as const) {
      expect([
        await refusal(read(who, f.id)), await refusal(propose(who, f.id, { actionCode: "REFORMATIVE", partyId: f.party("OTHER") }, "2026-10-05")), await refusal(decide(who, f.id, id)),
        await refusal(as(who, () => takeBackOrder(people[who], f.id, id, "ZZ why", at("2026-10-05")))), await refusal(appeal(who, f.id, f.party("OTHER"), "2026-10-05", { to: "ZZ" })), await refusal(result(who, f.id, "2026-10-06")), await refusal(hold(who, f.id, "COURT")),
      ], who).toEqual(Array(7).fill(NOT_FOUND));
    }
    expect(JSON.stringify([await orderOf(id), await stepsOf(f.id)])).toBe(before);
    expect(await owner.caseRead.count({ where: { caseId: f.id } })).toBe(0);
    // A case of the caller's own kind with another case's order.
    const g = await reported();
    expect(await refusal(decide("HEAD", g.id, id))).toBe(NOT_FOUND);
  });
});

describe("the appeals", () => {
  it("ragging: the one who was punished appeals to the Vice-Chancellor; the complaint is escalated until the result", async () => {
    const f = await ragging({ parties: [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }, { part: "COMPLAINED_OF", who: "ELSE" }] });
    const other = f.party("OTHER");
    expect(await refusal(appeal("RAG1", f.id, other, "2026-07-20"))).toBe("caseOrders.refuseAppealNoOrder");
    const order = await ordered(f.id, other, "RESULTS_WITHHELD", "2026-07-10");
    expect(await refusal(appeal("RAG1", f.id, f.party("PUPIL"), "2026-07-20"))).toBe("caseOrders.refuseAppealNoOrder");
    expect(await refusal(appeal("RAG1", f.id, other, "2026-07-20", { to: "ZZ the principal" }))).toBe("caseOrders.refuseAppealTo");
    await appeal("RAG1", f.id, other, "2026-07-20");
    await appeal("RAG1", f.id, other, "2026-07-21");
    expect((await stepsOf(f.id)).filter((c) => c === "APPEAL")).toHaveLength(1);
    expect(await statusOf(f.grievanceId)).toBe("ESCALATED");
    expect((await read("RAG1", f.id)).may).toEqual(["PROPOSE", "APPEAL", "APPEAL_RESULT", "HOLD"]);
    expect(await refusal(result("RAG1", f.id, "2026-08-10", { orderStands: false }))).toBe("caseOrders.refuseResultNote");
    expect(await refusal(result("RAG1", f.id, "2026-07-19"))).toBe("caseOrders.refuseBeforeAppeal");
    await result("RAG1", f.id, "2026-08-10", { orderStands: false, note: "ZZ results given" });
    expect((await orderOf(order.id)).state).toBe("SET_ASIDE");
    expect(await statusOf(f.grievanceId)).toBe("RESOLVED");
    expect(await refusal(result("RAG1", f.id, "2026-08-11"))).toBe("caseOrders.refuseNoAppeal");
  });

  it("two punished appeal: the result for one ends nothing for the other, and sets aside that one's punishment alone", async () => {
    const f = await ragging();
    const [a, b] = [await ordered(f.id, f.party("OTHER"), "RESULTS_WITHHELD", "2026-07-10"), await ordered(f.id, f.party("ELSE"), "RESULTS_WITHHELD", "2026-07-10")];
    await appeal("RAG1", f.id, f.party("OTHER"), "2026-07-20");
    await appeal("RAG1", f.id, f.party("ELSE"), "2026-07-21");
    expect(await refusal(result("RAG1", f.id, "2026-08-10"))).toBe("caseOrders.refuseWhoseAppeal");
    await result("RAG1", f.id, "2026-08-10", { partyId: f.party("OTHER"), orderStands: false, note: "ZZ set aside" });
    expect([(await orderOf(a.id)).state, (await orderOf(b.id)).state, await statusOf(f.grievanceId)]).toEqual(["SET_ASIDE", "APPROVED", "ESCALATED"]);
    await result("RAG1", f.id, "2026-08-12");
    expect([(await orderOf(b.id)).state, await statusOf(f.grievanceId)]).toEqual(["APPROVED", "RESOLVED"]);
  });

  it("harassment: either side, from the report's date of 22 September to 22 October, to the authority the college names; the college's decision waits for the result", async () => {
    const f = await reported();
    const { id } = await propose("ICC1", f.id, { actionCode: "EXPELLED", partyId: f.party("OTHER") });
    const [pupil, other] = [f.party("PUPIL"), f.party("OTHER")];
    expect(await refusal(appeal("ICC1", f.id, pupil, "2026-10-01"))).toBe("refusal.required");
    expect(await refusal(appeal("ICC1", f.id, f.party("ELSE"), "2026-10-01", { to: "ZZ body" }))).toBe("caseOrders.refuseAppealWho");
    expect(await refusal(appeal("ICC1", f.id, pupil, "2026-09-21", { to: "ZZ body" }))).toBe("caseOrders.refuseAppealNoReport");
    const late = await appeal("ICC1", f.id, pupil, "2026-10-23", { to: "ZZ body" }).catch((e: unknown) => e);
    expect(late).toMatchObject({ key: "caseOrders.refuseAppealPast", vars: { date: "22/10/2026" } });
    await appeal("ICC1", f.id, pupil, "2026-10-22", { to: "ZZ Governing body" });
    expect((await owner.caseStep.findFirstOrThrow({ where: { caseId: f.id, code: "APPEAL" } })).note).toBe("ZZ Governing body\nZZ why");
    expect(await statusOf(f.grievanceId)).toBe("ESCALATED");
    expect(await refusal(decide("HEAD", f.id, id, { approve: false, reasons: "ZZ the reasons" }))).toBe("caseOrders.refuseAppealRuns");
    // The other side's day is their own.
    expect(await refusal(appeal("ICC1", f.id, other, "2026-10-22", { to: "ZZ body" }))).toBe("taken");
    await result("ICC1", f.id, "2026-11-10", { partyId: pupil });
    await result("ICC1", f.id, "2026-11-12", { orderStands: false, note: "ZZ nothing is ordered" });
    expect([(await orderOf(id)).state, await statusOf(f.grievanceId)]).toEqual(["SET_ASIDE", "RESOLVED"]);
  });

  it("a case about an employee, and an employee who complained, have the Act's 90 days", async () => {
    const f = await reported({ parties: [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "CLERK" }] });
    expect(await refusal(appeal("ICC1", f.id, f.party("CLERK"), "2026-12-22", { to: "ZZ tribunal" }))).toBe("caseOrders.refuseAppealPast");
    expect(await refusal(appeal("ICC1", f.id, f.party("CLERK"), "2026-12-21", { to: "ZZ tribunal" }))).toBe("taken");
    const g = await owner.caseFile.findUniqueOrThrow({ where: { id: (await reported({ parties: [{ part: "COMPLAINANT", who: "CLERK" }, { part: "COMPLAINED_OF", who: "OTHER" }] })).id }, include: { parties: { orderBy: { createdAt: "asc" }, include: { member: { include: { user: true } } } }, steps: { orderBy: { at: "asc" } }, orders: true } });
    const until = (i: number) => appealRight({ ...g, timeZone: "Asia/Kolkata" }, g.parties[i]!.id, "2026-10-01");
    expect([until(0), until(1)]).toEqual([{ until: "2026-12-21", refusal: null }, { until: "2026-10-22", refusal: null }]);
  });
});

describe("the hold", () => {
  it("a sitting member or the head puts it on and lifts it, by code, each with its day in a step; twice the same is once", async () => {
    const f = await ragging();
    await hold("RAG1", f.id, "COURT");
    await hold("HEAD", f.id, "COURT", "2026-10-06");
    expect((await owner.caseFile.findUniqueOrThrow({ where: { id: f.id } })).holdCode).toBe("COURT");
    expect(await owner.caseStep.findMany({ where: { caseId: f.id, code: "HOLD_PUT" }, select: { at: true, byUserId: true } })).toEqual([{ at: at("2026-10-05"), byUserId: people.RAG1.userId }]);
    await hold("HEAD", f.id, null, "2026-10-09");
    expect((await owner.caseFile.findUniqueOrThrow({ where: { id: f.id } })).holdCode).toBeNull();
    expect(await stepsOf(f.id)).toEqual(["SQUAD_REPORT", "HOLD_PUT", "HOLD_LIFTED"]);
    expect(await refusal(as("RAG1", () => setHold(people.RAG1, f.id, { hold: "POLICE", at: iso("2026-10-11"), note: "" }, at("2026-10-10"))))).toBe("caseOrders.refuseAhead");
  });

  it("not the office of a complaint that is still with the office and the head; in discipline the office may", async () => {
    const f = await newCase({ aboutAnsweredAt: null });
    expect(await refusal(hold("OFFICE", f.id, "POLICE"))).toBe("caseOrders.refuseHoldSeat");
    expect(await refusal(hold("HEAD", f.id, "POLICE"))).toBe("taken");
    expect(await refusal(hold("OFFICE", (await newCase({ kind: "DISCIPLINE" })).id, "COURT"))).toBe("taken");
  });
});

describe("the day a case closes (closingDay)", () => {
  const step = (code: string, day: string, more: Record<string, unknown> = {}) => ({ code, at: at(day), partyId: null, struckAt: null, ...more });
  const order = (day: string, more: Record<string, unknown> = {}) => ({ actionCode: "EXPELLED", state: "APPROVED", decidedAt: at(day), ...more });
  const student = { part: "COMPLAINED_OF", member: { role: "STUDENT" } };
  const c = (more: Partial<CaseToClose> = {}): CaseToClose => ({ kind: "HARASSMENT", receivedAt: at("2026-07-01"), findingCode: "PROVED", parties: [student], resolvedAt: null, ...more });
  const day = (of: CaseToClose, steps: ReturnType<typeof step>[], orders: ReturnType<typeof order>[] = []) => closingDay(of, steps, orders, "Asia/Kolkata");
  const report = [step("INQUIRY_ENDED", "2026-09-18"), step("REPORT", "2026-09-22")];

  it("harassment: the day after the last day to appeal, 22 October, or 21 December for an employee; not before the order", () => {
    expect(day(c({ findingCode: "NOT_PROVED" }), report)).toBe("2026-10-23");
    expect(day(c(), report, [order("2026-10-10")])).toBe("2026-10-23");
    expect(day(c(), report, [order("2026-10-24")])).toBe("2026-10-24");
    expect(day(c({ findingCode: "NOT_PROVED", parties: [{ part: "COMPLAINED_OF", member: { role: "ACCOUNTS" } }] }), report)).toBe("2026-12-22");
    // Settled without a report: no day to appeal is known, and it waits thirty days.
    expect(day(c({ findingCode: "SETTLED" }), [step("CONCILIATION_SETTLED", "2026-07-20")])).toBe("2026-08-20");
  });

  it("ragging and discipline: the 31st day after the final order, or after the finding that asks for none", () => {
    for (const kind of ["RAGGING", "DISCIPLINE"]) {
      expect(day(c({ kind }), [step("INQUIRY_ENDED", "2026-07-08")], [order("2026-07-10"), order("2026-07-12"), order("2026-07-20", { actionCode: "RELIEF_LEAVE" })])).toBe("2026-08-12");
      expect(day(c({ kind, findingCode: "NOT_PROVED" }), [step("INQUIRY_ENDED", "2026-07-08")])).toBe("2026-08-08");
    }
  });

  it("the day of the appeal's result, and none while an appeal runs, a proposal waits or the complaint is open", () => {
    const appealed = [...report, step("APPEAL", "2026-10-10")];
    expect(day(c(), appealed, [order("2026-10-01")])).toBeNull();
    expect(day(c(), [...appealed, step("APPEAL_RESULT", "2026-11-02")], [order("2026-10-01")])).toBe("2026-11-02");
    expect(day(c(), [...appealed, step("APPEAL_RESULT", "2026-11-02")], [order("2026-10-01", { state: "PROPOSED", decidedAt: null })])).toBeNull();
    expect(day(c({ kind: "RAGGING" }), [step("APPEAL", "2026-08-01", { partyId: "a" }), step("APPEAL", "2026-08-02", { partyId: "b" }), step("APPEAL_RESULT", "2026-08-20", { partyId: "a" })], [order("2026-07-10")])).toBeNull();
    expect(day(c(), report)).toBeNull();
    // Struck out, a step counts for nothing.
    expect(day(c({ kind: "RAGGING" }), [step("ORDER", "2026-07-10", { struckAt: at("2026-07-11") })])).toBeNull();
  });
});

describe("the morning's run (closeCasesDue)", () => {
  const closedOn = async (id: string) => (await owner.caseFile.findUniqueOrThrow({ where: { id } })).closedAt;
  const run = (day: string) => closeCasesDue(ids.college, at(day, "06:00"));

  it("writes the day once it has come and never moves it; a hold does not either; an appeal empties it and its result writes the new one", async () => {
    await owner.caseFile.deleteMany({ where: { schoolId: ids.college } });
    const f = await ragging();
    await ordered(f.id, f.party("OTHER"), "RESULTS_WITHHELD", "2026-07-10");
    const open = await ragging();
    expect(await run("2026-08-09")).toBe(0);
    expect(await run("2026-08-15")).toBe(1);
    expect(await closedOn(f.id)).toEqual(at("2026-08-10", "00:00"));
    expect(await closedOn(open.id)).toBeNull();
    expect(await refusal(propose("RAG1", f.id, { actionCode: "RESULTS_WITHHELD", partyId: f.party("ELSE") }, "2026-08-16"))).toBe("caseOrders.refuseClosed");
    await hold("RAG1", f.id, "COURT", "2026-08-16");
    expect(await run("2026-08-17")).toBe(0);
    expect(await closedOn(f.id)).toEqual(at("2026-08-10", "00:00"));
    // No last day is known for a ragging appeal: one that comes later opens the case again.
    await appeal("RAG1", f.id, f.party("OTHER"), "2026-09-01");
    expect(await closedOn(f.id)).toBeNull();
    expect(await run("2026-12-01")).toBe(0);
    await result("RAG1", f.id, "2026-12-02");
    expect(await run("2026-12-03")).toBe(1);
    expect(await closedOn(f.id)).toEqual(at("2026-12-02", "00:00"));
  });

  it("closes harassment and discipline too, and a closed matter of discipline opens again on an appeal", async () => {
    await owner.caseFile.deleteMany({ where: { schoolId: ids.college } });
    const h = await reported({ findingCode: "NOT_PROVED" });
    const d = await newCase({ kind: "DISCIPLINE", findingCode: "PROVED", parties: [{ part: "COMPLAINED_OF", who: "OTHER" }] });
    await ordered(d.id, d.party("OTHER"), "WARNING", "2026-09-22");
    expect(await run("2026-10-22")).toBe(0);
    expect(await run("2026-10-23")).toBe(2);
    expect([await closedOn(h.id), await closedOn(d.id)]).toEqual([at("2026-10-23", "00:00"), at("2026-10-23", "00:00")]);
    await appeal("OFFICE", d.id, d.party("OTHER"), "2026-10-25", { to: "ZZ Governing body" });
    expect(await closedOn(d.id)).toBeNull();
  });
});

describe("what a second reader found", () => {
  const run = (day: string) => closeCasesDue(ids.college, at(day, "06:00"));
  const closedAt = async (id: string) => (await owner.caseFile.findUniqueOrThrow({ where: { id } })).closedAt;

  it("a harassment appeal of the last day, typed in after the case closed, is taken and opens it again", async () => {
    const f = await reported({ findingCode: "NOT_PROVED" });
    await run("2026-10-23");
    expect(await closedAt(f.id)).toEqual(at("2026-10-23", "00:00"));
    await as("ICC1", () => enterAppeal(people.ICC1, f.id, { partyId: f.party("PUPIL"), to: "ZZ body", at: iso("2026-10-22"), note: "", fileId: null }, at("2026-10-26")));
    expect([await statusOf(f.grievanceId), await closedAt(f.id)]).toEqual(["ESCALATED", null]);
    const late = await reported({ findingCode: "NOT_PROVED" });
    await run("2026-10-23");
    expect(await refusal(appeal("ICC1", late.id, late.party("PUPIL"), "2026-10-23", { to: "ZZ body" }))).toBe("caseOrders.refuseAppealPast");
  });

  it("an appeal decided before the college acted closes nothing: the recommendation still waits, proposed or taken back or not yet", async () => {
    const f = await reported();
    await appeal("ICC1", f.id, f.party("PUPIL"), "2026-10-01", { to: "ZZ body" });
    await result("ICC1", f.id, "2026-10-10");
    await run("2026-10-11");
    expect(await closedAt(f.id)).toBeNull();
    const { id } = await propose("ICC1", f.id, { actionCode: "EXPELLED", partyId: f.party("OTHER") }, "2026-10-12");
    await as("ICC1", () => takeBackOrder(people.ICC1, f.id, id, "ZZ mistyped", at("2026-10-12")));
    await run("2026-10-13");
    expect(await closedAt(f.id)).toBeNull();
    // Set aside by the appeal while it waited, it waits no more.
    const g = await reported();
    await propose("ICC1", g.id, { actionCode: "EXPELLED", partyId: g.party("OTHER") });
    await appeal("ICC1", g.id, g.party("OTHER"), "2026-10-02", { to: "ZZ body" });
    await result("ICC1", g.id, "2026-10-10", { orderStands: false, note: "ZZ nothing is ordered" });
    await run("2026-10-13");
    expect(await closedAt(g.id)).toEqual(at("2026-10-10", "00:00"));
  });

  it("a punishment set aside on appeal can be replaced after the case closed, which opens it; nothing else can be proposed there", async () => {
    const f = await ragging();
    await ordered(f.id, f.party("OTHER"), "RUSTICATED", "2026-07-10");
    await appeal("RAG1", f.id, f.party("OTHER"), "2026-07-20");
    await result("RAG1", f.id, "2026-08-10", { orderStands: false, note: "ZZ results withheld in its place" });
    await run("2026-08-11");
    expect(await closedAt(f.id)).toEqual(at("2026-08-10", "00:00"));
    expect(await refusal(propose("RAG1", f.id, { actionCode: "RESULTS_WITHHELD", partyId: f.party("ELSE") }, "2026-08-12"))).toBe("caseOrders.refuseClosed");
    const { id } = await propose("RAG1", f.id, { actionCode: "RESULTS_WITHHELD", partyId: f.party("OTHER") }, "2026-08-12");
    expect(await closedAt(f.id)).toBeNull();
    await run("2026-08-13");
    expect(await closedAt(f.id)).toBeNull();
    await decide("RAG2", f.id, id, byArc(), "2026-08-14");
    await run("2026-09-14");
    expect(await closedAt(f.id)).toEqual(at("2026-09-14", "00:00"));
  });

  it("a finding corrected after the proposal lets no punishment through, and it can still be refused", async () => {
    const f = await ragging();
    const { id } = await propose("RAG1", f.id, { actionCode: "RESULTS_WITHHELD", partyId: f.party("OTHER") });
    await owner.caseFile.update({ where: { id: f.id }, data: { findingCode: "NOT_PROVED" } });
    expect(await refusal(decide("RAG2", f.id, id, byArc()))).toBe("caseOrders.refuseNotProved");
    expect(await refusal(decide("RAG2", f.id, id, byArc({ approve: false, reasons: "ZZ not proved" })))).toBe("taken");
  });

  it("a member who had left before that day, or came after it, did not sit", async () => {
    const f = await ragging();
    const { id } = await propose("RAG1", f.id, { actionCode: "RESULTS_WITHHELD", partyId: f.party("OTHER") }, "2026-07-06");
    await owner.committeeMember.update({ where: { id: seats.RAG2! }, data: { leftAt: at("2026-07-08", "15:00") } });
    expect(await refusal(decide("HEAD", f.id, id, byArc(), "2026-07-09"))).toBe("caseOrders.refuseMayNotSit");
    await owner.committeeMember.update({ where: { id: seats.RAG2! }, data: { leftAt: null, joinedOn: "2026-07-10" } });
    expect(await refusal(decide("HEAD", f.id, id, byArc(), "2026-07-09"))).toBe("caseOrders.refuseMayNotSit");
    // On the day of leaving they may have been there.
    await owner.committeeMember.update({ where: { id: seats.RAG2! }, data: { leftAt: at("2026-07-08", "15:00"), joinedOn: null } });
    expect(await refusal(decide("HEAD", f.id, id, byArc({ at: iso("2026-07-08") }), "2026-07-09"))).toBe("taken");
  });

  it("before the report the head is not told of a second person complained of whom no request is about", async () => {
    const f = await newCase({ parties: [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }, { part: "COMPLAINED_OF", who: "ELSE" }] });
    await propose("ICC1", f.id, { actionCode: "RELIEF_SEPARATE", partyId: f.party("OTHER") }, "2026-07-02");
    expect((await read("HEAD", f.id, "2026-07-03")).people.map((p) => p.id)).toEqual([f.party("PUPIL"), f.party("OTHER")]);
    expect((await read("ICC1", f.id, "2026-07-03")).people).toHaveLength(3);
  });

  it("a ragging appeal does not come before its order", async () => {
    const f = await ragging();
    await ordered(f.id, f.party("OTHER"), "RESULTS_WITHHELD", "2026-07-10");
    expect(await refusal(appeal("RAG1", f.id, f.party("OTHER"), "2026-07-09"))).toBe("caseOrders.refuseAppealNoOrder");
    expect(await refusal(appeal("RAG1", f.id, f.party("OTHER"), "2026-07-10"))).toBe("taken");
  });
});

describe("the doors", () => {
  const ctx = (who: Who, user: Record<string, unknown> = {}) => ({ sessionId: "test", membershipId: people[who].membershipId, schoolId: ids.college, role: people[who].role, user: { id: people[who].userId, name: "Test", isSuperuser: false, isAppAdmin: false, prefs: { locale: "en" }, ...user } }) as unknown as ActiveContext;
  const call = (who: Who, door: (r: Request, p: { params: Promise<{ caseId: string }> }) => Promise<Response>, id: string, body?: unknown, user = {}) => {
    signedIn.as = ctx(who, user);
    return as(who, () => door(new Request("http://localhost/x", body === undefined ? undefined : { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ caseId: id }) }));
  };

  it("read and write for a member; 404 for the operator and anybody who may not see the case; 403 for a student", async () => {
    const f = await ragging();
    const sent = await call("RAG2", proposeDoor, f.id, { partyId: f.party("OTHER"), actionCode: "RESULTS_WITHHELD", reasons: "ZZ" });
    expect(sent.status).toBe(200);
    const { id } = (await sent.json()) as { id: string };
    const shown = await call("RAG2", readDoor, f.id);
    expect(shown.headers.get("cache-control")).toBe("no-store");
    expect(caseOrdersSchema.parse(await shown.json())).toMatchObject({ reliefOnly: false, items: [{ id, state: "PROPOSED", proposedBy: "ZZ Gap orders RAG2", relief: false }], mayTakeBack: [id], mayDecide: [] });
    expect(await owner.caseRead.count({ where: { caseId: f.id } })).toBe(1);
    expect((await call("RAG2", holdDoor, f.id, {})).status).toBe(422);
    expect([(await call("ICC1", readDoor, f.id)).status, (await call("OFFICE", readDoor, f.id)).status, (await call("HEAD", readDoor, f.id, undefined, { isSuperuser: true })).status, (await call("PUPIL", readDoor, f.id)).status]).toEqual([404, 404, 404, 403]);
  });
});

describe("after all of this", () => {
  it("nothing of all this is logged; told are those for whom a proposal waits, and in discipline the head and the office of each other's part, never a student or the college at large; no other desk's row is written", async () => {
    expect(await owner.auditLog.count({ where: { schoolId: ids.college } })).toBe(0);
    // Who is told of a complaint's proposal stands in tests/gap-casebook.test.ts. No notice stands in any matter of discipline above, so its student is told nothing either.
    const told = await owner.notification.findMany({ where: { userId: { in: users } }, select: { userId: true, url: true, titleKey: true } });
    expect(told.filter((n) => n.url === "/cases").map((n) => n.userId)).toContain(people.HEAD.userId);
    expect(ALL.filter((w) => told.some((n) => n.url === "/cases/discipline" && n.userId === people[w].userId))).toEqual(["HEAD", "OFFICE", "OFFICE2"]);
    expect(told.filter((n) => (n.url !== "/cases" && n.url !== "/cases/discipline") || n.titleKey !== "caseWork.notifyTitle")).toEqual([]);
    expect([people.PUPIL.userId, people.OTHER.userId].filter((id) => told.some((n) => n.userId === id))).toEqual([]);
    const written = ["src/lib/cases/orders.ts", "src/lib/cases/closing.ts"].flatMap((path) => [...readFileSync(path, "utf8").matchAll(/\b(?:tx|db)\.(\w+)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/g)].map((m) => m[1]!));
    expect([...new Set(written)].sort()).toEqual(["caseFile", "caseOrder"]);
    expect(readFileSync("src/lib/head-approvals.ts", "utf8")).not.toMatch(/case(File|Order|Step)|cases\//);
  });
});
