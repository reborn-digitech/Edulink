/**
 * Who may see a case of harassment, ragging or discipline, and the one writer of its steps (24 December 2026).
 *
 *   the seat        each committee its own kind while its member sits, whoever is named never, the head and the office
 *                   where nobody is free, and an opening written down before anything is shown;
 *   the head        ragging from the first minute, harassment from the report on or for somebody under eighteen;
 *   the files       a step's paper, a complaint's attachment, the two committees' minutes, and no link to any of them;
 *   the state       one case per complaint, one line in the log with no person, and the complaint's state by its steps.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security, as gap-footing.test.ts does: a rule that only the
 * owner's connection can answer would pass here by mistake otherwise. One ZZ college and one ZZ school of this suite's own,
 * removed at the end by their ids.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  let appUser: string | null = null;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) appUser = new URL(app).username;
  } catch {
    appUser = null;
  }
  if (appUser) process.env.DATABASE_URL = app;
  for (const key of ["STORAGE_BUCKET", "STORAGE_S3_ENDPOINT", "STORAGE_S3_REGION", "STORAGE_S3_ACCESS_KEY_ID", "STORAGE_S3_SECRET_ACCESS_KEY"]) delete process.env[key];
  const store = join(tmpdir(), `zz-gap-keeper-${Date.now()}`);
  process.env.STORAGE_DIR = store;
  return { appUser, admin, store };
});
const signedIn = vi.hoisted(() => ({ as: null as unknown }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), getSession: async () => signedIn.as }));

import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { CASE_REFERENCE_PATTERN, type CaseStepCode } from "@edulink/contracts";
import { GET as serve } from "@/app/api/files/[fileId]/route";
import { POST as linkDoor } from "@/app/api/v1/files/[fileId]/link/route";
import { caseAccess, caseFileFor, casePersonOf, notNamedIn, openCase, openRelief, reliefAccess, type CasePerson } from "@/lib/cases/access";
import { caseOf, settleComplaint, strikeStep, writeStep } from "@/lib/cases/state";
import { db } from "@/lib/db";
import { DECISION_ACTIONS } from "@/lib/decision-log";
import { signFileLink, schoolOfFileLink, verifyFileLink } from "@/lib/file-links";
import { authorizeFileRead } from "@/lib/files";
import { listAudit } from "@/lib/safety";
import { nameFor } from "@/lib/storage";
import type { ActiveContext } from "@/lib/session";
import { forCaseDesk, forTenant, NO_TENANT } from "@/lib/tenant-context";

type Tx = typeof db;
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);
const NOW = at("2026-07-20");
/** The people of the college; the number after a name only tells them apart. */
const ROLE = { HEAD: "PRINCIPAL", OFFICE: "ADMIN", IQAC: "IQAC", ICC1: "FACULTY", ICC2: "FACULTY", ICC3: "HOD", ICC4: "LIBRARIAN", ICC5: "FACULTY", ICC6: "FACULTY", RAG1: "FACULTY", RAG2: "WARDEN", PUPIL: "STUDENT", OTHER: "STUDENT", ELSE: "STUDENT", OUTSIDE: "ADMIN" } as const;
type Who = keyof typeof ROLE;
const ALL = Object.keys(ROLE) as Who[];
const ICC: Who[] = ["ICC1", "ICC2", "ICC3", "ICC4", "ICC5", "ICC6"];
const people = {} as Record<Who, CasePerson>;
const users: string[] = [];
const ids = { college: "", school: "", ICC: "", ANTI_RAGGING: "" };
const seats = {} as Record<string, string>;

const ctx = (who: Who, more: Partial<ActiveContext["user"]> = {}): ActiveContext => ({
  sessionId: "test", membershipId: people[who].membershipId, schoolId: people[who].schoolId, role: people[who].role as ActiveContext["role"],
  user: { id: people[who].userId, name: "Test", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null }, ...more },
});
const as = <T,>(who: Who, work: () => Promise<T>) => forTenant({ ...NO_TENANT, schoolIds: [people[who].schoolId], userId: people[who].userId }, work);
const atDesk = <T,>(work: (tx: Tx) => Promise<T>, who: Who = "OFFICE") => as(who, () => forCaseDesk(() => db.$tenantTransaction((tx) => work(tx as Tx))));
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");

const seen = async (who: Who, caseId: string, now = NOW) => (await as(who, () => caseAccess(people[who], caseId, now)))?.seat ?? null;
const readers = async (caseId: string, now = NOW, of: readonly Who[] = ALL) => {
  const out: string[] = [];
  for (const who of of) {
    const seat = await seen(who, caseId, now);
    if (seat) out.push(`${who} as ${seat}`);
  }
  return out;
};
const openers = async (fileId: string, now = NOW, of: readonly Who[] = ALL) => {
  const out: Who[] = [];
  for (const who of of) if ((await as(who, () => caseFileFor(fileId, ctx(who), now))) === "YES") out.push(who);
  return out;
};
const openings = (caseId: string) => owner.caseRead.findMany({ where: { caseId }, orderBy: { at: "asc" }, select: { readerUserId: true, seat: true, what: true, stepId: true } });

type CaseInput = { kind?: string; parties?: { part: string; who: Who }[]; steps?: Record<string, unknown>[]; [field: string]: unknown };
let made = 0;
/** A case whose complainant has said whom it is about, unless the test says otherwise. */
const newCase = ({ kind = "HARASSMENT", parties = [], steps = [], ...more }: CaseInput = {}) =>
  owner.caseFile.create({
    data: {
      schoolId: ids.college, kind, reference: `KEEP${String(++made).padStart(4, "0")}`, receivedAt: at("2026-07-01"), receivedHow: "PAPER", aboutAnsweredAt: at("2026-07-01"), ...more,
      parties: { create: parties.map((p) => ({ schoolId: ids.college, part: p.part, membershipId: people[p.who].membershipId })) },
      steps: { create: steps.map((s) => ({ schoolId: ids.college, at: at("2026-07-10"), ...s })) },
    } as never,
    include: { parties: true, steps: true },
  });
const complaint = async (kind: string, more: Record<string, unknown> = {}, by: Who | null = "PUPIL") =>
  owner.grievance.create({ data: { schoolId: ids.college, byMembershipId: by ? people[by].membershipId : null, kind, committeeKind: kind === "RAGGING" ? "ANTI_RAGGING" : kind === "HARASSMENT" ? "ICC" : "GRIEVANCE", text: "ZZ words of a complaint", filedAt: at("2026-07-01"), dueOn: "2026-09-29", ...more } as never });
const store = async () => {
  const fileId = `${randomUUID()}.pdf`;
  const path = join(ENV.store, nameFor(fileId));
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, "%PDF-1.4 ZZ");
  return fileId;
};
const attached = async (by: Who, purpose = "GRIEVANCE") => {
  const fileId = await store();
  await owner.iqacFile.create({ data: { schoolId: ids.college, fileId, title: "ZZ", purpose, uploadedByUserId: people[by].userId, uploadedByMembershipId: people[by].membershipId } });
  return fileId;
};
/** The two committees as they sit through these cases; a test that changes a seat puts it back here. */
const seatEverybody = async () => {
  await owner.committeeMember.deleteMany({ where: { committeeId: { in: [ids.ICC, ids.ANTI_RAGGING] } } });
  for (const [kind, who] of [...ICC.map((w) => ["ICC", w] as const), ["ANTI_RAGGING", "RAG1"] as const, ["ANTI_RAGGING", "RAG2"] as const]) {
    seats[who] = (await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids[kind], membershipId: people[who].membershipId, name: `ZZ ${who}`, seat: who === "ICC1" ? "PRESIDING" : "TEACHER", confirmedAt: at("2026-06-01"), confirmedByUserId: people.HEAD.userId } })).id;
  }
};

beforeAll(async () => {
  for (const [key, kind] of [["college", "COLLEGE"], ["school", "SCHOOL"]] as const)
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap keeper ${key} ${STAMP}`, slug: `zz-gap-keeper-${key}-${STAMP}`, code: `ZGK${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-keeper-${key}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true } as never, select: { id: true } })).id;
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids.college, module })) });
  for (const who of ALL) {
    const userId = (await owner.user.create({ data: { name: `ZZ Gap keeper ${who}`, email: `zz-gap-keeper-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", birthdate: at("1990-01-01"), isTestFixture: true }, select: { id: true } })).id;
    users.push(userId);
    const schoolId = who === "OUTSIDE" ? ids.school : ids.college;
    people[who] = { schoolId, userId, role: ROLE[who], membershipId: (await owner.membership.create({ data: { userId, schoolId, role: ROLE[who], status: "ACTIVE" }, select: { id: true } })).id };
  }
  for (const kind of ["ICC", "ANTI_RAGGING"] as const) ids[kind] = (await owner.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
}, 60_000);
beforeEach(async () => {
  signedIn.as = null;
  await seatEverybody();
});
afterAll(async () => {
  const schools = [ids.college, ids.school].filter(Boolean);
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
  await rm(ENV.store, { recursive: true, force: true });
});

describe("who sees a case", () => {
  it("each committee sees its own kind and never the other's", async () => {
    const [harassment, ragging] = [await newCase(), await newCase({ kind: "RAGGING" })];
    expect(await readers(harassment.id)).toEqual(ICC.map((w) => `${w} as ICC`));
    expect(await readers(ragging.id)).toEqual(["HEAD as HEAD", "RAG1 as ANTI_RAGGING", "RAG2 as ANTI_RAGGING"]);
    expect(await seen("ICC1", ragging.id)).toBeNull();
  });

  it("a member marked left on 14 August at 15.00 opens at 14.59, and at 15.01 neither the case nor its paper", async () => {
    const paper = await store();
    const f = await newCase({ steps: [{ code: "REPLY", fileId: paper }] });
    await owner.committeeMember.update({ where: { id: seats.ICC2! }, data: { leftAt: at("2026-08-14", "15:00") } });
    expect(await seen("ICC2", f.id, at("2026-08-14", "14:59"))).toBe("ICC");
    expect(await openers(paper, at("2026-08-14", "14:59"), ["ICC2"])).toEqual(["ICC2"]);
    expect(await seen("ICC2", f.id, at("2026-08-14", "15:01"))).toBeNull();
    expect(await openers(paper, at("2026-08-14", "15:01"), ["ICC1", "ICC2"])).toEqual(["ICC1"]);
  });

  it("of six members one is named, and five see it; a second named later as a witness leaves four", async () => {
    const f = await newCase({ parties: [{ part: "COMPLAINED_OF", who: "ICC3" }] });
    expect(await readers(f.id)).toEqual(ICC.filter((w) => w !== "ICC3").map((w) => `${w} as ICC`));
    await owner.caseParty.create({ data: { schoolId: ids.college, caseId: f.id, part: "WITNESS", membershipId: people.ICC5.membershipId } });
    expect(await readers(f.id)).toEqual(["ICC1", "ICC2", "ICC4", "ICC6"].map((w) => `${w} as ICC`));
    await owner.caseParty.create({ data: { schoolId: ids.college, caseId: f.id, part: "STEPPED_ASIDE", membershipId: people.ICC6.membershipId } });
    expect(await seen("ICC6", f.id)).toBeNull();
  });

  it("somebody named under one post does not see it under a second post", async () => {
    const second = await owner.membership.create({ data: { userId: people.ICC4.userId, schoolId: ids.college, role: "STUDENT", status: "ACTIVE" }, select: { id: true } });
    const f = await newCase();
    expect(await seen("ICC4", f.id)).toBe("ICC");
    await owner.caseParty.create({ data: { schoolId: ids.college, caseId: f.id, part: "COMPLAINED_OF", membershipId: second.id } });
    expect(await seen("ICC4", f.id)).toBeNull();
    await owner.membership.delete({ where: { id: second.id } });
  });

  it("whoever complained is named by the complaint itself, also where the case has no party for them", async () => {
    const g = await complaint("HARASSMENT", {}, "ICC2");
    const f = await newCase({ grievanceId: g.id });
    expect(await readers(f.id)).toEqual(ICC.filter((w) => w !== "ICC2").map((w) => `${w} as ICC`));
  });

  it("neither an unconfirmed seat nor a student's opens a case", async () => {
    await owner.committeeMember.update({ where: { id: seats.ICC1! }, data: { confirmedAt: null } });
    await owner.committeeMember.create({ data: { schoolId: ids.college, committeeId: ids.ICC, membershipId: people.OTHER.membershipId, name: "ZZ", seat: "STUDENT", confirmedAt: at("2026-06-01"), confirmedByUserId: people.HEAD.userId } });
    const f = await newCase();
    expect([await seen("ICC1", f.id), await seen("OTHER", f.id)]).toEqual([null, null]);
  });

  it("until the complainant has said whom it is about, and for one decided before the case desk, it stays with the head and the office", async () => {
    for (const more of [{ aboutAnsweredAt: null }, { findingCode: "NOT_RECORDED", closedAt: at("2026-07-05") }]) expect(await readers((await newCase(more)).id)).toEqual(["HEAD as HEAD", "OFFICE as OFFICE"]);
  });

  it("with no member free it is the head's, and the office's where the head is named or the committee never had a member", async () => {
    const f = await newCase({ parties: [...ICC.map((who) => ({ part: "WITNESS", who })), { part: "COMPLAINED_OF", who: "HEAD" as Who }] });
    expect(await readers(f.id)).toEqual(["OFFICE as OFFICE"]);
    expect(await readers((await newCase({ parties: ICC.map((who) => ({ part: "WITNESS", who })) })).id)).toEqual(["HEAD as HEAD"]);
    await owner.committeeMember.deleteMany({ where: { committeeId: ids.ANTI_RAGGING } });
    expect(await readers((await newCase({ kind: "RAGGING" })).id)).toEqual(["HEAD as HEAD", "OFFICE as OFFICE"]);
  });

  it("the head reads a harassment case from the report on, and somebody confirmed by a person named in it waits to be let in", async () => {
    const f = await newCase({ parties: [{ part: "COMPLAINED_OF", who: "HEAD" }], steps: [{ code: "REPORT", at: at("2026-09-22") }] });
    expect(await seen("HEAD", f.id, at("2026-09-23"))).toBeNull();
    const reported = await newCase({ steps: [{ code: "REPORT", at: at("2026-09-22") }] });
    expect(await seen("HEAD", reported.id, at("2026-09-21"))).toBeNull();
    expect(await seen("HEAD", reported.id, at("2026-09-23"))).toBe("HEAD");
    expect(await seen("OFFICE", reported.id, at("2026-09-23"))).toBeNull();
    await owner.caseStep.updateMany({ where: { caseId: reported.id }, data: { struckAt: at("2026-09-22", "12:00") } });
    expect(await seen("HEAD", reported.id, at("2026-09-23"))).toBeNull();

    // The principal is complained of, and confirms a new member on 5 July, after it was received.
    await owner.committeeMember.update({ where: { id: seats.ICC6! }, data: { confirmedAt: at("2026-07-05") } });
    expect(await seen("ICC6", f.id)).toBeNull();
    expect(await seen("ICC5", f.id)).toBe("ICC");
    const letIn = (byUserId: string, memberId: string) => owner.caseStep.create({ data: { schoolId: ids.college, caseId: f.id, code: "MEMBER_LET_IN", at: at("2026-07-06"), byUserId, membersJson: JSON.stringify([memberId]) } });
    await letIn(people.HEAD.userId, seats.ICC6!);
    await letIn(people.ICC1.userId, seats.ICC5!);
    expect(await seen("ICC6", f.id)).toBeNull();
    await letIn(people.ICC1.userId, seats.ICC6!);
    expect(await seen("ICC6", f.id)).toBe("ICC");
  });

  it("for a complainant under eighteen on the day it was received the head reads harassment at once; not for one of eighteen", async () => {
    const f = await newCase({ parties: [{ part: "COMPLAINANT", who: "PUPIL" }] });
    for (const [born, seat] of [["2008-07-01", null], ["2008-08-02", "HEAD"]] as const) {
      await owner.user.update({ where: { id: people.PUPIL.userId }, data: { birthdate: new Date(`${born}T00:00:00Z`) } });
      expect(await seen("HEAD", f.id), born).toBe(seat);
    }
    await owner.user.update({ where: { id: people.PUPIL.userId }, data: { birthdate: at("1990-01-01") } });
  });

  it("an office account is the head only where the college has no principal", async () => {
    const [ragging, harassment, discipline] = [await newCase({ kind: "RAGGING" }), await newCase({ steps: [{ code: "REPORT" }] }), await newCase({ kind: "DISCIPLINE" })];
    expect([await seen("OFFICE", ragging.id), await seen("OFFICE", harassment.id), await seen("OFFICE", discipline.id)]).toEqual([null, null, "OFFICE"]);
    expect(await readers(discipline.id)).toEqual(["HEAD as HEAD", "OFFICE as OFFICE"]);
    await owner.membership.update({ where: { id: people.HEAD.membershipId }, data: { leftAt: at("2026-07-15") } });
    expect([await seen("OFFICE", ragging.id), await seen("OFFICE", harassment.id), await seen("OFFICE", discipline.id)]).toEqual(["HEAD", "HEAD", "HEAD"]);
    expect(await seen("HEAD", ragging.id)).toBeNull();
    await owner.membership.update({ where: { id: people.HEAD.membershipId }, data: { leftAt: null } });
  });

  it("the operator looking into a college, another institution's office and a person with a post elsewhere are nobody here", async () => {
    const f = await newCase({ kind: "RAGGING" });
    expect(casePersonOf(ctx("HEAD", { isSuperuser: true }))).toBeNull();
    expect(casePersonOf({ ...ctx("HEAD"), membershipId: null } as ActiveContext)).toBeNull();
    expect(casePersonOf(ctx("HEAD"))).toEqual(people.HEAD);
    await owner.user.update({ where: { id: people.HEAD.userId }, data: { isSuperuser: true } });
    expect(await seen("HEAD", f.id)).toBeNull();
    await owner.user.update({ where: { id: people.HEAD.userId }, data: { isSuperuser: false } });
    expect(await seen("OUTSIDE", f.id)).toBeNull();
    // A person made up of one's own college and another's post.
    expect(await as("OUTSIDE", () => caseAccess({ ...people.OUTSIDE, schoolId: ids.college }, f.id, NOW))).toBeNull();
    expect(await as("OTHER", () => caseAccess({ ...people.OTHER, role: "PRINCIPAL" }, f.id, NOW))).toBeNull();
  });

  it("the presiding member and the head are told apart from the rest", async () => {
    const f = await newCase({ kind: "HARASSMENT" });
    const seat = (who: Who) => as(who, () => caseAccess(people[who], f.id, NOW));
    expect(await seat("ICC1")).toEqual({ caseId: f.id, schoolId: ids.college, kind: "HARASSMENT", reference: f.reference, seat: "ICC", head: false, presiding: true });
    expect(await seat("ICC2")).toMatchObject({ seat: "ICC", head: false, presiding: false });
  });
});

describe("the opening is written down", () => {
  it("a granted opening writes one row; a refused one, and the question alone, write none", async () => {
    const f = await newCase();
    const open = (who: Who, what?: "CASE" | "PRINT") => as(who, () => openCase(people[who], f.id, what, null, NOW));
    expect(await open("HEAD")).toBeNull();
    expect(await open("RAG1")).toBeNull();
    expect(await seen("ICC1", f.id)).toBe("ICC");
    expect(await openings(f.id)).toEqual([]);
    expect(await open("ICC1", "PRINT")).toMatchObject({ seat: "ICC" });
    expect(await openings(f.id)).toEqual([{ readerUserId: people.ICC1.userId, seat: "ICC", what: "PRINT", stepId: null }]);
  });

  it("where the opening cannot be written nothing opens", async () => {
    const f = await newCase();
    // A step's id that the database cannot store: the row is refused there, after the seat has been found good.
    expect(await refusal(as("ICC1", () => openCase(people.ICC1, f.id, "PAPER", "\u0000", NOW)))).not.toBe("taken");
    expect(await openings(f.id)).toEqual([]);
  });

  it("before the report the head is shown the request to keep two people apart, and nothing else", async () => {
    const [asked, plain] = [await newCase({ steps: [{ code: "RELIEF_ASKED" }] }), await newCase()];
    expect(await seen("HEAD", asked.id)).toBeNull();
    const relief = (who: Who, id: string) => as(who, () => reliefAccess(people[who], id, NOW));
    expect(await relief("HEAD", asked.id)).toMatchObject({ seat: "HEAD", reference: asked.reference });
    expect([await relief("HEAD", plain.id), await relief("OFFICE", asked.id), await relief("ICC1", asked.id)]).toEqual([null, null, null]);
    expect(await openings(asked.id)).toEqual([]);
    expect(await as("HEAD", () => openRelief(people.HEAD, asked.id, NOW))).toMatchObject({ seat: "HEAD" });
    expect(await openings(asked.id)).toHaveLength(1);
    await owner.caseParty.create({ data: { schoolId: ids.college, caseId: asked.id, part: "WITNESS", membershipId: people.HEAD.membershipId } });
    expect(await relief("HEAD", asked.id)).toBeNull();
  });
});

describe("a case's files", () => {
  it("a step's paper opens for whoever sees the case, each opening written; not for its uploader who left, nor the person it is about", async () => {
    const paper = await attached("ICC2", "EVIDENCE");
    const f = await newCase({ parties: [{ part: "COMPLAINED_OF", who: "OTHER" }], steps: [{ code: "REPLY", fileId: paper, byUserId: people.ICC2.userId }] });
    await owner.committeeMember.update({ where: { id: seats.ICC2! }, data: { leftAt: at("2026-07-15") } });
    expect(await openers(paper)).toEqual(["ICC1", "ICC3", "ICC4", "ICC5", "ICC6"]);
    expect(await openings(f.id)).toHaveLength(5);
    expect((await openings(f.id))[0]).toEqual({ readerUserId: people.ICC1.userId, seat: "ICC", what: "PAPER", stepId: f.steps[0]!.id });
    // The whole rule of stored files, whose old line opens a file to whoever stored it.
    expect(await as("ICC2", () => authorizeFileRead(paper, ctx("ICC2")))).toEqual({ allowed: false, reason: "not-found" });
    expect(await as("HEAD", () => caseFileFor(paper, ctx("HEAD", { isSuperuser: true }), NOW))).toBe("NO");
  });

  it("a complaint's attachment opens for whoever complained, for the committee, and for the person complained of once their copy is sent", async () => {
    const file = await attached("PUPIL");
    const g = await complaint("HARASSMENT", { fileId: file });
    const f = await newCase({ grievanceId: g.id, parties: [{ part: "COMPLAINANT", who: "PUPIL" }, { part: "COMPLAINED_OF", who: "OTHER" }, { part: "COMPLAINED_OF", who: "ELSE" }] });
    expect(await openers(file)).toEqual([...ICC, "PUPIL"]);
    expect(await openings(f.id)).toHaveLength(6);
    const sent = (partyId: string | null) => owner.caseStep.create({ data: { schoolId: ids.college, caseId: f.id, code: "COPY_SENT", at: at("2026-07-08"), partyId } });
    await sent(f.parties.find((p) => p.membershipId === people.OTHER.membershipId)!.id);
    expect(await openers(file, NOW, ["OTHER", "ELSE"])).toEqual(["OTHER"]);
    expect(await openers(file, at("2026-07-07"), ["OTHER"])).toEqual([]);
    // With two people complained of, a copy that names neither opens it to neither.
    await owner.caseStep.updateMany({ where: { caseId: f.id }, data: { partyId: null } });
    expect(await openers(file, NOW, ["OTHER", "ELSE"])).toEqual([]);
    await owner.caseParty.deleteMany({ where: { caseId: f.id, membershipId: people.ELSE.membershipId } });
    expect(await openers(file, NOW, ["OTHER"])).toEqual(["OTHER"]);
  });

  it("the attachment of a complaint that has no case yet gives it one, and stays the head's and the office's", async () => {
    const file = await attached("PUPIL");
    const g = await complaint("RAGGING", { fileId: file });
    expect(await openers(file)).toEqual(["HEAD", "OFFICE", "PUPIL"]);
    const f = await owner.caseFile.findUniqueOrThrow({ where: { grievanceId: g.id }, include: { reads: true } });
    expect(f.reads.map((r) => r.seat)).toEqual(["HEAD", "OFFICE"]);
  });

  it("a complaint of another kind keeps its old rule, and naming another person's file in a complaint opens nothing", async () => {
    const fees = await attached("PUPIL");
    await complaint("FEES", { fileId: fees });
    expect(await as("OFFICE", () => caseFileFor(fees, ctx("OFFICE"), NOW))).toBe("NOT_A_CASE_FILE");
    const file = await attached("PUPIL");
    await complaint("HARASSMENT", { fileId: file });
    await complaint("HARASSMENT", { fileId: file, filedAt: at("2026-06-01") }, "OTHER");
    expect(await openers(file, NOW, ["PUPIL", "OTHER"])).toEqual(["PUPIL"]);
    const evidence = await attached("IQAC", "EVIDENCE");
    await complaint("RAGGING", { fileId: evidence }, "OTHER");
    expect(await as("IQAC", () => caseFileFor(evidence, ctx("IQAC"), NOW))).toBe("NOT_A_CASE_FILE");
  });

  it("the two committees' minutes open for their sitting members, ragging's for the head too, and never for somebody named in a case that was running", async () => {
    const minutes = async (kind: "ICC" | "ANTI_RAGGING", day = "2026-07-12") => {
      const fileId = await attached("OFFICE", "EVIDENCE");
      await owner.committeeMeeting.create({ data: { schoolId: ids.college, committeeId: ids[kind], at: day, minutesFileId: fileId } });
      return fileId;
    };
    const [icc, ragging, before] = [await minutes("ICC"), await minutes("ANTI_RAGGING"), await minutes("ICC", "2026-05-02")];
    // The members of this suite are named in cases of their own above, and those run on: they are taken away first.
    await owner.caseFile.deleteMany({ where: { schoolId: ids.college } });
    await owner.grievance.deleteMany({ where: { schoolId: ids.college } });
    expect(await openers(icc)).toEqual(ICC);
    expect(await openers(ragging)).toEqual(["HEAD", "RAG1", "RAG2"]);
    await newCase({ parties: [{ part: "WITNESS", who: "ICC4" }] });
    expect(await openers(icc)).toEqual(ICC.filter((w) => w !== "ICC4"));
    expect(await openers(before)).toEqual(ICC);
    await owner.committeeMember.deleteMany({ where: { committeeId: { in: [ids.ICC, ids.ANTI_RAGGING] } } });
    expect([await openers(icc), await openers(ragging)]).toEqual([["HEAD", "OFFICE"], ["HEAD", "OFFICE"]]);
  });

  it("a school's own files of the same names keep the rules they had", async () => {
    const [attachment, minutes] = [await store(), await store()];
    const committee = await owner.committee.create({ data: { schoolId: ids.school, kind: "ICC", name: "ZZ" } });
    await owner.committeeMeeting.create({ data: { schoolId: ids.school, committeeId: committee.id, at: "2026-07-12", minutesFileId: minutes } });
    await owner.grievance.create({ data: { schoolId: ids.school, byMembershipId: people.OUTSIDE.membershipId, kind: "RAGGING", committeeKind: "ANTI_RAGGING", text: "ZZ", fileId: attachment, dueOn: "2026-07-11" } });
    for (const file of [attachment, minutes]) expect(await as("OUTSIDE", () => caseFileFor(file, ctx("OUTSIDE"), NOW))).toBe("NOT_A_CASE_FILE");
  });
});

describe("the two file doors", () => {
  const door = (path: typeof serve | typeof linkDoor, fileId: string, query = "") => path(new Request(`http://localhost/api/files/${fileId}${query}`), { params: Promise.resolve({ fileId }) });
  const signedOut = <T,>(work: () => Promise<T>) => forTenant(NO_TENANT, work);

  it("a member is served a case's paper but given no link to it, and the asking writes no opening", async () => {
    const paper = await attached("ICC1", "EVIDENCE");
    const f = await newCase({ steps: [{ code: "REPLY", fileId: paper }] });
    signedIn.as = ctx("ICC1");
    await as("ICC1", async () => {
      expect((await door(linkDoor, paper)).status).toBe(404);
      expect(await openings(f.id)).toEqual([]);
      const served = await door(serve, paper);
      expect(served.status).toBe(200);
      expect(await served.text()).toContain("ZZ");
    });
    expect(await openings(f.id)).toHaveLength(1);
  });

  it("the attachment of a complaint gives no link to the one who sent it either; a fees complaint's does", async () => {
    const [file, fees] = [await attached("PUPIL"), await attached("PUPIL")];
    await complaint("RAGGING", { fileId: file });
    await complaint("FEES", { fileId: fees });
    signedIn.as = ctx("PUPIL");
    await as("PUPIL", async () => {
      expect((await door(linkDoor, file)).status).toBe(404);
      const answer = await door(linkDoor, fees);
      expect(answer.status).toBe(200);
      const token = new URL(((await answer.json()) as { url: string }).url, "http://localhost").searchParams.get("t")!;
      expect(schoolOfFileLink(token)).toBe(ids.college);
      signedIn.as = null;
      expect((await signedOut(() => door(serve, fees, `?t=${token}`))).status).toBe(200);
    });
  });

  it("a link made before the file was a case's opens nothing, signed out or in", async () => {
    const file = await attached("ICC2", "EVIDENCE");
    const token = signFileLink(file, undefined, undefined, ids.college)!.token;
    expect((await signedOut(() => door(serve, file, `?t=${token}`))).status).toBe(200);
    await newCase({ steps: [{ code: "REPLY", fileId: file }] });
    expect((await signedOut(() => door(serve, file, `?t=${token}`))).status).toBe(404);
    signedIn.as = ctx("ICC1");
    expect((await as("ICC1", () => door(serve, file, `?t=${token}`))).status).toBe(404);
  });

  it("the school in a link is signed with it, and a link of the old form is no link", async () => {
    const file = `${randomUUID()}.pdf`;
    const [exp, sig] = signFileLink(file, undefined, undefined, ids.college)!.token.split(".");
    expect(verifyFileLink(file, `${exp}.${sig}.${ids.college}`)).toBe(true);
    for (const forged of [`${exp}.${sig}`, `${exp}.${sig}.`, `${exp}.${sig}.${ids.school}`]) expect(verifyFileLink(file, forged), forged).toBe(false);
    expect(verifyFileLink(file, signFileLink(file)!.token)).toBe(true);
    expect(schoolOfFileLink(signFileLink(file)!.token)).toBeNull();
  });
});

describe("a complaint's case", () => {
  const caseFor = (grievanceId: string) => atDesk((tx) => caseOf(tx, { schoolId: ids.college, grievanceId }));

  it("is made once, also by two at the same moment, with its complainant and one line in the log that names nobody", async () => {
    const g = await complaint("HARASSMENT");
    const before = await owner.auditLog.count({ where: { schoolId: ids.college, action: "case.open" } });
    const [one, two] = await Promise.all([caseFor(g.id), caseFor(g.id)]);
    expect(two).toEqual(one);
    expect(await caseFor(g.id)).toEqual(one);
    expect(one.reference).toMatch(CASE_REFERENCE_PATTERN);
    expect(await owner.caseFile.findUniqueOrThrow({ where: { id: one.id }, include: { parties: true } })).toMatchObject({ kind: "HARASSMENT", receivedAt: g.filedAt, receivedHow: "APP", aboutAnsweredAt: null, findingCode: null, closedAt: null, parties: [{ part: "COMPLAINANT", membershipId: people.PUPIL.membershipId }] });
    const lines = await owner.auditLog.findMany({ where: { schoolId: ids.college, action: "case.open", targetId: one.reference } });
    expect(await owner.auditLog.count({ where: { schoolId: ids.college, action: "case.open" } })).toBe(before + 1);
    expect(lines).toHaveLength(1);
    const line = JSON.stringify(lines[0]);
    expect(lines[0]).toMatchObject({ actorUserId: null, targetType: "CaseFile" });
    for (const word of [g.id, one.id, people.PUPIL.userId, people.OFFICE.userId, people.PUPIL.membershipId, "HARASSMENT"]) expect(line).not.toContain(word);
    const shown = await as("OFFICE", () => listAudit(ctx("OFFICE"), { take: 50 }));
    expect(JSON.stringify(shown)).not.toContain(one.reference);
    expect(JSON.stringify(shown)).not.toContain("case.open");
    expect(Object.values(DECISION_ACTIONS).flat().filter((a) => a.startsWith("case."))).toEqual([]);
  });

  it("closes one already decided with its finding not recorded, knows a complaint on paper, and is refused for another kind or college", async () => {
    const decided = await caseFor((await complaint("RAGGING", { status: "RESOLVED", resolvedAt: at("2026-07-05") }, null)).id);
    expect(await owner.caseFile.findUniqueOrThrow({ where: { id: decided.id }, include: { parties: true } })).toMatchObject({ receivedHow: "PAPER", findingCode: "NOT_RECORDED", closedAt: at("2026-07-05"), parties: [] });
    const fees = await complaint("FEES");
    expect(await refusal(caseFor(fees.id))).toBe("access.entryNotFound");
    expect(await refusal(atDesk((tx) => caseOf(tx, { schoolId: ids.school, grievanceId: decided.id }), "OUTSIDE"))).toBe("access.entryNotFound");
  });
});

describe("the steps and the state of the complaint", () => {
  const start = async (more: CaseInput = {}, status = "OPEN") => {
    const g = await complaint(more.kind ?? "HARASSMENT", { status });
    const f = await newCase({ ...more, grievanceId: g.id });
    return { g, of: { schoolId: ids.college, caseId: f.id }, f };
  };
  const write = (of: { schoolId: string; caseId: string }, code: CaseStepCode, day: string, more = {}) => atDesk((tx) => writeStep(tx, of, { code, at: at(day), byUserId: people.ICC1.userId, ...more }));
  const stateOf = (id: string) => owner.grievance.findUniqueOrThrow({ where: { id }, select: { status: true, acknowledgedAt: true, resolvedAt: true, escalatedAt: true } });

  it("moves with the steps: open, looked into, resolved by the order's day, on appeal, resolved again; and back when a step is struck out", async () => {
    const { g, of } = await start();
    await atDesk((tx) => settleComplaint(tx, of));
    expect(await stateOf(g.id)).toEqual({ status: "OPEN", acknowledgedAt: null, resolvedAt: null, escalatedAt: null });
    const copy = await write(of, "COPY_SENT", "2026-07-08");
    expect(await stateOf(g.id)).toMatchObject({ status: "ACKNOWLEDGED", acknowledgedAt: at("2026-07-08") });
    await write(of, "ORDER", "2026-09-30");
    expect(await stateOf(g.id)).toMatchObject({ status: "RESOLVED", resolvedAt: at("2026-09-30") });
    const appeal = await write(of, "APPEAL", "2026-10-10");
    expect(await stateOf(g.id)).toMatchObject({ status: "ESCALATED", resolvedAt: at("2026-09-30"), escalatedAt: at("2026-10-10") });
    await write(of, "APPEAL_RESULT", "2026-11-02");
    expect(await stateOf(g.id)).toMatchObject({ status: "RESOLVED", resolvedAt: at("2026-09-30"), escalatedAt: at("2026-10-10") });
    const strike = (stepId: string, reason = "ZZ typed on the wrong case") => atDesk((tx) => strikeStep(tx, { ...of, stepId }, { userId: people.ICC1.userId, reason }));
    await strike(appeal.id);
    expect(await stateOf(g.id)).toMatchObject({ status: "RESOLVED", escalatedAt: null });
    const first = await owner.caseStep.findUniqueOrThrow({ where: { id: appeal.id } });
    expect(first).toMatchObject({ struckByUserId: people.ICC1.userId, struckReason: "ZZ typed on the wrong case" });
    await strike(appeal.id, "ZZ another reason");
    expect(await owner.caseStep.findUniqueOrThrow({ where: { id: appeal.id } })).toEqual(first);
    expect(await refusal(strike(copy.id, "  "))).toBe("refusal.required");
    expect(await refusal(strike("no-such-step"))).toBe("access.entryNotFound");
  });

  it("a finding that needs no order resolves it on the day the inquiry ended; one that needs an order waits; interim relief ends nothing", async () => {
    const { g, of, f } = await start();
    await write(of, "INQUIRY_BEGUN", "2026-07-10");
    await write(of, "INQUIRY_ENDED", "2026-08-20");
    await owner.caseFile.update({ where: { id: f.id }, data: { findingCode: "PROVED" } });
    await owner.caseOrder.create({ data: { schoolId: ids.college, caseId: f.id, actionCode: "RELIEF_SEPARATE", state: "APPROVED", decidedAt: at("2026-07-12") } });
    await atDesk((tx) => settleComplaint(tx, of));
    expect(await stateOf(g.id)).toMatchObject({ status: "ACKNOWLEDGED", resolvedAt: null });
    await owner.caseFile.update({ where: { id: f.id }, data: { findingCode: "NOT_PROVED" } });
    await atDesk((tx) => settleComplaint(tx, of));
    expect(await stateOf(g.id)).toMatchObject({ status: "RESOLVED", resolvedAt: at("2026-08-20") });
  });

  it("a case with no step keeps the state its complaint had, and a decided one opens again with a new step that is no decision", async () => {
    const { g, of } = await start({}, "ACKNOWLEDGED");
    await atDesk((tx) => settleComplaint(tx, of));
    expect((await stateOf(g.id)).status).toBe("ACKNOWLEDGED");
    const other = await start({ closedAt: at("2026-07-15") });
    await write(other.of, "COPY_SENT", "2026-07-16");
    expect(await owner.caseFile.findUniqueOrThrow({ where: { id: other.f.id } })).toMatchObject({ closedAt: null });
  });

  it("two steps written at the same moment leave the state of both", async () => {
    const { g, of } = await start();
    await Promise.all([write(of, "COPY_SENT", "2026-07-08"), write(of, "ORDER", "2026-09-30")]);
    expect((await stateOf(g.id)).status).toBe("RESOLVED");
    expect(await owner.caseStep.count({ where: { caseId: of.caseId } })).toBe(2);
  });

  it("one who asks for the case and writes a step in one go, and one who writes a step meanwhile, do not stop each other", async () => {
    const { g, of } = await start();
    let other: Promise<{ id: string }> | null = null;
    await atDesk(async (tx) => {
      await caseOf(tx, { schoolId: ids.college, grievanceId: g.id });
      other = write(of, "COPY_SENT", "2026-07-08");
      await new Promise((done) => setTimeout(done, 700));
      await writeStep(tx, of, { code: "ORDER", at: at("2026-09-30"), byUserId: people.ICC1.userId });
    });
    await other;
    expect(await owner.caseStep.count({ where: { caseId: of.caseId } })).toBe(2);
    expect((await stateOf(g.id)).status).toBe("RESOLVED");
  });

  it("is looked into from the day of the step that began it, not from the day somebody typed it in", async () => {
    const { g, of } = await start();
    await write(of, "HEARING_NOTICE", "2026-07-10");
    expect(await stateOf(g.id)).toMatchObject({ status: "ACKNOWLEDGED", acknowledgedAt: at("2026-07-10") });
  });

  it("a step names only this case's people and this committee's members, and is written only at the case desk of its own college", async () => {
    const [{ of, f }, other] = [await start({ parties: [{ part: "WITNESS", who: "ELSE" }] }), await start({ parties: [{ part: "WITNESS", who: "OTHER" }] })];
    const hearing = await write(of, "HEARING", "2026-07-22", { memberIds: [seats.ICC1!, seats.ICC2!, seats.ICC1!], partyId: f.parties[0]!.id });
    expect(JSON.parse((await owner.caseStep.findUniqueOrThrow({ where: { id: hearing.id } })).membersJson)).toEqual([seats.ICC1, seats.ICC2]);
    expect(await refusal(write(of, "HEARING", "2026-07-22", { memberIds: [seats.RAG1!] }))).toBe("access.entryNotFound");
    expect(await refusal(write(of, "HEARING", "2026-07-22", { partyId: other.f.parties[0]!.id }))).toBe("access.entryNotFound");
    expect(await refusal(atDesk((tx) => strikeStep(tx, { ...other.of, stepId: hearing.id }, { userId: people.ICC1.userId, reason: "ZZ" })))).toBe("access.entryNotFound");
    expect(await refusal(write({ ...of, schoolId: ids.school }, "NOTE", "2026-07-22"))).toBe("access.entryNotFound");
    if (ENV.appUser) expect(await refusal(as("ICC1", () => db.$tenantTransaction((tx) => writeStep(tx as Tx, of, { code: "NOTE", at: NOW, byUserId: null }))))).toBe("access.entryNotFound");
    expect(await owner.caseStep.count({ where: { caseId: of.caseId } })).toBe(1);
  });
});

describe("the complaints a count may show to a person", () => {
  it("leaves out those that name them, whatever their part, in the order given", async () => {
    const [a, b, c, own, fees] = [await complaint("RAGGING"), await complaint("RAGGING"), await complaint("RAGGING"), await complaint("HARASSMENT", {}, "HEAD"), await complaint("FEES", {}, "HEAD")];
    await newCase({ kind: "RAGGING", grievanceId: a.id, parties: [{ part: "COMPLAINED_OF", who: "HEAD" }] });
    await newCase({ kind: "RAGGING", grievanceId: b.id, parties: [{ part: "WITNESS", who: "RAG1" }] });
    const asked = [c.id, own.id, a.id, fees.id, b.id];
    const shown = (who: Who) => as(who, () => notNamedIn(people[who], asked));
    expect(await shown("HEAD")).toEqual([c.id, fees.id, b.id]);
    expect(await shown("RAG1")).toEqual([c.id, own.id, a.id, fees.id]);
    expect(await shown("OFFICE")).toEqual(asked);
    expect(await as("HEAD", () => notNamedIn(people.HEAD, []))).toEqual([]);
  });
});
