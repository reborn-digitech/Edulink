/**
 * SMALL THINGS THAT NEEDED TWO PARTS OF THE SECOND WAVE TOGETHER (29 December 2026), at a scratch ZZ college and a ZZ
 * school of this suite's own, removed by id in afterAll.
 *
 *  - a fee head's kind changed is in the log, and the principal is told of the structure it lets go;
 *  - the file for Tally keeps the university's money apart from the college's;
 *  - a copy withdrawn on an earlier day, a course still ahead on the library's stock, the words of the register's files;
 *  - the day on /certificates/check, and the assistant's exam days, where the institution is;
 *  - one feedback survey for a course at a time.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { I18nProvider } from "@/lib/i18n";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { FORM_IDLE } from "@/lib/form-state";
import { ToastProvider } from "@/components/ui/toast";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { createCollegeStructure } from "@/lib/college-fees";
import { publishStructure, saveHead } from "@/lib/fees";
import { recordCounterPayment, reversePayment } from "@/lib/fees-payments";
import { noteRemittance, voidRemittance } from "@/lib/university-dues";
import { tallyReceipts } from "@/lib/tally-export";
import { createTitle, updateCopy } from "@/lib/library";
import { libraryStock } from "@/lib/library-register";
import { copySaveAction } from "@/app/(app)/library/actions";
import { closeSurvey, createSurvey, lockSurveyOpening } from "@/lib/iqac";
import { openTermFeedback } from "@/lib/iqac-surveys";
import { createSurveyAction } from "@/app/(app)/iqac/actions";
import { hintsOf } from "@/lib/assistant/doors";
import { figureSet } from "@/lib/assistant/figures";
import { summariseDoor } from "@/lib/assistant/summary";
import { previewAnswer, type AssistantDeps } from "@/lib/assistant/service";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (real) => ({ ...(await real<typeof import("next/navigation")>()), useRouter: () => ({ refresh: () => undefined, push: () => undefined }) }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const TZ = "Asia/Kolkata";
const STAMP = Date.now();
const TODAY = todayKey(TZ);
const FIRST = `${TODAY.slice(0, 7)}-01`;
const LAST_END = addDaysToKey(FIRST, -1);
const LAST_FIRST = `${LAST_END.slice(0, 7)}-01`;
const LAST_DAY = new Date(`${LAST_FIRST.slice(0, 7)}-10T06:00:00Z`);
/** The academic year running, June to May. */
const NOW = Number(TODAY.slice(0, 4)) - (Number(TODAY.slice(5, 7)) < 6 ? 1 : 0);
const day = (n: number) => addDaysToKey(TODAY, n);
const R = (rupees: number) => rupees * 100;
const MAIL = (who: string) => `zz-gapledgers-${who}-${STAMP}@test.invalid`;
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];

async function as(who: string, role: string, school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  const session = await getSession();
  if (!session?.membershipId) throw new Error(`no session for ${who} as ${role}`);
  return session;
}
const accounts = () => as("accounts", "ACCOUNTS");
const librarian = () => as("librarian", "LIBRARIAN");
const cell = () => as("iqac", "IQAC");

async function person(who: string, role: string, school = "college"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap Ledgers ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("2004-01-01T00:00:00Z") }, select: { id: true } })).id;
  users.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZZGL${who}${STAMP}`.slice(0, 24) } : {}) }, select: { id: true } })).id;
}
const draw = async (page: Promise<React.ReactElement> | React.ReactElement) => {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await page)));
  let html = "";
  for await (const part of prelude) html += part.toString();
  return html.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("<!-- -->", "");
};
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};

beforeAll(async () => {
  const school = async (key: string, kind: string, modules: string[]) => {
    ids[key] = (await db.school.create({ data: { name: `ZZ Gap ledgers ${key} ${STAMP}`, slug: `zz-gap-ledgers-${key}-${STAMP}`, code: `ZZGL${key.slice(0, 2).toUpperCase()}${STAMP}`, contactEmail: MAIL(key), timezone: TZ, kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
    await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: ids[key]!, module })) });
  };
  await school("college", "COLLEGE", ["ACADEMICS", "LIBRARY", "IQAC"]);
  await school("plain", "COLLEGE", ["ACADEMICS"]);
  await school("school", "SCHOOL", []);
  const year = async (key: string, start: number, isCurrent: boolean, of = "college") => (ids[key] = (await db.academicYear.create({ data: { schoolId: ids[of]!, name: `${start}–${String((start + 1) % 100).padStart(2, "0")}`, startDate: new Date(`${start}-06-01T00:00:00Z`), endDate: new Date(`${start + 1}-05-31T00:00:00Z`), isCurrent }, select: { id: true } })).id);
  await year("before", NOW - 1, false);
  await year("now", NOW, true);
  await year("plainNow", NOW, true, "plain");
  await year("schoolNow", NOW, true, "school");
  const head = async (key: string, kind: string, of = "college") => (ids[key] = (await db.feeHead.create({ data: { schoolId: ids[of]!, name: `ZZ ${key}`, code: key.toUpperCase().slice(0, 6), kind }, select: { id: true } })).id);
  await head("tuition", "TUITION");
  await head("develop", "DEVELOPMENT");
  await head("share", "OTHER");
  await head("deposit", "CAUTION_DEPOSIT");
  await head("plainFee", "TUITION", "plain");
  await head("schoolFee", "TUITION", "school");
  ids.dept = (await db.department.create({ data: { schoolId: ids.college!, name: "ZZ Computing", code: "ZZC" }, select: { id: true } })).id;
  for (const [who, role] of [["accounts", "ACCOUNTS"], ["principal", "PRINCIPAL"], ["admin", "ADMIN"], ["librarian", "LIBRARIAN"], ["iqac", "IQAC"], ["teacher", "FACULTY"], ["asha", "STUDENT"], ["binu", "STUDENT"]] as const) await person(who, role);
  await person("plainDesk", "ACCOUNTS", "plain");
  await person("plainOne", "STUDENT", "plain");
  await person("office", "ADMIN", "school");
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 60_000);

describe("a fee head's kind changed", () => {
  const structure = async (code: string, approved: number) => {
    const p = await db.programme.create({ data: { schoolId: ids.college!, departmentId: ids.dept!, code, name: `ZZ Programme ${code}`, level: "UG", durationYears: 4, regulator: "UGC", startYear: 2000 }, select: { id: true } });
    const terms = [{ label: "Year", dueDateKey: `${NOW}-07-15`, lines: [{ headId: ids.tuition!, amountPaise: R(100_000) }, { headId: ids.develop!, amountPaise: R(10_000) }] }];
    return createCollegeStructure(await accounts(), { programmeId: p.id, yearOfStudy: 1, category: "OPEN", approvalRef: "ZZ/FRA/1", name: `ZZ ${code}`, terms, lateFeeSlabs: [], approvedPaise: R(approved) } as never);
  };
  const save = async (kind: string, name = "ZZ develop") => saveHead(await accounts(), { id: ids.develop!, name, code: "DEVELO", kind: kind as never });
  const last = async () => JSON.parse((await db.auditLog.findFirstOrThrow({ where: { schoolId: ids.college!, action: "fees.headUpdate", targetId: ids.develop! }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] })).meta!);
  const told = async (key: string) => db.notification.findMany({ where: { userId: ids.principal!, titleKey: key }, select: { titleVars: true, url: true } });

  it("logs both kinds and names the structure it let go, and the principal is told once", async () => {
    // Rs 1,10,000 of tuition and development against an order of Rs 1,00,000: it waits. Another is above by its tuition alone.
    const held = await structure("ZZH", 100_000);
    const still = await structure("ZZS", 90_000);
    expect([held.published, still.published]).toEqual([false, false]);
    await expect(publishStructure(await accounts(), held.id)).rejects.toMatchObject({ key: "collegeOffice.refuseAboveApproved" });

    await save("DEVELOPMENT", "ZZ development fee");
    expect(await last(), "a new name alone").toEqual({ name: "ZZ development fee", code: "DEVELO" });
    expect(await told("collegeOffice.notifHoldLifted")).toHaveLength(0);

    await save("OTHER");
    expect(await last()).toEqual({ name: "ZZ develop", code: "DEVELO", was: { kind: "DEVELOPMENT" }, kind: "OTHER", withinOrderNow: ["ZZ ZZH"] });
    const notices = await told("collegeOffice.notifHoldLifted");
    expect(notices).toHaveLength(1);
    expect(JSON.parse(notices[0]!.titleVars as string)).toEqual({ head: "ZZ develop", names: "ZZ ZZH" });
    expect(notices[0]!.url).toBe("/accounts/structures");
    // Pressed again it is no change, and nobody is told twice.
    await save("OTHER");
    expect(await told("collegeOffice.notifHoldLifted")).toHaveLength(1);
  });

  it("the other way round, a structure that comes above its order is the principal's to look at", async () => {
    const before = (await told("collegeOffice.notifAboveApproved")).length;
    await save("DEVELOPMENT");
    expect(await last()).toMatchObject({ was: { kind: "OTHER" }, kind: "DEVELOPMENT", aboveOrderNow: ["ZZ ZZH"] });
    expect(await told("collegeOffice.notifAboveApproved")).toHaveLength(before + 1);
    await save("OTHER");
  });

  it("a school's head changes its kind as it did, and nobody is told", async () => {
    const office = await as("office", "ADMIN", "school");
    await saveHead(office, { id: ids.schoolFee!, name: "ZZ schoolFee", code: "SCHOOL", kind: "OTHER" });
    expect((await db.feeHead.findUniqueOrThrow({ where: { id: ids.schoolFee! } })).kind).toBe("OTHER");
    expect(await db.notification.count({ where: { schoolId: ids.school! } })).toBe(0);
  });
});

describe("the file for Tally and the university's money", () => {
  const line = (head: string, rupees: number) => ({ headId: ids[head]!, code: head.toUpperCase().slice(0, 6), name: `ZZ ${head}`, grossPaise: R(rupees), concessionPaise: 0 });
  const owe = async (who: string, lines: object[], net: number, more: Record<string, unknown> = {}, school = "college", year = "now") =>
    (await db.feeDemand.create({ data: { schoolId: ids[school]!, studentMembershipId: ids[`${who}M`]!, academicYearId: ids[year]!, label: "ZZ Year fee", dueDate: new Date(`${NOW}-07-15T00:00:00Z`), grossPaise: R(net), netPaise: R(net), linesJson: JSON.stringify(lines), ...more }, select: { id: true } })).id;
  const pay = async (who: string, rupees: number) => recordCounterPayment(await accounts(), { studentMembershipId: ids[`${who}M`]!, amountPaise: R(rupees), method: "BANK", reference: `ZZUTR${who}` });
  const file = async (from = FIRST, to = TODAY) => (await tallyReceipts(await accounts(), from, to, "CSV")).content;
  const rows = (csv: string) => csv.trim().split("\r\n").slice(1).map((l) => l.split(",")).map(([date, type, number, ledger, debit, credit]) => ({ date: date!, type: type!, number: number!, ledger: ledger!, paise: Number(debit || 0) - Number(credit || 0) }));
  const of = (csv: string, number: string) => rows(csv).filter((r) => r.number === number).map((r) => [r.type, r.ledger, r.paise]);
  const net = (csv: string, ledger: string) => rows(csv).filter((r) => r.ledger === ledger).reduce((s, r) => s + r.paise, 0);
  let paid = { serial: "", paymentId: "" };

  it("with no head marked the file is as it was; marked, the share goes to a ledger of the university's own", async () => {
    await owe("asha", [line("tuition", 76_500), line("share", 20_500), line("deposit", 3_000)], 100_000);
    paid = await pay("asha", 50_000);
    const before = await file();
    expect(of(before, paid.serial)).toEqual([["Receipt", "Bank", 50_000], ["Receipt", "Fees - ZZ deposit", -1_500], ["Receipt", "Fees - ZZ share", -10_250], ["Receipt", "Fees - ZZ tuition", -38_250]]);
    // The head gets another code with its kind: the receipt is still of that head.
    await saveHead(await accounts(), { id: ids.share!, name: "ZZ share", code: "UNISHARE", kind: "UNIVERSITY" });
    const after = await file();
    expect(of(after, paid.serial)).toEqual([["Receipt", "Bank", 50_000], ["Receipt", "Fees - ZZ deposit", -1_500], ["Receipt", "University dues - ZZ share", -10_250], ["Receipt", "Fees - ZZ tuition", -38_250]]);
    expect(after.replaceAll("University dues - ZZ share", "Fees - ZZ share")).toBe(before);
  });

  it("a balance carried from last year holds its share too, beside the deposit", async () => {
    // Rs 7,000 tuition, Rs 2,000 for the university and a deposit of Rs 1,000, nothing paid, carried whole.
    const old = await owe("binu", [line("tuition", 7_000), line("share", 2_000), line("deposit", 1_000)], 10_000, { status: "CARRIED" }, "college", "before");
    const ob = { headId: old, code: "OB", name: "ZZ last year", grossPaise: R(10_000), concessionPaise: 0, deposits: [{ headId: ids.deposit!, code: "DEPOSI", name: "ZZ deposit", paise: R(1_000) }] };
    await owe("binu", [ob], 10_000);
    const { serial } = await pay("binu", 5_000);
    expect(of(await file(), serial)).toEqual([["Receipt", "Bank", 5_000], ["Receipt", "Fees - ZZ deposit", -500], ["Receipt", "University dues - ZZ share", -1_000], ["Receipt", "Fees - ZZ last year", -3_500]]);
  });

  it("a payment noted to the university is a payment voucher against it, and one taken back is not", async () => {
    const note = async (rupees: number, reference: string) => noteRemittance(await accounts(), { academicYearId: ids.now!, headId: ids.share!, amountPaise: R(rupees), paidOn: TODAY, reference });
    const right = await note(10_250, "ZZNEFT1");
    const wrong = await note(99, "ZZNEFT2");
    await voidRemittance(await accounts(), wrong.id, { reason: "ZZ typed wrongly" });
    const csv = await file();
    expect(of(csv, `UNIVERSITY-${right.id}`)).toEqual([["Payment", "University dues - ZZ share", 10_250], ["Payment", "Bank", -10_250]]);
    expect(csv).not.toContain(wrong.id);
    // Collected Rs 11,250 in the two cases above, Rs 10,250 paid on.
    expect(net(csv, "University dues - ZZ share")).toBe(-1_000);
    const xml = (await tallyReceipts(await accounts(), FIRST, TODAY, "XML")).content;
    expect(xml).toContain(`<VOUCHERNUMBER>UNIVERSITY-${right.id}</VOUCHERNUMBER>`);
  });

  it("taken back after its month's file was made, that file stays and this month's has the entry the other way", async () => {
    const { id } = await noteRemittance(await accounts(), { academicYearId: ids.now!, headId: ids.share!, amountPaise: R(500), paidOn: `${LAST_FIRST.slice(0, 7)}-10`, reference: "ZZNEFT3" });
    await db.universityRemittance.update({ where: { id }, data: { createdAt: LAST_DAY } });
    const given = await file(LAST_FIRST, LAST_END);
    expect(of(given, `UNIVERSITY-${id}`)).toEqual([["Payment", "University dues - ZZ share", 500], ["Payment", "Bank", -500]]);
    await voidRemittance(await accounts(), id, { reason: "ZZ of another college" });
    expect(await file(LAST_FIRST, LAST_END)).toBe(given);
    expect(of(await file(), `REVERSAL-UNIVERSITY-${id}`)).toEqual([["Receipt", "Bank", 500], ["Receipt", "University dues - ZZ share", -500]]);
    // Both months in one file: it never happened.
    expect(await file(LAST_FIRST, TODAY)).not.toContain(id);
  });

  it("a receipt reversed gives the university's part back too", async () => {
    await reversePayment(await accounts(), paid.paymentId, "ZZ bounced");
    expect(of(await file(), `REVERSAL-${paid.serial}`)).toEqual([["Payment", "Fees - ZZ tuition", 38_250], ["Payment", "University dues - ZZ share", 10_250], ["Payment", "Fees - ZZ deposit", 1_500], ["Payment", "Bank", -50_000]]);
  });

  it("the page names the ledger and where it belongs; a college with no such head reads what it read", async () => {
    const { default: Page } = await import("@/app/(app)/admin/fees/tally/page");
    await accounts();
    const html = await draw(Page());
    expect(html).toContain("University dues - ZZ share");
    expect(html).toContain(t("tally.universityHint"));
    const plain = await as("plainDesk", "ACCOUNTS", "plain");
    expect(await draw(Page())).not.toContain("University dues");
    await owe("plainOne", [{ headId: ids.plainFee!, code: "PLAINF", name: "ZZ plainFee", grossPaise: R(1_000), concessionPaise: 0 }], 1_000, {}, "plain", "plainNow");
    const { serial } = await recordCounterPayment(plain, { studentMembershipId: ids.plainOneM!, amountPaise: R(1_000), method: "CASH", reference: null });
    const d = TODAY.split("-").reverse().join("-");
    expect((await tallyReceipts(plain, FIRST, TODAY, "CSV")).content).toBe(["date,voucher_type,voucher_number,ledger,debit,credit,narration", ...["Cash,1000.00,", "Fees - ZZ plainFee,,1000.00"].map((l) => `${d},Receipt,${serial},${l},Fee receipt ${serial} · ZZ Gap Ledgers plainOne`)].join("\r\n") + "\r\n");
  });

  it("a head marked by mistake, its payment taken back in a later month and the mark taken off: the entry the other way is still in the file", async () => {
    const uni = await saveHead(await as("plainDesk", "ACCOUNTS", "plain"), { name: "ZZ plainUni", code: "PLUNI", kind: "UNIVERSITY" });
    const { id } = await noteRemittance(await as("plainDesk", "ACCOUNTS", "plain"), { academicYearId: ids.plainNow!, headId: uni, amountPaise: R(500), paidOn: `${LAST_FIRST.slice(0, 7)}-10`, reference: "ZZNEFT4" });
    await db.universityRemittance.update({ where: { id }, data: { createdAt: LAST_DAY } });
    const month = async (from: string, to: string) => (await tallyReceipts(await as("plainDesk", "ACCOUNTS", "plain"), from, to, "CSV")).content;
    const given = await month(LAST_FIRST, LAST_END);
    await voidRemittance(await as("plainDesk", "ACCOUNTS", "plain"), id, { reason: "ZZ not the university's" });
    await saveHead(await as("plainDesk", "ACCOUNTS", "plain"), { id: uni, name: "ZZ plainUni", code: "PLUNI", kind: "OTHER" });
    expect(of(await month(FIRST, TODAY), `REVERSAL-UNIVERSITY-${id}`)).toEqual([["Receipt", "Bank", 500], ["Receipt", "University dues - ZZ plainUni", -500]]);
    expect(await month(LAST_FIRST, LAST_END)).toBe(given);
  });
});

describe("the library's small three", () => {
  it("a copy is withdrawn on an earlier day, not to come and not before it was received; left empty it is today", async () => {
    const made = await createTitle(await librarian(), { isbn: null, title: "ZZ Structures", author: "ZZ Author", publisher: "", year: null, subject: "", language: "EN", category: "GENERAL", copies: ["L-1", "L-2"].map((accession) => ({ accession, rack: "" })), facts: { receivedOn: day(-30) } } as never);
    const copy = async (accession: string) => db.libraryCopy.findFirstOrThrow({ where: { schoolId: ids.college!, accession } });
    const one = (await copy("L-1")).id;
    const version = made.copies.find((c) => c.accession === "L-1")!.version!;
    const typed = { copyId: one, accession: "L-1", rack: "", status: "WITHDRAWN", drawnStatus: "AVAILABLE", receivedOn: day(-30), price: "", source: "", supplier: "", billRef: "", withdrawnReason: "ZZ torn", version };
    await librarian();
    expect(await copySaveAction(FORM_IDLE, form({ ...typed, withdrawnOn: day(1) }))).toMatchObject({ ok: false, field: "withdrawnOn", message: t("library.refuseWithdrawnFuture"), values: { withdrawnReason: "ZZ torn" } });
    expect(await copySaveAction(FORM_IDLE, form({ ...typed, withdrawnOn: day(-31) }))).toMatchObject({ ok: false, field: "withdrawnOn", message: t("library.refuseWithdrawnBefore", { date: day(-30).split("-").reverse().join("/") }) });
    // The very day it was received is allowed.
    expect(await copySaveAction(FORM_IDLE, form({ ...typed, withdrawnOn: day(-30) }))).toMatchObject({ ok: true });
    expect(await copy("L-1")).toMatchObject({ status: "WITHDRAWN", withdrawnOn: day(-30), withdrawnReason: "ZZ torn" });
    // The day alone is put right later, and that is in the log; a form drawn before it is refused.
    const drawn = (await updateCopy(await librarian(), one, { withdrawnOn: day(-3) })).copies.find((c) => c.accession === "L-1")!;
    expect(drawn.withdrawnOn).toBe(day(-3));
    expect(JSON.parse((await db.auditLog.findFirstOrThrow({ where: { action: "library.copy.correct", targetId: one }, orderBy: { createdAt: "desc" } })).meta!)).toEqual({ fields: "withdrawnOn" });
    await expect(updateCopy(await librarian(), one, { withdrawnOn: day(-5), version })).rejects.toMatchObject({ key: "library.refuseChanged" });
    // A later day of receiving cannot pass the day it was withdrawn either.
    await expect(updateCopy(await librarian(), one, { receivedOn: day(-2) })).rejects.toMatchObject({ key: "library.refuseWithdrawnBefore" });
    const two = (await copy("L-2")).id;
    await updateCopy(await librarian(), two, { status: "WITHDRAWN" });
    expect((await copy("L-2")).withdrawnOn).toBe(TODAY);
    const { default: TitlePage } = await import("@/app/(app)/library/titles/[titleId]/page");
    await librarian();
    expect(await draw(TitlePage({ params: Promise.resolve({ titleId: made.title.id }), searchParams: Promise.resolve({}) } as never))).toContain('name="withdrawnOn"');
  });

  it("a course whose first year is still ahead is named with its year; one that begins this year is counted", async () => {
    const programme = (code: string, startYear: number) => db.programme.create({ data: { schoolId: ids.college!, departmentId: ids.dept!, code, name: `ZZ ${code}`, level: "UG", durationYears: 4, stream: "ENGINEERING", regulator: "AICTE", intake: 60, startYear } });
    await programme("BEAI", NOW + 1);
    await programme("BECSE", NOW);
    const s = await libraryStock(await librarian());
    const session = `${NOW + 1}-${String((NOW + 2) % 100).padStart(2, "0")}`;
    expect(s.notBegun).toEqual([{ code: "BEAI", session }]);
    expect(s.courses.map((c) => c.code)).toEqual(["BECSE"]);
    const { default: StockPage } = await import("@/app/(app)/library/stock/page");
    await librarian();
    expect(await draw(StockPage())).toContain(`Not counted yet, as the first year is still ahead: BEAI (${session}).`);
  });

  it("the register's files hold so many or fewer, in each language", () => {
    expect(translator("en")("library.pdfParts", { size: 400 })).toContain("400 or fewer");
    expect(translator("hi")("library.pdfParts", { size: 400 })).toContain("400 या उससे कम");
    expect(translator("mr")("library.pdfParts", { size: 400 })).toContain("400 किंवा त्याहून कमी");
  });
});

describe("a day where the institution is", () => {
  it("a paper issued at two in the morning was not issued the day before, on /certificates/check", async () => {
    const issue = async (n: number, issuedAt: string, revokedAt: string | null) => {
      const code = `ZZ${n}${STAMP.toString(36).toUpperCase()}`.slice(0, 16);
      await db.issuedCertificate.create({ data: { schoolId: ids.college!, studentMembershipId: ids.ashaM!, kind: "BONAFIDE", locale: "en", serial: `ZZBF/${n}`, number: n, title: "ZZ", code, issuedAt: new Date(issuedAt), revokedAt: revokedAt ? new Date(revokedAt) : null, dataJson: JSON.stringify({ "school.name": "ZZ College" }) } });
      return code;
    };
    const { default: Page } = await import("@/app/certificates/check/page");
    __resetCookies();
    __setHeaders({});
    const page = (code: string) => draw(Page({ searchParams: Promise.resolve({ code }) }));
    // 02:00 of 11 August in India; revoked at 02:00 of 1 September.
    const night = await issue(1, "2026-08-10T20:30:00Z", "2026-08-31T20:30:00Z");
    const html = await page(night);
    expect(html).toContain("11/08/2026");
    expect(html).toContain("01/09/2026");
    expect(html).not.toContain("10/08/2026");
    // The same page for a college elsewhere: 22:00 of 10 August in New York, the 11th in India and by UTC.
    await db.school.update({ where: { id: ids.college! }, data: { timezone: "America/New_York" } });
    try {
      expect(await page(await issue(2, "2026-08-11T02:00:00Z", null))).toContain("10/08/2026");
    } finally {
      await db.school.update({ where: { id: ids.college! }, data: { timezone: TZ } });
    }
  });

  it("the paper's own page, the office's list and the student's own say the same day as the check", async () => {
    const paper = (n: number, over: Record<string, unknown>) =>
      db.issuedCertificate.create({ data: { schoolId: ids.college!, studentMembershipId: ids.ashaM!, kind: "BONAFIDE", locale: "en", serial: `ZZBF/${n}`, number: n, title: `ZZ night paper ${n}`, code: `ZN${n}${STAMP.toString(36).toUpperCase()}`.slice(0, 16), issuedAt: new Date("2025-03-10T20:30:00Z"), dataJson: "{}", ...over }, select: { id: true } });
    // Issued at 02:00 of 11 March in India, the second taken back at 02:00 of 1 April; asked for at 02:00 of 21 February.
    const { id } = await paper(11, {});
    const { id: revoked } = await paper(12, { revokedAt: new Date("2025-03-31T20:30:00Z"), revokedReason: "ZZ" });
    await db.certificateRequest.create({ data: { schoolId: ids.college!, studentMembershipId: ids.ashaM!, requestedByUserId: ids.asha!, kind: "BONAFIDE", purpose: "ZZ night", status: "ISSUED", certificateId: revoked, createdAt: new Date("2025-02-20T20:30:00Z") } });
    const [{ default: Paper }, { default: Issued }, { default: Issue }, { default: Mine }] = await Promise.all([import("@/app/(app)/certificates/[certificateId]/page"), import("@/app/(app)/admin/certificates/issued/page"), import("@/app/(app)/admin/certificates/issue/page"), import("@/app/(app)/student/certificates/page")]);
    const open = (certificateId: string) => draw(Paper({ params: Promise.resolve({ certificateId }), searchParams: Promise.resolve({}) }));
    const office = async () => {
      await as("admin", "ADMIN");
      return { paper: await open(id), revoked: await open(revoked), issued: await draw(Issued({ searchParams: Promise.resolve({}) })), queue: await draw(Issue({ searchParams: Promise.resolve({}) })) };
    };
    const drawn = await office();
    await as("asha", "STUDENT");
    const all = { ...drawn, mine: await draw(Mine()) };
    // The office's queue names the day it was asked for and the day the paper was taken back, not the day of issue.
    for (const [where, html] of Object.entries(all)) {
      if (where !== "queue") expect(html, where).toContain("11/03/2025");
      expect(html, where).not.toContain("10/03/2025");
      expect(html, where).not.toContain("31/03/2025");
      expect(html, where).not.toContain("20/02/2025");
    }
    expect(all.revoked).toContain("01/04/2025");
    for (const html of [all.queue, all.mine]) expect(html).toMatch(/21\/02\/2025.*01\/04\/2025/s);
  });

  it("the assistant tells a student the day and the hour of a paper as the college's clock has them", async () => {
    // 02:00 of 11 November in India is 00:30 in Dubai, and 15:30 of the 10th in New York.
    const raw = { data: { forms: [], tickets: [], seating: [{ courseCode: "CS201", courseName: "Data Structures", at: "2099-11-10T20:30:00.000Z", roomName: "Hall A", seatNo: 1 }], results: [], documents: [] } };
    const asked = async (timezone?: string) => {
      const prompts: string[] = [];
      const deps = {
        embed: async (x: string[]) => x.map(() => [1, 0, 0]),
        chat: async (messages: { content: string }[]) => {
          const classifying = messages[0]!.content.startsWith("You classify");
          if (!classifying) prompts.push(messages.map((m) => m.content).join("\n"));
          return { content: classifying ? "PLATFORM" : "See the page [1].", usage: { promptTokens: 1, completionTokens: 1 }, tokensPerSecond: null, promptTokensPerSecond: null, firstTokenLogprob: classifying ? 0 : null };
        },
        searchHelp: async (q: { kinds?: string[] }) => (q.kinds?.includes("door") ? [] : [{ entryId: "h1", kind: "nav", title: "Exams", text: "Open /student/exams.", pagePath: "/student/exams", door: null, module: null, roles: [], language: "en", sourceFile: "nav", commit: "t", similarity: 0.99, vectorRank: 1, keywordRank: 1, score: 1 }]),
        searchCurriculum: async () => [],
        runDoors: async () => [],
        publish: () => {},
        now: () => new Date("2099-10-01T06:00:00Z"),
      } as unknown as AssistantDeps;
      await previewAnswer({ role: "STUDENT", college: true, question: "when is my next exam paper", timezone, toolRuns: [{ name: "/api/v1/exam-cell/mine", ok: true, status: 200, data: "{}", raw }] }, deps);
      return prompts.join("\n");
    };
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2099-10-01T06:00:00Z") });
    try {
      expect(await asked()).toContain("Data Structures (CS201) on 11 November 2099 at 02:00 in Hall A.");
      expect(await asked("America/New_York")).toContain("Data Structures (CS201) on 10 November 2099 at 15:30 in Hall A.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("and its other lines, and the figures an answer is checked against, go by the same day", () => {
    const hints = { ...hintsOf("", new Date("2026-10-11T06:00:00Z")), zone: "America/New_York" };
    const raw = { items: [{ id: "a", subject: "ZZ", createdAt: "2026-09-22T02:00:00Z" }] };
    const text = (h: typeof hints) => summariseDoor(raw, { door: "/api/v1/zz", hints: h, question: "", firstNumber: 1 }).text;
    expect(text(hints)).toContain("21 September 2026");
    expect(text({ ...hints, zone: undefined as never })).toContain("22 September 2026");
    expect(figureSet([], [raw], "America/New_York").days.has("2026-09-21")).toBe(true);
    expect(figureSet([], [raw]).days.has("2026-09-21")).toBe(false);
  });
});

describe("one feedback survey for a course at a time", () => {
  const of = {} as Record<"term" | "one" | "two", string>;
  const wipe = () => db.survey.deleteMany({ where: { schoolId: ids.college! } });
  const single = (offeringId: string, more: object = {}) => ({ kind: "COURSE_FEEDBACK" as const, title: "ZZ midterm", opensOn: TODAY, closesOn: day(5), offeringId, termId: null, ...more });
  const whole = () => ({ termId: of.term, departmentIds: [ids.dept!], title: "ZZ Autumn", opensOn: TODAY, closesOn: day(10) });
  const open = () => db.survey.groupBy({ by: ["offeringId"], where: { schoolId: ids.college! }, _count: { _all: true } });

  beforeAll(async () => {
    const schoolId = ids.college!;
    of.term = (await db.academicTerm.create({ data: { schoolId, name: "ZZ Autumn", academicYear: "ZZ", startsOn: day(-60), endsOn: day(40), registrationOpensOn: day(-60), registrationClosesOn: day(-50) }, select: { id: true } })).id;
    const p = await db.programme.create({ data: { schoolId, departmentId: ids.dept!, code: "ZZF", name: "ZZ Feedback BSc", level: "UG", durationYears: 3, regulator: "UGC", startYear: 2000 }, select: { id: true } });
    const scheme = await db.scheme.create({ data: { schoolId, programmeId: p.id, name: "ZZ 2024", effectiveYear: 2024 }, select: { id: true } });
    await db.studentProgramme.create({ data: { schoolId, studentMembershipId: ids.ashaM!, programmeId: p.id, schemeId: scheme.id, entryYear: NOW, yearOfStudy: 1, semester: 1 } });
    for (const [key, code] of [["one", "PHY101"], ["two", "PHY102"]] as const) {
      const c = await db.course.create({ data: { schoolId, schemeId: scheme.id, code, name: `ZZ ${code}`, semester: 1 }, select: { id: true } });
      of[key] = (await db.courseOffering.create({ data: { schoolId, termId: of.term, courseId: c.id, facultyMembershipId: ids.teacherM! }, select: { id: true } })).id;
      await db.courseRegistration.create({ data: { schoolId, studentMembershipId: ids.ashaM!, offeringId: of[key], termId: of.term, kind: "CORE" } });
    }
  });

  it("a second one for the course is refused, and the first is named; closed, the course may be asked again", async () => {
    await openTermFeedback(await cell(), whole());
    const refused = { key: "surveyDesk.refuseCourseOpen", status: 409, field: "offeringId", vars: { title: "PHY101 ZZ PHY101: ZZ Autumn", date: day(10).split("-").reverse().join("/") } };
    await expect(createSurvey(await cell(), single(of.one))).rejects.toMatchObject(refused);
    // On the page the words stay and the sentence stands at the course.
    await cell();
    const said = await createSurveyAction(FORM_IDLE, form({ kind: "COURSE_FEEDBACK", title: "ZZ midterm", opensOn: TODAY, closesOn: day(5), offeringId: of.one }));
    expect(said).toMatchObject({ ok: false, field: "offeringId", values: { title: "ZZ midterm" } });
    expect(said.message).toContain('"PHY101 ZZ PHY101: ZZ Autumn"');
    // A survey of another kind is not in its way.
    await createSurvey(await cell(), { ...single(of.one), kind: "TEACHER", offeringId: null });
    const first = await db.survey.findFirstOrThrow({ where: { schoolId: ids.college!, offeringId: of.one } });
    await closeSurvey(await cell(), first.id);
    await createSurvey(await cell(), single(of.one));
    expect(await db.survey.count({ where: { schoolId: ids.college!, offeringId: of.one } })).toBe(2);
    await wipe();
  });

  it("one that is to open later is in the way too, and one whose last day is over is not", async () => {
    await createSurvey(await cell(), single(of.one, { opensOn: day(3) }));
    await expect(createSurvey(await cell(), single(of.one, { title: "ZZ other" }))).rejects.toMatchObject({ key: "surveyDesk.refuseCourseOpen" });
    await db.survey.updateMany({ where: { schoolId: ids.college! }, data: { opensOn: day(-9), closesOn: day(-1) } });
    await createSurvey(await cell(), single(of.one, { title: "ZZ other" }));
    await wipe();
  });

  it("whichever of the two comes second waits for the first to be saved, and sees it", async () => {
    // A colleague's survey is written and not yet saved when the second button is pressed.
    const whileAnotherOpens = async (second: () => Promise<unknown>) => {
      let answer!: Promise<unknown>;
      await db.$transaction(async (tx) => {
        await lockSurveyOpening(tx as never, ids.college!);
        await tx.survey.create({ data: { schoolId: ids.college!, kind: "COURSE_FEEDBACK", title: "ZZ first", opensOn: TODAY, closesOn: day(9), offeringId: of.one, questionsJson: "[]", salt: "zz" } });
        answer = second().catch((error: unknown) => error);
        await new Promise((r) => setTimeout(r, 1_500));
      }, { timeout: 20_000 });
      return answer;
    };
    const ctx = await cell();
    expect(await whileAnotherOpens(() => createSurvey(ctx, single(of.one)))).toMatchObject({ key: "surveyDesk.refuseCourseOpen", vars: { title: "ZZ first" } });
    await wipe();
    await whileAnotherOpens(() => openTermFeedback(ctx, whole()));
    expect((await open()).map((x) => x._count._all)).toEqual([1, 1]);
    await wipe();
  });

  it("the term's button and one course's, pressed at the same moment, ask the course once", async () => {
    const ctx = await cell();
    await Promise.allSettled([createSurvey(ctx, single(of.two)), openTermFeedback(ctx, whole()), createSurvey(ctx, single(of.one)), openTermFeedback(ctx, whole())]);
    expect((await open()).map((x) => x._count._all)).toEqual([1, 1]);
    await wipe();
  });
});
