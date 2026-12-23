/**
 * COUNCIL-02 of the college review of December 2026: a council's moved dates, entered once by the operator and read by
 * every college (the owner's word of 22 December 2026, "The operator, once"). On two ZZ colleges of this suite's own, an
 * engineering one and a law one.
 *
 * The entry's figures are held twice: with their own years by the contracts' functions, which read no table, and ten
 * years on, 2035 and 2036, through the database, because RegulatorNotice belongs to no school and a row for 2025 would
 * change what another suite reads at the same moment.
 */
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import * as contracts from "@edulink/contracts";
import { operatorCollegeCalendarSchema, presetUnion, REGULATOR_DEADLINES, type RegulatorNoticeSave, type StreamCode } from "@edulink/contracts";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { iqacOverview } from "@/lib/iqac";
import { homeFigures } from "@/lib/stream-home";
import * as desk from "@/lib/operator-college";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";

vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/root/colleges/calendar" }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath() {} }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const AGENT = `zz-gapnot-${STAMP}`;
const YEARS = [2034, 2035, 2036];

type College = { id: string; userId: string; membershipId: string; streams: StreamCode[] };
const made: College[] = [];
let engineering: College;
let operatorId = "";
const noticeIds: string[] = [];

async function college(tag: string, streams: StreamCode[]): Promise<College> {
  const mail = `zz-gapnot-${tag}-${STAMP}@test.invalid`;
  const id = (await db.school.create({ data: { name: `ZZ Gap notices ${tag} ${STAMP}`, slug: `zz-gapnot-${tag}-${STAMP}`, code: `ZN${tag[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: mail, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, naacGrade: "B++", streamsJson: JSON.stringify(streams) }, select: { id: true } })).id;
  const c: College = { id, userId: "", membershipId: "", streams };
  made.push(c);
  await db.schoolModule.createMany({ data: [{ schoolId: id, module: "ACADEMICS" }, { schoolId: id, module: "IQAC" }] });
  c.userId = (await db.user.create({ data: { name: `ZZ Gap ${tag}`, email: mail, prefs: "{}" }, select: { id: true } })).id;
  c.membershipId = (await db.membership.create({ data: { userId: c.userId, schoolId: id, role: "IQAC", status: "ACTIVE" }, select: { id: true } })).id;
  return c;
}

const ctx = (c: College): ActiveContext => ({
  sessionId: "test",
  membershipId: c.membershipId,
  schoolId: c.id,
  role: "IQAC" as ActiveContext["role"],
  user: { id: c.userId, name: "Test", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
const operator = () => ({ user: { id: operatorId, isSuperuser: true, email: `zz-gapnot-op-${STAMP}@test.invalid` } }) as unknown as Parameters<typeof desk.regulatorCalendar>[0];

const at = (day: string) => new Date(`${day}T06:00:00.000Z`);
const on = (day: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at(day));
};
/** A notice as it stands in the table, put there past the operator's page. */
const notice = async (n: RegulatorNoticeSave) => {
  const data = { opensOn: n.opensOn, closesOn: n.closesOn, note: n.note };
  const { id } = await db.regulatorNotice.upsert({ where: { code_year: { code: n.code, year: n.year } }, update: data, create: { code: n.code, year: n.year, ...data }, select: { id: true } });
  noticeIds.push(id);
  return id;
};
const row = async (c: College, code: string) => (await iqacOverview(ctx(c))).calendar.find((r) => r.code === code);
const due = async (c: College) => (await homeFigures(c.id, { tiles: presetUnion(c.streams).homeTiles, modulesOn: ["IQAC"], streams: c.streams })).tiles.iqac?.values.count;
const remind = (day: string, c: College) => desk.remindRegulatorDeadlines(at(day), { schoolIds: [c.id] });
/** What the coordinator has been told of one window, in order: the sentence, and the last date in it. */
const told = async (c: College, code: string) =>
  (await db.notification.findMany({ where: { userId: c.userId, titleKey: `operatorCollege.deadline.${code}` }, orderBy: { createdAt: "asc" }, select: { bodyKey: true, bodyVars: true } })).map((n) => `${n.bodyKey!.split(".").pop()} ${/"to":"([\d-]+)"/.exec(JSON.stringify(n.bodyVars).replace(/\\/g, ""))?.[1]}`);
const audits = (id: string) => db.auditLog.findMany({ where: { targetType: "RegulatorNotice", targetId: id }, orderBy: { createdAt: "asc" }, select: { schoolId: true, actorUserId: true, action: true, meta: true } });

const FIRST = { code: "AICTE_EOA", year: 2035, opensOn: "2035-11-28", closesOn: "2035-12-20", note: "" } as const satisfies RegulatorNoticeSave;
const EXTENDED = { ...FIRST, closesOn: "2036-01-17", note: "Public notice of 12 January; late fee until 20 January." } as const satisfies RegulatorNoticeSave;
/** The usual window of the code is 28 November to 17 January, so the day the extension ends on is moved by three here to be told from it. */
const LATE = { ...FIRST, closesOn: "2036-01-20", note: "ZZ notice" } as const satisfies RegulatorNoticeSave;

const P = "http://localhost/api/v1/operator/colleges/calendar";
const signIn = async (userId: string | null, as?: { schoolId: string; role: "IQAC" }) => {
  __resetCookies();
  __setHeaders({ "user-agent": AGENT });
  if (userId) await createSession(userId, as);
};
const post = (body: unknown) => new Request(`${P}/notices`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeAll(async () => {
  engineering = await college("engineering", ["ENGINEERING"]);
  await college("law", ["LAW"]);
  operatorId = (await db.user.create({ data: { name: "ZZ Gap notices operator", email: `zz-gapnot-op-${STAMP}@test.invalid`, isSuperuser: true, prefs: "{}" }, select: { id: true } })).id;
  // Rows of these years are this suite's alone; a run that died midway may have left some.
  await db.regulatorNotice.deleteMany({ where: { year: { in: YEARS } } });
}, 120_000);

afterEach(async () => {
  vi.useRealTimers();
  await db.regulatorNotice.deleteMany({ where: { year: { in: YEARS } } });
  const ids = made.map((c) => c.id);
  await db.collegeFiling.deleteMany({ where: { schoolId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: made.map((c) => c.userId) } } });
  for (const id of ids) await db.auditLog.deleteMany({ where: { action: "superuser.regulator.remind", targetId: { startsWith: `${id}:` } } });
});

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  await db.auditLog.deleteMany({ where: { targetType: "RegulatorNotice", targetId: { in: noticeIds } } });
  await db.session.deleteMany({ where: { userAgent: AGENT } });
  for (const c of made) {
    await db.school.delete({ where: { id: c.id } });
    if (c.userId) await db.user.delete({ where: { id: c.userId } });
  }
  if (operatorId) await db.user.delete({ where: { id: operatorId } });
  await db.$disconnect();
});

describe("the entry's own dates, by the notice of its year", () => {
  const eoa = REGULATOR_DEADLINES.find((r) => r.code === "AICTE_EOA")!;
  const seen = (closesOn: string, day: string) => contracts.deadlineWindows(contracts.withNotices(eoa, [{ code: "AICTE_EOA", year: 2025, opensOn: "2025-11-28", closesOn, note: "" }]), day, day).map(({ from, to }) => ({ from, to }));

  it("closes on 20 December 2025 by the first notice, and on 17 January 2026 once it is extended", () => {
    expect(seen("2025-12-20", "2025-12-20")).toEqual([{ from: "2025-11-28", to: "2025-12-20" }]);
    expect(seen("2025-12-20", "2025-12-21")).toEqual([]);
    expect(seen("2026-01-17", "2026-01-17")).toEqual([{ from: "2025-11-28", to: "2026-01-17" }]);
    expect(seen("2026-01-17", "2026-01-18")).toEqual([]);
    // Every other year stands as the code has it.
    expect(seen("2025-12-20", "2027-01-17")).toEqual([{ from: "2026-11-28", to: "2027-01-17" }]);
  });

  it("proposes the nearest window, also where the notice opens in the next calendar year or the one before", () => {
    expect(contracts.noticeYears("AICTE_EOA", "2025-11-28")[0]).toEqual({ year: 2025, from: "2025-11-28", to: "2026-01-17" });
    expect(contracts.noticeYears("AICTE_EOA", "2027-01-15").map((w) => w.year)).toEqual([2026, 2025, 2027]);
    expect(contracts.noticeYears("AFFILIATION", "2026-12-10")[0]).toMatchObject({ year: 2027, from: "2027-03-01" });
  });
});

describe("every reader takes the notice", () => {
  it("shows the engineering college the notice's dates and note, and the usual ones without a notice", async () => {
    on("2035-12-01");
    expect(await row(engineering, "AICTE_EOA")).toMatchObject({ from: "2035-11-28", to: "2036-01-17", noticed: false });
    await notice(FIRST);
    expect(await row(engineering, "AICTE_EOA")).toMatchObject({ from: "2035-11-28", to: "2035-12-20", noticed: true });
    on("2035-12-21");
    expect(await row(engineering, "AICTE_EOA")).toMatchObject({ from: "2036-11-28", to: "2037-01-17", noticed: false });
    await notice(EXTENDED);
    expect(await row(engineering, "AICTE_EOA")).toMatchObject({ from: "2035-11-28", to: "2036-01-17", noticed: true, note: EXTENDED.note });
  });

  it("shows the operator the same dates, and no college the row is not for", async () => {
    await notice(LATE);
    const calendar = operatorCollegeCalendarSchema.parse(await desk.regulatorCalendar(operator(), { schoolIds: made.map((c) => c.id), now: at("2035-11-20") }));
    const mine = calendar.items.filter((i) => i.code === "AICTE_EOA");
    expect(mine).toEqual([expect.objectContaining({ from: "2035-11-28", to: "2036-01-20", noticed: true, note: "ZZ notice", daysToOpen: 8, colleges: [expect.objectContaining({ schoolId: engineering.id })] })]);
    expect(calendar.items.find((i) => i.code === "NIRF")).toMatchObject({ noticed: false });
  });

  it("counts on the home a return whose window the notice opens later or keeps open longer", async () => {
    on("2036-02-10");
    expect(await due(engineering)).toBe(0);
    await notice({ code: "NIRF", year: 2035, opensOn: "2036-01-05", closesOn: "2036-02-20", note: "" });
    expect(await due(engineering)).toBe(1);
    on("2035-12-01");
    // The quality report and the survey; the ranking opens in January now.
    expect(await due(engineering)).toBe(2);
  });

  it("asks for the return of the notice's year where the window opens in the next calendar year", async () => {
    await notice({ code: "NIRF", year: 2035, opensOn: "2036-01-05", closesOn: "2036-02-20", note: "" });
    const file = (year: number) => db.collegeFiling.create({ data: { schoolId: engineering.id, kind: "NIRF", year, format: "CSV", body: "", hash: "zz", status: "FILED" } });
    on("2036-02-10");
    await file(2035);
    expect(await row(engineering, "NIRF")).toMatchObject({ from: "2036-01-05", to: "2036-02-20", filedThisYear: false });
    await file(2034);
    expect(await row(engineering, "NIRF")).toMatchObject({ from: "2036-01-05", filedThisYear: true });
    expect(await due(engineering)).toBe(0);
  });

  it("still shows a next window where two notices closed early", async () => {
    await notice({ code: "AICTE_EOA", year: 2034, opensOn: "2034-06-01", closesOn: "2034-06-10", note: "" });
    await notice({ code: "AICTE_EOA", year: 2035, opensOn: "2034-06-02", closesOn: "2034-06-12", note: "" });
    on("2034-06-20");
    expect(await row(engineering, "AICTE_EOA")).toMatchObject({ from: "2036-11-28", to: "2037-01-17" });
  });

  it("shows this year's report where last year's window is kept open beside it and that report is filed", async () => {
    await notice({ code: "AQAR", year: 2034, opensOn: "2034-07-01", closesOn: "2035-08-31", note: "" });
    on("2035-07-10");
    expect(await row(engineering, "AQAR")).toMatchObject({ from: "2034-07-01", to: "2035-08-31", filedThisYear: false });
    await db.collegeFiling.create({ data: { schoolId: engineering.id, kind: "AQAR", year: 2033, format: "CSV", body: "", hash: "zz", status: "FILED" } });
    expect(await row(engineering, "AQAR")).toMatchObject({ from: "2035-07-01", to: "2035-12-31", filedThisYear: false });
  });
});

describe("the reminders follow the notice", () => {
  it("tells the college the notice's dates, tells it again when they are extended, and never twice of the same", async () => {
    await notice(FIRST);
    await remind("2035-11-20", engineering);
    await remind("2035-11-21", engineering);
    expect(await told(engineering, "AICTE_EOA")).toEqual(["remindBodySoon 2035-12-20"]);
    await notice(LATE);
    await remind("2035-12-19", engineering);
    await remind("2035-12-22", engineering);
    expect(await told(engineering, "AICTE_EOA")).toEqual(["remindBodySoon 2035-12-20", "remindBodyOpen 2036-01-20"]);
  });

  it("does not tell a college again of a usual window it was told of before, by the memory as it was kept", async () => {
    await db.auditLog.create({ data: { action: "superuser.regulator.remind", targetType: "RegulatorWindow", targetId: `${engineering.id}:AICTE_EOA:2035-11-28`, meta: "{}" } });
    await remind("2035-12-01", engineering);
    expect(await told(engineering, "AICTE_EOA")).toEqual([]);
    // A notice that names the days already told says nothing new.
    await notice({ ...EXTENDED, note: "" });
    await remind("2035-12-02", engineering);
    expect(await told(engineering, "AICTE_EOA")).toEqual([]);
    await notice(FIRST);
    await remind("2035-12-03", engineering);
    expect(await told(engineering, "AICTE_EOA")).toEqual(["remindBodyOpen 2035-12-20"]);
  });

  it("tells the college of an extension that brings back the usual last day, as AICTE's did on 12 January 2026, and of a notice taken away", async () => {
    await remind("2035-11-14", engineering);
    const id = await notice(FIRST);
    await remind("2035-11-27", engineering);
    await notice(EXTENDED);
    await remind("2036-01-12", engineering);
    await remind("2036-01-13", engineering);
    // 12 January is in the last fortnight, in which AICTE's row is told too since the approvals register (24 December 2026).
    const heard = ["remindBodySoon 2036-01-17", "remindBodySoon 2035-12-20", "remindBodyApply 2036-01-17"];
    expect(await told(engineering, "AICTE_EOA")).toEqual(heard);
    await notice(FIRST);
    await remind("2035-12-10", engineering);
    await db.regulatorNotice.delete({ where: { id } });
    await remind("2035-12-11", engineering);
    await remind("2035-12-12", engineering);
    expect(await told(engineering, "AICTE_EOA")).toEqual([...heard, "remindBodyApply 2035-12-20", "remindBodyOpen 2036-01-17"]);
  });

  it("reminds once more in the last fortnight of a return's new last day", async () => {
    await remind("2036-01-20", engineering);
    expect(await told(engineering, "NIRF")).toEqual(["remindBodyLast 2036-01-31"]);
    await notice({ code: "NIRF", year: 2035, opensOn: "2035-11-01", closesOn: "2036-02-28", note: "" });
    await remind("2036-01-25", engineering);
    await remind("2036-02-16", engineering);
    await remind("2036-02-17", engineering);
    expect(await told(engineering, "NIRF")).toEqual(["remindBodyLast 2036-01-31", "remindBodyOpen 2036-02-28", "remindBodyLast 2036-02-28"]);
  });
});

describe("the operator enters it once", () => {
  it("saves one row a window and year, the later dates in place of the earlier, and logs who changed what", async () => {
    const first = await desk.saveRegulatorNotice(operator(), FIRST);
    if (!first.ok) throw new Error(first.errorKey);
    noticeIds.push(first.notice.id);
    const second = await desk.saveRegulatorNotice(operator(), EXTENDED);
    expect(second).toMatchObject({ ok: true, changed: true, notice: { id: first.notice.id, closesOn: "2036-01-17" } });
    expect(await desk.saveRegulatorNotice(operator(), EXTENDED)).toMatchObject({ ok: true, changed: false });
    expect(await db.regulatorNotice.findMany({ where: { code: "AICTE_EOA", year: 2035 }, select: { closesOn: true, updatedByUserId: true } })).toEqual([{ closesOn: "2036-01-17", updatedByUserId: operatorId }]);
    expect(await desk.removeRegulatorNotice(operator(), first.notice.id)).toEqual({ ok: true });
    expect(await desk.removeRegulatorNotice(operator(), first.notice.id)).toEqual({ ok: false, errorKey: "operatorCollege.noticeGone" });
    const log = await audits(first.notice.id);
    expect(log.map((l) => [l.schoolId, l.actorUserId, l.action])).toEqual([
      [null, operatorId, "superuser.regulator.notice"],
      [null, operatorId, "superuser.regulator.notice"],
      [null, operatorId, "superuser.regulator.noticeRemove"],
    ]);
    expect(JSON.parse(log[1]!.meta)).toMatchObject({ code: "AICTE_EOA", year: 2035, before: { closesOn: "2035-12-20" }, after: { closesOn: "2036-01-17", note: EXTENDED.note } });
    expect(JSON.parse(log[2]!.meta)).toMatchObject({ before: { closesOn: "2036-01-17" } });
  });

  it("refuses a year that is not beside the opening day, and anyone but the operator", async () => {
    expect(await desk.saveRegulatorNotice(operator(), { ...FIRST, year: 2032 })).toEqual({ ok: false, errorKey: "operatorCollege.noticeYearFar" });
    await expect(desk.saveRegulatorNotice(ctx(engineering), FIRST)).rejects.toThrow();
    await expect(desk.removeRegulatorNotice(ctx(engineering), "x")).rejects.toThrow();
    await expect(desk.listRegulatorNotices(ctx(engineering))).rejects.toThrow();
    expect(await db.regulatorNotice.count({ where: { year: { in: YEARS } } })).toBe(0);
  });

  it("answers the operator at the doors, and refuses a college and a stranger", async () => {
    const { GET, POST } = await import("@/app/api/v1/operator/colleges/calendar/notices/route");
    const { DELETE } = await import("@/app/api/v1/operator/colleges/calendar/notices/[noticeId]/route");
    const remove = (noticeId: string) => DELETE(new Request(`${P}/notices/${noticeId}`, { method: "DELETE" }), { params: Promise.resolve({ noticeId }) });
    for (const [who, status] of [[engineering, 403], [null, 401]] as const) {
      await signIn(who?.userId ?? null, who ? { schoolId: who.id, role: "IQAC" } : undefined);
      expect((await GET(new Request(`${P}/notices`))).status).toBe(status);
      expect((await POST(post(FIRST))).status).toBe(status);
      expect((await remove("zz-none")).status).toBe(status);
    }
    await signIn(operatorId);
    expect((await POST(post({}))).status).toBe(422);
    expect((await POST(post({ ...FIRST, closesOn: "2035-11-27" }))).status).toBe(422);
    expect((await POST(post({ ...FIRST, year: 2032 }))).status).toBeGreaterThanOrEqual(400);
    const saved = await POST(post(FIRST));
    expect(saved.status).toBe(200);
    const { id } = contracts.regulatorNoticeSchema.parse(await saved.json());
    noticeIds.push(id);
    const listed = contracts.regulatorNoticesSchema.parse(await (await GET(new Request(`${P}/notices?code=AICTE_EOA&opensOn=2036-01-15`))).json());
    expect(listed.items.find((n) => n.id === id)).toMatchObject({ code: "AICTE_EOA", year: 2035, closesOn: "2035-12-20" });
    expect(listed.proposed?.[0]).toEqual({ year: 2035, from: "2035-11-28", to: "2036-01-17" });
    expect((await remove(id)).status).toBe(200);
    expect((await remove(id)).status).toBe(404);
  });

  it("proposes the window on the operator's page and saves it there in the reader's words", async () => {
    const actions = await import("@/app/root/colleges/actions");
    await signIn(operatorId);
    const typed = { code: "AICTE_EOA", opensOn: "2036-01-15", closesOn: "2036-02-15", note: "" };
    expect((await actions.proposeRegulatorNoticeAction(typed)).proposed?.map((w) => w.year)).toEqual([2035, 2034, 2036]);
    expect(await actions.proposeRegulatorNoticeAction({ ...typed, closesOn: "2036-01-14" })).toEqual({ ok: false, error: translator("en")("operatorCollege.noticeRange"), field: "closesOn" });
    expect(await actions.proposeRegulatorNoticeAction({ ...typed, opensOn: "" })).toEqual({ ok: false, error: translator("en")("operatorCollege.noticeCheck"), field: "opensOn" });
    expect(await db.regulatorNotice.count({ where: { year: { in: YEARS } } })).toBe(0);
    expect(await actions.saveRegulatorNoticeAction({ ...typed, year: 2035 })).toEqual({ ok: true });
    const { id } = await db.regulatorNotice.findUniqueOrThrow({ where: { code_year: { code: "AICTE_EOA", year: 2035 } }, select: { id: true } });
    noticeIds.push(id);
    expect(await actions.removeRegulatorNoticeAction(id)).toEqual({ ok: true });
    await signIn(engineering.userId, { schoolId: engineering.id, role: "IQAC" });
    expect((await actions.saveRegulatorNoticeAction({ ...typed, year: 2035 })).ok).toBe(false);
  });

  it("draws the notices with their dates, a way to remove each and the form", async () => {
    const { RegulatorNotices } = await import("@/app/root/colleges/calendar/notices");
    const { ToastProvider } = await import("@/components/ui/toast");
    const html = renderToStaticMarkup(
      createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], createElement(ToastProvider, null, createElement(RegulatorNotices, { notices: [{ id: "n1", ...EXTENDED, updatedAt: "2035-12-01T00:00:00.000Z" }] }))),
    );
    expect(html).toContain("28/11/2035 to 17/01/2036");
    expect(html).toContain(EXTENDED.note);
    expect(html).toContain("Remove the notice for");
    expect(html).toContain('name="opensOn"');
  });
});
