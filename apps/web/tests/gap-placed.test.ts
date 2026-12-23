/**
 * Who is placed, and how the ranking is told of it: two faults of the college review of 22 December 2026, each held by its
 * entry's own example.
 *
 *   RESEARCH-01  an internship offer counted the student as placed, its pay in the salaries, and used up the one offer
 *   RANK-11      a degree and a master's passing in one year were one ranking line, with a salary true of neither
 *
 * With them, the point the placement piece left: the accreditation report put a student who joined the second year in
 * another batch than the placement table does.
 *
 * Scratch ZZ colleges of this suite's own, removed after by the ids collected.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import type { ActiveContext } from "@/lib/session";
import { gatherFacts, naacFacts } from "@/lib/iqac-facts";
import { buildFiling } from "@/lib/iqac-filings";
import { councilDocument, nbaFacts } from "@/lib/council-filings";
import { filedBatches, passedOutcome, placementAnalytics, placementExport, placementSummary, placementTable, publishSeason, seasonDrift } from "@/lib/placement-analytics";
import { answerOffer, cellActor, driveView, listPlacementStudents, recordOffer, setOfferKind, studentDrives } from "@/lib/placement";
import { siteMetrics } from "@/lib/site-metrics";
import { forSchool } from "@/lib/tenant-context";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const schools: string[] = [];
const users: string[] = [];
const companies: string[] = [];
let n = 0;

async function college(name: string): Promise<string> {
  n += 1;
  const s = await db.school.create({ data: { name: `ZZ Gap placed ${name} ${STAMP}`, slug: `zz-gap-placed-${n}-${STAMP}`, code: `ZP${n}${TAIL}`, contactEmail: `zz-gap-placed-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "PLACEMENT", "IQAC", "EXAMS"].map((module) => ({ schoolId: s.id, module, ...(module === "PLACEMENT" ? { settingsJson: JSON.stringify({ seasonBatchYear: 2026 }) } : {}) })) });
  return s.id;
}
async function people(schoolId: string, role: string, count: number): Promise<string[]> {
  const made: string[] = [];
  for (let i = 0; i < count; i += 1) {
    n += 1;
    made.push(`zzgpl${STAMP}${n}`);
  }
  users.push(...made);
  await db.user.createMany({ data: made.map((id) => ({ id, name: `ZZ Placed ${id.slice(-4)}`, email: `${id}@test.invalid`, prefs: "{}", birthdate: new Date("2004-03-01T00:00:00Z") })) });
  await db.membership.createMany({ data: made.map((id) => ({ id: `${id}m`, userId: id, schoolId, role: role as never, status: "ACTIVE" as const })) });
  return made.map((id) => `${id}m`);
}
const as = (schoolId: string, membershipId: string, role: string) => ({ user: { id: membershipId.slice(0, -1), name: "ZZ", preferredName: null }, schoolId, membershipId, role }) as unknown as ActiveContext;

async function programme(schoolId: string, code: string, data: { level?: string; durationYears: number; regulator?: string; stream?: string }) {
  const departmentId = (await db.department.create({ data: { schoolId, code: `D${code}`, name: `ZZ Placed ${code} department` }, select: { id: true } })).id;
  const programmeId = (await db.programme.create({ data: { schoolId, departmentId, code, name: `ZZ Placed ${code}`, level: "UG", regulator: "UGC", stream: "ARTS", ...data }, select: { id: true } })).id;
  const schemeId = (await db.scheme.create({ data: { schoolId, programmeId, name: `ZZ Placed ${code} scheme`, effectiveYear: 2022 }, select: { id: true } })).id;
  return { departmentId, programmeId, schemeId };
}
const seat = (schoolId: string, p: { programmeId: string; schemeId: string }, students: string[], entryYear: number, more: Record<string, unknown> = {}) =>
  db.studentProgramme.createMany({ data: students.map((studentMembershipId) => ({ schoolId, studentMembershipId, programmeId: p.programmeId, schemeId: p.schemeId, entryYear, ...more })) });
async function drive(schoolId: string, status = "OFFERS", max = 600_000): Promise<{ id: string; company: string }> {
  n += 1;
  const company = `ZZ Placed Works ${n} ${STAMP}`;
  const companyId = (await db.company.create({ data: { name: company, identifier: `ZZPLC${n}${STAMP}`, sectors: JSON.stringify(["CONSULTING"]), pointOfContact: "ZZ", verifiedAt: new Date() }, select: { id: true } })).id;
  companies.push(companyId);
  return { id: (await db.drive.create({ data: { schoolId, companyId, kind: "ON_CAMPUS", title: `ZZ Placed drive ${n}`, status, packageMinRupees: 0, packageMaxRupees: max, createdByUserId: "zz" }, select: { id: true } })).id, company };
}
const offer = (schoolId: string, driveId: string, students: string[], packageRupees: number, kind: string | null, more: Record<string, unknown> = {}) =>
  db.offer.createMany({ data: students.map((studentMembershipId) => ({ schoolId, driveId, studentMembershipId, packageRupees, kind, byUserId: "zz", ...more })) });
const apply = (schoolId: string, driveId: string, students: string[]) =>
  db.driveApplication.createMany({ data: students.map((studentMembershipId) => ({ schoolId, driveId, studentMembershipId, studentUserId: studentMembershipId.slice(0, -1), schoolName: "ZZ", consentAt: new Date(), recordJson: "{}" })) });
const refusal = (run: Promise<unknown>) => run.then(() => "done", (e: { key?: string }) => e.key ?? String(e));
const sheet = (csv: string) => csv.trim().split("\n").map((l) => l.split(","));

afterAll(async () => {
  if (users.length) await db.notification.deleteMany({ where: { userId: { in: users } } });
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (companies.length) await db.company.deleteMany({ where: { id: { in: companies } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("RESEARCH-01: an internship is not a placement", () => {
  let s = "";
  let be: Awaited<ReturnType<typeof programme>>;
  let students: string[] = [];
  let tpo = "";
  let jobs: { id: string; company: string };
  let interns: { id: string; company: string };
  beforeAll(async () => {
    s = await college("ten");
    be = await programme(s, "BE", { durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" });
    students = await people(s, "STUDENT", 10);
    [tpo] = (await people(s, "TPO", 1)) as [string];
    await seat(s, be, students, 2022);
    jobs = await drive(s);
    interns = await drive(s, "CLOSED", 120_000);
    await offer(s, jobs.id, students.slice(0, 3), 600_000, "JOB");
    await offer(s, interns.id, students.slice(3, 7), 120_000, "INTERNSHIP");
  }, 60_000);

  it("RESEARCH-01: ten students, three with jobs of 6 lakh and four with internships at 1.2 lakh: 3 placed and a median of 6 lakh", async () => {
    const t = await placementTable(s, 2026);
    expect({ finalYear: t.finalYear, placed: t.placed, median: t.medianSalaryRupees }).toEqual({ finalYear: 10, placed: 3, median: 600_000 });
    expect(t.offers).toBe(3);
    expect(t.placementIndex).toBe(0.3);
    expect(t.byCompany).toEqual([{ company: jobs.company, offers: 3, medianRupees: 600_000 }]);
    expect(t.bands.filter((b) => b.count > 0)).toEqual([{ band: "5_TO_8", count: 3 }]);
    expect(t.bySector).toEqual([{ sector: "CONSULTING", companies: 1, offers: 3 }]);
    expect(t.byProgramme[0]).toMatchObject({ finalYear: 10, placed: 3 });
    // The internships on a line of their own.
    expect(t.internships).toEqual({ offers: 4, students: 4 });
    expect(t.unmarkedOffers).toBe(0);
  });

  it("RESEARCH-01: the principal's summary, the website, the accreditation facts and report, the sheets and the filings say the same", async () => {
    expect(await placementSummary(s)).toMatchObject({ offers: 3, placed: 3, placedPct: 30 });
    expect((await siteMetrics(s, { board: "", foundedYear: null })).filter((x) => x.metric.startsWith("PLACEMENT")).map((x) => x.value)).toEqual([3, 600_000, 600_000]);
    const g = await gatherFacts(s, "2025-06-01", "2026-05-31", {});
    expect(g.facts.placed).toBe(3);
    expect(g.reasons.placed).toBeUndefined();
    expect(await passedOutcome(s, 2026)).toMatchObject({ passed: 10, placed: 3 });
    expect((await filedBatches(s, 2026, 2026))[0]).toMatchObject({ placed: 3, medianSalaryRupees: 600_000, internshipOffers: 4 });
    const nba = (await nbaFacts(s, be.departmentId, 2026)).placement.find((x) => x.batchYear === 2026)!;
    expect(nba).toMatchObject({ finalYear: 10, placed: 3, index: 0.3 });
    const sar = (await councilDocument(s, "NBA_SAR", 2026, be.departmentId)).document.sections.find((x) => x.heading === "Placement and higher studies")!;
    expect(sar.paragraphs).toEqual(["Batch 2026, internship offers, not counted as placed: 4"]);
    const csv = sheet((await placementExport(as(s, tpo, "TPO"), "NBA", 2026)).csv);
    const whole = csv.find((r) => r[0] === "2026" && r[1]!.startsWith("ALL PROGRAMMES"))!;
    expect(["placed_X", "median_salary_rupees", "highest_salary_rupees", "internship_offers_not_counted"].map((c) => whole[csv[0]!.indexOf(c)])).toEqual(["3", "600000", "600000", "4"]);
    const named = sheet((await placementExport(as(s, tpo, "TPO"), "OFFERS", 2026)).csv);
    expect(named.slice(1).map((r) => r[named[0]!.indexOf("kind")]).sort()).toEqual([...Array(4).fill("INTERNSHIP"), ...Array(3).fill("JOB")]);
    const nirf = (await buildFiling(s, "NIRF", 2025, null)).body;
    expect(nirf).toContain("10 / 3 / 0 / 600000");
    expect(nirf).toMatch(/internship offers, not counted as placed"?,4/);
  }, 60_000);

  it("RESEARCH-01: offers nobody has marked count as before, are said to be unmarked, and are marked after the drive is closed; the published season waits to be published again", async () => {
    await db.offer.updateMany({ where: { schoolId: s }, data: { kind: null } });
    try {
      const before = await placementTable(s, 2026);
      expect([before.placed, before.medianSalaryRupees, before.unmarkedOffers, before.internships?.offers]).toEqual([7, 120_000, 7, 0]);
      const g = await gatherFacts(s, "2025-06-01", "2026-05-31", {});
      expect(g.reasons.placed).toBe("unmarked:7");
      expect(naacFacts("AFFILIATED_UG", g).reasons.placed).toBe("unmarked:7");
      expect((await buildFiling(s, "AQAR", 2025, null)).body).toContain("has not marked as a job or an internship: 7");
      await publishSeason(as(s, tpo, "TPO"), 2026);
      expect((await driveView(as(s, tpo, "TPO"), interns.id)).unmarkedOffers).toBe(4);

      // The drive is closed: the cell still marks its offers, one by one.
      const actor = await cellActor(as(s, tpo, "TPO"), interns.id);
      for (const o of await db.offer.findMany({ where: { driveId: interns.id }, select: { id: true } })) expect((await setOfferKind(actor, o.id, "INTERNSHIP")).kind).toBe("INTERNSHIP");
      expect((await driveView(as(s, tpo, "TPO"), interns.id)).unmarkedOffers).toBe(0);
      const after = await placementTable(s, 2026);
      expect([after.placed, after.medianSalaryRupees, after.unmarkedOffers, after.internships?.offers]).toEqual([3, 600_000, 3, 4]);
      const log = await db.auditLog.findMany({ where: { schoolId: s, action: "placement.offer.kind" }, select: { meta: true } });
      expect(log).toHaveLength(4);
      expect(JSON.stringify(log[0]!.meta)).toContain("INTERNSHIP");

      // What was published stands until the cell publishes again, and everybody is told so.
      expect((await db.placementSeason.findFirstOrThrow({ where: { schoolId: s, batchYear: 2026 } })).placed).toBe(7);
      expect((await filedBatches(s, 2026, 2026))[0]!.state).toBe("CHANGED");
      expect((await placementAnalytics(as(s, tpo, "TPO"))).seasons[0]!.changed).toBe(true);
      expect((await seasonDrift(s)).map((x) => x.level)).toEqual(["WARN"]);
      await publishSeason(as(s, tpo, "TPO"), 2026);
      expect((await placementAnalytics(as(s, tpo, "TPO"))).seasons[0]).toMatchObject({ placed: 3, changed: false });
      expect(await seasonDrift(s)).toEqual([]);
    } finally {
      await db.offer.updateMany({ where: { driveId: jobs.id }, data: { kind: "JOB" } });
      await db.offer.updateMany({ where: { driveId: interns.id }, data: { kind: "INTERNSHIP" } });
    }
  }, 60_000);

  it("RESEARCH-01: only the drive's own cell marks an offer", async () => {
    const o = await db.offer.findFirstOrThrow({ where: { driveId: interns.id }, select: { id: true } });
    const other = await college("other cell");
    const [stranger] = (await people(other, "TPO", 1)) as [string];
    expect(await refusal(cellActor(as(other, stranger, "TPO"), interns.id))).toBe("placement.noSuchDrive");
    expect(await refusal(cellActor(as(s, students[0]!, "STUDENT"), interns.id))).toBe("access.wrongRoleForThisAction");
    const recruiter = { ...(await cellActor(as(s, tpo, "TPO"), interns.id)), via: "RECRUITER" as const };
    expect(await refusal(setOfferKind(recruiter, o.id, "JOB"))).toBe("placement.noSuchOffer");
    // Another drive's offer, through a drive the cell does hold.
    expect(await refusal(setOfferKind(await cellActor(as(s, tpo, "TPO"), jobs.id), o.id, "JOB"))).toBe("placement.noSuchOffer");
    expect((await db.offer.findUniqueOrThrow({ where: { id: o.id } })).kind).toBe("INTERNSHIP");
  });

  it("RESEARCH-01: a report filed before the marks prints the figures it was filed with", async () => {
    const filing = (snapshotJson: string) => db.collegeFiling.create({ data: { schoolId: s, kind: "NBA_SAR", year: 2026, departmentId: be.departmentId, format: "PDF", hash: "zz", body: "{}", snapshotJson }, select: { id: true } });
    const flags = Object.fromEntries(students.map((id) => [id, { higherStudies: false, entrepreneur: false }]));
    const placed = async () => (await councilDocument(s, "NBA_SAR", 2026, be.departmentId)).figures.placementIndex;
    const live = await placed();
    // Made when no offer had a mark: every one of them counted.
    const old = await filing(JSON.stringify({ teachers: {}, intake: {}, placement: flags }));
    expect(await placed()).toBeCloseTo(0.7, 5);
    await db.collegeFiling.delete({ where: { id: old.id } });
    // Made with the marks: a mark changed since does not move it.
    const built = await councilDocument(s, "NBA_SAR", 2026, be.departmentId, { snapshot: "live" });
    const now = await filing(JSON.stringify(built.snapshot));
    await db.offer.updateMany({ where: { driveId: interns.id }, data: { kind: "JOB" } });
    expect(await placed()).toBe(live);
    expect(live).toBeCloseTo(0.3, 5);
    await db.offer.updateMany({ where: { driveId: interns.id }, data: { kind: "INTERNSHIP" } });
    await db.collegeFiling.delete({ where: { id: now.id } });
  }, 60_000);

  it("RESEARCH-01: an internship that may lead to a job counts, and a pay not known yet stays out of the salaries", async () => {
    const c = await college("leading");
    const p = await programme(c, "BA", { durationYears: 3 });
    const three = await people(c, "STUDENT", 3);
    await seat(c, p, three, 2023);
    const d = await drive(c);
    await offer(c, d.id, [three[0]!], 0, "INTERNSHIP_TO_JOB");
    await offer(c, d.id, [three[1]!], 400_000, "JOB");
    const t = await placementTable(c, 2026);
    expect([t.placed, t.medianSalaryRupees, t.offers]).toEqual([2, 400_000, 2]);
    expect(t.byCompany[0]).toMatchObject({ offers: 2, medianRupees: 400_000 });
    // The internship became the job: marked so, its pay is still not known, and is no salary of nothing.
    await db.offer.updateMany({ where: { driveId: d.id, packageRupees: 0 }, data: { kind: "JOB" } });
    const later = await placementTable(c, 2026);
    expect([later.placed, later.medianSalaryRupees]).toEqual([2, 400_000]);
  }, 30_000);
});

describe("RESEARCH-01: an accepted internship closes no drive, and a job does not close internships", () => {
  it("RESEARCH-01: the student goes on applying, takes a job with the internship standing, and an internship beside the job", async () => {
    const s = await college("one offer");
    const p = await programme(s, "BE", { durationYears: 4 });
    const [student] = (await people(s, "STUDENT", 1)) as [string];
    const [tpo] = (await people(s, "TPO", 1)) as [string];
    await seat(s, p, [student], 2022);
    const me = as(s, student, "STUDENT");
    const cell = as(s, tpo, "TPO");
    const [intern, job, second, summer] = [await drive(s), await drive(s), await drive(s), await drive(s)];
    for (const d of [intern, job, second, summer]) await apply(s, d.id, [student]);

    const internship = await recordOffer(await cellActor(cell, intern.id), { studentMembershipId: student, packageRupees: 120_000, letterFileId: null, kind: "INTERNSHIP" });
    expect(internship.kind).toBe("INTERNSHIP");
    await answerOffer(me, internship.id, true);
    const fails = async (driveId: string) => (await studentDrives({ schoolId: s, membershipId: student })).find((x) => x.drive.id === driveId)!.failed.map((f) => f.code);
    expect(await fails(job.id)).toEqual([]);
    expect((await listPlacementStudents(cell)).students[0]!.acceptedRupees).toBeNull();

    // A job: no dream flag asked, and the internship is not given up for it.
    const work = await recordOffer(await cellActor(cell, job.id), { studentMembershipId: student, packageRupees: 600_000, letterFileId: null, kind: "JOB" });
    expect(work.dreamException).toBe(false);
    await answerOffer(me, work.id, true);
    expect((await db.offer.findUniqueOrThrow({ where: { id: internship.id } })).declinedAt).toBeNull();

    // The one job closes the next job, as before; an internship may still be offered and accepted, the job standing.
    expect(await fails(second.id)).toEqual(["PLACED"]);
    expect(await refusal(recordOffer(await cellActor(cell, second.id), { studentMembershipId: student, packageRupees: 600_000, letterFileId: null, kind: "JOB" }))).toBe("placement.refuseOneOffer");
    const later = await recordOffer(await cellActor(cell, summer.id), { studentMembershipId: student, packageRupees: 0, letterFileId: null, kind: "INTERNSHIP" });
    await answerOffer(me, later.id, true);
    expect((await db.offer.findUniqueOrThrow({ where: { id: work.id } })).declinedAt).toBeNull();

    // An accepted internship is not made a second job beside the one held.
    expect(await refusal(setOfferKind(await cellActor(cell, intern.id), internship.id, "JOB"))).toBe("placement.refuseSecondJob");
    expect((await db.offer.findUniqueOrThrow({ where: { id: internship.id } })).kind).toBe("INTERNSHIP");
    // An offer recorded with no kind, as a phone in use sends it, stays unmarked; correcting it keeps a mark it has.
    const [two] = (await people(s, "STUDENT", 1)) as [string];
    await apply(s, second.id, [two]);
    const bare = await recordOffer(await cellActor(cell, second.id), { studentMembershipId: two, packageRupees: 500_000, letterFileId: null });
    expect(bare.kind).toBeNull();
    await setOfferKind(await cellActor(cell, second.id), bare.id, "INTERNSHIP_TO_JOB");
    expect((await recordOffer(await cellActor(cell, second.id), { studentMembershipId: two, packageRupees: 550_000, letterFileId: null })).kind).toBe("INTERNSHIP_TO_JOB");
  }, 60_000);

  it("RESEARCH-01: on a pooled drive the host's cell marks a guest's offer, and a job accepted at the guest's own college still refuses a second", async () => {
    const [host, guest] = [await college("pool host"), await college("pool guest")];
    const [tpo] = (await people(host, "TPO", 1)) as [string];
    const [guestTpo] = (await people(guest, "TPO", 1)) as [string];
    const [student] = (await people(guest, "STUDENT", 1)) as [string];
    const pooled = await drive(host);
    await db.drive.update({ where: { id: pooled.id }, data: { kind: "POOLED", poolSchoolIds: JSON.stringify([guest]) } });
    await apply(guest, pooled.id, [student]);
    const own = await drive(guest);
    await offer(host, pooled.id, [student], 120_000, null, { acceptedAt: new Date() });
    const o = await db.offer.findFirstOrThrow({ where: { driveId: pooled.id }, select: { id: true } });
    const mark = (kind: "JOB" | "INTERNSHIP") => forSchool(host, async () => setOfferKind(await cellActor(as(host, tpo, "TPO"), pooled.id), o.id, kind));
    expect((await mark("INTERNSHIP")).kind).toBe("INTERNSHIP");
    expect(await refusal(forSchool(guest, () => cellActor(as(guest, guestTpo, "TPO"), pooled.id)))).toBe("placement.noSuchDrive");
    await offer(guest, own.id, [student], 600_000, "JOB", { acceptedAt: new Date() });
    expect(await refusal(mark("JOB"))).toBe("placement.refuseSecondJob");
    expect((await db.offer.findUniqueOrThrow({ where: { id: o.id } })).kind).toBe("INTERNSHIP");
  }, 60_000);

  it("RESEARCH-01: an accepted internship that becomes a job takes the job's pay with the mark, and a job's own pay stays", async () => {
    const s = await college("became a job");
    const p = await programme(s, "BE", { durationYears: 4 });
    const [a, b] = (await people(s, "STUDENT", 2)) as [string, string];
    const [tpo] = (await people(s, "TPO", 1)) as [string];
    await seat(s, p, [a, b], 2022);
    const d = await drive(s);
    await offer(s, d.id, [a], 120_000, "INTERNSHIP", { acceptedAt: new Date() });
    await offer(s, d.id, [b], 0, "INTERNSHIP_TO_JOB", { acceptedAt: new Date() });
    const of = (who: string) => db.offer.findFirstOrThrow({ where: { driveId: d.id, studentMembershipId: who }, select: { id: true, kind: true, packageRupees: true } });
    const mark = async (who: string, packageRupees?: number) => setOfferKind(await cellActor(as(s, tpo, "TPO"), d.id), (await of(who)).id, "JOB", { packageRupees });
    const median = async () => (await placementTable(s, 2026)).medianSalaryRupees;

    // What the internship paid is no salary: the mark waits for the job's pay, and a nought too many is caught as on an offer.
    expect(await refusal(mark(a))).toBe("placement.askJobPay");
    expect(await refusal(mark(a, 6_000_000))).toBe("placement.confirmHighOffer");
    expect(await of(a)).toMatchObject({ kind: "INTERNSHIP", packageRupees: 120_000 });
    expect((await mark(a, 600_000)).packageRupees).toBe(600_000);

    // Not known yet: 0 is said, stays out of the median, and the pay is given once it is known.
    expect(await refusal(mark(b))).toBe("placement.askJobPay");
    await mark(b, 0);
    expect(await median()).toBe(600_000);
    await mark(b, 400_000);
    expect(await median()).toBe(500_000);
    expect(await refusal(mark(b, 900_000))).toBe("placement.refuseJobPayStands");
    expect((await of(b)).packageRupees).toBe(400_000);
  }, 60_000);

  it("RESEARCH-01: the cell's form asks what an offer is for and chooses nothing beforehand", () => {
    const form = readFileSync("src/components/placement/rounds.tsx", "utf8");
    expect(form).toContain('name="kind" defaultValue={value ?? ""} required');
  });
});

describe("RANK-11: the ranking has a line for each level and length of course", () => {
  it("RANK-11: 60 bachelor's with 20 placed at 2.4 lakh and 30 master's with 20 placed at 4.8 lakh are two lines, and a four-year degree a third", async () => {
    const s = await college("levels");
    const ba = await programme(s, "BA", { durationYears: 3 });
    const ma = await programme(s, "MA", { level: "PG", durationYears: 2 });
    const [bachelors, masters] = [await people(s, "STUDENT", 60), await people(s, "STUDENT", 30)];
    const [tpo] = (await people(s, "TPO", 1)) as [string];
    await seat(s, ba, bachelors, 2023);
    await seat(s, ma, masters, 2024);
    const d = await drive(s);
    await offer(s, d.id, bachelors.slice(0, 20), 240_000, "JOB");
    await offer(s, d.id, masters.slice(0, 20), 480_000, "JOB");
    await db.placementProfile.createMany({ data: [...bachelors.slice(20, 26), masters[20]!].map((studentMembershipId) => ({ schoolId: s, studentMembershipId, higherStudies: true })) });

    const lines = async () => {
      const csv = sheet((await placementExport(as(s, tpo, "TPO"), "NIRF", 2026)).csv);
      return csv.slice(1, csv.findIndex((r) => r[1] === "company") - 1).map((r) => r.slice(0, 7));
    };
    expect(await lines()).toEqual([
      ["2026", "UG", "3", "60", "20", "240000", "6"],
      ["2026", "PG", "2", "30", "20", "480000", "1"],
    ]);
    const filed = async () => (await buildFiling(s, "NIRF", 2025, null)).body.split("\r\n").filter((l) => l.includes("Batch 2026"));
    const rows = await filed();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/UG, 3 year course.*60 \/ 20 \/ 6 \/ 240000/);
    expect(rows[1]).toMatch(/PG, 2 year course.*30 \/ 20 \/ 1 \/ 480000/);
    expect((await placementTable(s, 2026)).byLevel!.map((l) => [l.level, l.durationYears, l.medianSalaryRupees])).toEqual([["UG", 3, 240_000], ["PG", 2, 480_000]]);

    // A four-year degree passing in the same year never stands with the three-year one.
    const be = await programme(s, "BE", { durationYears: 4 });
    const engineers = await people(s, "STUDENT", 4);
    await seat(s, be, engineers, 2022);
    await offer(s, d.id, engineers.slice(0, 1), 900_000, "JOB");
    expect((await lines()).map((r) => r.slice(1, 6))).toEqual([["UG", "3", "60", "20", "240000"], ["UG", "4", "4", "1", "900000"], ["PG", "2", "30", "20", "480000"]]);

    // One council's programmes alone, for a paper that is of those.
    const only = { programmeIds: [ma.programmeId] };
    expect(await placementTable(s, 2026, only)).toMatchObject({ finalYear: 30, placed: 20, medianSalaryRupees: 480_000 });
    expect((await filedBatches(s, 2026, 2026, only))[0]).toMatchObject({ finalYear: 30, placed: 20, state: "UNPUBLISHED" });
    await publishSeason(as(s, tpo, "TPO"), 2026);
    expect((await filedBatches(s, 2026, 2026, only))[0]!.state).toBe("PUBLISHED");
  }, 60_000);

  it("RANK-11: a published batch with no student on record any more is still printed in the ranking file", async () => {
    const s = await college("empty batch");
    await db.placementSeason.create({ data: { schoolId: s, batchYear: 2026, finalYear: 5, placed: 2, higherStudies: 0, entrepreneurs: 0, offers: 2, medianSalaryRupees: 300_000, computedByUserId: "zz" } });
    const rows = (await buildFiling(s, "NIRF", 2025, null)).body.split("\r\n").filter((l) => l.includes("Batch 2026"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/changed since the placement cell published it.*0 \/ 0 \/ 0/);
  }, 30_000);

  it("RANK-11: the category lines are the student's own category, not the fee group of the admission", async () => {
    const s = await college("category");
    const ba = await programme(s, "BA", { durationYears: 3 });
    const [a, b] = (await people(s, "STUDENT", 2)) as [string, string];
    await seat(s, ba, [a, b], 2023);
    await db.programmeEnrolment.createMany({ data: [a, b].map((studentMembershipId) => ({ schoolId: s, studentMembershipId, programmeId: ba.programmeId, yearOfEntry: 2023, category: "MANAGEMENT", quota: "MANAGEMENT", status: "ACTIVE" })) });
    await db.pupilRecord.create({ data: { schoolId: s, studentMembershipId: a, category: "SC" } });
    expect((await placementTable(s, 2026)).byCategory.map((c) => [c.category, c.finalYear]).sort()).toEqual([["", 1], ["SC", 1]]);
  }, 30_000);
});

describe("the accreditation report and the placement table put a second-year entrant in one batch", () => {
  it("joined the second year in 2026: the batch of 2029 in both, the second year of 2026, and no first-year admission", async () => {
    const s = await college("one batch");
    const be = await programme(s, "BE", { durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" });
    await db.programme.update({ where: { id: be.programmeId }, data: { intake: 10 } });
    const [lateral, regular, second] = (await people(s, "STUDENT", 3)) as [string, string, string];
    const division = async (yearOfStudy: number) => {
      const klass = await db.class.create({ data: { schoolId: s, name: `ZZ Placed Y${yearOfStudy}`, gradeLevel: String(yearOfStudy), joinCode: `ZL${TAIL}${yearOfStudy}` }, select: { id: true } });
      return (await db.division.create({ data: { schoolId: s, classId: klass.id, programmeId: be.programmeId, yearOfStudy, academicYear: "2026–27" }, select: { id: true } })).id;
    };
    const y2 = await division(2);
    await seat(s, be, [lateral], 2026, { yearOfStudy: 2, semester: 3, divisionId: y2 });
    await seat(s, be, [regular], 2026, { divisionId: await division(1) });
    await seat(s, be, [second], 2025, { yearOfStudy: 2, semester: 3, divisionId: y2 });
    expect((await placementTable(s, 2029)).finalYear).toBe(2);
    // The report of 2029–30 is the first whose graduated batches hold the batch of 2029.
    const f = await nbaFacts(s, be.departmentId, 2029);
    expect(f.batches.map((b) => [b.entryYear, b.admitted])).toEqual([[2025, 2]]);
    const now = await nbaFacts(s, be.departmentId, 2026);
    expect([now.admitted, now.firstYearStudents]).toEqual([1, 1]);
  }, 60_000);
});
