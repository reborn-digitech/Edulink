/**
 * THE CYCLE A NAAC PAPER IS MADE ON, AND WHAT THE PRINCIPAL IS SENT (24 December 2026).
 *
 *   the yearly report  is made on the cycle whose years hold its own, whichever is open since, and keeps it;
 *   the self-study     is made on the cycle in use where none is named;
 *   sending            holds a paper against the records: one that is behind them is the desk's again, and nobody is told;
 *   part A, row 5      prints each accreditation of the college with its own days, up to the end of the report's year.
 *
 * ZZ colleges of this suite's own, removed by their ids. The clock stands on 24 December 2026.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { aqarViewSchema, FILING_TEXT } from "@edulink/contracts";
import { yearlyReport } from "@/lib/aqar-part-a";
import { closingOf } from "@/lib/activity-record";
import { db as app } from "@/lib/db";
import { changeCycleDates, lockCycles } from "@/lib/iqac";
import { benchmarksView } from "@/lib/iqac-benchmarks";
import { lockReturn } from "@/lib/council-filings";
import { buildFiling, generateFiling, signOffFiling, submitFiling, type FilingDocument } from "@/lib/iqac-filings";
import type { ActiveContext } from "@/lib/session";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const L = FILING_TEXT.yearly;
const db = new PrismaClient();
const STAMP = Date.now();
const NOW = new Date("2026-12-24T06:00:00Z");
const users: string[] = [];
const schools: string[] = [];
type College = { id: string; iqac: ActiveContext; principal: ActiveContext };

async function college(tag: string, over: object = {}): Promise<College> {
  const { id } = await db.school.create({ data: { name: `ZZ Gap cycle ${tag} ${STAMP}`, slug: `zz-gap-cycle-${tag}-${STAMP}`, code: `ZGC${schools.length}${String(STAMP).slice(-7)}`, contactEmail: `zz-gap-cycle-${tag}-${STAMP}@test.invalid`, city: "Pune", timezone: "Asia/Kolkata", kind: "COLLEGE", streamsJson: JSON.stringify(["ARTS"]), isTestFixture: true, ...over }, select: { id: true } });
  schools.push(id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: id, module })) });
  const [iqac, principal] = [await person(id, "IQAC"), await person(id, "PRINCIPAL")];
  return { id, iqac, principal };
}
async function person(schoolId: string, role: string): Promise<ActiveContext> {
  const user = await db.user.create({ data: { name: `ZZ Cycle ${role}`, email: `zz-gap-cycle-${randomUUID()}@test.invalid`, prefs: "{}", isMinor: false, birthdate: new Date("1985-01-01T00:00:00Z") }, select: { id: true, name: true } });
  users.push(user.id);
  const m = await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z") }, select: { id: true } });
  return { sessionId: "zz", membershipId: m.id, schoolId, role, user: { ...user, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false } } as unknown as ActiveContext;
}
/** A cycle of five years from June of `from`, with a number of computers typed on it. */
const cycle = async (c: College, from: number, status: string, made: string, computers?: number, framework = "AFFILIATED_UG") =>
  (await db.accreditationCycle.create({ data: { schoolId: c.id, framework, institutionType: "AFFILIATED_UG", windowFrom: `${from}-06-01`, windowTo: `${from + 5}-05-31`, status, createdAt: new Date(`${made}T06:00:00Z`), enteredJson: JSON.stringify(computers ? { COMPUTERS: { value: computers, fileIds: [] } } : {}) }, select: { id: true } })).id;
const refusal = (work: Promise<unknown>) => work.then(() => "went through", (e: { key?: string }) => e.key ?? String(e));
const stored = (c: College, kind: string) => db.collegeFiling.findFirstOrThrow({ where: { schoolId: c.id, kind }, orderBy: { generatedAt: "desc" } });
/** Made a second after the one before: each making is a row of its own. */
const make = async (c: College, kind: string, year: number, cycleId: string | null = null) => {
  vi.setSystemTime(Date.now() + 1000);
  await generateFiling(c.iqac, { kind, year, cycleId } as never);
  return stored(c, kind);
};
const told = (c: College) => db.notification.count({ where: { schoolId: c.id, userId: c.principal.user.id, titleKey: "iqac.notifySignoffTitle" } });
const activity = async (c: College, over: object = {}) => (await db.activity.create({ data: { schoolId: c.id, kind: "NSS", title: "ZZ Blood camp", at: "2025-08-15", participants: 600, ...over }, select: { id: true } })).id;

beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
beforeEach(() => void vi.setSystemTime(NOW));
afterAll(async () => {
  vi.useRealTimers();
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 60_000);

describe("the cycle a paper is made on", () => {
  it("a yearly report reads the cycle that holds its year, whichever is open or named, and keeps it", async () => {
    const c = await college("held");
    const closed = await cycle(c, 2021, "CLOSED", "2022-01-10", 4321);
    const open = await cycle(c, 2026, "OPEN", "2026-07-01", 777);
    for (const named of [null, open, closed]) {
      const built = await buildFiling(c.id, "AQAR", 2025, named);
      expect(built.cycleId, String(named)).toBe(closed);
      expect(built.body).toContain("4321");
      expect(built.body).not.toContain("777");
    }
    expect(aqarViewSchema.parse(await yearlyReport(c.iqac, 2025))).not.toHaveProperty("noCycle");
    // The page's form names the open cycle; the paper keeps the one it was made on.
    expect((await make(c, "AQAR", 2025, open)).cycleId).toBe(closed);
    // The year now running lies in the next one.
    expect((await buildFiling(c.id, "AQAR", 2026, closed)).cycleId).toBe(open);
  });

  it("a year that no cycle holds has none of its typed figures, and the page says so", async () => {
    const c = await college("none");
    expect((await yearlyReport(c.iqac, 2025)).noCycle).toBe(true);
    await cycle(c, 2026, "OPEN", "2026-07-01", 777);
    expect((await yearlyReport(c.iqac, 2025)).noCycle).toBe(true);
    expect((await buildFiling(c.id, "AQAR", 2025, null)).body).not.toContain("777");
  });

  it("a self-study with none named is made on the cycle in use, an older one opened again before a newer one closed", async () => {
    const c = await college("study");
    const older = await cycle(c, 2020, "OPEN", "2021-01-10");
    const newer = await cycle(c, 2021, "CLOSED", "2022-01-10", undefined, "AFFILIATED_2023");
    expect((await make(c, "SSR", 2025)).cycleId).toBe(older);
    expect((await buildFiling(c.id, "SSR", 2025, newer)).cycleId).toBe(newer);
    // One submitted stands before one closed, and of two alike the newer.
    await db.accreditationCycle.update({ where: { id: older }, data: { status: "SUBMITTED" } });
    expect((await buildFiling(c.id, "SSR", 2025, null)).cycleId).toBe(older);
    await db.accreditationCycle.update({ where: { id: older }, data: { status: "CLOSED" } });
    expect((await buildFiling(c.id, "SSR", 2025, null)).cycleId).toBe(newer);
  });

  it("the scales are those of the cycle in use, which its pages are read by", async () => {
    const c = await college("scales");
    await activity(c);
    const older = await cycle(c, 2020, "OPEN", "2021-01-10");
    await cycle(c, 2021, "CLOSED", "2022-01-10", undefined, "AFFILIATED_2023");
    const reopened = (await benchmarksView(c.iqac)).version;
    await db.accreditationCycle.update({ where: { id: older }, data: { status: "CLOSED" } });
    expect((await benchmarksView(c.iqac)).version).not.toBe(reopened);
  });
});

describe("a paper sent to the principal", () => {
  it("goes as it stands days later, and is the desk's again where a record it counts was corrected since", async () => {
    const c = await college("behind");
    await cycle(c, 2021, "OPEN", "2022-01-10", 40);
    const camp = await activity(c);
    const { id } = await make(c, "AQAR", 2025);
    vi.setSystemTime(new Date("2026-12-29T06:00:00Z"));
    await submitFiling(c.iqac, id);
    expect(await stored(c, "AQAR")).toMatchObject({ id, status: "AWAITING_SIGNOFF" });
    expect(await told(c)).toBe(1);
    await signOffFiling(c.principal, id, { decision: "RETURN", note: "ZZ the camp had sixty" } as never);

    await db.activity.update({ where: { id: camp }, data: { participants: 60 } });
    const was = await stored(c, "AQAR");
    vi.setSystemTime(new Date("2026-12-30T06:00:00Z"));
    expect(await refusal(submitFiling(c.iqac, id))).toBe("iqac.refuseOlderThanRecords");
    expect(await stored(c, "AQAR")).toEqual(was);
    expect([was.status, await told(c)]).toEqual(["RETURNED", 1]);
    expect(await db.auditLog.count({ where: { schoolId: c.id, action: "iqac.filing.submit" } })).toBe(1);
    // The days it counts are not closed by a paper that did not go.
    expect((await closingOf(c.id))({ at: "2025-08-15", createdAt: new Date() })).toEqual({ closedBy: null, closedAs: null });

    await submitFiling(c.iqac, (await make(c, "AQAR", 2025)).id);
    expect([(await stored(c, "AQAR")).status, await told(c)]).toEqual(["AWAITING_SIGNOFF", 2]);
    expect((await closingOf(c.id))({ at: "2025-08-15", createdAt: new Date() })).toEqual({ closedBy: "YEARLY_REPORT", closedAs: "PRINCIPAL" });
  });

  it("an application, whose paper is a table, goes the same way", async () => {
    const c = await college("applies");
    await cycle(c, 2021, "OPEN", "2022-01-10");
    const { id, format } = await make(c, "IIQA", 2025);
    expect(format).toBe("CSV");
    await db.school.update({ where: { id: c.id }, data: { city: "Nashik", name: `ZZ Gap cycle renamed ${STAMP}` } });
    expect(await refusal(submitFiling(c.iqac, id))).toBe("iqac.refuseOlderThanRecords");
    expect((await stored(c, "IIQA")).status).toBe("DRAFT");
    const again = await make(c, "IIQA", 2025);
    vi.setSystemTime(new Date("2026-12-29T06:00:00Z"));
    await submitFiling(c.iqac, again.id);
    expect([(await stored(c, "IIQA")).status, await told(c)]).toEqual(["AWAITING_SIGNOFF", 1]);
  });

  it("a self-study whose cycle was given other years since is made again before it goes, and then holds them", async () => {
    const c = await college("years");
    const at = await cycle(c, 2021, "OPEN", "2022-01-10");
    await activity(c, { at: "2020-08-15" });
    const { id } = await make(c, "SSR", 2025, at);
    const to = (from: number) => ({ windowFrom: `${from}-06-01`, windowTo: `${from + 5}-05-31` });
    await changeCycleDates(c.iqac, at, to(2020));
    expect(await refusal(submitFiling(c.iqac, id))).toBe("iqac.refuseOlderThanRecords");
    await submitFiling(c.iqac, (await make(c, "SSR", 2025, at)).id);
    expect((await stored(c, "SSR")).status).toBe("AWAITING_SIGNOFF");
    expect(await refusal(changeCycleDates(c.iqac, at, to(2021)))).toBe("iqac.refuseDatesHeld");
  });

  it.each(["its cycle's years", "an activity of the years it counts"])("a self-study sent while %s is being changed waits for the change", async (what) => {
    const c = await college(what.startsWith("its") ? "waits" : "camp");
    const at = await cycle(c, 2021, "OPEN", "2022-01-10");
    await activity(c, { at: "2020-08-15" });
    const camp = await activity(c, { at: "2022-08-15" });
    const { id } = await make(c, "SSR", 2025, at);
    let sent: Promise<string> = Promise.resolve("");
    await app.$transaction(async (raw) => {
      const tx = raw as never;
      // The lock that the change itself takes: changeCycleDates, and whileOpen of an activity's correction.
      await (what.startsWith("its") ? lockCycles(tx, c.id) : lockReturn(tx, { schoolId: c.id, kind: "AQAR", year: 2022, departmentId: null }));
      sent = refusal(submitFiling(c.iqac, id));
      await new Promise((r) => setTimeout(r, 2500));
      if (what.startsWith("its")) await raw.accreditationCycle.update({ where: { id: at }, data: { windowFrom: "2020-06-01", windowTo: "2025-05-31" } });
      else await raw.activity.delete({ where: { id: camp } });
    }, { timeout: 20_000 });
    expect(await sent).toBe("iqac.refuseOlderThanRecords");
    expect([(await stored(c, "SSR")).status, await told(c)]).toEqual(["DRAFT", 0]);
  }, 40_000);
});

describe("part A, row 5: the accreditations the college has had", () => {
  const accreditation = (c: College, over: object) => db.accreditationRecord.create({ data: { schoolId: c.id, body: "NAAC", createdByUserId: c.iqac.user.id, ...over } as never });
  const sections = async (c: College) => (JSON.parse((await buildFiling(c.id, "AQAR", 2025, null)).body) as FilingDocument).sections;
  const table = async (c: College) => (await sections(c)).find((s) => s.heading === L.accreditationCycles)?.table;
  const rowFive = async (c: College) => (await sections(c)).find((s) => s.heading.startsWith(L.partA))!.rows!.find(([label]) => label === L.accreditation)?.[1];

  it("each cycle with its grade, points and days, oldest first; none of another body or of a later year", async () => {
    const c = await college("cycles", { naacGrade: "A", naacValidUntil: new Date("2029-02-28T00:00:00Z") });
    // With none entered the profile's grade stands in the row, as before.
    expect(await table(c)).toBeUndefined();
    expect(await rowFive(c)).toBe("A, 28 February 2029");
    await accreditation(c, { cycleNumber: 2, grade: "A", cgpa: 3.2, fromOn: "2024-03-01", toOn: "2029-02-28" });
    await accreditation(c, { cycleNumber: 1, grade: "B++", cgpa: 2.82, fromOn: "2014-02-21", toOn: "2019-02-20" });
    await accreditation(c, { cycleNumber: 1, reassessment: true, grade: null, cgpa: null });
    await accreditation(c, { cycleNumber: 3, grade: "A+", cgpa: 3.4, fromOn: "2026-06-01", toOn: "2031-05-31" });
    await accreditation(c, { body: "OTHER", title: "ZZ Autonomy Board", grade: "Rank 4", fromOn: "2020-01-01" });
    expect((await table(c))!.rows).toEqual([
      ["1", "B++", "2.82", "21 February 2014", "20 February 2019"],
      [`1 (${L.reassessment})`, FILING_TEXT.notRecorded, FILING_TEXT.notRecorded, FILING_TEXT.notRecorded, FILING_TEXT.notRecorded],
      ["2", "A", "3.20", "1 March 2024", "28 February 2029"],
    ]);
    expect(await rowFive(c)).toBeUndefined();
  });

  it("with cycles entered but none begun by the end of the year, the row says so and not the grade given since", async () => {
    const c = await college("later", { naacGrade: "A", naacValidUntil: new Date("2031-05-31T00:00:00Z") });
    // Another body's is no cycle of NAAC's.
    await accreditation(c, { body: "OTHER", title: "ZZ Autonomy Board", grade: "Rank 4", fromOn: "2020-01-01" });
    expect(await rowFive(c)).toBe("A, 31 May 2031");
    await accreditation(c, { cycleNumber: 1, grade: "A", cgpa: 3.2, fromOn: "2026-06-01", toOn: "2031-05-31" });
    expect(await table(c)).toBeUndefined();
    expect(await rowFive(c)).toBe("None by the end of this year");
  });
});
