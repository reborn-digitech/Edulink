/**
 * How long a college's cases are kept, and what a person's own download says of them (24 December 2026).
 *
 *   five years      by the college's own calendar, from the last closing; then the words, names, papers, steps and openings go;
 *   the figures     received, disposed of and pending are the same before and after, worked out from what stays;
 *   what keeps it   a request of a court, the police or a council, one beside another; for ragging, a student still here;
 *   the download    the complainant's own words and result, the punished person's own order, and no other name.
 *
 * The sweep runs here on the owner's connection, as the job does; the holds and the download run as the application, under
 * row security. One ZZ college of this suite's own and a second beside it, removed at the end by their ids; every clock in
 * the future is scoped to the first.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const owner = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
  if (owner) process.env.DATABASE_URL = owner;
  return { owner, app: process.env.DATABASE_APP_URL };
});
/** The file whose deletion fails, as a store does that cannot be reached. */
const store = vi.hoisted(() => ({ refuses: "" }));
vi.mock("@/lib/storage", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/storage")>();
  return { ...real, deleteStoredFile: async (id: string) => { if (id === store.refuses) throw new Error("ZZ the store is away"); return real.deleteStoredFile(id); } };
});

import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { caseDays, caseHoldSaveSchema, caseOrdersSchema, operatorRetentionSchema } from "@edulink/contracts";
import { blobStore } from "@/lib/blob-store";
import type { CasePerson } from "@/lib/cases/access";
import { closeCasesDue } from "@/lib/cases/closing";
import { holdsOn, keptUntil } from "@/lib/cases/purge";
import { deskComplaints, settledInTime } from "@/lib/cases/totals";
import { dateKeyInZone } from "@/lib/dates";
import { db } from "@/lib/db";
import { readRetentionConfig } from "@/lib/env";
import { retentionPreview, sweepExpired } from "@/lib/retention";
import { forSchool, forTenant as forTenantAsOwner, NO_TENANT } from "@/lib/tenant-context";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const STORE = resolve(process.cwd(), ".tmp-gap-keeping-store");
const REAL_STORAGE_DIR = process.env.STORAGE_DIR;
process.env.STORAGE_DIR = STORE;

const owner = new PrismaClient(ENV.owner ? { datasourceUrl: ENV.owner } : undefined);
const STAMP = Date.now();
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);
const midnight = (day: string) => at(day, "00:00");
const ROLE = { HEAD: "PRINCIPAL", OFFICE: "ADMIN", ICC1: "FACULTY", ICC2: "FACULTY", RAG1: "FACULTY", RAG2: "FACULTY", ANU: "STUDENT", BINA: "STUDENT", CHITRA: "STUDENT" } as const;
type Who = keyof typeof ROLE;
const people = {} as Record<Who, CasePerson>;
const users: string[] = [];
const sweeps: string[] = [];
const ids = { college: "", other: "" };
/** The same functions on the application's own connection. */
let app: {
  casesExport: typeof import("@/lib/cases/export").casesExport;
  personExport: typeof import("@/lib/person-export").personExport;
  retentionPreview: typeof retentionPreview;
  setHold: typeof import("@/lib/cases/orders").setHold;
  readOrders: typeof import("@/lib/cases/orders").readOrders;
  enterAppeal: typeof import("@/lib/cases/orders").enterAppeal;
  enterAppealResult: typeof import("@/lib/cases/orders").enterAppealResult;
  caseAccess: typeof import("@/lib/cases/access").caseAccess;
  emptyOldCases: typeof import("@/lib/cases/purge").emptyOldCases;
  forTenant: typeof forTenantAsOwner;
  db: typeof db;
};
const as = <T,>(who: Who, work: () => Promise<T>) => app.forTenant({ ...NO_TENANT, schoolIds: [ids.college], userId: people[who].userId }, work);
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");

type Party = { part: string; who?: Who; typedName?: string };
type CaseIn = { schoolId?: string; kind?: string; received?: string; closed?: string | null; finding?: string | null; parties?: Party[]; steps?: { code: string; day: string; who?: Who; note?: string; fileId?: string; struck?: boolean }[]; orders?: { action: string; who?: Who; typedName?: string; state?: string; day?: string; from?: string; to?: string }[]; text?: string; status?: string; hold?: string; by?: Who; fileId?: string };
let made = 0;
/** A case as the desk leaves it, in the state it had when it closed. */
async function newCase({ schoolId = ids.college, kind = "HARASSMENT", received = "2026-07-01", closed = "2026-10-24", finding = "NOT_PROVED", parties = [{ part: "COMPLAINANT", who: "ANU" }, { part: "COMPLAINED_OF", who: "BINA" }], steps = [], orders = [], text = "ZZ what Bina did", status = "RESOLVED", hold, by, fileId }: CaseIn = {}) {
  const reference = `KEEP${String(++made).padStart(4, "0")}`;
  const g = kind === "DISCIPLINE" ? null : await owner.grievance.create({ data: { schoolId, kind, committeeKind: kind === "RAGGING" ? "ANTI_RAGGING" : "ICC", text, fileId: fileId ?? null, response: "ZZ told Anu", ombudspersonNote: "ZZ a note", byMembershipId: by ? people[by].membershipId : null, decidedByUserId: people.HEAD.userId, filedAt: at(received), dueOn: "2026-09-29", status, resolvedAt: closed ? at(closed) : null } });
  const f = await owner.caseFile.create({
    data: {
      schoolId, kind, reference, grievanceId: g?.id ?? null, receivedAt: at(received), receivedHow: "PAPER", aboutAnsweredAt: at(received), incidentOn: "2026-06-20", lateReason: "ZZ why late", charge: kind === "DISCIPLINE" ? "ZZ what Bina is said to have done" : "", createdByUserId: people.OFFICE.userId, findingCode: finding, closedAt: closed ? midnight(closed) : null, holdCode: hold ?? null,
      parties: { create: parties.map((p, i) => ({ schoolId, part: p.part, membershipId: p.who ? people[p.who].membershipId : null, typedName: p.typedName ?? null, addedByUserId: people.ICC1.userId, createdAt: new Date(STAMP + i) })) },
    },
    include: { parties: true },
  });
  const party = (p: { who?: Who; typedName?: string }) => f.parties.find((x) => (p.who ? x.membershipId === people[p.who].membershipId : p.typedName ? x.typedName === p.typedName : false))?.id ?? null;
  for (const s of steps) await owner.caseStep.create({ data: { schoolId, caseId: f.id, code: s.code, at: at(s.day), partyId: party(s), note: s.note ?? "ZZ a note on Bina", fileId: s.fileId ?? null, byUserId: people.ICC1.userId, ...(s.struck ? { struckAt: at(s.day), struckByUserId: people.ICC1.userId, struckReason: "ZZ wrong" } : {}) } });
  for (const o of orders) await owner.caseOrder.create({ data: { schoolId, caseId: f.id, partyId: party(o), actionCode: o.action, state: o.state ?? "APPROVED", fromOn: o.from ?? null, toOn: o.to ?? null, reasons: "ZZ because of Anu", note: "ZZ a note on Anu", proposedByUserId: people.RAG1.userId, proposedAt: at(o.day ?? received), decidedByUserId: people.RAG2.userId, decidedAt: at(o.day ?? received), inNameOf: "PRINCIPAL" } });
  await owner.caseRead.create({ data: { schoolId, caseId: f.id, readerUserId: people.ICC1.userId, seat: "ICC", what: "CASE" } });
  return { id: f.id, grievanceId: g?.id ?? "", reference };
}
const whole = (id: string) => owner.caseFile.findUniqueOrThrow({ where: { id }, include: { grievance: true, parties: true, steps: { orderBy: { at: "asc" } }, orders: true, reads: true } });
const isWhole = async (id: string) => (await whole(id)).parties.length > 0;
const sweep = async (now: Date, scope: { schoolIds: string[] } = { schoolIds: [ids.college] }) => {
  const { summary } = await sweepExpired(now, undefined, scope);
  const row = await owner.auditLog.findFirstOrThrow({ where: { action: "retention.sweep", schoolId: null, id: { notIn: sweeps } }, orderBy: { createdAt: "desc" } });
  sweeps.push(row.id);
  return { cases: summary.cases, ofCases: (JSON.parse(row.meta) as { ofCases: Record<string, unknown> }).ofCases, meta: row.meta };
};
const paper = async (ext = "pdf") => {
  const id = `${randomUUID()}.${ext}`;
  await blobStore("files").put(`${id.slice(0, 2)}/${id}`, Buffer.from("ZZ paper"), "application/pdf");
  return id;
};
const stored = async (id: string) => (await blobStore("files").get(`${id.slice(0, 2)}/${id}`)) !== null;

beforeAll(async () => {
  const college = async (tag: string) => (await owner.school.create({ data: { name: `ZZ Gap keeping ${tag} ${STAMP}`, slug: `zz-gap-keeping-${tag}-${STAMP}`, code: `ZK${tag[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-keeping-${tag}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true } as never, select: { id: true } })).id;
  ids.college = await college("one");
  ids.other = await college("two");
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids.college, module })) });
  for (const who of Object.keys(ROLE) as Who[]) {
    const userId = (await owner.user.create({ data: { name: `ZZ Keeping ${who}`, email: `zz-gap-keeping-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", birthdate: at("1990-01-01"), isTestFixture: true }, select: { id: true } })).id;
    users.push(userId);
    people[who] = { schoolId: ids.college, userId, role: ROLE[who], membershipId: (await owner.membership.create({ data: { userId, schoolId: ids.college, role: ROLE[who], status: "ACTIVE" }, select: { id: true } })).id };
  }
  for (const [kind, members] of [["ICC", ["ICC1", "ICC2"]], ["ANTI_RAGGING", ["RAG1", "RAG2"]]] as const) {
    const committeeId = (await owner.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
    for (const who of members) await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId, membershipId: people[who].membershipId, name: `ZZ ${who}`, seat: "TEACHER", confirmedAt: at("2026-06-01"), confirmedByUserId: people.HEAD.userId } });
  }
  // The application's own client beside the owner's: the modules are loaded once more with its address.
  const shared = globalThis as unknown as { prisma?: unknown };
  const kept = shared.prisma;
  delete shared.prisma;
  if (ENV.app) process.env.DATABASE_URL = ENV.app;
  vi.resetModules();
  app = { ...(await import("@/lib/cases/export")), ...(await import("@/lib/person-export")), ...(await import("@/lib/retention")), ...(await import("@/lib/cases/orders")), ...(await import("@/lib/cases/access")), ...(await import("@/lib/cases/purge")), ...(await import("@/lib/tenant-context")), ...(await import("@/lib/db")) } as never;
  await app.db.$queryRaw`SELECT 1`;
  if (ENV.owner) process.env.DATABASE_URL = ENV.owner;
  shared.prisma = kept;
}, 60_000);
beforeEach(async () => {
  store.refuses = "";
  // Each case below starts with none of another's.
  if (ids.college) {
    await owner.caseFile.deleteMany({ where: { schoolId: { in: [ids.college, ids.other] } } });
    await owner.grievance.deleteMany({ where: { schoolId: { in: [ids.college, ids.other] } } });
  }
  await owner.membership.updateMany({ where: { id: { in: Object.values(people).map((p) => p.membershipId) } }, data: { status: "ACTIVE", leftAt: null } });
});
afterAll(async () => {
  await owner.auditLog.deleteMany({ where: { id: { in: sweeps } } });
  const schools = [ids.college, ids.other].filter(Boolean);
  await owner.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
  await app?.db.$disconnect();
  await rm(STORE, { recursive: true, force: true });
  await rm(`${STORE}-variants`, { recursive: true, force: true });
  if (REAL_STORAGE_DIR === undefined) delete process.env.STORAGE_DIR;
  else process.env.STORAGE_DIR = REAL_STORAGE_DIR;
});

describe("five years after closing", () => {
  it("closed on 24 October 2026 it is whole to the last minute of 24 October 2031, and gone after the next night", async () => {
    const f = await newCase();
    expect((await sweep(at("2031-10-24", "04:00"))).cases).toBe(0);
    expect((await sweep(at("2031-10-24", "23:59"))).cases).toBe(0);
    expect(await isWhole(f.id)).toBe(true);
    expect((await retentionPreview(at("2031-10-25", "04:00"), undefined, { schoolIds: [ids.college] })).pending.cases).toBe(1);
    expect((await sweep(at("2031-10-25", "04:00"))).cases).toBe(1);
    expect(await isWhole(f.id)).toBe(false);
    // A second run has nothing left to take.
    expect((await sweep(at("2031-10-26", "04:00"))).ofCases).toMatchObject({ cases: 0, people: 0, openings: 0, logRows: 0, failed: 0 });
  });

  it("counts years and not days, whether one 29 February lies between or two", async () => {
    expect(keptUntil(midnight("2026-10-24"), 5, "Asia/Kolkata")).toBe("2031-10-24");
    expect(keptUntil(midnight("2027-05-01"), 5, "Asia/Kolkata")).toBe("2032-05-01");
    expect(keptUntil(midnight("2028-02-29"), 5, "Asia/Kolkata")).toBe("2033-02-28");
    const f = await newCase({ closed: "2027-05-01" });
    await sweep(at("2032-05-01", "04:00"));
    expect(await isWhole(f.id)).toBe(true);
    await sweep(at("2032-05-02", "04:00"));
    expect(await isWhole(f.id)).toBe(false);
  });

  it("takes the words, names, papers, steps, openings and log rows, and leaves the kind, the days, the finding and the action", async () => {
    const [reply, struck, attached] = [await paper(), await paper("jpg"), await paper()];
    await owner.iqacFile.create({ data: { schoolId: ids.college, fileId: attached, title: "HARASSMENT", purpose: "GRIEVANCE", uploadedByUserId: people.ANU.userId } });
    const f = await newCase({
      finding: "PROVED", by: "ANU", fileId: attached,
      parties: [{ part: "COMPLAINANT", who: "ANU" }, { part: "COMPLAINED_OF", who: "BINA" }, { part: "WITNESS", typedName: "ZZ Chitra typed" }],
      steps: [{ code: "REPLY", day: "2026-07-10", who: "BINA", fileId: reply }, { code: "NOTE", day: "2026-07-11", fileId: struck, struck: true }, { code: "INQUIRY_ENDED", day: "2026-09-18", who: "BINA" }, { code: "INQUIRY_ENDED", day: "2026-08-01", struck: true }, { code: "REPORT", day: "2026-09-22" }],
      orders: [{ action: "CAMPUS_BARRED", who: "BINA", from: "2026-10-01", to: "2026-10-31" }, { action: "EXPELLED", who: "BINA", state: "REFUSED" }],
    });
// Rows of that same year: older ones have gone by the log's own two years already.
    const row = { schoolId: ids.college, createdAt: at("2031-01-01") };
    await owner.auditLog.createMany({ data: [{ ...row, actorUserId: people.ANU.userId, action: "iqac.grievance.file", targetType: "Grievance", targetId: f.grievanceId }, { ...row, action: "case.open", targetType: "CaseFile", targetId: f.reference }, { ...row, action: "zz.other", targetType: "Grievance", targetId: "czzanothercomplaint0000001" }] });

    const { ofCases, meta } = await sweep(at("2031-10-25", "04:00"));
    expect(ofCases).toEqual({ cases: 1, people: 3, steps: 4, orders: 1, openings: 1, papers: 3, logRows: 2, waiting: 0, failed: 0, held: {} });
    for (const said of [f.id, f.reference, f.grievanceId, ids.college, people.ANU.userId, "ZZ"]) expect(meta).not.toContain(said);

    const left = await whole(f.id);
    expect(left).toMatchObject({ kind: "HARASSMENT", receivedAt: at("2026-07-01"), closedAt: midnight("2026-10-24"), findingCode: "PROVED", charge: "", lateReason: "", incidentOn: null, incidentId: null, createdByUserId: null, parties: [], reads: [] });
    expect(left.steps).toMatchObject([{ code: "INQUIRY_ENDED", at: at("2026-09-18"), partyId: null, note: "", fileId: null, membersJson: "[]", byUserId: null }]);
    expect(left.steps).toHaveLength(1);
    expect(left.orders).toHaveLength(1);
    expect(left.orders[0]).toMatchObject({ actionCode: "CAMPUS_BARRED", state: "APPROVED", partyId: null, fromOn: null, toOn: null, reasons: "", note: "", proposedByUserId: null, decidedByUserId: null, decidedAt: null, inNameOf: null });
    expect(left.grievance).toMatchObject({ kind: "HARASSMENT", status: "RESOLVED", filedAt: at("2026-07-01"), resolvedAt: at("2026-10-24"), text: "", response: "", ombudspersonNote: "", fileId: null, byMembershipId: null, decidedByUserId: null });
    expect(JSON.stringify(left)).not.toContain("ZZ");
    expect([await stored(reply), await stored(struck), await stored(attached)]).toEqual([false, false, false]);
    expect(await owner.iqacFile.count({ where: { fileId: attached } })).toBe(0);
    expect((await owner.auditLog.findMany({ where: { schoolId: ids.college, targetType: { in: ["Grievance", "CaseFile"] } } })).map((r) => r.action)).toEqual(["zz.other"]);
  });

  it("leaves a paper that another complaint still names, and one that was the college's own", async () => {
    const [shared, own] = [await paper(), await paper()];
    await owner.iqacFile.createMany({ data: [{ schoolId: ids.college, fileId: shared, title: "RAGGING", purpose: "GRIEVANCE", uploadedByUserId: people.ANU.userId }, { schoolId: ids.college, fileId: own, title: "ZZ rules", purpose: "EVIDENCE", uploadedByUserId: people.OFFICE.userId }] });
    await newCase({ fileId: shared });
    await newCase({ fileId: own });
    const later = await newCase({ fileId: shared, closed: "2028-01-01" });
    expect((await sweep(at("2031-10-25", "04:00"))).ofCases).toMatchObject({ cases: 2, papers: 0 });
    expect([await stored(shared), await stored(own)]).toEqual([true, true]);
    await sweep(at("2033-01-02", "04:00"));
    expect((await whole(later.id)).grievance!.fileId).toBeNull();
    expect([await stored(shared), await stored(own)]).toEqual([false, true]);
  });

  it("never takes an open case, and counts the years from the last closing where an appeal opened it again", async () => {
    const open = await newCase({ closed: null, status: "ACKNOWLEDGED", received: "2020-01-01" });
    const f = await newCase({ finding: "PROVED", closed: "2026-10-23", parties: [{ part: "COMPLAINANT", who: "ANU" }, { part: "COMPLAINED_OF", who: "BINA" }], steps: [{ code: "INQUIRY_ENDED", day: "2026-09-18" }, { code: "REPORT", day: "2026-09-22" }, { code: "REPORT_SENT", day: "2026-09-22" }], orders: [{ action: "EXPELLED", who: "BINA", day: "2026-10-20" }] });
    const bina = (await whole(f.id)).parties.find((p) => p.part === "COMPLAINED_OF")!.id;
    await as("ICC1", () => app.enterAppeal(people.ICC1, f.id, { partyId: bina, to: "ZZ tribunal", at: at("2026-10-21").toISOString(), note: "ZZ", fileId: null }, at("2026-11-02")));
    expect((await whole(f.id)).closedAt).toBeNull();
    expect((await sweep(at("2031-11-30", "04:00"))).cases).toBe(0);
    await as("ICC1", () => app.enterAppealResult(people.ICC1, f.id, { at: at("2027-01-15").toISOString(), orderStands: true, note: "", fileId: null }, at("2027-01-15", "18:00")));
    await closeCasesDue(ids.college, at("2027-01-16"));
    expect((await whole(f.id)).closedAt).toEqual(midnight("2027-01-15"));
    await sweep(at("2032-01-15", "04:00"));
    expect(await isWhole(f.id)).toBe(true);
    await sweep(at("2032-01-16", "04:00"));
    expect([await isWhole(f.id), await isWhole(open.id)]).toEqual([false, true]);
  });

  it("takes a matter of discipline and its order the same way, and not the signature under the code of conduct", async () => {
    const code = await owner.conductCode.create({ data: { schoolId: ids.college, version: 1, firstDay: "2026-06-01", text: "ZZ rules", createdByUserId: people.OFFICE.userId } });
    await owner.conductDeclaration.create({ data: { schoolId: ids.college, codeId: code.id, studentMembershipId: people.BINA.membershipId, signedOn: "2026-06-02", how: "PAPER", byUserId: people.OFFICE.userId } });
    const f = await newCase({ kind: "DISCIPLINE", finding: "PROVED", parties: [{ part: "COMPLAINED_OF", who: "BINA" }], steps: [{ code: "SHOW_CAUSE", day: "2026-07-02", who: "BINA" }], orders: [{ action: "SUSPENSION", who: "BINA", from: "2026-08-01", to: "2026-08-07" }] });
    await sweep(at("2031-10-25", "04:00"));
    expect(await whole(f.id)).toMatchObject({ kind: "DISCIPLINE", findingCode: "PROVED", charge: "", parties: [], steps: [], reads: [], orders: [{ actionCode: "SUSPENSION", partyId: null, reasons: "", fromOn: null }] });
    expect(await owner.conductDeclaration.count({ where: { schoolId: ids.college } })).toBe(1);
  });

  it("is then not there for anybody, whoever was named in it included, so that nothing new is written down in it", async () => {
    const f = await newCase({ parties: [{ part: "COMPLAINANT", who: "ANU" }, { part: "COMPLAINED_OF", who: "ICC2" }] });
    const d = await newCase({ kind: "DISCIPLINE", parties: [{ part: "COMPLAINED_OF", who: "BINA" }] });
    const now = at("2027-01-01");
    expect(await as("ICC1", () => app.caseAccess(people.ICC1, f.id, now))).toMatchObject({ seat: "ICC" });
    expect(await as("OFFICE", () => app.caseAccess(people.OFFICE, d.id, now))).toMatchObject({ seat: "OFFICE" });
    // A paper one from before the case desk, with nobody entered in it, is read in its years as before; past them only while somebody asks for it.
    const old = await newCase({ parties: [], finding: "NOT_RECORDED" });
    const held = await newCase({ parties: [], finding: "NOT_RECORDED", hold: "COURT" });
    expect(await as("HEAD", () => app.caseAccess(people.HEAD, old.id, now))).toMatchObject({ seat: "HEAD" });
    await sweep(at("2031-10-25", "04:00"));
    const after = at("2031-10-25", "09:00");
    for (const who of ["ICC1", "ICC2", "HEAD", "OFFICE"] as const) for (const id of [f.id, d.id, old.id]) expect(await as(who, () => app.caseAccess(people[who], id, after)), who).toBeNull();
    expect(await refusal(as("OFFICE", () => app.readOrders(people.OFFICE, d.id, after)))).toBe("access.entryNotFound");
    expect(await as("HEAD", () => app.caseAccess(people.HEAD, held.id, after))).toMatchObject({ seat: "HEAD" });
    await owner.caseFile.delete({ where: { id: held.id } });
    expect(await owner.caseRead.count({ where: { schoolId: ids.college } })).toBe(0);
  });
});

describe("the figures of 2026", () => {
  /** What the yearly sheet asks of a case: caseDays and the day it closed, of the year it was received. */
  const figures = async () => {
    const rows = await owner.caseFile.findMany({ where: { schoolId: ids.college, kind: "HARASSMENT", receivedAt: { gte: midnight("2026-01-01"), lt: midnight("2027-01-01") } }, include: { steps: true } });
    const end = "2026-12-31";
    const over = rows.filter((c) => {
      if (c.closedAt && dateKeyInZone(c.closedAt, "Asia/Kolkata") <= end) return false;
      const days = (Date.parse(end) - Date.parse(dateKeyInZone(c.receivedAt, "Asia/Kolkata"))) / 86_400_000;
      return days > 90;
    });
    const ended = rows.map((c) => caseDays(c, c.steps, "Asia/Kolkata").find((d) => d.code === "INQUIRY")?.doneOn ?? null).sort();
    return { received: rows.length, disposed: rows.filter((c) => c.closedAt && dateKeyInZone(c.closedAt, "Asia/Kolkata") <= end).length, over: over.length, ended, findings: rows.map((c) => c.findingCode).sort() };
  };

  it("are 5, 2 and 1 before and after, and every old count of complaints stands", async () => {
    const ended = (day: string) => [{ code: "INQUIRY_ENDED", day }];
    await newCase({ received: "2026-07-01", closed: "2026-10-24", steps: ended("2026-09-18") });
    // Settled by the two sides on the ninetieth day: the day stays, or a complaint settled in time would count as late.
    await newCase({ received: "2026-08-01", closed: "2026-12-01", finding: "SETTLED", steps: [{ code: "CONCILIATION_SETTLED", day: "2026-10-30" }] });
    await newCase({ received: "2026-09-15", closed: "2027-02-01", steps: ended("2027-01-20") });
    await newCase({ received: "2026-10-02", closed: "2027-02-02", steps: ended("2026-12-31") });
    await newCase({ received: "2026-11-20", closed: "2027-03-01", steps: ended("2027-02-01") });
    const inTime = (now: Date) => forSchool(ids.college, () => settledInTime({ schoolId: ids.college, zone: "Asia/Kolkata", now }, { gte: midnight("2026-01-01"), lt: midnight("2027-01-01") }));
    const now = at("2032-06-01", "04:00");
    // The desk lists a complaint while it is whole; emptied it is listed no more, as nobody can say from whom it was kept, and still counted.
    const desk = () => forSchool(ids.college, () => deskComplaints({ schoolId: ids.college, zone: "Asia/Kolkata", now }, people.OFFICE, { gte: midnight("2026-07-01"), lt: midnight("2026-08-01") }, 200));
    const listed = await desk();
    expect([listed.rows.length, listed.apart.find((x) => x.kind === "HARASSMENT")!.filed]).toEqual([5, 1]);
    const [before, timesBefore] = [await figures(), await inTime(now)];
    expect(before).toMatchObject({ received: 5, disposed: 2, over: 1 });
    expect(timesBefore).toEqual({ filed: 5, judged: 5, inTime: 4 });
    expect((await sweep(now)).cases).toBe(5);
    expect([await figures(), await inTime(now)]).toEqual([before, timesBefore]);
    const after = await desk();
    expect([after.rows, after.apart, after.ordinary]).toEqual([[], listed.apart, listed.ordinary]);
  });
});

describe("what keeps a case", () => {
  const put = (who: Who, id: string, h: "COURT" | "POLICE" | "COUNCIL", day = "2027-01-05") => as(who, () => app.setHold(people[who], id, { hold: h, at: at(day).toISOString(), note: "ZZ letter" }, at("2027-06-01")));
  const lift = (who: Who, id: string, h?: "COURT" | "POLICE" | "COUNCIL", day = "2027-02-05") => as(who, () => app.setHold(people[who], id, { hold: null, ...(h ? { lift: h } : {}), at: at(day).toISOString(), note: "" }, at("2027-06-01")));
  const on = async (id: string) => as("ICC1", async () => { const o = caseOrdersSchema.parse(await app.readOrders(people.ICC1, id, at("2027-06-01"))); return [o.hold, o.holds]; });

  it("a court and the police may both ask: each request stands until that one has ended", async () => {
    const f = await newCase();
    await put("ICC1", f.id, "COURT");
    await put("ICC1", f.id, "POLICE");
    await put("ICC1", f.id, "POLICE");
    expect(await on(f.id)).toEqual(["COURT", ["COURT", "POLICE"]]);
    // Whose has ended must be said while two stand.
    expect(await refusal(lift("ICC1", f.id))).toBe("caseOrders.refuseWhichHold");
    await lift("ICC1", f.id, "COUNCIL");
    expect(await on(f.id)).toEqual(["COURT", ["COURT", "POLICE"]]);
    await lift("ICC1", f.id, "POLICE");
    expect(await on(f.id)).toEqual(["COURT", ["COURT"]]);
    // Asked again, its day typed before the day the last one ended.
    await put("ICC1", f.id, "POLICE", "2027-01-20");
    await lift("ICC1", f.id, "COURT");
    expect(await on(f.id)).toEqual(["POLICE", ["POLICE"]]);
    // One alone needs no name, as before.
    await lift("ICC1", f.id);
    expect(await on(f.id)).toEqual([null, []]);
    expect((await whole(f.id)).steps.filter((s) => s.code.startsWith("HOLD")).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((s) => [s.code, s.membersJson])).toEqual([["HOLD_PUT", '["COURT"]'], ["HOLD_PUT", '["POLICE"]'], ["HOLD_LIFTED", '["POLICE"]'], ["HOLD_PUT", '["POLICE"]'], ["HOLD_LIFTED", '["COURT"]'], ["HOLD_LIFTED", '["POLICE"]']]);
    expect(caseHoldSaveSchema.safeParse({ hold: "COURT", lift: "POLICE", at: at("2027-01-05").toISOString() }).success).toBe(false);
  });

  it("a hold whose step names nobody counts by the case's own code, and another beside it does not end it", async () => {
    const f = await newCase({ hold: "COURT", steps: [{ code: "HOLD_PUT", day: "2026-12-01" }] });
    await put("ICC1", f.id, "POLICE");
    expect(await on(f.id)).toEqual(["COURT", ["COURT", "POLICE"]]);
    await lift("ICC1", f.id, "POLICE");
    expect(await on(f.id)).toEqual(["COURT", ["COURT"]]);
    expect(holdsOn({ holdCode: null }, [])).toEqual([]);
  });

  it("nobody but the committee and the head, or in discipline the office, puts one on or ends it", async () => {
    const f = await newCase();
    const d = await newCase({ kind: "DISCIPLINE", parties: [{ part: "COMPLAINED_OF", who: "BINA" }] });
    for (const who of ["RAG1", "OFFICE", "ANU", "BINA"] as const) expect(await refusal(put(who, f.id, "COURT")), who).toBe("access.entryNotFound");
    for (const who of ["RAG1", "ICC1", "BINA"] as const) expect(await refusal(put(who, d.id, "COURT")), who).toBe("access.entryNotFound");
    expect(await refusal(put("OFFICE", d.id, "COURT"))).toBe("taken");
  });

  it("while any request stands nothing is deleted, and the report says by whose; the night after the last one ends it goes", async () => {
    const [a, b] = [await newCase(), await newCase()];
    await put("ICC1", a.id, "COURT");
    await put("ICC1", a.id, "POLICE");
    await put("ICC1", b.id, "COURT");
    const before = JSON.stringify(await whole(a.id));
    const night = at("2031-10-25", "04:00");
    expect((await retentionPreview(night, undefined, { schoolIds: [ids.college] })).pending.cases).toBe(0);
    expect((await sweep(night)).ofCases).toEqual({ cases: 0, people: 0, steps: 0, orders: 0, openings: 0, papers: 0, logRows: 0, waiting: 0, failed: 0, held: { COURT: 2, POLICE: 1 } });
    expect(JSON.stringify(await whole(a.id))).toBe(before);
    await lift("ICC1", a.id, "COURT");
    expect((await sweep(night)).ofCases).toMatchObject({ cases: 0, held: { COURT: 1, POLICE: 1 } });
    await lift("ICC1", a.id, "POLICE");
    expect((await sweep(night)).ofCases).toMatchObject({ cases: 1, held: { COURT: 1 } });
    expect([await isWhole(a.id), await isWhole(b.id)]).toEqual([false, true]);
  });

  it("a punishment for ragging stays with its student until they have left; everything else of the case goes in its time", async () => {
    const f = await newCase({
      kind: "RAGGING", finding: "PROVED",
      parties: [{ part: "COMPLAINANT", who: "ANU" }, { part: "COMPLAINED_OF", who: "BINA" }, { part: "COMPLAINED_OF", who: "CHITRA" }, { part: "COMPLAINED_OF", typedName: "ZZ Dev typed" }],
      steps: [{ code: "SQUAD_REPORT", day: "2026-07-05" }, { code: "INQUIRY_ENDED", day: "2026-07-07" }],
      orders: [{ action: "RUSTICATED", who: "BINA", from: "2026-08-01", to: "2027-07-31" }, { action: "HOSTEL_SUSPENDED", who: "CHITRA", state: "SET_ASIDE" }, { action: "EXPELLED_AND_DEBARRED", typedName: "ZZ Dev typed" }],
    });
    expect((await sweep(at("2031-10-25", "04:00"))).ofCases).toMatchObject({ cases: 1, people: 3, orders: 1, openings: 1, waiting: 1 });
    const left = await whole(f.id);
    expect(left.parties.map((p) => p.membershipId)).toEqual([people.BINA.membershipId]);
    expect(left.orders.map((o) => [o.actionCode, o.partyId, o.fromOn]).sort()).toEqual([["EXPELLED_AND_DEBARRED", null, null], ["RUSTICATED", left.parties[0]!.id, "2026-08-01"]]);
    expect([left.grievance!.text, left.steps.map((s) => s.code), left.reads.length]).toEqual(["", ["INQUIRY_ENDED"], 0]);
    // What is left waits for the leaving certificate and opens for nobody: who complained or stepped aside is known no more, and could be sitting on the committee now.
    for (const who of ["RAG1", "RAG2", "HEAD", "OFFICE", "ANU", "BINA"] as const) expect(await as(who, () => app.caseAccess(people[who], f.id, at("2031-11-01"))), who).toBeNull();
    expect(await refusal(as("RAG1", () => app.readOrders(people.RAG1, f.id, at("2031-11-01"))))).toBe("access.entryNotFound");
    expect((await sweep(at("2031-11-02", "04:00"))).ofCases).toMatchObject({ cases: 0, waiting: 1, openings: 0 });
    expect(await owner.caseRead.count({ where: { caseId: f.id } })).toBe(0);

    await owner.membership.update({ where: { id: people.BINA.membershipId }, data: { leftAt: at("2032-05-01") } });
    expect((await sweep(at("2032-04-30", "04:00"))).ofCases).toMatchObject({ cases: 0, waiting: 1 });
    expect((await sweep(at("2032-05-02", "04:00"))).ofCases).toMatchObject({ cases: 1, people: 1, openings: 0, waiting: 0 });
    const gone = await whole(f.id);
    expect([gone.parties, gone.reads]).toEqual([[], []]);
    expect(gone.orders.map((o) => [o.actionCode, o.partyId, o.fromOn, o.reasons]).sort()).toEqual([["EXPELLED_AND_DEBARRED", null, null, ""], ["RUSTICATED", null, null, ""]]);
  });
});

describe("the sweep", () => {
  it("refuses a clock in the future that names no college, and takes nothing of a college it was not given", async () => {
    const f = await newCase({ schoolId: ids.other, parties: [{ part: "COMPLAINED_OF", typedName: "ZZ Dev typed" }] });
    await expect(sweepExpired(at("2031-10-25", "04:00"))).rejects.toThrow(/unscoped/);
    expect((await sweep(at("2031-10-25", "04:00"))).cases).toBe(0);
    // A scope of people alone names no college, and leaves every case alone.
    expect((await retentionPreview(at("2031-10-25", "04:00"), undefined, { userIds: [people.ANU.userId] })).pending.cases).toBe(0);
    expect(await isWhole(f.id)).toBe(true);
  });

  it("a paper that cannot be deleted keeps its own case whole, and no other; the job says so and names nobody", async () => {
    const stuck = await paper();
    const [a, b] = [await newCase({ steps: [{ code: "REPLY", day: "2026-07-10", fileId: stuck }] }), await newCase()];
    const before = JSON.stringify(await whole(a.id));
    const night = at("2031-10-25", "04:00");
    const line = vi.spyOn(console, "error").mockImplementation(() => {});
    store.refuses = stuck;
    await expect(sweep(night)).rejects.toThrow("retention: 1 of the cases past their years could not be emptied and stay whole; everything else was swept");
    expect(line.mock.calls).toEqual([["[retention:sweep] a case was not emptied", { error: "Error" }]]);
    line.mockRestore();
    const row = await owner.auditLog.findFirstOrThrow({ where: { action: "retention.sweep", schoolId: null, id: { notIn: sweeps } }, orderBy: { createdAt: "desc" } });
    sweeps.push(row.id);
    expect(JSON.parse(row.meta)).toMatchObject({ cases: 1, ofCases: { cases: 1, failed: 1 } });
    expect([JSON.stringify(await whole(a.id)) === before, await isWhole(b.id), await stored(stuck)]).toEqual([true, false, true]);
    store.refuses = "";
    expect((await sweep(night)).ofCases).toMatchObject({ cases: 1, papers: 1, failed: 0 });
    expect([await isWhole(a.id), await stored(stuck)]).toEqual([false, false]);
  });

  it("the application's own connection finds no old case and can delete no opening", async (t) => {
    if (!ENV.app || new URL(ENV.app).username === new URL(ENV.owner!).username) t.skip();
    const f = await newCase();
    expect(await app.emptyOldCases(at("2031-10-25", "04:00"), 5, { schoolIds: [ids.college] })).toMatchObject({ cases: 0, failed: 0 });
    // Even where it holds the case desk's key.
    const purged = as("ICC1", () => app.emptyOldCases(at("2031-10-25", "04:00"), 5, { schoolIds: [ids.college] }));
    const line = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await purged).toMatchObject({ cases: 0, failed: 1 });
    line.mockRestore();
    expect(await whole(f.id)).toMatchObject({ reads: [{ readerUserId: people.ICC1.userId }], parties: [{}, {}] });
  });

  it("the operator's page, on the application's own connection, says beforehand how many go tonight, and not none", async () => {
    await newCase();
    const operator = <T,>(work: () => Promise<T>) => app.forTenant({ ...NO_TENANT, userId: people.OFFICE.userId, isSuperuser: true }, work);
    const night = at("2031-10-25", "04:00");
    expect((await operator(() => app.retentionPreview(night, undefined, { schoolIds: [ids.college] }))).pending.cases).toBe(1);
    // As the page asks: of every college, naming none.
    expect((await operator(() => app.retentionPreview(night))).pending.cases).toBeGreaterThanOrEqual(1);
  });

  it("five years by default; RETENTION_CASES_YEARS changes it, and a figure under three is refused", async () => {
    const before = process.env.RETENTION_CASES_YEARS;
    try {
      delete process.env.RETENTION_CASES_YEARS;
      expect(readRetentionConfig().config.caseYears).toBe(5);
      process.env.RETENTION_CASES_YEARS = "7";
      expect(readRetentionConfig().config.caseYears).toBe(7);
      process.env.RETENTION_CASES_YEARS = "1826";
      expect(readRetentionConfig()).toMatchObject({ config: { caseYears: 5 }, problems: [{ key: "RETENTION_CASES_YEARS", message: expect.stringContaining("whole number of years from 3 to 100") }] });
      process.env.RETENTION_CASES_YEARS = "1";
      expect(readRetentionConfig().config.caseYears).toBe(5);
    } finally {
      if (before === undefined) delete process.env.RETENTION_CASES_YEARS;
      else process.env.RETENTION_CASES_YEARS = before;
    }
    const view = operatorRetentionSchema.parse(await retentionPreview(at("2026-12-01"), undefined, { schoolIds: [ids.college] }));
    expect([view.config.caseYears, view.pending.cases]).toEqual([5, 0]);
  });
});

describe("a person's own download", () => {
  const mine = (who: Who, role: "STUDENT" | "PARENT" = "STUDENT") => as(who, () => app.casesExport({ schoolId: ids.college, studentMembershipId: people[who].membershipId, role }));
  const parties: Party[] = [{ part: "COMPLAINANT", who: "ANU" }, { part: "COMPLAINED_OF", who: "BINA" }, { part: "WITNESS", who: "CHITRA" }];

  it("gives the complainant their own words and result, and the punished person their own order, with no other name", async () => {
    const f = await newCase({ finding: "PROVED", by: "ANU", text: "ZZ my own words", parties, steps: [{ code: "FINDINGS_SERVED", day: "2026-09-24" }], orders: [{ action: "RELIEF_KEEP_DISTANCE", who: "BINA" }, { action: "CAMPUS_BARRED", who: "BINA", day: "2026-10-20", from: "2026-11-01", to: "2026-11-30" }, { action: "EXPELLED", who: "BINA", state: "REFUSED" }] });
    expect(await mine("ANU")).toEqual([{ part: "COMPLAINANT", kind: "HARASSMENT", reference: f.reference, receivedOn: "2026-07-01", words: "ZZ my own words", state: "RESOLVED", finding: "PROVED", closedOn: "2026-10-24" }]);
    expect(await mine("BINA")).toEqual([{ part: "COMPLAINED_OF", kind: "HARASSMENT", reference: f.reference, orders: [{ action: "CAMPUS_BARRED", fromOn: "2026-11-01", toOn: "2026-11-30", decidedOn: "2026-10-20", inNameOf: "PRINCIPAL", state: "APPROVED" }] }]);
    const said = JSON.stringify([await mine("ANU"), await mine("BINA")]);
    for (const who of Object.keys(people)) expect(said).not.toContain(`ZZ Keeping ${who}`);
    expect(said).not.toMatch(/because of|a note/);
    // A witness learns nothing of it here, and a guardian nothing of anybody's.
    expect(await mine("CHITRA")).toBeNull();
    expect([await mine("ANU", "PARENT"), await mine("BINA", "PARENT")]).toEqual([null, null]);
  });

  it("is in the file itself, and the college's log does not say that there was a case in it", async () => {
    await newCase({ by: "ANU", parties });
    const user = { id: people.ANU.userId, name: "ZZ Keeping ANU", preferredName: null, email: "", avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: {} };
    const { document } = await as("ANU", () => app.personExport({ ...people.ANU, sessionId: "zz", role: "STUDENT", user } as never));
    expect(document.sections).toContain("cases");
    expect(document.cases).toMatchObject([{ part: "COMPLAINANT" }]);
    const row = await owner.auditLog.findFirstOrThrow({ where: { schoolId: ids.college, action: "family.export" }, orderBy: { createdAt: "desc" } });
    expect(row).toMatchObject({ actorUserId: people.ANU.userId });
    expect(row.meta).toContain("profile");
    expect(row.meta).not.toContain("cases");
  });

  it("says nothing to somebody complained of before there is an order, and no finding before it is served", async () => {
    await newCase({ finding: "PROVED", closed: null, status: "ACKNOWLEDGED", by: "ANU", parties, steps: [{ code: "INQUIRY_ENDED", day: "2026-09-18" }], orders: [{ action: "EXPELLED", who: "BINA", state: "PROPOSED" }] });
    expect(await mine("BINA")).toBeNull();
    expect(await mine("ANU")).toMatchObject([{ state: "ACKNOWLEDGED", finding: null, closedOn: null }]);
  });

  it("gives a matter of discipline to the student punished in it, and after its years nothing to anybody", async () => {
    await newCase({ by: "ANU", parties });
    await newCase({ kind: "DISCIPLINE", finding: "PROVED", parties: [{ part: "COMPLAINED_OF", who: "BINA" }], orders: [{ action: "WARNING", who: "BINA" }] });
    expect(await mine("BINA")).toMatchObject([{ kind: "DISCIPLINE", orders: [{ action: "WARNING" }] }]);
    expect(await mine("ANU")).toHaveLength(1);
    await sweep(at("2031-10-25", "04:00"));
    expect([await mine("ANU"), await mine("BINA")]).toEqual([null, null]);
  });
});
