/**
 * WHAT THE STATE PAYS FOR ONE STUDENT, AND WHAT A CONCESSION TAKEN BACK LEAVES (23 December 2026; MONEY-02 and the four
 * points left for this piece). A scheme gives a student what the record says of them: the category, the family income,
 * the gender, the programme and the kind of seat (Maharashtra's resolution of 8 July 2024). A fact not on record is
 * named, and the lower share is used. Each case is worked out by hand in its title.
 *
 * A scratch ZZ college and a ZZ school of this suite's own, removed by id in afterAll.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { scholarshipClaimSchema, studentScholarshipsSchema, type ScholarshipClaimView } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { createCollegeStructure, decideConcession, saveOfficeSettings, grantCollegeConcession, ledgerFor, pendingConcessions, raiseDemands } from "@/lib/college-fees";
import { claimTotals, createClaim, reconciliationSheet, updateClaim } from "@/lib/scholarships";
import { accountsOverview, financeTable } from "@/lib/accounts";
import { assignPlans, createStructure, grantConcession, publishStructure, revokeConcession } from "@/lib/fees";
import { recordCounterPayment } from "@/lib/fees-payments";
import { pupilFees } from "@/lib/fees-family";
import { summariseDoor } from "@/lib/assistant/summary";
import { todayKey } from "@/lib/dates";
import { POST as claimsPost } from "@/app/api/v1/college/scholarships/claims/route";
import { POST as claimPost } from "@/app/api/v1/college/scholarships/claims/[claimId]/route";
import { GET as mineGet } from "@/app/api/v1/student/scholarships/route";
import { decideConcessionAction, updateClaimAction } from "@/app/(app)/accounts/actions";
import DeskPage from "@/app/(app)/accounts/scholarships/page";
import StructuresPage from "@/app/(app)/accounts/structures/page";
import StudentPage from "@/app/(app)/student/scholarships/page";
import OfficePupilPage from "@/app/(app)/admin/fees/pupils/[studentMembershipId]/page";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";

vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, back: () => undefined, prefetch: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

(globalThis as { React?: typeof React }).React = React;
const draw = async (page: Promise<React.ReactNode>) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await page))).replaceAll("&#x27;", "'");

// Many sign-ins and writes a case: more than the default five seconds on a busy machine.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gapscholar-${who.toLowerCase()}-${STAMP}@test.invalid`;
const R = (rupees: number) => rupees * 100;
const TODAY = todayKey("Asia/Kolkata");
const START = Number(TODAY.slice(5, 7)) >= 6 ? Number(TODAY.slice(0, 4)) : Number(TODAY.slice(0, 4)) - 1;
const KEY = (start: number) => `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];

async function as(who: string, role: string, school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  const session = await getSession();
  if (!session) throw new Error(`no session for ${who} as ${role}`);
  return session;
}
const desk = () => as("accounts", "ACCOUNTS");
const principal = () => as("principal", "PRINCIPAL");
const post = (path: string, body: unknown) => new Request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const asks = (p: Record<string, string> = {}) => ({ searchParams: Promise.resolve(p) }) as never;
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};
const refusal = async (p: Promise<unknown>) => p.then(() => "done", (e: { key?: string }) => e.key ?? String(e));

async function person(who: string, role: string, school = "college"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap scholar ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("2006-01-01T00:00:00Z") }, select: { id: true } })).id;
  users.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZZGS${who}${STAMP}`.slice(0, 24) } : {}) }, select: { id: true } })).id;
}

/** A programme of the college with one structure for each fee group named, all of the same terms. */
async function programme(key: string, regulator: string, groups: string[], lines: [string, number][]): Promise<void> {
  ids[key] = (await db.programme.create({ data: { schoolId: ids.college!, departmentId: ids.dept!, code: `ZZS${key}`.toUpperCase().slice(0, 12), name: `ZZ Gap scholar ${key}`, level: "UG", durationYears: 4, regulator }, select: { id: true } })).id;
  for (const category of groups)
    await createCollegeStructure(await desk(), { academicYearId: ids.year!, programmeId: ids[key]!, yearOfStudy: 1, category: category as never, approvalRef: "ZZ/FRA/8", name: `ZZ ${key} ${category}`, terms: [{ label: "ZZ Year fee", dueDateKey: `${START}-07-15`, lines: lines.map(([head, rupees]) => ({ headId: ids[head]!, amountPaise: R(rupees) })) }], lateFeeSlabs: [] });
}
type Seat = { programme?: string; group: string; quota?: string; seatKind?: string | null; round?: string | null };
type Fact = { category?: string | null; gender?: string | null; annualIncome?: number | null; admissionCategory?: string };
/** A student on the roll, on their programme's fee, with what the record says of them. */
async function student(who: string, seat: Seat, record: Fact): Promise<string> {
  await person(who, "STUDENT");
  const m = ids[`${who}M`]!;
  await db.programmeEnrolment.create({ data: { schoolId: ids.college!, studentMembershipId: m, programmeId: ids[seat.programme ?? "engg"]!, yearOfEntry: START, category: seat.group, quota: seat.quota ?? "CAP", seatKind: seat.seatKind ?? null, roundId: seat.round ? ids[seat.round]! : null } });
  await db.pupilRecord.create({ data: { schoolId: ids.college!, studentMembershipId: m, ...record } });
  await raiseDemands(await desk(), { academicYearId: ids.year!, programmeId: ids[seat.programme ?? "engg"]! });
  return m;
}
async function claim(who: string, scheme: string, more: object = {}): Promise<ScholarshipClaimView> {
  await desk();
  const res = await claimsPost(post("/api/v1/college/scholarships/claims", { studentMembershipId: ids[`${who}M`], scheme, ...more }));
  const body: unknown = await res.json();
  expect([res.status, body]).toEqual([200, expect.objectContaining({ scheme })]);
  return scholarshipClaimSchema.parse(body);
}
const GIRL: Fact = { category: "EWS", gender: "F", annualIncome: 500_000 };

beforeAll(async () => {
  const school = async (key: string, kind: string) => {
    ids[key] = (await db.school.create({ data: { name: `ZZ Gap scholar ${key} ${STAMP}`, slug: `zz-gap-scholar-${key}-${STAMP}`, code: `ZZGS${key[0]}${STAMP}`, contactEmail: MAIL(`office${key}`), timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
  };
  await school("college", "COLLEGE");
  await school("school", "SCHOOL");
  await db.schoolModule.createMany({ data: ["ACADEMICS", "SCHOLARSHIPS"].map((module) => ({ schoolId: ids.college!, module })) });
  await person("accounts", "ACCOUNTS");
  await person("principal", "PRINCIPAL");
  await person("office", "ADMIN");
  await person("head", "ADMIN", "school");
  const year = async (at: string, start: number, isCurrent: boolean) => (await db.academicYear.create({ data: { schoolId: ids[at]!, name: `${start}–${(start + 1) % 100}`, startDate: new Date(`${start}-06-01T00:00:00Z`), endDate: new Date(`${start + 1}-05-31T00:00:00Z`), isCurrent }, select: { id: true } })).id;
  ids.last = await year("college", START - 1, false);
  ids.year = await year("college", START, true);
  ids.schoolYear = await year("school", START, true);
  ids.dept = (await db.department.create({ data: { schoolId: ids.college!, code: "ENG", name: "ZZ Gap scholar Engineering" }, select: { id: true } })).id;
  for (const [key, kind] of [["tuition", "TUITION"], ["development", "DEVELOPMENT"], ["exam", "EXAM"]] as const) ids[key] = (await db.feeHead.create({ data: { schoolId: ids.college!, name: `ZZ ${key}`, code: key.slice(0, 3).toUpperCase(), kind }, select: { id: true } })).id;
  ids.schoolTuition = (await db.feeHead.create({ data: { schoolId: ids.school!, name: "ZZ Tuition", code: "TUI", kind: "TUITION" }, select: { id: true } })).id;
  await programme("engg", "AICTE", ["EWS", "OBC", "OPEN", "VJNT", "MANAGEMENT"], [["tuition", 100_000]]);
  await programme("mixed", "AICTE", ["OBC"], [["tuition", 100_000], ["development", 10_000], ["exam", 5_000]]);
  await programme("bsc", "UGC", ["EWS"], [["tuition", 100_000]]);
  const round = async (key: string, kind: string) => (ids[key] = (await db.admissionRound.create({ data: { schoolId: ids.college!, intakeYear: START, kind, name: `ZZ ${kind}`, opensAt: new Date(`${START}-06-01T00:00:00Z`), closesAt: new Date(`${START}-07-01T00:00:00Z`) }, select: { id: true } })).id);
  await round("cap", "CAP_1");
  await round("institute", "INSTITUTE");
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("MONEY-02: a girl on a professional seat from the State's rounds owes no tuition", () => {
  it("weaker section, income Rs 5,00,000, tuition Rs 1,00,000: Rs 1,00,000 from the State and nothing from her; a boy owes Rs 50,000", async () => {
    const girl = await student("girl", { group: "EWS", seatKind: "OPEN", round: "cap" }, GIRL);
    const boy = await student("boy", { group: "EWS", seatKind: "OPEN", round: "cap" }, { ...GIRL, gender: "M" });
    expect((await claim("girl", "RSM_FEE_SCHOLARSHIP_50")).expectedPaise).toBe(R(1_00_000));
    expect((await ledgerFor(girl)).totals).toMatchObject({ demandPaise: R(1_00_000), scholarshipReceivablePaise: R(1_00_000), netDuePaise: 0 });
    expect((await pupilFees(await as("girl", "STUDENT"))).totals.outstandingPaise).toBe(0);
    expect((await claim("boy", "RSM_FEE_SCHOLARSHIP_50")).expectedPaise).toBe(R(50_000));
    expect((await ledgerFor(boy)).totals).toMatchObject({ scholarshipReceivablePaise: R(50_000), netDuePaise: R(50_000) });
  });

  it("an OBC girl with Rs 5,00,000 a year is not refused the backward-class scheme: tuition Rs 1,00,000 and exam Rs 5,000, not the development fee; an SEBC boy is given half the tuition", async () => {
    await student("obcGirl", { programme: "mixed", group: "OBC", round: "cap" }, { category: "OBC", gender: "F", annualIncome: 500_000 });
    await student("sebcBoy", { programme: "mixed", group: "OBC", round: "cap" }, { category: "SEBC", gender: "M", annualIncome: 500_000 });
    expect((await claim("obcGirl", "OBC_POST_MATRIC")).expectedPaise).toBe(R(1_05_000));
    expect((await claim("sebcBoy", "OBC_POST_MATRIC")).expectedPaise).toBe(R(50_000));
  });

  it("outside it: an institute-level round, a course of no council, an income of Rs 8,00,001, and a management seat, which every scheme for one group is closed to", async () => {
    await student("level", { group: "EWS", quota: "INSTITUTE", round: "institute" }, GIRL);
    await student("science", { programme: "bsc", group: "EWS", round: "cap" }, GIRL);
    await student("over", { group: "EWS", round: "cap" }, { ...GIRL, annualIncome: 800_001 });
    await student("managed", { group: "MANAGEMENT", quota: "MANAGEMENT", seatKind: "MANAGEMENT" }, { ...GIRL, category: "SC", annualIncome: 1_00_000 });
    expect((await claim("level", "EBC")).expectedPaise).toBe(R(50_000));
    expect((await claim("science", "EBC")).expectedPaise).toBe(R(50_000));
    expect(await refusal(createClaim(await desk(), { studentMembershipId: ids.overM!, scheme: "EBC" }))).toBe("collegeOffice.refuseSchemeNotOpen");
    expect(await refusal(createClaim(await desk(), { studentMembershipId: ids.managedM!, scheme: "GOI_POST_MATRIC_SC" }))).toBe("collegeOffice.refuseSchemeNotOpen");
  });

  it("a nomadic group qualifies where VJ/NT does, the old word serves while the category is blank, and nothing on record names the category", async () => {
    await student("nomad", { group: "VJNT", round: "cap" }, { category: "NT_B", gender: "M", annualIncome: 90_000, admissionCategory: "VJNT" });
    await student("blank", { group: "VJNT", round: "cap" }, { category: null, gender: "M", annualIncome: 90_000, admissionCategory: "VJNT" });
    expect((await claim("nomad", "VJNT_SBC")).expectedPaise).toBe(R(1_00_000));
    expect((await claim("blank", "VJNT_SBC")).expectedPaise).toBe(R(1_00_000));
    await person("nobody", "STUDENT");
    expect(await refusal(createClaim(await desk(), { studentMembershipId: ids.nobodyM!, scheme: "VJNT_SBC" }))).toBe("collegeOffice.refuseSchemeNoCategory");
    // The State's sheet: the student's own category, or the old word while it is blank.
    const { csv } = await reconciliationSheet(await desk(), "VJNT_SBC", KEY(START), t);
    expect(csv).toContain("Nomadic Tribe (B)");
    expect(csv.split("\n").find((l) => l.includes("blank"))).toContain("VJNT");
  });

  it("the student's page and the phone's door give the same share, and the assistant is not handed the category", async () => {
    await as("obcGirl", "STUDENT");
    const html = await draw(StudentPage(asks()));
    expect(html).toContain("Your category: Other Backward Class.");
    expect(html).toContain("100 % of tuition and examination fees");
    // Open to her up to Rs 8,00,000, not up to the table's Rs 1,00,000.
    expect(html).toMatch(/Post-matric scholarship \(OBC\)<\/td><td[^>]*>₹8,00,000/);
    const mine = studentScholarshipsSchema.parse(await (await mineGet(new Request("http://localhost/api/v1/student/scholarships"))).json());
    // The old word stays in the field an installed phone reads.
    expect([mine.category, mine.socialCategory]).toEqual(["OBC", "OBC"]);
    expect(mine.schemes.find((s) => s.scheme === "OBC_POST_MATRIC")).toMatchObject({ eligible: true, coversPercent: 100, heads: ["TUITION", "EXAM"], incomeCeilingRupees: 800_000, missing: [] });
    expect(mine.schemes.find((s) => s.scheme === "GOI_POST_MATRIC_SC")).toMatchObject({ eligible: false, coversPercent: 100, incomeCeilingRupees: 250_000 });
    expect(summariseDoor(mine, { door: "/api/v1/student/scholarships", hints: { window: null } as never, question: "my scholarships", firstNumber: 1 }).text).not.toMatch(/category: /i);
  });

  it("the office may type its own sum, and it stands", async () => {
    await student("orphan", { group: "OPEN", round: "cap" }, { category: "GENERAL", gender: "M", annualIncome: 100_000 });
    expect((await claim("orphan", "OTHER", { expectedPaise: R(1_00_000) })).expectedPaise).toBe(R(1_00_000));
    expect((await ledgerFor(ids.orphanM!)).totals.netDuePaise).toBe(0);
  });

  it("an empty box never wipes a sum the office typed: refused under the box where the scheme has no share to work it out from", async () => {
    await student("gift", { group: "OPEN", round: "cap" }, { category: "GENERAL", gender: "M", annualIncome: 100_000 });
    const c = await claim("gift", "OTHER", { expectedPaise: R(1_00_000) });
    await desk();
    const said = await updateClaimAction(FORM_IDLE, form({ claimId: c.id, action: "EXPECTED", expected: "", back: "/accounts/scholarships" }));
    expect(said).toMatchObject({ ok: false, field: "expected", message: t("fees.refuseAmount") });
    expect((await ledgerFor(ids.giftM!)).totals.netDuePaise).toBe(0);
  });

  it("last year's claim, its term of Rs 1,00,000 since carried into this year: an empty box is refused and leaves the Rs 30,000 typed; Rs 50,000 typed stands", async () => {
    const m = await student("carried", { group: "EWS", round: "cap" }, { ...GIRL, gender: "M" });
    await db.feeDemand.create({ data: { schoolId: ids.college!, studentMembershipId: m, academicYearId: ids.last!, label: "ZZ Last year", dueDate: new Date(`${START - 1}-07-15T00:00:00Z`), grossPaise: R(1_00_000), concessionPaise: 0, netPaise: R(1_00_000), paidPaise: R(10_000), status: "CARRIED", linesJson: JSON.stringify([{ headId: ids.tuition, code: "TUI", name: "ZZ tuition", grossPaise: R(1_00_000), concessionPaise: 0 }]) } });
    const c = await createClaim(await desk(), { studentMembershipId: m, scheme: "EBC", academicYear: KEY(START - 1), expectedPaise: R(30_000) });
    expect(await refusal(updateClaim(await desk(), c.id, { action: "EXPECTED" }))).toBe("fees.refuseAmount");
    expect((await db.scholarshipClaim.findUniqueOrThrow({ where: { id: c.id }, select: { expectedPaise: true } })).expectedPaise).toBe(R(30_000));
    expect((await updateClaim(await desk(), c.id, { action: "EXPECTED", amountPaise: R(50_000) })).expectedPaise).toBe(R(50_000));
  });

  it("the fee structures say fee group", async () => {
    await desk();
    const html = await draw(StructuresPage(asks()));
    expect(html).toContain("Fee group");
    expect(html).not.toContain(">Category<");
  });
});

describe("SCHOLAR-3: a fact not on record is named, and the lower share is used until it is there", () => {
  it("gender and seat unknown: half expected and both named at the desk; put on record and worked out again, the whole; once sanctioned it stays", async () => {
    const m = await student("unsaid", { group: "EWS", quota: "INSTITUTE" }, { ...GIRL, gender: null });
    await desk();
    const html = await draw(DeskPage(asks({ student: m })));
    expect(html).toContain("Not on record: gender, whether the seat came from the State's rounds. The lower share is used until the office records it.");
    expect(html).toContain("₹50,000");
    const c = await claim("unsaid", "RSM_FEE_SCHOLARSHIP_50");
    expect(c.expectedPaise).toBe(R(50_000));
    await as("unsaid", "STUDENT");
    expect(await draw(StudentPage(asks()))).toContain("Not on record: gender, whether the seat came from the State's rounds.");
    await db.pupilRecord.update({ where: { studentMembershipId: m }, data: { gender: "F" } });
    await db.programmeEnrolment.updateMany({ where: { studentMembershipId: m }, data: { quota: "CAP" } });
    // Left empty at the desk, it is worked out afresh; typed, it is the office's own.
    await desk();
    const again = await updateClaimAction(FORM_IDLE, form({ claimId: c.id, action: "EXPECTED", expected: "", back: "/accounts/scholarships" }));
    expect(again.message).toBe(t("collegeOffice.claimUpdated"));
    expect((await ledgerFor(m)).totals.netDuePaise).toBe(0);
    const step = (body: object) => claimPost(post(`/api/v1/college/scholarships/claims/${c.id}`, body), { params: Promise.resolve({ claimId: c.id }) });
    expect(await (await step({ action: "EXPECTED", amountPaise: R(70_000) })).json()).toMatchObject({ expectedPaise: R(70_000), status: "APPLIED" });
    expect((await step({ action: "SANCTION", amountPaise: R(60_000), on: TODAY })).status).toBe(200);
    expect((await step({ action: "EXPECTED" })).status).not.toBe(200);
    expect((await ledgerFor(m)).totals).toMatchObject({ scholarshipReceivablePaise: R(60_000), netDuePaise: R(40_000) });
  });

  it("no income on record: an SC student is not refused, and the income is named", async () => {
    await student("unread", { group: "OPEN", round: "cap" }, { category: "SC", gender: "M", annualIncome: null });
    await as("unread", "STUDENT");
    const mine = studentScholarshipsSchema.parse(await (await mineGet(new Request("http://localhost/api/v1/student/scholarships"))).json());
    expect(mine.schemes.find((s) => s.scheme === "GOI_POST_MATRIC_SC")).toMatchObject({ eligible: true, missing: ["income"] });
  });
});

describe("SCHOLAR-1 and SCHOLAR-2: the sums of the claims", () => {
  it("SCHOLAR-1: Rs 60,000 sanctioned stands, Rs 40,000 was rejected after its sanction and Rs 30,000 lapsed: one sanctioned, Rs 60,000", async () => {
    const before = await claimTotals(await principal(), KEY(START));
    for (const [who, rupees, end] of [["stands", 60_000, null], ["rejected", 40_000, "REJECT"], ["lapsed", 30_000, "LAPSE"]] as const) {
      await student(who, { group: "OPEN", round: "cap" }, { category: "GENERAL", gender: "M", annualIncome: 900_000 });
      const c = await claim(who, "OTHER", { expectedPaise: R(rupees) });
      await updateClaim(await desk(), c.id, { action: "SANCTION", amountPaise: R(rupees), on: TODAY });
      if (end) await updateClaim(await desk(), c.id, { action: end, reason: "ZZ the State said no" });
    }
    const after = await claimTotals(await principal(), KEY(START));
    expect([after.sanctioned - before.sanctioned, after.sanctionedPaise - before.sanctionedPaise]).toEqual([1, R(60_000)]);
  });

  it("SCHOLAR-2: last year's claim of Rs 20,000 paid this year is this year's at the desk and in the yearly table", async () => {
    const m = await student("late", { group: "OPEN", round: "cap" }, { category: "GENERAL", gender: "M", annualIncome: 900_000 });
    const read = async () => [(await accountsOverview(await principal())).incomeExpense.scholarshipsDisbursedPaise, (await financeTable(ids.college!)).years.find((y) => y.academicYear === KEY(START))!.scholarshipsDisbursedPaise];
    const [desk0, table0] = await read();
    expect(desk0).toBe(table0);
    await db.feeDemand.create({ data: { schoolId: ids.college!, studentMembershipId: m, academicYearId: ids.last!, label: "ZZ Last year", dueDate: new Date(`${START - 1}-07-15T00:00:00Z`), grossPaise: R(20_000), concessionPaise: 0, netPaise: R(20_000), status: "OPEN", linesJson: JSON.stringify([{ headId: ids.tuition, code: "TUI", name: "ZZ tuition", grossPaise: R(20_000), concessionPaise: 0 }]) } });
    const c = await createClaim(await desk(), { studentMembershipId: m, scheme: "OTHER", academicYear: KEY(START - 1), expectedPaise: R(20_000) });
    await updateClaim(await desk(), c.id, { action: "SANCTION", amountPaise: R(20_000), on: TODAY });
    await updateClaim(await desk(), c.id, { action: "DISBURSE", amountPaise: R(20_000), on: TODAY, reference: `ZZGS${STAMP}` });
    expect(await read()).toEqual([desk0! + R(20_000), desk0! + R(20_000)]);
  });
});

describe("SCHOLAR-4: a concession that was in a term before its first payment, taken back", () => {
  const ask = async (who: string, rupees: number) => {
    const c = await grantCollegeConcession(await desk(), { studentMembershipId: ids[`${who}M`]!, headId: null, kind: "AMOUNT", value: R(rupees), reason: "ZZ hardship", authority: "ZZ Governing body" });
    return c;
  };
  const approved = async (who: string, rupees: number) => {
    const c = await ask(who, rupees);
    if (c.approvalStatus === "PENDING") await decideConcession(await principal(), c.id, { approve: true });
    return c;
  };
  const term = async (who: string) => {
    const d = await db.feeDemand.findFirstOrThrow({ where: { studentMembershipId: ids[`${who}M`], academicYearId: ids.year }, select: { grossPaise: true, concessionPaise: true, netPaise: true, paidPaise: true, status: true, linesJson: true } });
    const lines = JSON.parse(d.linesJson) as { concessionPaise: number; creditOn?: string }[];
    expect(lines.reduce((a, l) => a + l.concessionPaise, 0)).toBe(d.concessionPaise);
    expect(d.netPaise).toBe(d.grossPaise - d.concessionPaise);
    return { net: d.netPaise, paid: d.paidPaise, status: d.status, credit: lines.filter((l) => l.creditOn).reduce((a, l) => a + l.concessionPaise, 0) };
  };

  it("Rs 20,000 off Rs 1,00,000, Rs 80,000 paid, taken back: the office reads Rs 20,000 beforehand, the term asks it, and another Rs 20,000 is a credit the principal is told of", async () => {
    const m = await student("back", { group: "OPEN", round: "cap" }, {});
    const first = await approved("back", 20_000);
    await recordCounterPayment(await desk(), { studentMembershipId: m, amountPaise: R(80_000), method: "CASH" });
    expect(await term("back")).toEqual({ net: R(80_000), paid: R(80_000), status: "PAID", credit: 0 });
    await desk();
    expect(await draw(OfficePupilPage({ params: Promise.resolve({ studentMembershipId: m }) }))).toContain("Money is already paid on ZZ Year fee. If you take this back, the student owes ₹20,000 more there.");
    await revokeConcession(await desk(), first.id);
    expect(await term("back")).toEqual({ net: R(1_00_000), paid: R(80_000), status: "PART", credit: 0 });
    // A later one of the same worth.
    const second = await ask("back", 20_000);
    expect(second.approvalStatus).toBe("PENDING");
    expect((await pendingConcessions(await principal())).items.find((x) => x.id === second.id)).toMatchObject({ onPaidTermsPaise: R(20_000), overPaidPaise: 0 });
    const said = await decideConcessionAction(FORM_IDLE, form({ concessionId: second.id, approve: "1", back: "/accounts/concessions" }));
    expect(said.message).toBe(t("collegeOffice.concessionCredited", { amount: "₹20,000", terms: "ZZ Year fee" }));
    expect(await term("back")).toEqual({ net: R(80_000), paid: R(80_000), status: "PAID", credit: R(20_000) });
  });

  it("one taken back before this was mended, Rs 20,000 still in the term: a smaller one of Rs 6,000 is what the term gives, once", async () => {
    const m = await student("older", { group: "OPEN", round: "cap" }, {});
    const first = await approved("older", 20_000);
    await recordCounterPayment(await desk(), { studentMembershipId: m, amountPaise: R(10_000), method: "CASH" });
    // As the code before left it: taken back, and the term not written again.
    await db.feeConcession.update({ where: { id: first.id }, data: { revokedAt: new Date() } });
    await approved("older", 6_000);
    expect(await term("older")).toEqual({ net: R(94_000), paid: R(10_000), status: "PART", credit: R(6_000) });
  });

  it("two in the term from the start, Rs 3,000 and Rs 4,000: taking the first back leaves the second", async () => {
    const m = await student("two", { group: "OPEN", round: "cap" }, {});
    const first = await approved("two", 3_000);
    await approved("two", 4_000);
    await recordCounterPayment(await desk(), { studentMembershipId: m, amountPaise: R(10_000), method: "CASH" });
    await revokeConcession(await desk(), first.id);
    expect(await term("two")).toEqual({ net: R(96_000), paid: R(10_000), status: "PART", credit: 0 });
  });

  it("one that a lowered limit sent back to the principal, Rs 4,000 still in the part-paid term, goes out when it is taken back, and the office reads so beforehand", async () => {
    const m = await student("sent", { group: "OPEN", round: "cap" }, {});
    const first = await approved("sent", 4_000);
    expect(first.approvalStatus).toBe("APPROVED");
    await recordCounterPayment(await desk(), { studentMembershipId: m, amountPaise: R(10_000), method: "CASH" });
    await saveOfficeSettings(await as("office", "ADMIN"), { concessionLimitPaise: R(1_000) });
    try {
      await raiseDemands(await desk(), { academicYearId: ids.year!, programmeId: ids.engg! });
      expect((await db.feeConcession.findUniqueOrThrow({ where: { id: first.id }, select: { approvalStatus: true } })).approvalStatus).toBe("PENDING");
      expect((await term("sent")).net).toBe(R(96_000));
      await desk();
      expect(await draw(OfficePupilPage({ params: Promise.resolve({ studentMembershipId: m }) }))).toContain("the student owes ₹4,000 more there.");
      await revokeConcession(await desk(), first.id);
      expect(await term("sent")).toEqual({ net: R(1_00_000), paid: R(10_000), status: "PART", credit: 0 });
      await approved("sent", 4_000);
      expect(await term("sent")).toEqual({ net: R(96_000), paid: R(10_000), status: "PART", credit: R(4_000) });
    } finally {
      await saveOfficeSettings(await as("office", "ADMIN"), { concessionLimitPaise: R(5_000) });
    }
  });

  it("one that a lowered limit sent back to the principal goes out of the part-paid term when the principal refuses it, who reads so beforehand; one never applied changes nothing", async () => {
    const m = await student("refused", { group: "OPEN", round: "cap" }, {});
    const first = await approved("refused", 4_000);
    await recordCounterPayment(await desk(), { studentMembershipId: m, amountPaise: R(10_000), method: "CASH" });
    await saveOfficeSettings(await as("office", "ADMIN"), { concessionLimitPaise: R(1_000) });
    try {
      await raiseDemands(await desk(), { academicYearId: ids.year!, programmeId: ids.engg! });
      expect(await term("refused")).toEqual({ net: R(96_000), paid: R(10_000), status: "PART", credit: 0 });
      const waiting = async (id: string) => (await pendingConcessions(await principal())).items.find((x) => x.id === id)!;
      expect((await waiting(first.id)).owedIfRefused).toEqual({ owedPaise: R(4_000), terms: ["ZZ Year fee"] });
      await decideConcession(await principal(), first.id, { approve: false });
      expect(await term("refused")).toEqual({ net: R(1_00_000), paid: R(10_000), status: "PART", credit: 0 });
      // A second that was never in the term: nothing is said of its refusal, and the term stays as it is.
      const second = await ask("refused", 6_000);
      expect(await waiting(second.id)).not.toHaveProperty("owedIfRefused");
      await decideConcession(await principal(), second.id, { approve: false });
      expect(await term("refused")).toEqual({ net: R(1_00_000), paid: R(10_000), status: "PART", credit: 0 });
      // One approved afterwards is a credit, whole.
      await approved("refused", 5_000);
      expect(await term("refused")).toEqual({ net: R(95_000), paid: R(10_000), status: "PART", credit: R(5_000) });
    } finally {
      await saveOfficeSettings(await as("office", "ADMIN"), { concessionLimitPaise: R(5_000) });
    }
  });

  it("a school's part-paid instalment stays as it was, and its office reads no such line", async () => {
    await person("pupil", "STUDENT", "school");
    const office = () => as("head", "ADMIN", "school");
    const structure = await createStructure(await office(), { academicYearId: ids.schoolYear!, name: "ZZ Class 5", gradeLevel: null, instalments: [{ label: "ZZ April", dueDateKey: `${START}-07-15`, lines: [{ headId: ids.schoolTuition!, amountPaise: R(10_000) }] }] });
    await publishStructure(await office(), structure);
    await assignPlans(await office(), { structureId: structure, studentMembershipIds: [ids.pupilM!] });
    const c = await grantConcession(await office(), { studentMembershipId: ids.pupilM!, headId: null, kind: "AMOUNT", value: R(2_000), reason: "ZZ hardship" });
    await recordCounterPayment(await office(), { studentMembershipId: ids.pupilM!, amountPaise: R(1_000), method: "CASH" });
    await office();
    expect(await draw(OfficePupilPage({ params: Promise.resolve({ studentMembershipId: ids.pupilM! }) }))).not.toContain("If you take this back");
    await revokeConcession(await office(), c);
    expect(await db.feeDemand.findFirstOrThrow({ where: { studentMembershipId: ids.pupilM! }, select: { netPaise: true, paidPaise: true } })).toEqual({ netPaise: R(8_000), paidPaise: R(1_000) });
  });
});
