/**
 * The sample colleges and what the audit holds of them (24 December 2026).
 *
 *   samples  scripts/zz-approvals.ts and scripts/zz-cases.ts give a college its letters, their points, the members of its
 *            committees, a case of each kind and a signed code of conduct, through the product's own functions; a second
 *            run writes nothing; and only the seats that the principal confirmed open a case.
 *   audit    each rule of tests/data-audit-approvals-cases.ts passes on those samples, and names the row that breaks it.
 *
 * Two scratch ZZ colleges of this suite's own, removed at the end by their ids.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { approvedSeats } from "@/lib/approval-seats";
import { caseDetail, caseList } from "@/lib/cases/work";
import { listCommittees } from "@/lib/iqac";
import { buildFiling } from "@/lib/iqac-filings";
import { forCaseDesk } from "@/lib/tenant-context";
import { actorOf, dayFromNow, passed } from "../scripts/at-a-desk";
import { buildSampleLetters, buildSamplePoints } from "../scripts/zz-approvals";
import { sampleCases, sampleCommittee, sampleConduct, type SampleMember } from "../scripts/zz-cases";
import { APPROVAL_AND_CASE_RULES, type Read } from "./data-audit-approvals-cases";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

// The owner's connection, as the audit and the scripts have (tests/setup.ts).
const db = new PrismaClient();
const STAMP = Date.now();
const YEAR = 2026;
const ROLE = { office: "ADMIN", principal: "PRINCIPAL", iqac: "IQAC", hod: "HOD", f1: "FACULTY", f2: "FACULTY", accounts: "ACCOUNTS", librarian: "LIBRARIAN", s1: "STUDENT", s2: "STUDENT", s3: "STUDENT", s4: "STUDENT" } as const;
type Who = keyof typeof ROLE;
const who = {} as Record<Who, { user: string; id: string; name: string }>;
const users: string[] = [];
const schools: string[] = [];
const ids = { college: "", other: "", ugc: "", aicte: "", arc: "", icc: "" };
const sample = () => ({ schoolId: ids.college, year: YEAR, mark: "ZZ ", office: who.office.id, principal: who.principal.id });
const member = (key: Who, seat: SampleMember["seat"], more: Partial<SampleMember> = {}): SampleMember => ({ name: who[key].name, role: "", membershipId: who[key].id, seat, ...more });

/** One whole run, in the order of the scripts. */
async function build() {
  const s = sample();
  const letters = await buildSampleLetters(db, s);
  await sampleCommittee(db, s, { kind: "GRIEVANCE", name: "ZZ Grievance Cell", members: [{ name: who.f1.name, role: "Chair", membershipId: who.f1.id }, { name: "ZZ A student", role: "Student", membershipId: null }] });
  ids.arc = await sampleCommittee(db, s, { id: ids.arc, kind: "ANTI_RAGGING", name: "ZZ Anti-ragging Committee", members: [member("principal", "HEAD"), member("f2", "TEACHER"), { name: "ZZ A parent", role: "", membershipId: null, seat: "PARENT" }] });
  ids.icc = await sampleCommittee(db, s, { kind: "ICC", name: "ZZ Internal Committee", members: [member("f1", "PRESIDING"), member("iqac", "TEACHER"), member("accounts", "NON_TEACHING"), member("librarian", "NON_TEACHING", { waits: true }), { name: "ZZ Adv Outside", role: "", membershipId: null, seat: "OUTSIDE" }] });
  const cases = await sampleCases(db, s, { ragging: { by: who.f2.id, complainant: who.s1.id, about: who.s2.id, crime: true }, harassment: { by: who.f1.id, complainant: who.s3.id, about: who.s2.id, settled: false }, discipline: { student: who.s4.id } });
  const signed = await sampleConduct(db, s, { inTheApp: [who.s1.id, who.s2.id], onPaper: [who.s3.id] });
  const points = await buildSamplePoints(db, { ...s, library: who.librarian.id, staffing: who.hod.id, iqac: who.iqac.id });
  return { letters, cases, signed, points };
}
/** Every row the builders may write, with what it says; the notices and the log are counted. */
async function rows() {
  const where = { schoolId: ids.college };
  const by = { orderBy: { id: "asc" as const }, where };
  return JSON.parse(JSON.stringify(await Promise.all([
    db.collegeApproval.findMany(by), db.collegeApprovalSeat.findMany(by), db.collegeApprovalPoint.findMany(by), db.committee.findMany(by), db.committeeMember.findMany(by), db.grievance.findMany(by),
    db.caseFile.findMany(by), db.caseParty.findMany(by), db.caseStep.findMany(by), db.caseOrder.findMany(by), db.caseRead.count({ where }), db.conductCode.findMany(by), db.conductDeclaration.findMany(by),
    db.notification.count({ where: { userId: { in: users } } }), db.auditLog.count({ where }),
  ]))) as unknown[];
}

beforeAll(async () => {
  for (const key of ["college", "other"] as const) {
    ids[key] = (await db.school.create({ data: { name: `ZZ Gap samples ${key} ${STAMP}`, slug: `zz-gap-samples-${key}-${STAMP}`, code: `ZGS${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-samples-${key}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]);
    await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "LIBRARY"].map((module) => ({ schoolId: ids[key], module })) });
  }
  for (const key of Object.keys(ROLE) as Who[]) {
    const name = `ZZ Samples ${key}`;
    const user = (await db.user.create({ data: { name, email: `zz-gap-samples-${key}-${STAMP}@test.invalid`, prefs: "{}", ...(ROLE[key] === "STUDENT" ? { birthdate: new Date("2004-08-15") } : {}) }, select: { id: true } })).id;
    users.push(user);
    who[key] = { user, name, id: (await db.membership.create({ data: { userId: user, schoolId: ids.college, role: ROLE[key], status: "ACTIVE" }, select: { id: true } })).id };
  }
  const department = (await db.department.create({ data: { schoolId: ids.college, code: "SAM", name: "ZZ Samples", hodMembershipId: who.hod.id }, select: { id: true } })).id;
  const course = async (code: string, regulator: string, intake: number) => (await db.programme.create({ data: { schoolId: ids.college, departmentId: department, code, name: `ZZ ${code}`, level: "UG", durationYears: 3, intake, regulator }, select: { id: true } })).id;
  ids.ugc = await course("BSC", "UGC", 60);
  ids.aicte = await course("BBA", "AICTE", 120);
  // A list from before the case desk: one name that answers to a colleague of the sample, one that answers to nobody.
  ids.arc = `zzgapsamples${STAMP}arc`;
  const old = [{ name: who.f2.name, role: "Squad" }, { name: "ZZ Office", role: "Member" }];
  await db.committee.create({ data: { id: ids.arc, schoolId: ids.college, kind: "ANTI_RAGGING", name: "ZZ Anti-ragging Committee", membersJson: JSON.stringify(old) } });
  await db.committeeMember.createMany({ data: old.map((m) => ({ schoolId: ids.college, committeeId: ids.arc, ...m })) });
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  for (const id of schools) await db.school.delete({ where: { id } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("samples: a college gets its letters, points, members, cases and code", () => {
  it("one run makes them all, and a second writes nothing", async () => {
    expect(await build()).toEqual({ letters: 5, cases: 3, signed: 3, points: 2 });
    const first = await rows();
    expect(await build()).toEqual({ letters: 0, cases: 0, signed: 0, points: 0 });
    expect(await rows()).toEqual(first);
  }, 60_000);

  it("the letters give every course the seats it already has", async () => {
    const seats = await approvedSeats(ids.college);
    expect(seats({ id: ids.ugc, intake: 60 }, YEAR)).toMatchObject({ seats: 60, from: "letter", missing: [] });
    expect(seats({ id: ids.aicte, intake: 120 }, YEAR)).toMatchObject({ seats: 120, from: "letter", missing: [] });
    expect(await db.collegeApproval.count({ where: { schoolId: ids.college, state: "PLANNED", fromSession: YEAR + 1 } })).toBe(1);
  });

  it("one point is answered, sent and accepted, and one waits to be sent", async () => {
    const points = await db.collegeApprovalPoint.findMany({ where: { schoolId: ids.college }, orderBy: { createdAt: "asc" }, select: { kind: true, reply: true, sentOn: true, result: true, ownerMembershipId: true } });
    expect(points).toEqual([
      { kind: "CONDITION", reply: expect.stringContaining("Sixty-four"), sentOn: passed("2026-07-10"), result: "ACCEPTED", ownerMembershipId: who.librarian.id },
      { kind: "DEFICIENCY", reply: expect.stringContaining("One post"), sentOn: null, result: null, ownerMembershipId: who.hod.id },
    ]);
  });

  it("an old name that is a colleague's is taken over, one that is nobody's is marked as left, and the principal confirms the accounts", async () => {
    const seats = await db.committeeMember.findMany({ where: { committeeId: ids.arc }, orderBy: { name: "asc" }, select: { name: true, seat: true, membershipId: true, leftAt: true, confirmedByUserId: true } });
    expect(seats).toEqual([
      { name: "ZZ A parent", seat: "PARENT", membershipId: null, leftAt: null, confirmedByUserId: null },
      { name: "ZZ Office", seat: "MEMBER", membershipId: null, leftAt: expect.any(Date), confirmedByUserId: null },
      { name: who.f2.name, seat: "TEACHER", membershipId: who.f2.id, leftAt: null, confirmedByUserId: who.principal.user },
      { name: who.principal.name, seat: "HEAD", membershipId: who.principal.id, leftAt: null, confirmedByUserId: who.principal.user },
    ]);
    const icc = (await listCommittees(await actorOf(db, ids.college, who.principal.id))).items.find((c) => c.id === ids.icc)!;
    expect(icc.members.map((m) => m.name)).toContain(who.librarian.name);
    expect(await db.committeeMember.count({ where: { committeeId: ids.icc, confirmedAt: { not: null } } })).toBe(3);
  });

  it("a confirmed member opens the committee's case; the one who waits, the principal, the head of department and the office do not", async () => {
    const { id } = await db.caseFile.findFirstOrThrow({ where: { schoolId: ids.college, kind: "HARASSMENT" }, select: { id: true } });
    const open = async (key: Who) => forCaseDesk(async () => caseDetail(await actorOf(db, ids.college, who[key].id), id));
    expect((await open("f1")).id).toBe(id);
    expect((await open("iqac")).id).toBe(id);
    for (const key of ["librarian", "principal", "hod", "office", "f2"] as const) await expect(open(key), key).rejects.toMatchObject({ code: "NOT_FOUND" });
    // The teacher on the anti-ragging committee has that committee's case in the list and not the other's.
    const mine = await forCaseDesk(async () => caseList(await actorOf(db, ids.college, who.f2.id)));
    expect(mine.items.map((c) => c.kind)).toEqual(["RAGGING"]);
  });

  it("each case ended as it should, no step ran late, and the complaints read what their cases give", async () => {
    const cases = await db.caseFile.findMany({ where: { schoolId: ids.college }, orderBy: { kind: "asc" }, select: { kind: true, findingCode: true, grievance: { select: { status: true } }, orders: { select: { actionCode: true, state: true, inNameOf: true, proposedByUserId: true, decidedByUserId: true } } } });
    const decided = (actionCode: string, inNameOf: string, by: Who) => [{ actionCode, inNameOf, state: "APPROVED", proposedByUserId: who[by].user, decidedByUserId: who.principal.user }];
    expect(cases).toEqual([
      { kind: "DISCIPLINE", findingCode: "PROVED", grievance: null, orders: decided("WARNING", "PRINCIPAL", "office") },
      { kind: "HARASSMENT", findingCode: null, grievance: { status: "ACKNOWLEDGED" }, orders: [] },
      { kind: "RAGGING", findingCode: "PROVED", grievance: { status: "RESOLVED" }, orders: decided("REPRESENTING_DEBARRED", "ARC", "f2") },
    ]);
    const ragging = await db.caseFile.findFirstOrThrow({ where: { schoolId: ids.college, kind: "RAGGING" }, select: { receivedAt: true, steps: { select: { code: true, at: true } } } });
    const days = (code: string) => (ragging.steps.find((s) => s.code === code)!.at.getTime() - ragging.receivedAt.getTime()) / 86_400_000;
    expect(days("POLICE_REPORT")).toBeLessThan(1);
    expect(days("INQUIRY_ENDED")).toBeLessThan(7);
  });

  it("the code of conduct is signed in the app, signed on paper, and still to be signed by one", async () => {
    const signed = await db.conductDeclaration.findMany({ where: { schoolId: ids.college }, select: { studentMembershipId: true } });
    expect(signed.map((d) => d.studentMembershipId).sort()).toEqual([who.s1.id, who.s2.id, who.s3.id].sort());
  });
});

describe("audit: every rule passes on the samples and names what breaks it", () => {
  const read = (check: string): Promise<Read> => APPROVAL_AND_CASE_RULES.find((r) => r.check === check)!.read(db, ids.college);
  /** The rule holds, names exactly this while the row is wrong, and holds again once it is right. */
  const broken = async (check: string, breakIt: () => Promise<() => Promise<unknown>>, says: RegExp) => {
    expect((await read(check)).wrong, `${check} before`).toEqual([]);
    const mend = await breakIt();
    try {
      const { wrong } = await read(check);
      expect(wrong).toHaveLength(1);
      expect(wrong[0]).toMatch(says);
      for (const name of [...Object.values(who).map((w) => w.name), "bags", "messages", "HARASSMENT", "RAGGING"]) expect(wrong[0]).not.toContain(name);
    } finally {
      await mend();
    }
    expect((await read(check)).wrong, `${check} after`).toEqual([]);
  };
  const caseOf = (kind: string) => db.caseFile.findFirstOrThrow({ where: { schoolId: ids.college, kind }, select: { id: true, reference: true, grievanceId: true, closedAt: true, findingCode: true } });
  const complaint = (data: { kind: string; status: string; text?: string; filedAt?: Date }) => db.grievance.create({ data: { schoolId: ids.college, byMembershipId: who.s1.id, committeeKind: "ICC", dueOn: "2027-03-01", text: "ZZ words", ...data }, select: { id: true } });
  const gone = (id: string) => async () => {
    await db.caseFile.deleteMany({ where: { schoolId: ids.college, grievanceId: id } });
    await db.grievance.delete({ where: { id } });
  };

  it("holds at the samples, of every kind of row", async () => {
    for (const { check, read: rule } of APPROVAL_AND_CASE_RULES) {
      const { checked, wrong } = await rule(db, ids.college);
      expect(wrong, check).toEqual([]);
      if (!["approval-papers", "approval-filed-seats", "joining-day"].includes(check)) expect(checked, check).toBeGreaterThan(0);
    }
  });

  it("two letters of one body, session and day with different seats", async () => {
    const twin = (seats: number, letterDate: string) => db.collegeApproval.create({ data: { schoolId: ids.college, kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", state: "GRANTED", letterNumber: "ZZ TWIN", letterDate, fromSession: YEAR, toSession: YEAR, createdByUserId: who.office.user, seats: { create: { schoolId: ids.college, programmeId: ids.ugc, seats } } }, select: { id: true } });
    const removal = (id: string) => () => db.collegeApproval.delete({ where: { id } });
    await broken("approval-letters", async () => removal((await twin(80, "2026-05-20")).id), /60 and 80 seats|80 and 60 seats/);
    // A later letter with other seats governs, and one of the same day with the same seats says nothing new.
    for (const [seats, day] of [[80, "2026-06-20"], [60, "2026-05-20"]] as const) {
      const { id } = await twin(seats, day);
      expect((await read("approval-letters")).wrong).toEqual([]);
      await removal(id)();
    }
  });

  it("a point with no parent, with two, or under another college's paper", async () => {
    const point = await db.collegeApprovalPoint.findFirstOrThrow({ where: { schoolId: ids.college }, select: { id: true, approvalId: true } });
    const put = (data: { approvalId?: string | null; visitId?: string | null; filingId?: string | null }) => db.collegeApprovalPoint.update({ where: { id: point.id }, data });
    const back = () => put({ approvalId: point.approvalId, filingId: null, visitId: null });
    const letter = await db.collegeApproval.create({ data: { schoolId: ids.other, kind: "FIRE_SAFETY", body: "FIRE_SERVICE", createdByUserId: who.office.user }, select: { id: true } });
    const filing = await db.collegeFiling.create({ data: { schoolId: ids.college, kind: "NIRF", year: YEAR, format: "PDF", body: "", hash: "zz" }, select: { id: true } });
    await broken("approval-points", async () => (await put({ approvalId: null }), back), /has 0 parents/);
    await broken("approval-points", async () => (await put({ filingId: filing.id }), back), /has 2 parents/);
    await broken("approval-points", async () => (await put({ approvalId: letter.id }), back), /another college/);
    await db.collegeFiling.delete({ where: { id: filing.id } });
  });

  it("a letter's or a complaint's paper named as evidence of a score, a figure or a visit", async () => {
    const paper = async (purpose: string) => db.iqacFile.create({ data: { schoolId: ids.college, fileId: `zz-${randomUUID()}`, title: "ZZ paper", purpose, uploadedByUserId: who.office.user }, select: { id: true, fileId: true } });
    const [letter, attachment, evidence] = [await paper("APPROVAL"), await paper("GRIEVANCE"), await paper("EVIDENCE")];
    const cycle = await db.accreditationCycle.create({ data: { schoolId: ids.college, framework: "NAAC_AFFILIATED", institutionType: "AFFILIATED", windowFrom: "2021-06-01", windowTo: "2026-05-31", createdByUserId: who.iqac.user }, select: { id: true } });
    const score = (fileId: string) => db.metricScore.create({ data: { schoolId: ids.college, cycleId: cycle.id, metricCode: "1.1.1", kind: "QL", runId: `zz${randomUUID()}`, evidenceJson: JSON.stringify({ rows: [], files: [fileId] }) }, select: { id: true } });
    await score(evidence.fileId);
    await broken("approval-papers", async () => { const { id } = await score(letter.fileId); return () => db.metricScore.delete({ where: { id } }); }, /^score /);
    await broken("approval-papers", async () => {
      await db.accreditationCycle.update({ where: { id: cycle.id }, data: { enteredJson: JSON.stringify({ books: { value: 4, fileIds: [attachment.fileId] } }) } });
      return () => db.accreditationCycle.update({ where: { id: cycle.id }, data: { enteredJson: "{}" } });
    }, /figures typed for cycle/);
    const visit = await db.peerTeamVisit.create({ data: { schoolId: ids.college, framework: "NAAC", year: YEAR, title: "ZZ Visit", fromDate: dayFromNow(20), toDate: dayFromNow(21), createdByUserId: who.iqac.user }, select: { id: true } });
    await broken("approval-papers", async () => {
      const { id } = await db.peerVisitItem.create({ data: { schoolId: ids.college, visitId: visit.id, kind: "EVIDENCE", linkKind: "FILE", linkId: letter.id, createdByUserId: who.iqac.user }, select: { id: true } });
      return () => db.peerVisitItem.delete({ where: { id } });
    }, /of a visit/);
  });

  it("a filed return whose seats are not the letter's is named, and is not a failure", async () => {
    expect(APPROVAL_AND_CASE_RULES.filter((r) => r.drift).map((r) => r.check)).toEqual(["approval-filed-seats", "joining-day"]);
    const filed = (seats: number, status: string) => db.collegeFiling.create({ data: { schoolId: ids.college, kind: "PCI_INSPECTION", year: YEAR, format: "PDF", body: "", hash: "zz", status, generatedAt: new Date("2026-06-01T06:00:00Z"), snapshotJson: JSON.stringify({ intake: { [ids.ugc]: seats } }) }, select: { id: true } });
    await broken("approval-filed-seats", async () => { const { id } = await filed(50, "FILED"); return () => db.collegeFiling.delete({ where: { id } }); }, /filed with 50 seats .* typed later gives 60/);
    for (const [seats, status] of [[60, "FILED"], [50, "DRAFT"]] as const) {
      const { id } = await filed(seats, status);
      expect((await read("approval-filed-seats")).wrong).toEqual([]);
      await db.collegeFiling.delete({ where: { id } });
    }
  });

  it("a teacher whose two records give two joining days is named, and is not a failure", async () => {
    const own = { schoolId: ids.college, membershipId: who.f1.id };
    await db.staffRecord.upsert({ where: { membershipId: own.membershipId }, create: { ...own, joinedOn: new Date("2019-07-01T00:00:00Z") }, update: { joinedOn: new Date("2019-07-01T00:00:00Z") } });
    const faculty = (joinedOn: string | null) => db.facultyRecord.upsert({ where: { membershipId: own.membershipId }, create: { ...own, designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification: "PHD", joinedOn }, update: { joinedOn } });
    // The day kept in one record alone is no difference.
    await faculty(null);
    expect(await read("joining-day")).toEqual({ checked: 0, wrong: [] });
    await faculty("2019-07-01");
    expect((await read("joining-day")).checked).toBe(1);
    await broken("joining-day", async () => (await faculty("2019-07-15"), () => faculty("2019-07-01")), /joined on 2019-07-15 by the faculty record and on 2019-07-01 by the staff record/);
  });

  it("the returns that keep no seats beside them are read off their own paper: each is named once a letter gives another number", async () => {
    // Each made by the product's own builder on the letters of the samples, and filed.
    const kinds = ["AQAR", "NIRF", "AISHE", "AFFILIATION_RETURN", "AICTE_DISCLOSURE"] as const;
    const made: string[] = [];
    const keep = async (data: { kind: string; format: string; body: string; snapshotJson?: string }) => void made.push((await db.collegeFiling.create({ data: { schoolId: ids.college, year: YEAR, hash: "zz", status: "FILED", ...data }, select: { id: true } })).id);
    for (const kind of kinds) {
      const { format, body, snapshot } = await buildFiling(ids.college, kind, YEAR, null, null, { snapshot: "live" });
      expect([kind, snapshot]).toEqual([kind, undefined]);
      await keep({ kind, format, body });
    }
    // The Board's report keeps each course's seats by the year; one it left open has none.
    const line = (year: number, seats: number, known: boolean) => ({ programmeId: ids.ugc, year, seats, from: "letter", known, notBegun: false, missing: [] });
    const board = (lines: unknown[]) => keep({ kind: "NBA_SAR", format: "PDF", body: "{}", snapshotJson: JSON.stringify({ nba: { reading: { facts: { seats: lines } } } }) });
    await board([line(YEAR, 60, true), line(YEAR - 1, 0, false)]);
    const { checked, wrong } = await read("approval-filed-seats");
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThanOrEqual(kinds.length + 1);

    // The university's next letter gives the B.Sc. eighty.
    const later = await db.collegeApproval.create({ data: { schoolId: ids.college, kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", state: "GRANTED", letterNumber: "ZZ LATER", letterDate: "2026-06-20", fromSession: YEAR, toSession: YEAR, createdByUserId: who.office.user, seats: { create: { schoolId: ids.college, programmeId: ids.ugc, seats: 80 } } }, select: { id: true } });
    const named = (await read("approval-filed-seats")).wrong;
    for (const kind of ["AISHE", "AFFILIATION_RETURN", "NBA_SAR"]) expect(named.filter((w) => w.startsWith(`${kind} `) && w.includes("filed with 60 seats") && w.includes("typed later gives 80")), kind).toHaveLength(1);
    for (const kind of ["AQAR", "NIRF"]) expect(named.filter((w) => w.startsWith(`${kind} `) && w.includes("seats in all")), kind).toHaveLength(1);
    await db.collegeApproval.delete({ where: { id: later.id } });
    expect((await read("approval-filed-seats")).wrong).toEqual([]);
    await db.collegeFiling.deleteMany({ where: { id: { in: made } } });
  }, 60_000);

  it("a complaint whose state is not its case's; one of before the case desk keeps the state it had until a first step", async () => {
    const c = await caseOf("HARASSMENT");
    const status = (to: string) => db.grievance.update({ where: { id: c.grievanceId! }, data: { status: to } });
    await broken("case-state", async () => (await status("RESOLVED"), () => status("ACKNOWLEDGED")), new RegExp(`case ${c.reference}: its complaint reads RESOLVED, its steps give ACKNOWLEDGED`));

    const long = new Date(Date.now() - 90 * 86_400_000);
    const old = async (of: { status: string; closed: boolean; receivedAt?: Date }) => {
      const g = await complaint({ kind: "HARASSMENT", status: of.status, filedAt: long });
      await db.caseFile.create({ data: { schoolId: ids.college, kind: "HARASSMENT", reference: randomUUID().slice(0, 8).toUpperCase(), grievanceId: g.id, receivedAt: of.receivedAt ?? long, receivedHow: "APP", ...(of.closed ? { findingCode: "NOT_RECORDED", closedAt: long } : {}), parties: { create: { schoolId: ids.college, part: "COMPLAINANT", membershipId: who.s1.id } } } });
      return gone(g.id);
    };
    for (const of of [{ status: "RESOLVED", closed: true }, { status: "ESCALATED", closed: false }, { status: "ACKNOWLEDGED", closed: false }, { status: "OPEN", closed: false }]) {
      const remove = await old(of);
      expect((await read("case-state")).wrong, JSON.stringify(of)).toEqual([]);
      await remove();
    }
    await broken("case-state", () => old({ status: "ACKNOWLEDGED", closed: true }), /closed before the case desk/);
    await broken("case-state", () => old({ status: "RESOLVED", closed: false }), /reads RESOLVED, its steps give OPEN/);
    // One made today starts open, whatever the update left standing of the old ones.
    await broken("case-state", () => old({ status: "ACKNOWLEDGED", closed: false, receivedAt: new Date() }), /reads ACKNOWLEDGED, its steps give OPEN/);
  });

  it("a complaint of either kind with no case, and a case that names nobody it happened to, unless it was emptied", async () => {
    await broken("case-people", async () => gone((await complaint({ kind: "RAGGING", status: "OPEN" })).id), /^complaint .* has no case$/);
    const c = await caseOf("RAGGING");
    const party = await db.caseParty.findFirstOrThrow({ where: { caseId: c.id, part: "COMPLAINANT" }, select: { id: true } });
    const part = (to: string) => db.caseParty.update({ where: { id: party.id }, data: { part: to } });
    await broken("case-people", async () => (await part("WITNESS"), () => part("COMPLAINANT")), /names nobody/);
    // A complaint about the fees needs no case.
    const fees = await complaint({ kind: "FEES", status: "OPEN" });
    expect((await read("case-people")).wrong).toEqual([]);
    await gone(fees.id)();
    // Emptied after its years: no word, nobody, and its state no longer worked out.
    const { text } = await db.grievance.findUniqueOrThrow({ where: { id: c.grievanceId! }, select: { text: true } });
    await db.grievance.update({ where: { id: c.grievanceId! }, data: { text: "" } });
    await part("WITNESS");
    expect([...(await read("case-people")).wrong, ...(await read("case-state")).wrong]).toEqual([]);
    await part("COMPLAINANT");
    await db.grievance.update({ where: { id: c.grievanceId! }, data: { text } });
  });

  it("a seat of the internal committee confirmed for the principal, a head of department or the office, and a confirmed seat without an account", async () => {
    const seat = async (committeeId: string, membershipId: string | null, more: { leftAt?: Date; termEndsOn?: string } = {}) => {
      const { id } = await db.committeeMember.create({ data: { schoolId: ids.college, committeeId, membershipId, name: "ZZ Wrong", confirmedAt: new Date(), confirmedByUserId: who.principal.user, ...more }, select: { id: true } });
      return () => db.committeeMember.delete({ where: { id } });
    };
    for (const key of ["principal", "hod", "office"] as const) await broken("case-seats", () => seat(ids.icc, who[key].id), /internal committee/);
    await broken("case-seats", () => seat(ids.arc, null), /no account/);
    // Who heads a department without the title is barred too.
    await broken("case-seats", async () => {
      await db.department.updateMany({ where: { schoolId: ids.college }, data: { hodMembershipId: who.f1.id } });
      return () => db.department.updateMany({ where: { schoolId: ids.college }, data: { hodMembershipId: who.hod.id } });
    }, /internal committee/);
    // A term that ended is over, though nobody marks it as left: who has become head of a department since breaks nothing.
    const over = await seat(ids.icc, who.hod.id, { termEndsOn: dayFromNow(-1) });
    expect((await read("case-seats")).wrong).toEqual([]);
    await over();
    await broken("case-seats", () => seat(ids.icc, who.hod.id, { termEndsOn: dayFromNow(0) }), /internal committee/);
    // The principal heads the anti-ragging committee, and a seat that was left is over.
    const left = await seat(ids.icc, who.principal.id, { leftAt: new Date() });
    expect((await read("case-seats")).wrong).toEqual([]);
    await left();
  });
});
