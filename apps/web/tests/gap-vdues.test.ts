/**
 * What the readers of December 2026 saw on the office's fee pages (OFP-0 and OFP-19): a scholarship the State still owes
 * was "Overdue" from the student on the fees page and on the student's own, and not on the dues list; and "1 concessions".
 *
 * A ZZ college and a ZZ school of this suite's own, removed afterwards by the ids collected here.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { feeClassRosterSchema, feeOverviewSchema, feePupilLedgerSchema } from "@edulink/contracts";
import { ToastProvider } from "@/components/ui/toast";
import { feesOverviewShape, feesPupilRead } from "@/lib/api-reads/fees";
import { yearKeyOf } from "@/lib/college-office";
import type { Role } from "@/lib/constants";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { classFeeRoster } from "@/lib/fees";
import { recordCounterPayment } from "@/lib/fees-payments";
import { duesList, feeOverview } from "@/lib/fees-reports";
import { DICTIONARIES, translator } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), usePathname: () => "/", useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, prefetch: () => undefined }) }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/lib/i18n/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n/server")>()), getT: async () => translator("en"), getLocale: async () => "en" }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx }));

vi.stubGlobal("React", React);
const db = new PrismaClient();
const STAMP = Date.now();
const TODAY = todayKey("Asia/Kolkata");
const day = (offset: number) => new Date(`${addDaysToKey(TODAY, offset)}T00:00:00Z`);
const RS = 100;
const schools: string[] = [];
const users: string[] = [];

type Place = { id: string; year: string; yearKey: string; klass: string; tuition: string; office: ActiveContext };

async function person(schoolId: string, role: Role, name: string): Promise<{ m: string; ctx: ActiveContext }> {
  const u = await db.user.create({ data: { name: `ZZ Gap vdues ${name}`, email: `zz-gap-vdues-${users.length}-${STAMP}@test.invalid`, prefs: "{}" }, select: { id: true, name: true } });
  users.push(u.id);
  const m = (await db.membership.create({ data: { userId: u.id, schoolId, role, status: "ACTIVE", ...(role === "STUDENT" ? { gradeLevel: "10" } : {}) }, select: { id: true } })).id;
  return { m, ctx: { sessionId: `zz-gap-vdues-${STAMP}`, membershipId: m, schoolId, role, user: { id: u.id, name: u.name, preferredName: null, email: null, avatarKey: null, isMinor: false } } as unknown as ActiveContext };
}
async function place(kind: "COLLEGE" | "SCHOOL"): Promise<Place> {
  const tag = kind.toLowerCase();
  const id = (await db.school.create({ data: { name: `ZZ Gap vdues ${tag} ${STAMP}`, slug: `zz-gap-vdues-${tag}-${STAMP}`, code: `ZV${kind[0]}${String(STAMP).slice(-7)}`, contactEmail: `zz-gap-vdues-${tag}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
  schools.push(id);
  const start = day(-150);
  const year = (await db.academicYear.create({ data: { schoolId: id, name: `ZZ ${STAMP}`, startDate: start, endDate: day(210), isCurrent: true }, select: { id: true } })).id;
  const klass = (await db.class.create({ data: { schoolId: id, name: "ZZ vdues A", gradeLevel: "10", joinCode: `ZV${kind[0]}${String(STAMP).slice(-7)}` }, select: { id: true } })).id;
  const tuition = (await db.feeHead.create({ data: { schoolId: id, name: "ZZ Tuition", code: "TUI", kind: "TUITION" }, select: { id: true } })).id;
  return { id, year, yearKey: yearKeyOf(start), klass, tuition, office: (await person(id, "ACCOUNTS", `${tag} accounts`)).ctx };
}
async function student(p: Place, name: string, terms: { due: number; net: number }[]): Promise<string> {
  const { m } = await person(p.id, "STUDENT", name);
  await db.enrollment.create({ data: { schoolId: p.id, classId: p.klass, studentMembershipId: m, status: "ACTIVE" } });
  for (const [i, x] of terms.entries())
    await db.feeDemand.create({ data: { schoolId: p.id, studentMembershipId: m, academicYearId: p.year, label: `ZZ Term ${i + 1}`, dueDate: day(x.due), grossPaise: x.net * RS, netPaise: x.net * RS, linesJson: JSON.stringify([{ headId: p.tuition, code: "TUI", name: "ZZ Tuition", grossPaise: x.net * RS, concessionPaise: 0 }]) } });
  return m;
}
const claim = (p: Place, m: string, rupees: number) => db.scholarshipClaim.create({ data: { schoolId: p.id, studentMembershipId: m, scheme: "OBC_POST_MATRIC", academicYear: p.yearKey, expectedPaise: rupees * RS, sanctionedPaise: rupees * RS, sanctionedAt: new Date(), status: "SANCTIONED" } });
const draw = (node: React.ReactNode) => renderToStaticMarkup(React.createElement(ToastProvider, null, node));
/** The figure on a tile, by its label. */
const tile = (html: string, label: string) => new RegExp(`>${label}</[^>]+>(?:<[^>]+>)*(₹[\\d,]+)`).exec(html)?.[1];

let college: Place;
let school: Place;
let rohan = "";
let covered = "";
let plain = "";
let pupil = "";

beforeAll(async () => {
  college = await place("COLLEGE");
  // The reader's own figures: two terms of Rs 40,500, both past, and Rs 56,000 awaited from the State.
  rohan = await student(college, "Rohan", [{ due: -100, net: 40_500 }, { due: -5, net: 40_500 }]);
  await claim(college, rohan, 56_000);
  covered = await student(college, "all awaited", [{ due: -40, net: 30_000 }]);
  await claim(college, covered, 30_000);
  plain = await student(college, "no scholarship", [{ due: -20, net: 10_000 }, { due: 20, net: 7_000 }]);
  school = await place("SCHOOL");
  pupil = await student(school, "pupil", [{ due: -20, net: 10_000 }, { due: 20, net: 7_000 }]);
}, 120_000);

afterAll(async () => {
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.notification.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("OFP-0: what is awaited from the State is not overdue from the student, on every page of the office", () => {
  it("the fees page adds up to the dues list, and names what is awaited", async () => {
    const o = feeOverviewSchema.parse(feesOverviewShape(await feeOverview(college.office)));
    const list = await duesList(college.office, {});
    const sum = (k: "outstandingPaise" | "overduePaise") => list.rows.reduce((a, r) => a + r[k], 0);
    expect(o.totals).toEqual({ demandedPaise: 128_000 * RS, collectedPaise: 0, outstandingPaise: 42_000 * RS, overduePaise: 35_000 * RS });
    expect([o.totals.outstandingPaise, o.totals.overduePaise]).toEqual([sum("outstandingPaise"), sum("overduePaise")]);
    expect(o.awaitedPaise).toBe(86_000 * RS);
    expect(o.totals.demandedPaise).toBe(o.totals.collectedPaise + o.totals.outstandingPaise + o.awaitedPaise!);
    expect(o.byGrade).toEqual([expect.objectContaining({ outstandingPaise: 42_000 * RS, overduePaise: 35_000 * RS })]);
    // Rohan's first term is the State's whole; Rs 25,000 of the second is his. Nothing is over 90 days late.
    expect(o.ageing).toEqual({ current: 7_000 * RS, d30: 35_000 * RS, d90: 0, d90plus: 0 });
  });

  it("the student's fee page says what the dues list says of them, term by term", async () => {
    const r = feePupilLedgerSchema.parse(await feesPupilRead(college.office, rohan, {}));
    expect(r.totals).toEqual({ netPaise: 81_000 * RS, paidPaise: 0, outstandingPaise: 25_000 * RS, overduePaise: 25_000 * RS });
    expect(r.awaitedPaise).toBe(56_000 * RS);
    expect(r.demands.map((d) => [d.outstandingPaise, d.awaitedPaise, d.overdue])).toEqual([[0, 40_500 * RS, false], [25_000 * RS, 15_500 * RS, true]]);
    const list = (await duesList(college.office, {})).rows.find((x) => x.studentMembershipId === rohan)!;
    expect([list.outstandingPaise, list.overduePaise, list.awaitedPaise]).toEqual([r.totals.outstandingPaise, r.totals.overduePaise, r.awaitedPaise]);
  });

  it("so does the class on a fee structure's page", async () => {
    const r = feeClassRosterSchema.parse(await classFeeRoster(college.office, college.klass, TODAY));
    const of = (m: string) => r.pupils.find((p) => p.studentMembershipId === m)!;
    expect(of(rohan)).toMatchObject({ netPaise: 81_000 * RS, outstandingPaise: 25_000 * RS, overduePaise: 25_000 * RS, awaitedPaise: 56_000 * RS });
    expect(of(covered)).toMatchObject({ outstandingPaise: 0, overduePaise: 0, awaitedPaise: 30_000 * RS });
    expect(of(plain)).toMatchObject({ outstandingPaise: 17_000 * RS, overduePaise: 10_000 * RS });
    expect(of(plain)).not.toHaveProperty("awaitedPaise");
  });

  it("the web's two pages say the same, and the counter still offers every term that is not paid", async () => {
    who.ctx = college.office;
    const { default: Overview } = await import("@/app/(app)/admin/fees/page");
    const fees = draw(await Overview());
    expect([tile(fees, "Outstanding"), tile(fees, "Overdue")]).toEqual(["₹42,000", "₹35,000"]);
    expect(fees).toContain("Scholarship awaited: ₹86,000.");
    const { default: One } = await import("@/app/(app)/admin/fees/pupils/[studentMembershipId]/page");
    const page = async (m: string) => draw(await One({ params: Promise.resolve({ studentMembershipId: m }) }));
    const his = await page(rohan);
    expect([tile(his, "Outstanding"), tile(his, "Overdue")]).toEqual(["₹25,000", "₹25,000"]);
    expect(his).toContain("Scholarship awaited: ₹56,000.");
    // A student whose whole fee the State owes may still pay at the desk.
    expect(await page(covered)).toContain("ZZ Term 1 · ₹30,000");
  });

  it("the desk may still take the whole balance", async () => {
    const m = await student(college, "pays anyway", [{ due: -30, net: 9_000 }]);
    await claim(college, m, 9_000);
    await recordCounterPayment(college.office, { studentMembershipId: m, amountPaise: 9_000 * RS, method: "CASH", clientId: `zz-vdues-${STAMP}` });
    expect((await feesPupilRead(college.office, m, {})).totals).toMatchObject({ paidPaise: 9_000 * RS, outstandingPaise: 0 });
  });

  it("where nothing is awaited every figure stays and nothing is said: a school, and a student without a scholarship", async () => {
    const totals = { netPaise: 17_000 * RS, paidPaise: 0, outstandingPaise: 17_000 * RS, overduePaise: 10_000 * RS };
    for (const [p, m] of [[school, pupil], [college, plain]] as const) {
      const r = await feesPupilRead(p.office, m, {});
      expect(r.totals).toEqual(totals);
      expect(r).not.toHaveProperty("awaitedPaise");
    }
    const o = await feeOverview(school.office);
    expect(o.totals).toEqual({ demandedPaise: 17_000 * RS, collectedPaise: 0, outstandingPaise: 17_000 * RS, overduePaise: 10_000 * RS });
    expect(o).not.toHaveProperty("awaitedPaise");
    who.ctx = school.office;
    const { default: Overview } = await import("@/app/(app)/admin/fees/page");
    expect(draw(await Overview())).not.toContain("Scholarship awaited");
  });
});

describe("OFP-19: one of a thing is said as one", () => {
  it("the money sentences of the accounts desk and the principal have a form for one, in three languages", () => {
    const en = translator("en");
    expect(en("deskParity.structureStudentsOne", { count: 1 })).toBe("1 student on it");
    expect(en("deskParity.structureLateSlabOne", { amount: "₹500", days: 1 })).toBe("₹500 after 1 day");
    expect(en("collegeOffice.tilePendingConcessionsOne", { n: 1 })).toBe("1 concession waits for the principal");
    expect(en("collegeHub.approvalConcession", { count: 1 })).toBe("Fee concessions above the office's limit: 1");
    expect(en("payroll.advancesWaitingOne", { count: 1 })).toBe("1 advance ask waiting");
    for (const locale of ["hi", "mr"] as const)
      for (const [ns, key] of [["deskParity", "structureStudents"], ["deskParity", "structureLateSlab"], ["collegeOffice", "tilePendingConcessions"], ["payroll", "advancesWaiting"]] as const)
        expect((DICTIONARIES[locale][ns] as unknown as Record<string, string>)[`${key}One`], `${locale} ${key}`).toBeTruthy();
  });
});
