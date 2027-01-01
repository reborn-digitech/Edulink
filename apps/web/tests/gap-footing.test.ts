/**
 * The ground under the approvals register, the case desk, marks by course and the engineering report (24 December 2026).
 *
 *   the lock        the five case tables answer only inside forCaseDesk, and a pupil named only in a case is a record;
 *   the update      two typed committees of eight names give sixteen members and no account; three old complaints give
 *                   three cases and none for the committee; a school gets nothing;
 *   the seat        a seat with an account, confirmed, begun, its last day not past, not left;
 *   the files       a case's file is asked about first, a council's letter is no evidence, the code of conduct is the
 *                   whole college's, and a paper is taken only from whoever has just uploaded it;
 *   the contracts   the legal days, the complaint's state, the standing of a letter, a course's own table.
 *
 * src/lib/db.ts connects here as the APPLICATION'S role, under row security, as ta-decision-564-app-role.test.ts does; the
 * fixtures are written and read back by a second client as the owner. One ZZ college and one ZZ school of this suite's
 * own, removed at the end by their ids.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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

import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import * as c from "@edulink/contracts";
import { db } from "@/lib/db";
import { forCaseDesk, forTenant, inCaseDesk } from "@/lib/tenant-context";
import { countRecords, removeMembership } from "@/lib/membership";
import { committeeSeatsOf, sittingMembers } from "@/lib/committee-members";
import { caseFileFor } from "@/lib/cases/access";
import { takeOwnUpload, ticketForStored } from "@/lib/fresh-file";
import { authorizeFileRead } from "@/lib/files";
import { confidentialMinutes, NOT_EVIDENCE } from "@/lib/iqac-confidential";
import * as iqac from "@/lib/iqac";
import { addVisitItem, visitDetail } from "@/lib/peer-visits";
import { approvedSeats, keepApprovedSeats } from "@/lib/approval-seats";
import { neverReadWhy } from "@/lib/assistant/doors";
import type { ActiveContext } from "@/lib/session";

/** The transaction the product itself opens, its client typed as the product types it. */
const $tenantTransaction = <T,>(work: (tx: typeof db) => Promise<T>): Promise<T> => db.$tenantTransaction((raw) => work(raw as typeof db));
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gap-footing-${who.toLowerCase()}-${STAMP}@test.invalid`;
const ROLES = ["ADMIN", "PRINCIPAL", "IQAC", "HOD", "FACULTY", "LIBRARIAN", "STUDENT"] as const;
type Who = (typeof ROLES)[number] | "OTHER" | "SCHOOL_ADMIN";
const people = {} as Record<Who, { user: string; membership: string; school: string }>;
const users: string[] = [];
const ids = { college: "", school: "", department: "", programme: "", visit: "" };

const ctx = (who: Who): ActiveContext => ({
  sessionId: "test",
  membershipId: people[who].membership,
  schoolId: people[who].school,
  role: (who === "OTHER" ? "STUDENT" : who === "SCHOOL_ADMIN" ? "ADMIN" : who) as ActiveContext["role"],
  user: { id: people[who].user, name: "Test", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
/** As a request of this person binds the database: their school, themselves, and nothing wider. */
const as = <T,>(who: Who, work: () => Promise<T>) => forTenant({ schoolIds: [people[who].school], userId: people[who].user, joinCode: null, isSuperuser: false }, work);
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00+05:30`);
const newFile = () => `${randomUUID()}.pdf`;
const stored = (purpose: string, by: Who, title: string) => owner.iqacFile.create({ data: { schoolId: ids.college, fileId: newFile(), title, purpose, uploadedByUserId: people[by].user, uploadedByMembershipId: people[by].membership } });
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");

beforeAll(async () => {
  for (const [key, kind] of [["college", "COLLEGE"], ["school", "SCHOOL"]] as const) {
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap footing ${key} ${STAMP}`, slug: `zz-gap-footing-${key}-${STAMP}`, code: `ZGF${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind, isTestFixture: true, ...(kind === "COLLEGE" ? { streamsJson: JSON.stringify(["ENGINEERING"]) } : {}) } as never, select: { id: true } })).id;
  }
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids.college, module })) });
  for (const who of [...ROLES, "OTHER", "SCHOOL_ADMIN"] as Who[]) {
    const school = who === "SCHOOL_ADMIN" ? ids.school : ids.college;
    const user = (await owner.user.create({ data: { name: `ZZ Gap footing ${who}`, email: MAIL(who), prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
    users.push(user);
    const role = who === "OTHER" ? "STUDENT" : who === "SCHOOL_ADMIN" ? "ADMIN" : who;
    people[who] = { user, school, membership: (await owner.membership.create({ data: { userId: user, schoolId: school, role, status: "ACTIVE" }, select: { id: true } })).id };
  }
  ids.department = (await owner.department.create({ data: { schoolId: ids.college, name: "ZZ Computer", code: "ZZC", hodMembershipId: people.HOD.membership }, select: { id: true } })).id;
  ids.programme = (await owner.programme.create({ data: { schoolId: ids.college, departmentId: ids.department, name: "ZZ B.E. Computer", code: "ZZBE", level: "UG", durationYears: 4, intake: 60, regulator: "AICTE" }, select: { id: true } })).id;
  ids.visit = (await owner.peerTeamVisit.create({ data: { schoolId: ids.college, framework: "NAAC", year: 2026, title: "ZZ visit", fromDate: "2027-01-10", toDate: "2027-01-12", createdByUserId: people.IQAC.user }, select: { id: true } })).id;
}, 60_000);

afterAll(async () => {
  const schools = [ids.college, ids.school].filter(Boolean);
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

const newCase = (kind: string, reference: string, more: Record<string, unknown> = {}) => owner.caseFile.create({ data: { schoolId: ids.college, kind, reference, receivedAt: at("2026-07-01"), receivedHow: "PAPER", ...more } as never, select: { id: true } });

describe("the lock of the case desk", () => {
  it.skipIf(!ENV.appUser)("a case is found inside the case desk alone, in one query and in a transaction, whoever asks", async () => {
    const f = await newCase("HARASSMENT", "LOCK0001");
    const find = () => db.caseFile.findMany({ where: { id: f.id }, select: { id: true } });
    const inTx = () => $tenantTransaction((tx) => tx.caseFile.findMany({ where: { id: f.id }, select: { id: true } }));
    await as("PRINCIPAL", async () => {
      expect([await find(), await inTx()]).toEqual([[], []]);
      expect(await forCaseDesk(find)).toEqual([f]);
      expect(await forCaseDesk(inTx)).toEqual([f]);
      // Nothing of the flag is left on the connection for the next one.
      expect([await find(), await inTx()]).toEqual([[], []]);
    });
    expect(await as("SCHOOL_ADMIN", () => forCaseDesk(find))).toEqual([]);
    expect(inCaseDesk()).toBe(false);
  });

  it("a pupil named in a case and nowhere else is on record: they are not removed, and the flag comes down after the count", async () => {
    const f = await newCase("RAGGING", "LOCK0002", { parties: { create: { schoolId: ids.college, part: "COMPLAINED_OF", membershipId: people.OTHER.membership } } });
    await as("ADMIN", async () => {
      const after = await $tenantTransaction(async (tx) => {
        const n = await countRecords(tx, people.OTHER.membership);
        const flag = await tx.$queryRaw<{ v: string | null }[]>`SELECT current_setting('app.case_desk', true) AS v`;
        return { n, flag: flag[0]!.v, seen: await tx.caseFile.count({ where: { id: f.id } }) };
      });
      expect(after).toEqual({ n: 1, flag: "0", seen: ENV.appUser ? 0 : 1 });
      expect(await forCaseDesk(() => $tenantTransaction(async (tx) => { await countRecords(tx, people.OTHER.membership); return tx.caseFile.count({ where: { id: f.id } }); }))).toBe(1);
      expect(await removeMembership(ctx("ADMIN"), people.OTHER.membership)).toMatchObject({ ok: false });
    });
    expect(await owner.membership.count({ where: { id: people.OTHER.membership, leftAt: null } })).toBe(1);
  });
});

/** The update's own statements, read from the migration and held to one school, run and undone. */
async function dataStep<T>(schoolId: string, read: (tx: PrismaClient) => Promise<T>): Promise<T> {
  const sql = readFileSync(join(process.cwd(), "prisma/migrations/20261224100000_approvals_cases_marks_report/migration.sql"), "utf8");
  const statements = sql.split(/;\s*\n/).map((s) => s.replace(/^\s*--.*$/gm, "").trim()).filter((s) => /^INSERT INTO "(CommitteeMember|CaseFile|CaseParty)"/.test(s));
  expect(statements.map((s) => /"(\w+)"/.exec(s)![1])).toEqual(["CommitteeMember", "CaseFile", "CaseParty"]);
  const only = [`${statements[0]} AND c."schoolId" = '${schoolId}'`, `${statements[1]} AND g."schoolId" = '${schoolId}'`, `${statements[2]} WHERE f."schoolId" = '${schoolId}'`];
  let out: T | undefined;
  const undo = new Error("undone");
  await owner.$transaction(async (tx) => {
    await tx.$executeRaw`DELETE FROM "CaseFile" WHERE "schoolId" = ${schoolId}`;
    for (const s of only) await tx.$executeRawUnsafe(s);
    out = await read(tx as PrismaClient);
    throw undo;
  }).catch((e) => { if (e !== undo) throw e; });
  return out as T;
}

describe("the update of what a college already holds", () => {
  it("two committees of eight names give sixteen members, no account and no confirmation; the student council keeps its own list", async () => {
    const names = (k: string) => JSON.stringify(Array.from({ length: 8 }, (_, i) => ({ name: `ZZ ${k} ${i + 1}`, role: i === 0 ? "Chair" : "Member", membershipId: people.FACULTY.membership })));
    for (const kind of ["ICC", "ANTI_RAGGING", "STUDENT_COUNCIL"]) await owner.committee.create({ data: { schoolId: ids.college, kind, name: `ZZ old ${kind}`, membersJson: names(kind) } });
    const rows = await dataStep(ids.college, (tx) => tx.committeeMember.findMany({ where: { schoolId: ids.college }, select: { id: true, name: true, role: true, seat: true, membershipId: true, confirmedAt: true, joinedOn: true, committee: { select: { kind: true } } } }));
    expect(rows).toHaveLength(16);
    expect(rows.filter((r) => r.membershipId || r.confirmedAt || r.joinedOn || r.seat !== "MEMBER" || r.committee.kind === "STUDENT_COUNCIL")).toEqual([]);
    expect(rows.find((r) => r.name === "ZZ ICC 1")).toMatchObject({ role: "Chair", committee: { kind: "ICC" } });
    for (const r of rows) expect(r.id).toMatch(/^c[a-z0-9]{20,}$/);
    await owner.committee.deleteMany({ where: { schoolId: ids.college } });
  });

  it("three old complaints of the two kinds give three cases, each unanswered as to whom it is about; a decided one is closed; one of another kind gives none", async () => {
    const complaint = (kind: string, status: string, resolvedAt: Date | null) => owner.grievance.create({ data: { schoolId: ids.college, byMembershipId: people.STUDENT.membership, kind, committeeKind: kind === "FEES" ? "GRIEVANCE" : kind === "RAGGING" ? "ANTI_RAGGING" : "ICC", text: "ZZ an old complaint", status, filedAt: at("2026-05-04"), dueOn: "2026-05-11", resolvedAt } });
    const [open, decided, appealed] = [await complaint("HARASSMENT", "OPEN", null), await complaint("RAGGING", "RESOLVED", at("2026-05-09")), await complaint("RAGGING", "ESCALATED", null)];
    await complaint("FEES", "OPEN", null);
    const cases = await dataStep(ids.college, (tx) => tx.caseFile.findMany({ where: { schoolId: ids.college }, include: { parties: true, steps: true } }));
    const of = (id: string) => cases.find((f) => f.grievanceId === id)!;
    expect(cases).toHaveLength(3);
    expect(of(open.id)).toMatchObject({ kind: "HARASSMENT", receivedAt: at("2026-05-04"), receivedHow: "APP", findingCode: null, closedAt: null });
    expect(of(decided.id)).toMatchObject({ kind: "RAGGING", findingCode: "NOT_RECORDED", closedAt: at("2026-05-09") });
    expect(of(appealed.id)).toMatchObject({ findingCode: null, closedAt: null });
    for (const f of cases) {
      expect(f).toMatchObject({ aboutAnsweredAt: null, steps: [], parties: [{ part: "COMPLAINANT", membershipId: people.STUDENT.membership }] });
      expect(f.reference).toMatch(c.CASE_REFERENCE_PATTERN);
    }
    await owner.grievance.deleteMany({ where: { schoolId: ids.college } });
  });

  it("a school gets neither members nor cases", async () => {
    await owner.committee.create({ data: { schoolId: ids.school, kind: "ICC", name: "ZZ", membersJson: JSON.stringify([{ name: "ZZ One", role: "", membershipId: null }]) } });
    await owner.grievance.create({ data: { schoolId: ids.school, byMembershipId: people.SCHOOL_ADMIN.membership, kind: "RAGGING", committeeKind: "ANTI_RAGGING", text: "ZZ", filedAt: at("2026-05-04"), dueOn: "2026-05-11" } });
    expect(await dataStep(ids.school, async (tx) => [await tx.committeeMember.count({ where: { schoolId: ids.school } }), await tx.caseFile.count({ where: { schoolId: ids.school } })])).toEqual([0, 0]);
  });
});

describe("who sits on a committee", () => {
  const seat = (kind: string, who: Who | null, more: Record<string, unknown>) =>
    owner.committeeMember.create({ data: { school: { connect: { id: ids.college } }, name: `ZZ ${who ?? "Outsider"}`, seat: "TEACHER", committee: { create: { schoolId: ids.college, kind, name: `ZZ ${kind} ${randomUUID().slice(0, 6)}` } }, ...(who ? { member: { connect: { id: people[who].membership } } } : {}), confirmedAt: at("2026-06-01"), confirmedByUserId: people.PRINCIPAL.user, ...more } as never, select: { id: true } });
  const seats = (who: Who, now: Date) => as(who, () => committeeSeatsOf({ schoolId: ids.college, membershipId: people[who].membership }, now));

  it("the seat opens on its first day, ends the day after its last, and to the minute for whoever leaves", async () => {
    await seat("ICC", "FACULTY", { joinedOn: "2026-07-01", termEndsOn: "2026-08-31", leftAt: null });
    expect(await seats("FACULTY", at("2026-06-30", "23:59"))).toEqual([]);
    expect(await seats("FACULTY", at("2026-07-01", "00:01"))).toEqual(["ICC"]);
    expect(await seats("FACULTY", at("2026-08-31", "23:59"))).toEqual(["ICC"]);
    expect(await seats("FACULTY", at("2026-09-01", "00:01"))).toEqual([]);
    await seat("ANTI_RAGGING", "LIBRARIAN", { leftAt: at("2026-08-14", "15:00") });
    expect(await seats("LIBRARIAN", at("2026-08-14", "14:59"))).toEqual(["ANTI_RAGGING"]);
    expect(await seats("LIBRARIAN", at("2026-08-14", "15:00"))).toEqual([]);
    expect(await seats("LIBRARIAN", at("2026-08-14", "15:01"))).toEqual([]);
  });

  it("an unconfirmed seat, a typed name, a committee of another kind, a suspended account, one that has left the college and another college's desk open nothing", async () => {
    await seat("ICC", "HOD", { confirmedAt: null, confirmedByUserId: null });
    await seat("ICC", null, {});
    await seat("GRIEVANCE", "IQAC", {});
    const now = at("2026-07-20");
    expect([await seats("HOD", now), await seats("IQAC", now), await seats("STUDENT", now)]).toEqual([[], [], []]);
    expect((await as("PRINCIPAL", () => sittingMembers(ids.college, "ICC", now))).map((m) => m.membershipId)).toEqual([people.FACULTY.membership]);
    expect((await as("PRINCIPAL", () => sittingMembers(ids.college, "ICC", now)))[0]).toMatchObject({ userId: people.FACULTY.user, name: "ZZ FACULTY", seat: "TEACHER", termEndsOn: "2026-08-31" });
    if (ENV.appUser) expect(await as("SCHOOL_ADMIN", () => sittingMembers(ids.college, "ICC", now))).toEqual([]);
    await owner.membership.update({ where: { id: people.FACULTY.membership }, data: { status: "SUSPENDED" } });
    expect(await seats("FACULTY", now)).toEqual([]);
    // Whoever has left the college keeps the status ACTIVE and gets a leftAt (recordDeparture): the seat goes with them.
    await owner.membership.update({ where: { id: people.FACULTY.membership }, data: { status: "ACTIVE", leftAt: at("2026-07-19") } });
    expect(await seats("FACULTY", now)).toEqual([]);
    expect(await as("PRINCIPAL", () => sittingMembers(ids.college, "ICC", now))).toEqual([]);
    await owner.membership.update({ where: { id: people.FACULTY.membership }, data: { leftAt: null } });
    expect(await seats("FACULTY", now)).toEqual(["ICC"]);
  });
});

describe("stored files", () => {
  const opens = async (who: Who, fileId: string) => (await as(who, () => authorizeFileRead(fileId, ctx(who)))).allowed;
  const readers = async (fileId: string) => {
    const out: string[] = [];
    for (const who of ROLES) if (await opens(who, fileId)) out.push(who);
    return out;
  };

  it("a case step's paper opens for the head and the office where the committee cannot act, not for the member who sent it; every other file is no case's file", async () => {
    const paper = newFile();
    const f = await newCase("HARASSMENT", "FILE0001", { steps: { create: { schoolId: ids.college, code: "REPLY", at: at("2026-07-10"), fileId: paper, byUserId: people.FACULTY.user } } });
    // Were it registered as the quality cell's too, the uploader's rule would have opened it.
    await owner.iqacFile.create({ data: { schoolId: ids.college, fileId: paper, title: "ZZ", purpose: "EVIDENCE", uploadedByUserId: people.FACULTY.user } as never });
    expect(await as("FACULTY", () => caseFileFor(paper, ctx("FACULTY")))).toBe("NO");
    // Since the case desk's own rule was written (lib/cases/access.ts): nobody has said yet whom this case is about.
    expect(await readers(paper)).toEqual(["ADMIN", "PRINCIPAL"]);
    expect(await as("PRINCIPAL", () => authorizeFileRead(paper, null))).toEqual({ allowed: false, reason: "unauthenticated" });
    expect(await as("FACULTY", () => caseFileFor(newFile(), ctx("FACULTY")))).toBe("NOT_A_CASE_FILE");
    await owner.iqacFile.deleteMany({ where: { fileId: paper } });
    await owner.caseFile.delete({ where: { id: f.id } });
  });

  it("a complaint's attachment opens as before; a council's letter for the office, the head, the coordinator and its uploader; the code of conduct for the whole college", async () => {
    const attachment = await stored("GRIEVANCE", "STUDENT", "RAGGING");
    expect(await readers(attachment.fileId)).toEqual(["ADMIN", "PRINCIPAL", "STUDENT"]);
    const letter = await stored("APPROVAL", "ADMIN", "ZZ letter");
    expect(await readers(letter.fileId)).toEqual(["ADMIN", "PRINCIPAL", "IQAC"]);
    const reply = await stored("APPROVAL", "LIBRARIAN", "ZZ reply");
    expect(await readers(reply.fileId)).toEqual(["ADMIN", "PRINCIPAL", "IQAC", "LIBRARIAN"]);
    const code = newFile();
    await owner.conductCode.create({ data: { schoolId: ids.college, version: 1, firstDay: "2026-07-01", fileId: code, createdByUserId: people.ADMIN.user } });
    expect(await readers(code)).toEqual([...ROLES]);
    for (const file of [letter.fileId, attachment.fileId, code]) expect(await opens("SCHOOL_ADMIN", file)).toBe(false);
  });

  it("neither a complaint's attachment nor a council's letter is evidence: not listed, not cited, not put before a visiting team", async () => {
    expect(NOT_EVIDENCE).toEqual(["GRIEVANCE", "APPROVAL", "ROOM"]);
    const [letter, minutes] = [await stored("APPROVAL", "ADMIN", "ZZ show-cause notice"), await stored("EVIDENCE", "ADMIN", "ZZ evidence")];
    await as("IQAC", async () => {
      const listed = (await iqac.listEvidence(ctx("IQAC"))).items.map((f) => f.title);
      expect(listed).toContain("ZZ evidence");
      expect(listed.filter((t) => /letter|reply|show-cause|RAGGING/.test(t))).toEqual([]);
      const line = (linkId: string) => ({ kind: "EVIDENCE" as const, criterion: "1", title: "ZZ", linkKind: "FILE" as const, linkId, url: "" });
      expect(await refusal(addVisitItem(ctx("IQAC"), ids.visit, line(letter.id) as never))).toBe("peerVisit.refuseLink");
      expect(await refusal(addVisitItem(ctx("IQAC"), ids.visit, line(minutes.id) as never))).toBe("taken");
      const picker = JSON.stringify(await visitDetail(ctx("IQAC"), ids.visit));
      expect(picker).toContain("ZZ evidence");
      expect(picker).not.toContain("show-cause");
      expect(await confidentialMinutes(ids.college)).toEqual(new Set());
    });
  });

  it("a paper is taken only from whoever has just uploaded it, and once", async () => {
    const who = { schoolId: ids.college, userId: people.LIBRARIAN.user, membershipId: people.LIBRARIAN.membership };
    const mine = () => ticketForStored(who.userId, { fileId: newFile(), mime: "application/pdf", size: 10 });
    await as("LIBRARIAN", async () => {
      const [fresh, others, held] = [await mine(), await ticketForStored(people.FACULTY.user, { fileId: newFile(), mime: "application/pdf", size: 10 }), await stored("APPROVAL", "LIBRARIAN", "ZZ held already")];
      for (const fileId of [others, held.fileId, newFile()]) expect(await refusal(takeOwnUpload(who, fileId))).toBe("iqac.refuseFile");
      // The step the quality cell uses goes on taking a file the college holds: this is why the new one is needed.
      expect(await iqac.spendFile({ ...who, role: "LIBRARIAN" }, held.fileId, "GRIEVANCE", "ZZ")).toBe(held.fileId);
      // A refusal further on in the same transaction leaves the ticket unspent.
      await $tenantTransaction(async (tx) => { await takeOwnUpload(who, fresh, null, tx); throw new Error("later"); }).catch(() => undefined);
      expect(await takeOwnUpload(who, fresh)).toBe(fresh);
      expect(await refusal(takeOwnUpload(who, fresh))).toBe("iqac.refuseFile");
      expect(await owner.iqacFile.count({ where: { fileId: fresh } })).toBe(0);
      const kept = await takeOwnUpload(who, await mine(), { purpose: c.APPROVAL_FILE_PURPOSE, title: "ZZ my reply" });
      expect(await owner.iqacFile.findUnique({ where: { fileId: kept } })).toMatchObject({ purpose: "APPROVAL", uploadedByUserId: who.userId, schoolId: ids.college });
    });
  });
});

describe("what stands on the ground already", () => {
  it("a complaint on paper from somebody with no account is read and answered at the desk", async () => {
    const g = await owner.grievance.create({ data: { schoolId: ids.college, byMembershipId: null, kind: "HOSTEL", committeeKind: "GRIEVANCE", text: "ZZ on paper", filedAt: at("2026-07-01"), dueOn: "2026-07-18" } });
    // Harassment is worked in its case since 24 Dec 2026: the desk shows that it exists and no word, whoever asks.
    const apart = await owner.grievance.create({ data: { schoolId: ids.college, byMembershipId: null, kind: "HARASSMENT", committeeKind: "ICC", text: "ZZ for the committee", filedAt: at("2026-07-01"), dueOn: "2026-09-29" } });
    await as("ADMIN", async () => {
      const row = (await iqac.grievanceDesk(ctx("ADMIN"), "2026-07")).items.find((x) => x.id === g.id)!;
      expect(row).toMatchObject({ by: "Complaint on paper", text: "ZZ on paper" });
      expect(c.grievanceDeskSchema.safeParse(await iqac.grievanceDesk(ctx("ADMIN"), "2026-07")).success).toBe(true);
      const acted = await iqac.actOnGrievance(ctx("ADMIN"), g.id, { action: "ACKNOWLEDGE", note: "ZZ" });
      expect(acted.items.find((x) => x.id === g.id)!.status).toBe("ACKNOWLEDGED");
    });
    for (const role of ["IQAC", "ADMIN"] as const) {
      const held = (await as(role, () => iqac.grievanceDesk(ctx(role), "2026-07"))).items.find((x) => x.id === apart.id)!;
      expect(held).toMatchObject({ by: "Name withheld", fileId: null });
      expect(JSON.stringify(held)).not.toContain("ZZ for the committee");
    }
    expect(await as("ADMIN", () => refusal(iqac.actOnGrievance(ctx("ADMIN"), apart.id, { action: "ACKNOWLEDGE", note: "ZZ" })))).toBe("voiceCase.refuseDesk");
    await owner.caseFile.deleteMany({ where: { schoolId: ids.college, grievanceId: apart.id } });
    await owner.grievance.deleteMany({ where: { id: { in: [g.id, apart.id] } } });
  });

  it("the seats of a year read as before, and say that the number is the typed one", async () => {
    await as("ADMIN", async () => {
      const programme = { id: ids.programme, intake: 60 };
      expect((await approvedSeats(ids.college))(programme, 2026)).toEqual({ seats: 60, letter: null, letterOn: null, typed: false, from: "typed", approvalId: null, body: null, missing: expect.arrayContaining(["UNIVERSITY"]), given: [] });
      await $tenantTransaction((tx) => keepApprovedSeats(tx, { schoolId: ids.college, userId: people.ADMIN.user, programmeId: ids.programme }, [{ year: 2025, seats: 120, letter: "F.No. 1", letterOn: "2025-04-30" }]));
      const seatsIn = await approvedSeats(ids.college);
      expect(seatsIn(programme, 2025)).toMatchObject({ seats: 120, letter: "F.No. 1", typed: true, from: "typed" });
      expect(seatsIn(programme, 2027)).toMatchObject({ seats: 120, letter: null, typed: false, from: "typed" });
    });
  });

  it("no door of the new desks is ever read for the assistant", () => {
    for (const path of ["cases", "cases/x/orders", "conduct", "committees/x/members", "approvals", "approvals/points", "my-points"])
      expect(neverReadWhy({ method: "GET", path: `/api/v1/${path}`, summary: "x", access: ["ADMIN"] } as never), path).toMatch(/never handed to the model/);
    expect(neverReadWhy({ method: "GET", path: "/api/v1/voice/cases", summary: "x", access: ["STUDENT"] } as never)).not.toBeNull();
  });
});

/* ------------------------------------------------------------ the contracts */

const step = (code: string, day: string, time = "10:00", struckAt: Date | null = null) => ({ code, at: at(day, time), struckAt });
const due = (days: c.CaseDay[], code: string) => days.find((d) => d.code === code)?.dueOn;

describe("the legal days of a case (caseDays)", () => {
  const harassment = { kind: "HARASSMENT", receivedAt: at("2026-07-01"), incidentOn: "2026-03-10" };

  it("a harassment complaint of 1 July: copy by the 8th, the inquiry by 29 September, and each day from the step it runs from", () => {
    const bare = c.caseDays(harassment, []);
    expect(bare.map((d) => [d.code, d.dueOn])).toEqual([["COMPLAINT", "2026-06-10"], ["COPY", "2026-07-08"], ["COMPLAINT_WITH_REASONS", "2026-09-10"], ["INQUIRY", "2026-09-29"]]);
    const steps = [step("COPY_SENT", "2026-07-06"), step("COPY_RECEIVED", "2026-07-06"), step("INQUIRY_ENDED", "2026-09-18"), step("REPORT", "2026-09-22"), step("REPORT_SENT", "2026-09-24"), step("SHOW_CAUSE", "2026-10-12")];
    const days = c.caseDays(harassment, steps);
    expect([due(days, "REPLY"), due(days, "REPORT"), due(days, "COLLEGE"), due(days, "APPEAL"), due(days, "EMPLOYEE_APPEAL"), due(days, "ANSWER")]).toEqual(["2026-07-16", "2026-09-28", "2026-10-24", "2026-10-22", "2026-12-21", "2026-10-22"]);
    expect(c.nextCaseDay(days)).toMatchObject({ code: "COLLEGE", dueOn: "2026-10-24" });
    // An appeal takes the college's thirty days away; a step struck out counts for nothing.
    expect(due(c.caseDays(harassment, [...steps, step("APPEAL", "2026-10-10")]), "COLLEGE")).toBeUndefined();
    expect(due(c.caseDays(harassment, [step("INQUIRY_ENDED", "2026-09-18", "10:00", at("2026-09-19"))]), "REPORT")).toBeUndefined();
  });

  it("an inquiry that ended in time is late on no later day, one still open is late from the day after, and a party's right is never late", () => {
    const inquiry = (steps: ReturnType<typeof step>[], day: string) => c.caseDayLate(c.caseDays(harassment, steps).find((d) => d.code === "INQUIRY")!, at(day));
    expect([inquiry([], "2026-09-29"), inquiry([], "2026-09-30"), inquiry([step("INQUIRY_ENDED", "2026-09-18")], "2026-09-30"), inquiry([step("INQUIRY_ENDED", "2026-10-02")], "2026-10-03")]).toEqual([false, true, false, true]);
    const reply = c.caseDays(harassment, [step("COPY_RECEIVED", "2026-07-06")]).find((d) => d.code === "REPLY")!;
    expect(c.caseDayLate(reply, at("2026-12-01"))).toBe(false);
    expect([c.complaintTiming("2026-03-10", "2026-06-10"), c.complaintTiming("2026-03-10", "2026-06-11"), c.complaintTiming("2026-03-10", "2026-09-10"), c.complaintTiming("2026-03-10", "2026-09-11")]).toEqual(["IN_TIME", "WITH_REASONS", "WITH_REASONS", "AFTER"]);
    // 30 November and three months is the last of February.
    expect([c.complaintTiming("2026-11-30", "2027-02-28"), c.complaintTiming("2026-11-30", "2027-03-01")]).toEqual(["IN_TIME", "WITH_REASONS"]);
  });

  it("ragging of 1 July at 10.15: the police by 2 July at 10.15, to the minute, and the inquiry by the 8th", () => {
    const ragging = { kind: "RAGGING", receivedAt: at("2026-07-01", "10:15") };
    const police = (steps: ReturnType<typeof step>[]) => c.caseDays(ragging, steps).find((d) => d.code === "POLICE")!;
    expect(police([])).toMatchObject({ dueOn: "2026-07-02", dueAt: at("2026-07-02", "10:15").toISOString() });
    expect(due(c.caseDays(ragging, []), "INQUIRY")).toBe("2026-07-08");
    expect([c.caseDayLate(police([]), at("2026-07-02", "10:15")), c.caseDayLate(police([]), at("2026-07-02", "10:16")), c.caseDayLate(police([step("NO_CRIME_SHOWN", "2026-07-01", "18:00")]), at("2026-07-09")), c.caseDayLate(police([step("POLICE_REPORT", "2026-07-02", "10:16")]), at("2026-07-09"))]).toEqual([false, true, false, true]);
    // Received at 23.30 in India, which is the same day there and the day before in no other reading.
    expect(due(c.caseDays({ kind: "RAGGING", receivedAt: at("2026-07-01", "00:30") }, []), "INQUIRY")).toBe("2026-07-08");
    expect(c.caseDays({ ...ragging, closedAt: at("2026-07-20") }, [])).toEqual([]);
    expect(c.caseDays({ kind: "DISCIPLINE", receivedAt: at("2026-07-01") }, [step("SHOW_CAUSE", "2026-07-02")])).toEqual([]);
    expect([c.waitsForPolice(true, []), c.waitsForPolice(true, [step("POLICE_REPORT", "2026-07-02")]), c.waitsForPolice(false, [])]).toEqual([true, false, false]);
  });
});

describe("the state of a complaint (complaintState) and the actions", () => {
  it("open, acknowledged by the copy or the inquiry, resolved by the final order, escalated on an appeal and resolved by its result", () => {
    const relief = [{ actionCode: "RELIEF_SEPARATE", state: "APPROVED" }];
    const order = [{ actionCode: "CAMPUS_BARRED", state: "APPROVED" }];
    const begun = [step("COPY_SENT", "2026-07-06")];
    const appeal = [...begun, step("APPEAL", "2026-10-10")];
    const result = [...appeal, step("APPEAL_RESULT", "2026-10-30")];
    expect([c.complaintState([], []), c.complaintState([step("NOTE", "2026-07-02")], relief), c.complaintState(begun, relief), c.complaintState(begun, [{ actionCode: "EXPELLED", state: "PROPOSED" }]), c.complaintState(begun, order), c.complaintState(appeal, order), c.complaintState(result, order), c.complaintState([...result, step("APPEAL", "2026-11-05")], order)]).toEqual(["OPEN", "OPEN", "ACKNOWLEDGED", "ACKNOWLEDGED", "RESOLVED", "ESCALATED", "RESOLVED", "ESCALATED"]);
    expect([c.complaintState(begun, [], "PROVED"), c.complaintState(begun, [], "NOT_PROVED"), c.complaintState(begun, [{ actionCode: "EXPELLED", state: "REFUSED" }]), c.complaintState([step("COPY_SENT", "2026-07-06", "10:00", at("2026-07-07"))], [])]).toEqual(["ACKNOWLEDGED", "RESOLVED", "ACKNOWLEDGED", "OPEN"]);
  });

  it("ragging takes the nine punishments of the rule and no other, and each action, step and finding is said once", () => {
    expect(c.caseActionsFor("RAGGING", "STUDENT")).toHaveLength(9);
    expect(c.caseActionsFor("RAGGING", "STUDENT").includes("EXPULSION")).toBe(false);
    expect(c.caseActionsFor("RAGGING", "EMPLOYEE")).toEqual([]);
    for (const list of [c.CASE_STEPS, c.CASE_FINDINGS, c.COMMITTEE_SEAT_CODES, c.caseActionSchema.options]) expect(new Set(list).size).toBe(list.length);
    expect(c.caseOrderDecideSchema.safeParse({ approve: false, inNameOf: "PRINCIPAL" }).success).toBe(false);
    expect(c.caseAboutSchema.safeParse({}).success).toBe(false);
    expect(c.caseAboutSchema.safeParse({ noneOfThese: true }).success).toBe(true);
    expect(c.caseFindingSaveSchema.safeParse({ finding: "NOT_RECORDED" }).success).toBe(false);
  });
});

describe("the letters (approvals.ts)", () => {
  const letter = (more: Partial<c.ApprovalLetter>): c.ApprovalLetter => ({ id: "one", kind: "COUNCIL_YEARLY", body: "AICTE", state: "GRANTED", letterDate: "2026-04-28", appliedOn: null, fromSession: 2026, toSession: 2028, validUntil: null, ...more });

  it("the reminder days of a certificate that ends on 31 March 2027, and of a point due in January", () => {
    expect(c.reminderDays(c.APPROVAL_REMINDERS.FIRE_SAFETY, "2027-03-31")).toEqual(["2026-10-02", "2027-01-30", "2027-03-17", "2027-04-01"]);
    expect([c.suggestedLastDay("QUESTION", "NAAC", "2027-01-05"), c.suggestedLastDay("SHOW_CAUSE", "AICTE", "2027-02-01"), c.suggestedLastDay("CONDITION", "AICTE", "2027-02-01")]).toEqual(["2027-01-20", "2027-03-03", null]);
  });

  it("a letter for 2026-27 to 2028-29 stands for those sessions, and not for the next", () => {
    const standing = (session: number) => c.approvalStanding([letter({})], "COUNCIL_YEARLY", "AICTE", session, "2026-12-23").standing;
    expect([standing(2026), standing(2028), standing(2029), standing(2025)]).toEqual(["IN_FORCE", "IN_FORCE", "NOT_ON_FILE", "NOT_ON_FILE"]);
    expect(c.approvalStanding([], "COUNCIL_YEARLY", "AICTE", 2026, "2026-12-23").standing).toBe("NOT_ON_FILE");
    expect(c.approvalStanding([letter({ kind: "FIRE_SAFETY", body: "FIRE_SERVICE", validUntil: "2019-03-31", fromSession: null, toSession: null })], "FIRE_SAFETY", "FIRE_SERVICE", 2026, "2026-12-23").standing).toBe("ENDED");
  });
});

describe("a course's own table (marks-plan.ts), and what an installed phone sends", () => {
  it("refuses a table by which a student below the lowest passing grade would pass, and takes one that asks more", () => {
    const rules = { minPercentPerCourse: 40, gradingTable: [{ grade: "O", minPercent: 90, points: 10 }, { grade: "P", minPercent: 40, points: 4 }, { grade: "F", minPercent: 0, points: 0 }] };
    const plan = (percent: number) => c.marksPlanSchema.parse({ parts: [{ key: "ESE", name: "Theory", short: "TH", kind: "WRITTEN", head: "T", givenBy: "EXAMINATION", max: 70, minPercent: percent }, { key: "IA", name: "Internal", short: "IA", kind: "TERM_WORK", head: "T", givenBy: "COLLEGE", max: 30, minPercent: percent }], heads: [{ key: "T", name: "Theory", minPercent: percent }], minPercent: percent, resit: "PARTS" });
    expect([c.marksPlanBelowGrades(plan(30), rules), c.marksPlanBelowGrades(plan(40), rules), c.marksPlanBelowGrades(plan(50), rules)]).toEqual([true, false, false]);
  });

  it("every new field is one an older phone may leave out and an older answer may lack", () => {
    expect(c.grievanceFileSchema.safeParse({ kind: "RAGGING", text: "ZZ a complaint of ten letters" }).success).toBe(true);
    expect(c.examMarksEntrySchema.safeParse({ courseId: "cabcdefghijklmnopqrstuv", entries: [{ studentMembershipId: "cabcdefghijklmnopqrstuv", marks: 40 }] }).success).toBe(true);
    expect(c.filingFiledSchema.parse({})).toEqual({ fileId: null });
    expect(c.passingRulesSchema.safeParse({ minPercentPerCourse: 40, atktLimit: 3, totalCredits: 160, internalMax: 30, externalMax: 70, minTermCredits: 0, maxTermCredits: 30 }).success).toBe(true);
    expect(c.nbaInsightsQuerySchema.parse({ year: "2026" })).toEqual({ year: 2026 });
    expect([c.visitNbaCriteria({}).length, c.visitNbaCriteria({ programmeId: "x" })]).toEqual([10, ["1", "2", "3", "4", "5", "6", "7", "8", "9"]]);
  });
});
