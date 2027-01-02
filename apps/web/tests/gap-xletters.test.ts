/**
 * What a reader saw wrong on the pages of the councils' letters, their points, admissions and the operator's calendar
 * (December 2026), each held by the page or the rule it was seen on.
 *
 * Scratch ZZ colleges of this suite's own, removed afterwards by the ids collected here. The clock stands at
 * 23 December 2026, so that the days left and the session do not move with the day the suite runs.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import * as c from "@edulink/contracts";
import * as lib from "@/lib/approvals";
import { aicteSheet } from "@/lib/aicte-sheet";
import { remindApprovals } from "@/lib/approval-reminders";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), notFound: () => { throw new Error("NOT FOUND PAGE"); }, usePathname: () => "/", useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx, requireSuperuser: async () => who.ctx }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), getSession: async () => who.ctx }));
vi.mock("@/lib/operator-college", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/operator-college")>()),
  listRegulatorNotices: async () => [],
  regulatorCalendar: async () => ({ items: [{ code: "AFFILIATION", from: "2027-01-01", to: "2027-02-28", openNow: false, daysToOpen: 9, remind: ["IQAC", "ADMIN"], colleges: [], noticed: false, note: null, source: "https://example.test/" }] }),
}));

vi.stubGlobal("React", React);
const db = new PrismaClient();
const STAMP = Date.now();
const schools: string[] = [];
const users: string[] = [];
const id = () => `zzgxl${randomUUID().replaceAll("-", "")}`;
const EN = translator("en", "COLLEGE");
let n = 0;

async function college(name: string, more: Record<string, unknown> = {}): Promise<string> {
  n += 1;
  const s = await db.school.create({ data: { name: `ZZ Gap xletters ${name} ${STAMP}`, slug: `zz-gap-xletters-${n}-${STAMP}`, code: `ZGXL${n}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-xletters-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, ...more }, select: { id: true } });
  schools.push(s.id);
  return s.id;
}
async function office(schoolId: string, role = "ADMIN"): Promise<ActiveContext> {
  const user = id();
  await db.user.create({ data: { id: user, name: `ZZ Gap xletters ${role}`, email: `${user}@test.invalid`, prefs: "{}" } });
  users.push(user);
  const m = await db.membership.create({ data: { userId: user, schoolId, role, status: "ACTIVE" }, select: { id: true } });
  return { sessionId: "zz", membershipId: m.id, schoolId, role, user: { id: user, name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false } } as unknown as ActiveContext;
}
async function programme(schoolId: string, code: string, regulator: string, intake: number) {
  const departmentId = (await db.department.create({ data: { schoolId, code: `D${code}`, name: `ZZ Department ${code}` }, select: { id: true } })).id;
  const p = await db.programme.create({ data: { schoolId, departmentId, code, name: `ZZ ${code} course`, level: "UG", durationYears: 4, intake, regulator }, select: { id: true } });
  const scheme = await db.scheme.create({ data: { schoolId, programmeId: p.id, name: `ZZ scheme ${code}`, effectiveYear: 2020 }, select: { id: true } });
  return { id: p.id, scheme: scheme.id };
}
async function admit(schoolId: string, p: { id: string; scheme: string }, count: number, year = 2026) {
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id() }));
  await db.user.createMany({ data: rows.map((r, i) => ({ id: r.user, name: `ZZ Gap xletters student ${i + 1}`, email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId, role: "STUDENT", status: "ACTIVE" })) });
  await db.studentProgramme.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, programmeId: p.id, schemeId: p.scheme, entryYear: year, yearOfStudy: 2026 - year + 1 })) });
  await db.programmeEnrolment.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, programmeId: p.id, yearOfEntry: year, category: "OPEN", quota: "CAP", status: "ACTIVE", seatKind: "OPEN" })) });
}
const letter = (more: Record<string, unknown>) => c.approvalSaveSchema.parse({ kind: "COUNCIL_YEARLY", body: "AICTE", fromSession: 2026, toSession: 2026, ...more });
const save = (ctx: ActiveContext, more: Record<string, unknown>) => lib.saveApproval(ctx, letter(more));
const FIRE = { kind: "FIRE_SAFETY", body: "FIRE_SERVICE", fromSession: null, toSession: null };
const draw = (node: React.ReactNode) => renderToStaticMarkup(React.createElement(ToastProvider, null, node));
/** A page with parts that read by themselves. */
async function drawWhole(node: React.ReactNode): Promise<string> {
  let out = "";
  await new Promise<void>((resolve, reject) => {
    const sink = new Writable({ write(chunk, _, done) { out += String(chunk); done(); } });
    sink.on("finish", resolve);
    const stream = renderToPipeableStream(React.createElement(ToastProvider, null, node), { onAllReady: () => stream.pipe(sink), onError: reject });
  });
  return out;
}
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const register = async (ctx: ActiveContext, query: Record<string, string> = {}) => {
  who.ctx = ctx;
  const { default: Page } = await import("@/app/(app)/admin/approvals/page");
  return draw(await Page({ searchParams: Promise.resolve(query) }));
};

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T06:00:00.000Z") });
});
afterAll(async () => {
  vi.useRealTimers();
  if (users.length) await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 600_000);

describe("LET-0: the letters' seats beside a round's own", () => {
  let school = "";
  let ctx: ActiveContext;
  let be: Awaited<ReturnType<typeof programme>>;
  let bca: Awaited<ReturnType<typeof programme>>;
  const applicant = async (roundId: string, programmeId: string, more: Record<string, unknown> = {}) =>
    (await db.collegeApplication.create({ data: { schoolId: school, roundId, programmeId, number: (n += 1), applicantName: `ZZ Applicant ${n}`, category: "OPEN", quota: "INSTITUTE", socialCategory: "OPEN", seatKind: "OPEN", status: "FEE_DUE", birthdate: new Date("2006-05-20T00:00:00Z"), ...more } as never, select: { id: true } })).id;
  const round = async (name: string, programmeId: string | null, seats: number) =>
    (await db.admissionRound.create({ data: { schoolId: school, programmeId, intakeYear: 2026, kind: "INSTITUTE", name, opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date("2030-05-31T23:59:59Z"), seatsJson: JSON.stringify({ OPEN: seats }), seatPlanJson: JSON.stringify({ OPEN: seats }) }, select: { id: true } })).id;
  const roundPage = async (roundId: string) => {
    who.ctx = ctx;
    const { default: Page } = await import("@/app/(app)/admin/college-admissions/page");
    return draw(await Page({ searchParams: Promise.resolve({ round: roundId }) }));
  };
  const applicationPage = async (applicationId: string) => {
    who.ctx = ctx;
    const { default: Page } = await import("@/app/(app)/admin/college-admissions/[applicationId]/page");
    return draw(await Page({ params: Promise.resolve({ applicationId }), searchParams: Promise.resolve({}) }));
  };
  const warned = (html: string) => /data-testid="letter-seats"[^>]*>(.*?)<\/div>/.exec(html)?.[1]?.replace(/<[^>]+>/g, " ") ?? null;
  beforeAll(async () => {
    school = await college("Seats", { region: "Maharashtra" });
    await db.schoolModule.createMany({ data: ["ADMISSIONS", "ACADEMICS"].map((module) => ({ schoolId: school, module })) });
    ctx = await office(school);
    be = await programme(school, "ZZBE", "AICTE", 30);
    bca = await programme(school, "ZZBCA", "AICTE", 60);
    await save(ctx, { letterNumber: "EOA/SEATS", letterDate: "2026-04-10", seats: [{ programmeId: be.id, seats: 1 }] });
    await admit(school, be, 6);
  }, 60_000);

  it("a round of 30 seats where the letter gives 1 and the first year holds 6 says both, by the register's own numbers", async () => {
    const roundId = await round("ZZ engineering", be.id, 30);
    const row = (await lib.approvals(ctx, { session: 2026 })).courses.find((x) => x.code === "ZZBE")!;
    expect([row.seats, row.admitted]).toEqual([1, 6]);
    const said = warned(await roundPage(roundId));
    expect(said).toContain("ZZBE");
    expect(said).toContain("Seats by the letters: 1");
    expect(said).toContain("students already in the first year: 6");
    expect(said).toContain("seats this round offers: 30");
  });
  it("the application says it before the button that admits, and the button stays", async () => {
    const roundId = (await db.admissionRound.findFirstOrThrow({ where: { schoolId: school, programmeId: be.id }, select: { id: true } })).id;
    const page = await applicationPage(await applicant(roundId, be.id));
    expect(warned(page)).toContain("Seats by the letters: 1");
    expect(page.indexOf('data-testid="letter-seats"')).toBeLessThan(page.indexOf(`>${EN("collegeOffice.admit")}<`));
    // A seat the principal gave beyond the limits is outside the letters' number.
    expect(warned(await applicationPage(await applicant(roundId, be.id, { supernumeraryAt: new Date(), supernumeraryReason: "ZZ orphan" })))).toBeNull();
  });
  it("nothing is said where no letter gives seats, nor where the letter has room for the round", async () => {
    const roundId = await round("ZZ computer", bca.id, 40);
    const applicationId = await applicant(roundId, bca.id);
    expect([warned(await roundPage(roundId)), warned(await applicationPage(applicationId))]).toEqual([null, null]);
    await save(ctx, { letterNumber: "EOA/BCA", letterDate: "2026-04-12", seats: [{ programmeId: bca.id, seats: 40 }] });
    await admit(school, bca, 2);
    expect([warned(await roundPage(roundId)), warned(await applicationPage(applicationId))]).toEqual([null, null]);
  });
  it("LET-15: an allotted student's form stands under the student, not in the last column of a table", async () => {
    const roundId = await round("ZZ allotted", bca.id, 40);
    await db.capAllotment.create({ data: { schoolId: school, roundId, programmeId: bca.id, cetApplicationId: "ZZEN1", applicantName: "ZZ Allotted", category: "OPEN", quota: "CAP", seatKind: "OPEN", programmeCode: "ZZBCA", meritNumber: 7 } });
    const page = await roundPage(roundId);
    const at = page.indexOf('name="capAllotmentId"');
    expect(at).toBeGreaterThan(page.indexOf("ZZ Allotted"));
    expect(page.slice(0, at).lastIndexOf("<table")).toBeLessThan(page.slice(0, at).lastIndexOf("</table>"));
  });
});

describe("LET-1: a letter marked granted, and who gives it", () => {
  const bare = { kind: "COUNCIL_YEARLY", body: "AICTE", purpose: "YEARLY", state: "GRANTED", fromSession: "2026", toSession: "2026" };
  it("the untouched form is refused at the letter's number and saves nothing", async () => {
    const school = await college("Bare");
    who.ctx = await office(school);
    const { saveLetterAction } = await import("@/app/(app)/admin/approvals/actions");
    expect(await saveLetterAction(FORM_IDLE, form(bare))).toMatchObject({ ok: false, field: "letterNumber" });
    expect(await db.collegeApproval.count({ where: { schoolId: school } })).toBe(0);
    // A number, a date or the paper is enough, and a letter only planned or applied for needs none.
    const ctx = who.ctx as ActiveContext;
    await save(ctx, { letterNumber: "EOA/1" });
    await save(ctx, { letterDate: "2026-04-30" });
    await save(ctx, { state: "PLANNED" });
    await save(ctx, { state: "APPLIED", appliedOn: "2026-02-02" });
    const fileId = `${randomUUID()}.pdf`;
    await db.uploadTicket.create({ data: { userId: ctx.user.id, fileId, mime: "application/pdf", size: 10 } });
    const papered = await save(ctx, { purpose: "MORE_SEATS", fileId });
    // Put right without its paper sent again, it still has it.
    expect((await save(ctx, { id: papered.id, purpose: "MORE_SEATS", note: "ZZ read" })).fileId).toBe(fileId);
  });
  it("the form starts on the council of the college's programmes, and on nobody where they have none", async () => {
    const { default: Page } = await import("@/app/(app)/admin/approvals/new/page");
    const first = async (name: string, councils: string[]) => {
      const school = await college(name);
      for (const [i, regulator] of councils.entries()) await programme(school, `ZZ${name}${i}`, regulator, 60);
      who.ctx = await office(school);
      const select = /<select[^>]*name="body"[^>]*>(.*?)<\/select>/.exec(draw(await Page()))![1]!;
      return /<option value="([^"]*)" selected/.exec(select)?.[1];
    };
    expect(await first("Pharmacy", ["AICTE", "PCI", "PCI"])).toBe("PCI");
    expect(await first("Engineering", ["AICTE", "UGC", "UGC"])).toBe("AICTE");
    expect(await first("Arts", ["UGC", "OTHER"])).toBe("");
  });
});

describe("what stands for a session", () => {
  let school = "";
  let ctx: ActiveContext;
  const line = async (kind: string, session = 2026) => (await lib.approvals(ctx, { session })).expected.find((e) => e.kind === kind)!;
  beforeAll(async () => {
    school = await college("Standing", { aicteApprovalRef: "ZZ/TYPED/1", ugcApprovalRef: "ZZ/UGC/2" });
    ctx = await office(school);
    await programme(school, "ZZME", "AICTE", 60);
  });

  it("LET-2: a certificate that ends before the session begins is not in force for it", async () => {
    const fire = await save(ctx, { ...FIRE, letterDate: "2026-04-01", validUntil: "2027-03-31" });
    expect(await line("FIRE_SAFETY", 2026)).toMatchObject({ standing: "IN_FORCE", daysLeft: 98 });
    expect(await line("FIRE_SAFETY", 2027)).toMatchObject({ standing: "ENDS_BEFORE", letterId: fire.id, endsOn: "2027-03-31", daysLeft: 98 });
    const page = await register(ctx, { session: "2027" });
    expect(page).toContain("Ends before the session");
    expect(page).not.toContain(">In force<");
  });
  it("LET-2: of two buildings, one certificate that reaches the next session does not speak for the other", async () => {
    const two = await office(await college("Two buildings"));
    await save(two, { ...FIRE, title: "Main", letterDate: "2026-04-01", validUntil: "2027-03-31" });
    await save(two, { ...FIRE, title: "Hostel", letterDate: "2026-10-01", validUntil: "2027-09-30" });
    expect((await lib.approvals(two, { session: 2027 })).expected.filter((e) => e.kind === "FIRE_SAFETY").map((e) => [e.title, e.standing]).sort()).toEqual([["Hostel", "IN_FORCE"], ["Main", "ENDS_BEFORE"]]);
  });
  it("LET-6: an application planned for a session is planned, not missing", async () => {
    await save(ctx, { kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", state: "PLANNED", fromSession: 2027, toSession: 2027 });
    expect((await line("AFFILIATION_YEARLY", 2027)).standing).toBe("PLANNED");
    expect((await line("AFFILIATION_YEARLY", 2026)).standing).toBe("NOT_ON_FILE");
    // A permanent affiliation in force still speaks for the session.
    const other = await office(await college("Permanent"));
    await save(other, { kind: "AFFILIATION_PERMANENT", body: "UNIVERSITY", fromSession: 2020, toSession: null, letterDate: "2020-06-01" });
    await save(other, { kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", state: "PLANNED", fromSession: 2027, toSession: 2027 });
    expect((await lib.approvals(other, { session: 2027 })).expected.find((e) => e.body === "UNIVERSITY")).toMatchObject({ kind: "AFFILIATION_PERMANENT", standing: "IN_FORCE" });
  });
  it("LET-5: the reference typed in the profile is shown until a letter of that body is on file", async () => {
    expect((await lib.approvals(ctx)).typed).toEqual({ aicte: "ZZ/TYPED/1", ugc: "ZZ/UGC/2" });
    await save(ctx, { state: "APPLIED", appliedOn: "2026-02-02" });
    expect((await lib.approvals(ctx)).typed.aicte).toBe("ZZ/TYPED/1");
    await save(ctx, { letterNumber: "ZZ/TYPED/1", letterDate: "2026-04-30", validUntil: "2027-06-30" });
    expect((await lib.approvals(ctx)).typed).toEqual({ aicte: null, ugc: "ZZ/UGC/2" });
    expect(await register(ctx)).not.toContain("typed reference, no letter: ZZ/TYPED/1");
  });
  it("LET-3: a second letter of the same session with no last day leaves the approval's own where it was", async () => {
    const fewer = await save(ctx, { purpose: "FEWER_SEATS", letterNumber: "ZZ/FEWER", letterDate: "2026-11-02" });
    const running = async () => (await lib.approvals(ctx)).running.filter((r) => r.kind === "COUNCIL_YEARLY").map((r) => r.endsOn);
    expect(await running()).toEqual(["2027-06-30"]);
    expect(await line("COUNCIL_YEARLY")).toMatchObject({ standing: "IN_FORCE", letterId: fewer.id, endsOn: "2027-06-30", daysLeft: 189 });
    // The morning's job goes by the same rule: within 60 days, the office is told of the approval's own last day.
    const told = await remindApprovals(new Date("2027-05-31T06:00:00.000Z"), { schoolIds: [ctx.schoolId!] });
    expect(told.papers).toBe(1);
    expect((await db.auditLog.findMany({ where: { schoolId: ctx.schoolId!, action: "approval.remind" }, select: { meta: true } })).map((r) => JSON.parse(String(r.meta)) as unknown)).toMatchObject([{ what: "COUNCIL_YEARLY", lastDay: "2027-06-30", stage: 60 }]);
    // One with a last day of its own takes its place, and so does one that reaches a later session.
    await save(ctx, { id: fewer.id, purpose: "FEWER_SEATS", letterNumber: "ZZ/FEWER", letterDate: "2026-11-02", validUntil: "2027-07-31" });
    expect(await running()).toEqual(["2027-07-31"]);
    expect(await line("COUNCIL_YEARLY")).toMatchObject({ endsOn: "2027-07-31" });
    await save(ctx, { toSession: 2028, letterNumber: "ZZ/THREE", letterDate: "2026-12-01" });
    expect(await running()).toEqual([]);
    expect(await line("COUNCIL_YEARLY")).toMatchObject({ standing: "IN_FORCE", endsOn: null });
  });
});

describe("the working sheet for AICTE", () => {
  it("LET-4: with no session chosen there is nothing to clear", async () => {
    const school = await college("Sheet");
    await programme(school, "ZZSH", "AICTE", 60);
    who.ctx = await office(school);
    const { default: Page } = await import("@/app/(app)/admin/approvals/aicte/page");
    const page = async (query: Record<string, string>) => drawWhole(await Page({ searchParams: Promise.resolve(query) }));
    expect(await page({})).not.toContain(EN("common.clearAll"));
    expect(await page({ session: "2027" })).toContain(EN("common.clearAll"));
  });
  it("LET-8: the present session is passed over while nobody is admitted in it, and a past one with nobody ends the count", async () => {
    const school = await college("Few");
    const p = await programme(school, "ZZFEW", "AICTE", 60);
    const ctx = await office(school);
    const years = async (session: number) => (await aicteSheet(ctx, { session })).courses[0]!.fewYears;
    await admit(school, p, 5, 2025);
    expect([await years(2026), await years(2025), await years(2024)]).toEqual([1, 1, 0]);
    // Nobody on record in 2024: asked of that year, the years before it are not counted either.
    await admit(school, p, 5, 2023);
    expect([await years(2026), await years(2024), await years(2023)]).toEqual([1, 0, 1]);
    await admit(school, p, 3, 2026);
    expect(await years(2026)).toBe(2);
    expect(EN("aicteSheet.fewBody", { years: 5, percent: 30 })).toContain("passed over while nobody is admitted");
  });
});

describe("the points", () => {
  it("LET-9: a line too short is named in the refusal", async () => {
    who.ctx = await office(await college("Points"));
    const { addPointsAction } = await import("@/app/(app)/admin/approvals/points/actions");
    const answer = await addPointsAction(FORM_IDLE, form({ under: `approvalId:${id()}`, kind: "QUESTION", texts: "The library has no journals\r\n\r\nx\r\nThe hostel has no warden", receivedOn: "2026-12-01" }));
    expect(answer).toMatchObject({ ok: false, field: "texts" });
    expect((answer as { message?: string }).message).toMatch(/^Line 3, "x", is too short/);
  });
  it("LET-10, LET-11: a card writes every day in one way, in every language, and names the letter as the register does", async () => {
    const { PointLine } = await import("@/components/approval-points/point-card");
    const p = { kind: "QUESTION", attempt: 1, receivedOn: "2026-05-25", dueOn: "2026-06-05", daysLeft: 11, closedOn: null, result: null };
    for (const locale of ["en", "hi", "mr"] as const) {
      const html = draw(React.createElement(PointLine, { t: translator(locale, "COLLEGE"), p, locale }));
      expect(html, locale).toContain("25/05/2026");
      expect(html, locale).toContain("05/06/2026");
    }
    const { day } = await import("@/components/iqac/parts");
    expect([day("2026-05-25", "en"), day("2026-05-25", "hi"), day("2026-05-25", "mr")].map((x) => x.replace(/[^0-9]/g, ""))).toEqual(["252026", "252026", "252026"]);
    const ctx = await office(await college("Named"));
    who.ctx = ctx;
    const { addPoints, listPoints } = await import("@/lib/approval-points");
    const label = async (more: Record<string, unknown>) => {
      const { id: approvalId } = await save(ctx, more);
      await addPoints(ctx, c.pointsAddSchema.parse({ approvalId, kind: "QUESTION", texts: ["ZZ what is asked"], receivedOn: "2026-12-01" }));
      return (await listPoints(ctx, c.pointsQuerySchema.parse({ approvalId }))).items[0]!.parent.label;
    };
    expect(await label({ kind: "AFFILIATION_YEARLY", body: "UNIVERSITY", letterNumber: "AFF/1", letterDate: "2026-05-20" })).toBe("University's yearly affiliation · AFF/1 · 20/05/2026");
    expect(await label({ letterNumber: "EOA/1", letterDate: "2026-04-30" })).toBe("AICTE · Council's yearly approval · EOA/1 · 30/04/2026");
  });
});

describe("LET-7: the page anyone opens", () => {
  it("says of a letter withdrawn since it was published that it was, and of one that never had a paper that it has none", async () => {
    const school = await college("Public");
    const { slug } = await db.school.findUniqueOrThrow({ where: { id: school }, select: { slug: true } });
    const ctx = await office(school);
    const [stands, gone] = [await save(ctx, { letterNumber: "ZZ/STANDS", letterDate: "2026-04-30" }), await save(ctx, { letterNumber: "ZZ/GONE", letterDate: "2026-05-30" })];
    const list = [{ ...stands, fileId: null }, { ...gone, fileId: "zz-gone.pdf" }].map(({ id: of, kind, fromSession, toSession, letterNumber, letterDate, fileId }) => ({ id: of, kind, fromSession, toSession, letterNumber, letterDate, fileId }));
    await db.disclosurePage.create({ data: { schoolId: school, schoolSlug: slug, publishedAt: new Date(), snapshotJson: JSON.stringify({ title: "ZZ disclosure", subtitle: "", school: "ZZ", sections: [{ heading: "Letters", letters: { list, found: 2 } }] }) } });
    const { default: Page } = await import("@/app/public/disclosure/[slug]/page");
    const lines = async () => draw(await Page({ params: Promise.resolve({ slug }) })).split("<li ").slice(1);
    const [first, second] = await lines();
    expect(first).toContain("No paper attached");
    expect(second).not.toContain("Withdrawn since");
    await lib.withdrawApproval(ctx, gone.id, "ZZ a wrong entry");
    const [stays, withdrawn] = await lines();
    expect(stays).not.toContain("Withdrawn since");
    expect(withdrawn).toContain("ZZ/GONE");
    expect(withdrawn).toContain("Withdrawn since this page was published");
    expect(withdrawn).not.toContain("No paper attached");
  });

  it("printed from the browser, it carries neither the bar that says Offline nor a toast, such as the one that offers a new version", () => {
    const boxes = ["src/components/app-runtime.tsx", "src/components/ui/toast.tsx"].flatMap((file) => readFileSync(file, "utf8").split("fixed inset-x-0").slice(1));
    expect(boxes).toHaveLength(2);
    // Up to the element's own words, so that each is looked at alone.
    for (const box of boxes) expect(box.split(/<svg|<span/)[0]).toContain("print:hidden");
  });
});

describe("words of the operator's calendar and the refund rule", () => {
  it("LET-14: the calendar of colleges calls the office the college office", async () => {
    who.ctx = { user: { id: "zz" } };
    const { default: Page } = await import("@/app/root/colleges/calendar/page");
    const page = draw(await Page({ searchParams: Promise.resolve({}) }));
    expect(page).toContain("IQAC coordinator, College office");
    expect(page).not.toContain("School admin");
  });
  it("LET-13: the hint gives the notification's day as the boxes do", async () => {
    const { RefundDayFields } = await import("@/components/college-office/refund-rule");
    const html = draw(React.createElement(RefundDayFields, { t: EN, now: null }));
    expect(html).toContain("23/04/2018");
    expect(html).not.toContain("2018-04-23");
  });
});

/** Last, as it puts a browser's window in the way of the pages drawn above. */
describe("LET-12: a day outside the days a box takes", () => {
  let dom: Dom;
  beforeAll(async () => {
    dom = await setUpDom("http://localhost:3000/");
  });
  afterAll(async () => {
    await dom.unmountAll();
  });
  it("the browser refuses it in the page's own words, day first, until the day is changed", async () => {
    const { DateField } = await import("@/components/ui/field");
    const { host } = await dom.mount(dom.React.createElement("form", null, dom.React.createElement(DateField, { label: "ZZ report", name: "reportOn", min: "2026-12-21", max: "2026-12-31", defaultValue: "2026-12-20" })));
    const box = host.querySelector<HTMLInputElement>('input[type="text"]')!;
    const type = (text: string) =>
      dom.act(() => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(box, text);
        box.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
    expect(box.validationMessage).toBe("Give 21/12/2026 or a later day.");
    await type("22/12/2026");
    expect(box.validationMessage).toBe("");
    await type("01/01/2027");
    expect(box.validationMessage).toBe("Give 31/12/2026 or an earlier day.");
    await type("01/01/20");
    expect(box.validationMessage).toBe("Give the date as dd/mm/yyyy");
    await type("");
    expect(box.validationMessage).toBe("");
    expect(host.querySelector("form")!.checkValidity()).toBe(true);
  });
});
