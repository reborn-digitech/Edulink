/**
 * A VISIT, A CYCLE AND THE ACCREDITATION HISTORY, CORRECTED (24 December 2026).
 *
 *   a visit    its title, days and team are corrected on its page; called off with a reason it stays, changes no more and
 *              is put back; one with a report or an outcome took place;
 *   a cycle    its dates change while no IIQA or self-study report that holds them has gone to the principal; closed, it
 *              is opened again with a reason, never beside another; a new one may start with what the last one holds;
 *   history    each accreditation as its certificate prints it; what NAAC's notice says of applications and of a grade
 *              that has ended.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security; the fixtures are the owner's. The clock stands on
 * 10 March 2027. Two ZZ colleges and one ZZ school of this suite's own, removed by their ids.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import * as React from "react";
import { randomUUID } from "node:crypto";
import { PassThrough } from "node:stream";
import { text } from "node:stream/consumers";
import { renderToPipeableStream } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { accreditationHistorySchema, visitDetailSchema, visitListSchema, type AccreditationSave, type CouncilOverview } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { translator } from "@/lib/i18n/dictionary";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { addVisitItem, listVisits, removeVisitItem, updateVisit, visitDetail } from "@/lib/peer-visits";
import { changeCycleDates, closeCycle, listCycles, openCycle, predictorFor, recomputeCycle, reopenCycle, scoreQualitative, writeYearlyAnswer } from "@/lib/iqac";
import { yearlyParts } from "@/lib/iqac-filings";
import { accreditationHistory, addAccreditation, changeAccreditation, removeAccreditation } from "@/lib/accreditation-history";
import { GenerateFilingCard } from "@/components/iqac/generate-filing";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

(globalThis as { React?: typeof React }).React = React;
const t = translator("en");
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const NOW = new Date("2027-03-10T06:00:00Z");
const WINDOW = { windowFrom: "2021-06-01", windowTo: "2026-05-31" };
const MAIL = (who: string) => `zz-gap-visits-${who.toLowerCase()}-${STAMP}@test.invalid`;
type Person = { user: string; membership: string; school: string; role: string };
const people: Record<string, Person> = {};
const users: string[] = [];
const schools: string[] = [];
const ids: Record<string, string> = {};

async function person(who: string, role: string, school = "college"): Promise<void> {
  const user = await owner.user.create({ data: { name: `ZZ Gap Visits ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("1985-01-01T00:00:00Z") }, select: { id: true } });
  users.push(user.id);
  const m = await owner.membership.create({ data: { userId: user.id, schoolId: ids[school]!, role, status: "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z") }, select: { id: true } });
  people[who] = { user: user.id, membership: m.id, school: ids[school]!, role };
}
async function as(who: string, route?: string): Promise<ActiveContext> {
  const p = people[who]!;
  __resetCookies();
  __setHeaders({});
  await createSession(p.user, { schoolId: p.school, role: p.role as never });
  const session = await getSession();
  if (!session?.membershipId) throw new Error(`no session for ${who}`);
  if (route) __setHeaders({ "x-edulink-route": route });
  return session;
}
const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string; message?: string }) => e.key ?? e.message ?? "refused");
const upload = async (who: string) => {
  const fileId = `${randomUUID()}.pdf`;
  await owner.uploadTicket.create({ data: { userId: people[who]!.user, fileId, mime: "application/pdf", size: 10 } });
  return fileId;
};
const visit = async (over: object = {}, school = "college") => (await owner.peerTeamVisit.create({ data: { schoolId: ids[school]!, framework: "NBA", departmentId: school === "college" ? ids.mech : null, year: 2026, title: "ZZ NBA mechanical", fromDate: "2027-04-12", toDate: "2027-04-14", teamJson: JSON.stringify([{ name: "Dr A Rao", role: "Chair" }, { name: "Dr B Sen", role: "" }]), createdByUserId: people.IQAC!.user, ...over }, select: { id: true } })).id;
const slot = (dayKey: string) => ({ kind: "SCHEDULE" as const, dayKey, startMinute: 600, endMinute: 660, activity: "ZZ Meeting with the head", venue: "", ownerName: "" });
const visitRow = (id: string) => owner.peerTeamVisit.findUniqueOrThrow({ where: { id } });
const logOf = (id: string, action?: string) => owner.auditLog.findMany({ where: { targetId: id, ...(action ? { action } : {}) } });
/** The whole page, its parts that read for themselves too. */
const draw = (node: React.ReactNode): Promise<string> =>
  new Promise((done, failed) => {
    const into = new PassThrough();
    text(into).then((html) => done(html.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'").replace(/&quot;/g, '"')), failed);
    const { pipe } = renderToPipeableStream(React.createElement(ToastProvider, null, node), { onAllReady: () => pipe(into), onError: failed });
  });
const form = (values: Record<string, string | File>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(k, v);
  return f;
};
const post = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  for (const [key, kind] of [["college", "COLLEGE"], ["other", "COLLEGE"], ["school", "SCHOOL"]] as const) {
    ids[key] = (await owner.school.create({ data: { name: `ZZ Gap visits ${key} ${STAMP}`, slug: `zz-gap-visits-${key}-${STAMP}`, code: `ZGV${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
    // A school has no accreditation desk.
    if (kind === "COLLEGE") await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: ids[key]!, module })) });
  }
  for (const role of ["ADMIN", "PRINCIPAL", "IQAC", "HOD", "FACULTY"]) await person(role, role);
  await person("otherHod", "HOD");
  await person("theirs", "IQAC", "other");
  await person("schoolHead", "PRINCIPAL", "school");
  await person("schoolOffice", "ADMIN", "school");
  ids.mech = (await owner.department.create({ data: { schoolId: ids.college!, code: "MECH", name: "ZZ Mechanical", hodMembershipId: people.HOD!.membership }, select: { id: true } })).id;
  ids.civil = (await owner.department.create({ data: { schoolId: ids.college!, code: "CIVIL", name: "ZZ Civil", hodMembershipId: people.otherHod!.membership }, select: { id: true } })).id;
  ids.camp = (await owner.activity.create({ data: { schoolId: ids.college!, kind: "NSS", title: "ZZ camp", at: "2024-08-01", participants: 5 }, select: { id: true } })).id;
}, 60_000);

beforeEach(() => vi.setSystemTime(NOW));

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  await owner.session.deleteMany({ where: { userId: { in: users } } });
  await owner.uploadTicket.deleteMany({ where: { userId: { in: users } } });
  await owner.notification.deleteMany({ where: { userId: { in: users } } });
  await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await owner.school.deleteMany({ where: { id: { in: schools } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
}, 60_000);

describe("a visit is corrected and called off", () => {
  const boxes = (over: Record<string, string> = {}) => ({ base: "/iqac/visits", title: "ZZ NBA mechanical", fromDate: "2027-04-12", toDate: "2027-04-14", team: "Dr A Rao, Chair\nDr B Sen", titleWas: "ZZ NBA mechanical", fromDateWas: "2027-04-12", toDateWas: "2027-04-14", teamWas: "Dr A Rao, Chair\nDr B Sen", ...over });

  it("the council moves the days and changes a member: the form corrects them, and the schedule and the evidence stay", async () => {
    const { editVisitAction } = await import("@/app/(app)/iqac/visits/actions");
    const id = await visit();
    const iqac = await as("IQAC");
    await addVisitItem(iqac, id, slot("2027-04-13"));
    await addVisitItem(iqac, id, { kind: "EVIDENCE", criterion: "4.5", title: "ZZ Laboratory register", linkKind: "NOTE", note: "Shelf 2" });
    // Somebody else corrected the title since this page was drawn: a box left as it was drawn is not sent.
    await updateVisit(iqac, id, { title: "ZZ NBA mechanical, second date" });
    expect(await editVisitAction(FORM_IDLE, form({ visitId: id, ...boxes({ fromDate: "2027-04-13", toDate: "2027-04-15", team: "Dr A Rao, Chair\r\nDr C Iyer, Member" }) }))).toMatchObject({ ok: true });
    const v = visitDetailSchema.parse(await visitDetail(iqac, id));
    expect(v).toMatchObject({ title: "ZZ NBA mechanical, second date", fromDate: "2027-04-13", toDate: "2027-04-15", team: [{ name: "Dr A Rao", role: "Chair" }, { name: "Dr C Iyer", role: "Member" }] });
    expect([v.schedule.length, v.evidence.length]).toEqual([1, 1]);
    // A day that holds a slot cannot go, and the form says so under the first day.
    const refused = await editVisitAction(FORM_IDLE, form({ visitId: id, ...boxes({ fromDate: "2027-04-14", toDate: "2027-04-15" }) }));
    expect(refused).toMatchObject({ ok: false, message: t("peerVisit.refuseScheduleOutside"), field: "fromDate" });
    // Nothing changed is nothing written.
    const lines = (await logOf(id)).length;
    expect(await editVisitAction(FORM_IDLE, form({ visitId: id, ...boxes() }))).toMatchObject({ ok: true });
    expect(await logOf(id)).toHaveLength(lines);
  });

  it("a slot written while the days are being changed waits, and is refused on a day the visit has just lost", async () => {
    const id = await visit();
    const iqac = await as("IQAC");
    let slotted: Promise<string> = Promise.resolve("");
    await owner.$transaction(async (tx) => {
      await tx.peerTeamVisit.update({ where: { id }, data: { fromDate: "2027-04-13" } });
      slotted = refusal(addVisitItem(iqac, id, slot("2027-04-12")));
      // Long enough for the slot's own reading of the days, which still finds the old ones.
      await new Promise((r) => setTimeout(r, 1500));
    });
    expect(await slotted).toBe("peerVisit.refuseDayOutside");
    expect(await owner.peerVisitItem.count({ where: { visitId: id } })).toBe(0);
  });

  it("called off with a reason it stays in the lists, changes no more, and is put back as it was", async () => {
    const { setVisitStatusAction } = await import("@/app/(app)/iqac/visits/actions");
    const id = await visit({ title: "ZZ called off" });
    const iqac = await as("IQAC");
    await addVisitItem(iqac, id, slot("2027-04-12"));
    const item = (await visitDetail(iqac, id)).schedule[0]!.id;
    const press = (more: Record<string, string>) => setVisitStatusAction(FORM_IDLE, form({ visitId: id, base: "/iqac/visits", ...more }));
    expect(await press({ status: "CANCELLED", statusWas: "PLANNED", cancelledReason: " " })).toMatchObject({ ok: false, message: t("peerVisit.refuseCancelReason"), field: "cancelledReason" });
    expect(await press({ status: "CANCELLED", statusWas: "PLANNED", cancelledReason: "The Board has put it off to June" })).toMatchObject({ ok: true, message: t("peerVisit.markedCancelled") });
    expect(visitListSchema.parse(await listVisits(await as("PRINCIPAL"))).visits.find((v) => v.id === id)).toMatchObject({ status: "CANCELLED", cancelledReason: "The Board has put it off to June", scheduleCount: 1 });
    await as("IQAC");
    // The same press twice finds its own answer; the page drawn before writes nothing over it, neither done nor another reason.
    expect(await press({ status: "CANCELLED", statusWas: "PLANNED", cancelledReason: "The Board has put it off to June" })).toMatchObject({ ok: true });
    expect(await press({ status: "CANCELLED", statusWas: "PLANNED", cancelledReason: "Another reason" })).toMatchObject({ ok: false, message: t("peerVisit.refuseChanged") });
    expect(await press({ status: "DONE", statusWas: "PLANNED" })).toMatchObject({ ok: false, message: t("peerVisit.refuseChanged") });
    for (const work of [() => updateVisit(iqac, id, { title: "ZZ other" }), () => updateVisit(iqac, id, { status: "DONE" }), () => addVisitItem(iqac, id, slot("2027-04-13")), () => removeVisitItem(iqac, id, item)]) expect(await refusal(work())).toBe("peerVisit.refuseCancelled");
    // Neither the reason nor a word of the visit is in the log.
    expect(JSON.stringify(await logOf(id))).not.toContain("June");
    expect(await press({ status: "PLANNED", statusWas: "CANCELLED" })).toMatchObject({ ok: true });
    expect(await visitRow(id)).toMatchObject({ status: "PLANNED", cancelledReason: null, title: "ZZ called off" });
    expect((await visitDetail(iqac, id)).schedule).toHaveLength(1);
  });

  it("a visit with a report or an outcome took place; one marked done by mistake is called off", async () => {
    const off = { status: "CANCELLED" as const, cancelledReason: "Made by mistake" };
    const iqac = await as("IQAC");
    const held = await visit({ fromDate: "2027-02-01", toDate: "2027-02-03", outcome: "Accredited for three years" });
    expect(await refusal(updateVisit(iqac, held, off))).toBe("peerVisit.refuseCancelHeld");
    const done = await visit({ status: "DONE", fromDate: "2027-02-01", toDate: "2027-02-03" });
    // Neither with the press that calls it off, nor to one called off already.
    expect(await refusal(updateVisit(iqac, done, { ...off, outcome: "Accredited for three years" }))).toBe("peerVisit.refuseCancelHeld");
    await updateVisit(iqac, done, off);
    expect((await visitRow(done)).status).toBe("CANCELLED");
    for (const more of [{ title: "ZZ other" }, { reportOn: "2027-02-05" }]) expect(await refusal(updateVisit(iqac, done, { ...off, ...more }))).toBe("peerVisit.refuseCancelled");
    expect(await visitRow(done)).toMatchObject({ title: "ZZ NBA mechanical", reportOn: null });
  });

  it("the head writes their own department's alone; nobody reads who may not", async () => {
    const id = await visit();
    const off = { status: "CANCELLED" as const, cancelledReason: "Put off" };
    expect(await refusal(updateVisit(await as("otherHod"), id, off))).toBe("access.entryNotFound");
    expect(await refusal(updateVisit(await as("theirs"), id, off))).toBe("access.entryNotFound");
    for (const who of ["PRINCIPAL", "ADMIN", "FACULTY"]) expect(await refusal(updateVisit(await as(who), id, off)), who).toBe("access.wrongRoleForThisAction");
    await updateVisit(await as("HOD"), id, { title: "ZZ by the head", ...off });
    expect(await visitRow(id)).toMatchObject({ title: "ZZ by the head", status: "CANCELLED" });
  });

  it("the pages: the form with the days and the team as they stand; called off, the reason and the way back alone", async () => {
    const { default: VisitPage } = await import("@/app/(app)/iqac/visits/[visitId]/page");
    const { default: VisitsPage } = await import("@/app/(app)/iqac/visits/page");
    const id = await visit({ title: "ZZ on the page" });
    const page = async (who: string) => {
      await as(who, `/iqac/visits/${id}`);
      return draw(await VisitPage({ params: Promise.resolve({ visitId: id }) }));
    };
    const open = await page("IQAC");
    for (const part of ['data-testid="visit-edit"', "Dr A Rao, Chair\nDr B Sen", 'name="fromDateWas" value="2027-04-12"', 'data-testid="visit-cancel"', t("peerVisit.cancelButton")]) expect(open).toContain(part);
    const read = await page("PRINCIPAL");
    for (const part of ["visit-edit", "visit-cancel", t("peerVisit.markDone")]) expect(read).not.toContain(part);
    await updateVisit(await as("IQAC"), id, { status: "CANCELLED", cancelledReason: "Put off to June" });
    const off = await page("IQAC");
    for (const part of ["Called off: Put off to June", t("peerVisit.putBack")]) expect(off).toContain(part);
    for (const part of ["visit-edit", "visit-cancel", t("peerVisit.addSlot"), t("peerVisit.markDone")]) expect(off).not.toContain(part);
    expect(await page("PRINCIPAL")).not.toContain(t("peerVisit.putBack"));
    await as("PRINCIPAL", "/iqac/visits");
    expect(await draw(await VisitsPage())).toContain("Called off: Put off to June");
  });
});

describe("a cycle's dates, its closing and the next one", () => {
  const QL = "2.3.1";
  const score = (cycleId: string, ctx: ActiveContext, note: string, code = QL) => scoreQualitative(ctx, cycleId, code, { score: 3, note, fileIds: [], evidence: [{ type: "Activity", id: ids.camp! }] } as never);
  const reset = () => owner.accreditationCycle.deleteMany({ where: { schoolId: ids.college! } });
  const opened = async (ctx: ActiveContext, input: Parameters<typeof openCycle>[1] = WINDOW) => (await openCycle(ctx, input)).items.find((c) => c.status === "OPEN")!;
  const row = (id: string) => owner.accreditationCycle.findUniqueOrThrow({ where: { id } });
  const answers = async (cycleId: string) => owner.metricScore.findMany({ where: { cycleId, kind: "QL" }, orderBy: { metricCode: "asc" } });

  beforeEach(async () => {
    await owner.collegeFiling.deleteMany({ where: { schoolId: ids.college! } });
    await reset();
  });

  it("new dates count the figures again and keep the answers; the same dates write nothing", async () => {
    const iqac = await as("IQAC");
    const c = await opened(iqac);
    await score(c.id, iqac, "ZZ our labs");
    const before = await predictorFor(iqac, c.id);
    const figures = () => owner.metricScore.count({ where: { cycleId: c.id, kind: "QN" } });
    const counted = await figures();
    expect(before.cycle.years).toEqual({ counted: 5, of: 5 });
    const after = (await changeCycleDates(iqac, c.id, { windowFrom: "2023-06-01", windowTo: "2028-05-31" })).items[0]!;
    expect(await figures()).toBeGreaterThan(counted);
    // In March 2027 the year that begins in June has not: four of the five are counted.
    expect(after).toMatchObject({ id: c.id, windowFrom: "2023-06-01", windowTo: "2028-05-31", years: { counted: 4, of: 5 } });
    expect((await answers(c.id)).map((r) => r.note)).toEqual(["ZZ our labs"]);
    await changeCycleDates(await as("ADMIN"), c.id, { windowFrom: "2023-06-01", windowTo: "2028-05-31" });
    const log = await logOf(c.id, "iqac.cycle.dates");
    expect(log.map((l) => JSON.parse(l.meta))).toEqual([{ from: ["2021-06-01", "2026-05-31"], to: ["2023-06-01", "2028-05-31"] }]);
  });

  it("refused: a window too long or backwards, a closed cycle, another college's, a reader; and once the self-study report holds the dates", async () => {
    const iqac = await as("IQAC");
    const c = await opened(iqac);
    const to = { windowFrom: "2022-06-01", windowTo: "2027-05-31" };
    expect(await refusal(changeCycleDates(iqac, c.id, { windowFrom: "2022-06-01", windowTo: "2022-05-31" }))).toBe("iqac.refuseWindow");
    expect(await refusal(changeCycleDates(iqac, c.id, { windowFrom: "2020-06-01", windowTo: "2027-05-31" }))).toBe("iqac.refuseWindow");
    const filing = await owner.collegeFiling.create({ data: { schoolId: ids.college!, cycleId: c.id, kind: "SSR", year: 2025, format: "PDF", body: "x", hash: "f".repeat(64), status: "AWAITING_SIGNOFF" } });
    for (const status of ["AWAITING_SIGNOFF", "SIGNED_OFF", "FILED"]) {
      await owner.collegeFiling.update({ where: { id: filing.id }, data: { status } });
      expect(await refusal(changeCycleDates(iqac, c.id, to)), status).toBe("iqac.refuseDatesHeld");
    }
    // The IIQA prints none of the cycle's dates: filed, it holds nothing.
    await owner.collegeFiling.create({ data: { schoolId: ids.college!, cycleId: c.id, kind: "IIQA", year: 2025, format: "CSV", body: "x", hash: "e".repeat(64), status: "FILED" } });
    // Sent back by the principal, it is made again.
    await owner.collegeFiling.update({ where: { id: filing.id }, data: { status: "RETURNED" } });
    await changeCycleDates(iqac, c.id, to);
    await closeCycle(iqac, c.id);
    expect(await refusal(changeCycleDates(iqac, c.id, WINDOW))).toBe("iqac.refuseClosedCycle");
    for (const work of [changeCycleDates, reopenCycle] as ((x: ActiveContext, id: string, b: never) => Promise<unknown>)[]) {
      const body = { ...WINDOW, reason: "Too early" } as never;
      expect(await refusal(work(await as("theirs"), c.id, body))).toBe("iqac.refuseNoCycle");
      for (const who of ["PRINCIPAL", "HOD", "FACULTY"]) expect(await refusal(work(await as(who), c.id, body)), who).toBe("access.wrongRoleForThisAction");
    }
    expect(await row(c.id)).toMatchObject({ status: "CLOSED", ...to });
  });

  it("closed by one press, it is opened again with everything in it and the reason in the log", async () => {
    const iqac = await as("IQAC");
    const c = await opened(iqac);
    await score(c.id, iqac, "ZZ our labs");
    await Promise.all([closeCycle(iqac, c.id), closeCycle(iqac, c.id)]);
    expect(await logOf(c.id, "iqac.cycle.close")).toHaveLength(1);
    expect(await refusal(recomputeCycle(iqac, c.id))).toBe("iqac.refuseClosedCycle");
    const { POST } = await import("@/app/api/v1/iqac/cycles/[cycleId]/reopen/route");
    const send = async (who: string, body: unknown) => {
      await as(who, "POST /api/v1/iqac/cycles/x/reopen");
      return POST(post(body), { params: Promise.resolve({ cycleId: c.id }) });
    };
    expect((await send("IQAC", { reason: "  " })).status).toBe(422);
    expect((await send("PRINCIPAL", { reason: "Too early" })).status).toBe(403);
    expect((await send("ADMIN", { reason: "Closed too early" })).status).toBe(200);
    // Pressed again it is already open.
    expect((await send("IQAC", { reason: "Once more" })).status).toBe(200);
    expect((await logOf(c.id, "iqac.cycle.reopen")).map((l) => JSON.parse(l.meta))).toEqual([{ reason: "Closed too early" }]);
    const p = await predictorFor(await as("IQAC"), c.id);
    expect(p.canEdit).toBe(true);
    expect(p.criteria.flatMap((x) => x.kis.flatMap((k) => k.metrics)).find((m) => m.code === QL)).toMatchObject({ note: "ZZ our labs", score: 3 });
  });

  it("never two open: not beside another, and not where a new one is opened at the same moment", async () => {
    const iqac = await as("IQAC");
    const first = await opened(iqac);
    await closeCycle(iqac, first.id);
    const second = await opened(iqac);
    expect(await refusal(reopenCycle(iqac, first.id, { reason: "Too early" }))).toBe("iqac.refuseReopen");
    await closeCycle(iqac, second.id);
    // The older one open again comes first: the pages read the first of the list.
    expect((await reopenCycle(iqac, first.id, { reason: "Too early" })).items.map((c) => c.id)).toEqual([first.id, second.id]);
    // So does the list a new visit is made from.
    expect((await listVisits(iqac)).cycles.map((c) => c.id)).toEqual([first.id, second.id]);
    await closeCycle(iqac, first.id);
    await Promise.allSettled([reopenCycle(iqac, first.id, { reason: "Too early" }), openCycle(iqac, WINDOW)]);
    expect(await owner.accreditationCycle.count({ where: { schoolId: ids.college!, status: "OPEN" } })).toBe(1);
  });

  it("a new cycle starts with the last one's answers, scores, evidence and typed figures, and not with those of the yearly report alone", async () => {
    const iqac = await as("IQAC");
    const last = await opened(iqac);
    await score(last.id, iqac, "ZZ first words");
    vi.setSystemTime(new Date(NOW.getTime() + 60_000));
    await score(last.id, iqac, "ZZ our labs");
    await writeYearlyAnswer(iqac, last.id, "2.2.1", { note: "ZZ for the year", fileIds: [], evidence: [{ type: "Activity", id: ids.camp! }] } as never);
    const entered = JSON.stringify({ sanctionedPosts: { value: 40, byUserId: people.IQAC!.user, at: NOW.toISOString(), fileIds: [] } });
    await owner.accreditationCycle.update({ where: { id: last.id }, data: { enteredJson: entered } });
    await closeCycle(iqac, last.id);
    vi.setSystemTime(new Date(NOW.getTime() + 120_000));
    const { openCycleAction } = await import("@/app/(app)/iqac/actions");
    expect(await openCycleAction(FORM_IDLE, form({ back: "/iqac", windowFrom: "2022-06-01", windowTo: "2027-05-31", fromCycleId: last.id }))).toMatchObject({ ok: true });
    const next = (await listCycles(iqac)).items[0]!;
    expect(next).toMatchObject({ status: "OPEN", windowFrom: "2022-06-01" });
    const copied = await answers(next.id);
    expect(copied.map((r) => [r.metricCode, r.note, r.score, r.scoredByUserId, JSON.parse(r.evidenceJson).rows[0].id])).toEqual([[QL, "ZZ our labs", 3, people.IQAC!.user, ids.camp]]);
    expect((await row(next.id)).enteredJson).toBe(entered);
    // The score counts in the new cycle's grade point, and the old cycle keeps its own.
    expect(next.scoredCount).toBeGreaterThan(0);
    expect((await answers(last.id)).map((r) => r.note).sort()).toEqual(["ZZ first words", "ZZ for the year", "ZZ our labs"]);
    // The yearly report prints it as the cycle's answer; what was written for the report alone stayed behind.
    const { questions } = (await yearlyParts(ids.college!, 2025)).view(t);
    expect(JSON.stringify(questions)).toContain("ZZ our labs");
    expect(JSON.stringify(questions)).not.toContain("ZZ for the year");
    // Without the box ticked a cycle starts empty, as before.
    await closeCycle(iqac, next.id);
    expect(await answers((await opened(iqac)).id)).toEqual([]);
  });

  it("from a cycle on the older list an answer goes only to the metric that asks the same, and the older rows go along for the yearly report", async () => {
    const iqac = await as("IQAC");
    const older = (await owner.accreditationCycle.create({ data: { schoolId: ids.college!, framework: "AFFILIATED_UG", institutionType: "COLLEGE", status: "CLOSED", ...WINDOW }, select: { id: true } })).id;
    const evidenceJson = JSON.stringify({ rows: [{ type: "Activity", id: ids.camp, label: "ZZ camp" }], files: [], inputs: [] });
    // 2.2.1 of the older list, the learners' levels, is asked by no metric of 2023, where 2.2.1 is a ratio; 7.2.1 is the best practices on both, and the older 3.3.1 is 3.4.1 now.
    await owner.metricScore.createMany({ data: [["2.2.1", "ZZ levels"], ["3.3.1", "ZZ outreach"], ["7.2.1", "ZZ practices"]].map(([metricCode, note]) => ({ schoolId: ids.college!, cycleId: older, metricCode: metricCode!, kind: "QL", runId: "ql_old", value: 2, score: 2, note: note!, evidenceJson, computedAt: new Date("2026-01-05T06:00:00Z") })) });
    const next = await opened(iqac, { ...WINDOW, fromCycleId: older });
    const copied = await answers(next.id);
    expect(copied.filter((r) => r.runId.startsWith("2023:")).map((r) => [r.metricCode, r.note])).toEqual([["3.4.1", "ZZ outreach"], ["7.2.1", "ZZ practices"]]);
    expect(copied.filter((r) => !r.runId.startsWith("2023:")).map((r) => r.note).sort()).toEqual(["ZZ levels", "ZZ outreach", "ZZ practices"]);
    const { questions } = (await yearlyParts(ids.college!, 2025)).view(t);
    for (const words of ["ZZ levels", "ZZ outreach", "ZZ practices"]) expect(JSON.stringify(questions), words).toContain(words);
  });

  it("another college's cycle is no source, and nothing is opened from it", async () => {
    const theirs = (await owner.accreditationCycle.create({ data: { schoolId: ids.other!, framework: "AFFILIATED_2023", institutionType: "COLLEGE", status: "CLOSED", enteredJson: '{"sanctionedPosts":{"value":9}}', ...WINDOW }, select: { id: true } })).id;
    expect(await refusal(openCycle(await as("IQAC"), { ...WINDOW, fromCycleId: theirs }))).toBe("iqac.refuseNoCycle");
    expect(await owner.accreditationCycle.count({ where: { schoolId: ids.college! } })).toBe(0);
  });

  it("the pages: closing asks first and stands apart; a closed cycle says how it is opened; the home offers the last one's answers", async () => {
    const { default: PredictorPage } = await import("@/app/(app)/iqac/predictor/page");
    const { default: IqacHome } = await import("@/app/(app)/iqac/page");
    const iqac = await as("IQAC");
    const c = await opened(iqac);
    const page = async (who: string) => {
      await as(who, "/iqac/predictor");
      return draw(await PredictorPage({ searchParams: Promise.resolve({}) }));
    };
    const home = async (who: string) => {
      await as(who, "/iqac");
      return draw(await IqacHome({ searchParams: Promise.resolve({}) }));
    };
    const open = await page("IQAC");
    for (const part of [t("iqac.changeDates"), 'data-testid="cycle-close"', t("iqac.closeNote")]) expect(open).toContain(part);
    expect(open.indexOf('data-testid="cycle-close"')).toBeGreaterThan(open.indexOf(t("iqac.recompute")) + 5000);
    expect(await page("PRINCIPAL")).not.toContain('data-testid="cycle-settings"');
    await closeCycle(await as("IQAC"), c.id);
    const closed = await page("IQAC");
    for (const part of [t("iqac.reopenTitle"), t("iqac.reopenReason"), t("iqac.reopenCycle")]) expect(closed).toContain(part);
    expect(closed).not.toContain('data-testid="cycle-close"');
    const start = await home("IQAC");
    for (const part of [`name="fromCycleId"`, "Start with what was written in the cycle from 1 Jun 2021 to 31 May 2026", t("iqac.lookAtClosed")]) expect(start).toContain(part);
    expect(await home("PRINCIPAL")).not.toContain("fromCycleId");
    // With a new one open, the closed one is still reached and cannot be opened beside it.
    const next = await opened(await as("IQAC"));
    expect(await page("PRINCIPAL")).toContain(`/iqac/predictor?cycle=${c.id}`);
    await as("IQAC", "/iqac/predictor");
    const beside = await draw(await PredictorPage({ searchParams: Promise.resolve({ cycle: c.id }) }));
    expect(beside).toContain(t("iqac.refuseReopen"));
    expect(beside).toContain(`/iqac/predictor?cycle=${next.id}`);
    expect(beside).not.toContain(t("iqac.reopenReason"));
  });
});

describe("the accreditations the college has had", () => {
  const naac = (over: Partial<AccreditationSave> = {}): AccreditationSave => ({ body: "NAAC", title: "", cycleNumber: 1, reassessment: false, grade: "B++", points: 2.82, fromOn: "2014-02-21", toOn: "2019-02-20", ...over });
  beforeEach(() => owner.accreditationRecord.deleteMany({ where: { schoolId: { in: [ids.college!, ids.other!] } } }));

  it("every cycle with its grade, points and days, the newest standing by NAAC's notice", async () => {
    const iqac = await as("IQAC");
    await addAccreditation(iqac, naac());
    await addAccreditation(iqac, naac({ cycleNumber: 2, grade: "A", points: 3.26, fromOn: "2019-03-01", toOn: "2024-02-28" }));
    await addAccreditation(await as("ADMIN"), naac({ body: "OTHER", title: "ZZ Autonomy Board", grade: "Rank 4", points: 61.5, fromOn: null, toOn: "2027-03-10" }));
    const h = accreditationHistorySchema.parse(await accreditationHistory(await as("PRINCIPAL")));
    expect(h.canWrite).toBe(false);
    expect(h.items.map((r) => [r.body, r.title, r.cycleNumber, r.grade, r.points, r.toOn, r.standing])).toEqual([
      ["NAAC", "", 2, "A", 3.26, "2024-02-28", "EXTENDED"],
      ["NAAC", "", 1, "B++", 2.82, "2019-02-20", "ENDED"],
      // Its last day is today.
      ["OTHER", "ZZ Autonomy Board", 1, "Rank 4", 61.5, "2027-03-10", "RUNNING"],
    ]);
    // Ended on 27 January 2024 itself, a grade is not extended; a day later it is.
    const second = h.items[0]!;
    for (const [toOn, standing] of [["2024-01-27", "ENDED"], ["2024-01-28", "EXTENDED"]] as const) {
      const changed = await changeAccreditation(await as("IQAC"), second.id, naac({ cycleNumber: 2, grade: "A", points: 3.26, fromOn: "2019-01-28", toOn }));
      expect(changed.items[0]).toMatchObject({ toOn, standing });
    }
    // The grade in force is the profile's and is not written from here.
    expect(h.current).toBeNull();
    expect(await owner.school.findUniqueOrThrow({ where: { id: ids.college! }, select: { naacGrade: true } })).toEqual({ naacGrade: null });
  });

  it("holds an entry to what a certificate can say, once a cycle", async () => {
    const iqac = await as("IQAC");
    const cases: [Partial<AccreditationSave>, string][] = [
      [{ grade: "A plus" }, "accreditationHistory.refuseGrade"],
      [{ grade: null }, "accreditationHistory.refuseGrade"],
      [{ points: 4.01 }, "accreditationHistory.refusePoints"],
      [{ toOn: null }, "accreditationHistory.refuseDay"],
      [{ toOn: "2014-02-20" }, "accreditationHistory.refuseOrder"],
      [{ fromOn: "2027-03-11", toOn: "2032-03-10" }, "accreditationHistory.refuseFuture"],
      [{ body: "OTHER", title: "" }, "accreditationHistory.refuseBody"],
    ];
    for (const [over, key] of cases) expect(await refusal(addAccreditation(iqac, naac(over))), JSON.stringify(over)).toBe(key);
    expect(await owner.accreditationRecord.count({ where: { schoolId: ids.college! } })).toBe(0);
    // Before April 2007 NAAC gave stars, grades it no longer gives and a score out of 100.
    const old = { points: 81.5, fromOn: "2004-02-16", toOn: "2009-02-15", cycleNumber: 9 };
    expect((await addAccreditation(iqac, naac({ ...old, grade: "C++" }))).items[0]).toMatchObject({ grade: "C++", points: 81.5, standing: "ENDED" });
    expect((await addAccreditation(iqac, naac({ ...old, grade: "Five Star", points: null, fromOn: "2007-03-31", toOn: "2012-03-30", reassessment: true }))).items[0]).toMatchObject({ grade: "Five Star" });
    expect(await refusal(addAccreditation(iqac, naac({ ...old, points: 100.1 })))).toBe("accreditationHistory.refusePoints");
    expect(await refusal(addAccreditation(iqac, naac({ ...old, grade: null })))).toBe("accreditationHistory.refuseGrade");
    for (const [over, key] of [[{ grade: "C++", points: 2 }, "accreditationHistory.refuseGrade"], [{ grade: "B" }, "accreditationHistory.refusePoints"]] as const) expect(await refusal(addAccreditation(iqac, naac({ ...old, ...over, fromOn: "2007-04-01", toOn: "2012-03-31" })))).toBe(key);
    await owner.accreditationRecord.deleteMany({ where: { schoolId: ids.college!, cycleNumber: 9 } });
    // NAAC's D is no accreditation, so it has no days.
    await addAccreditation(iqac, naac({ grade: "D", points: 1.4, fromOn: null, toOn: null, cycleNumber: 3 }));
    const two = await Promise.allSettled([addAccreditation(iqac, naac({ points: 4 })), addAccreditation(iqac, naac({ points: 4 }))]);
    expect(two.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await refusal(addAccreditation(iqac, naac()))).toBe("accreditationHistory.refuseTwice");
    // A reassessment inside the cycle has a certificate of its own.
    await addAccreditation(iqac, naac({ reassessment: true, grade: "A" }));
    expect(await owner.accreditationRecord.count({ where: { schoolId: ids.college! } })).toBe(3);
  });

  it("the certificate is the uploader's own, kept when the entry is corrected, replaced and removed with it", async () => {
    const iqac = await as("IQAC");
    const [first, second] = [await upload("IQAC"), await upload("IQAC")];
    expect(await refusal(addAccreditation(iqac, naac({ fileId: await upload("ADMIN") })))).toBe("iqac.refuseFile");
    const id = (await addAccreditation(iqac, naac({ fileId: first }))).items[0]!.id;
    const files = async () => (await owner.iqacFile.findMany({ where: { schoolId: ids.college! }, select: { fileId: true, purpose: true } }));
    expect((await changeAccreditation(iqac, id, naac({ points: 2.83 }))).items[0]).toMatchObject({ points: 2.83, fileId: first });
    expect((await changeAccreditation(iqac, id, naac({ fileId: second }))).items[0]!.fileId).toBe(second);
    expect(await files()).toEqual([{ fileId: second, purpose: "APPROVAL" }]);
    for (const who of ["PRINCIPAL", "HOD", "FACULTY"]) expect(await refusal(removeAccreditation(await as(who), id)), who).toBe("access.wrongRoleForThisAction");
    expect(await refusal(changeAccreditation(await as("theirs"), id, naac()))).toBe("access.entryNotFound");
    expect(await refusal(removeAccreditation(await as("theirs"), id))).toBe("access.entryNotFound");
    expect((await accreditationHistory(await as("theirs"))).items).toEqual([]);
    expect((await removeAccreditation(await as("IQAC"), id)).items).toEqual([]);
    expect(await files()).toEqual([]);
  });

  it("the form enters, corrects and names the box it refuses; the doors answer their roles alone; a school has neither", async () => {
    const { saveAccreditationAction, removeAccreditationAction } = await import("@/app/(app)/iqac/history/actions");
    const { GET, POST } = await import("@/app/api/v1/iqac/history/route");
    await as("IQAC");
    const typed = { body: "NAAC", title: "", cycleNumber: "2", grade: "A", points: "3.26", fromOn: "2019-03-01", toOn: "2024-02-28" };
    expect(await saveAccreditationAction(FORM_IDLE, form({ ...typed, grade: "Z" }))).toMatchObject({ ok: false, field: "grade" });
    expect(await saveAccreditationAction(FORM_IDLE, form(typed))).toMatchObject({ ok: true, message: t("accreditationHistory.added") });
    const row = await owner.accreditationRecord.findFirstOrThrow({ where: { schoolId: ids.college! } });
    expect(row).toMatchObject({ body: "NAAC", cycleNumber: 2, cgpa: 3.26, reassessment: false });
    expect(await saveAccreditationAction(FORM_IDLE, form({ ...typed, recordId: row.id, points: "3.27", reassessment: "1" }))).toMatchObject({ ok: true, message: t("accreditationHistory.changed") });
    expect(await owner.accreditationRecord.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ cgpa: 3.27, reassessment: true });
    for (const [who, status] of [["PRINCIPAL", 200], ["HOD", 403], ["FACULTY", 403]] as const) {
      await as(who, "GET /api/v1/iqac/history");
      expect((await GET()).status, who).toBe(status);
    }
    await as("PRINCIPAL", "POST /api/v1/iqac/history");
    expect((await POST(post(naac()))).status).toBe(403);
    for (const who of ["schoolHead", "schoolOffice"]) expect(await refusal(accreditationHistory(await as(who))), who).not.toBe("taken");
    await as("IQAC");
    expect(await removeAccreditationAction(FORM_IDLE, form({ recordId: row.id }))).toMatchObject({ ok: true });
  });

  it("a save from a page read before somebody else's correction is refused with what was typed, and writes nothing; a second press is let through", async () => {
    const { saveAccreditationAction } = await import("@/app/(app)/iqac/history/actions");
    const { default: HistoryPage } = await import("@/app/(app)/iqac/history/page");
    const first = (await addAccreditation(await as("IQAC"), naac({ points: 2.28 }))).items[0]!;
    vi.setSystemTime(Date.now() + 60_000);
    await changeAccreditation(await as("ADMIN"), first.id, naac({ points: 2.82, seen: first.updatedAt }));
    const typed = { recordId: first.id, seen: first.updatedAt!, body: "NAAC", title: "", cycleNumber: "1", grade: "B++", points: "2.28", fromOn: "2014-02-21", toOn: "2019-02-28" };
    await as("IQAC");
    const kept = await saveAccreditationAction(FORM_IDLE, form(typed));
    expect((await owner.accreditationRecord.findUniqueOrThrow({ where: { id: first.id }, select: { cgpa: true } })).cgpa, "the office's correction stands").toBe(2.82);
    expect(kept).toMatchObject({ ok: false, message: t("accreditationHistory.refuseChanged"), values: { toOn: "2019-02-28", points: "2.28" } });
    const row = () => owner.accreditationRecord.findUniqueOrThrow({ where: { id: first.id }, select: { cgpa: true, toOn: true } });
    expect(await row()).toEqual({ cgpa: 2.82, toOn: "2019-02-20" });
    // What stands already is what is sent: a second press of the same button.
    expect(await saveAccreditationAction(FORM_IDLE, form({ ...typed, points: "2.82", toOn: "2019-02-20" }))).toMatchObject({ ok: true });
    // One that says nothing of when it was read, as before.
    await changeAccreditation(await as("IQAC"), first.id, naac({ points: 2.83 }));
    expect((await row()).cgpa).toBe(2.83);
    await as("IQAC", "/iqac/history");
    const now = await owner.accreditationRecord.findUniqueOrThrow({ where: { id: first.id }, select: { updatedAt: true } });
    expect(await draw(await HistoryPage())).toContain(`name="seen" value="${now.updatedAt.toISOString()}"`);
  });

  it("the page says what NAAC takes and what still stands, to the principal without a form", async () => {
    const { default: HistoryPage } = await import("@/app/(app)/iqac/history/page");
    await owner.school.update({ where: { id: ids.college! }, data: { naacGrade: "A", naacValidUntil: new Date("2024-02-28T00:00:00Z") } });
    await addAccreditation(await as("IQAC"), naac({ cycleNumber: 2, grade: "A", points: 3.2, fromOn: "2019-03-01", toOn: "2024-02-28" }));
    const page = async (who: string) => {
      await as(who, "/iqac/history");
      return draw(await HistoryPage());
    };
    const desk = await page("IQAC");
    for (const part of ["last applications on 30 Jun 2024", "reassessment on 31 Jan 2025", "ended after 27 Jan 2024 still stands, until at most six months", "notice of 22 Apr 2026", "grade A, valid until 28 Feb 2024.", t("accreditationHistory.currentStands"), "Cycle 2", "3.20", "1 Mar 2019 to 28 Feb 2024", t("accreditationHistory.standingEXTENDED"), t("accreditationHistory.addTitle")]) expect(desk).toContain(part);
    const head = await page("PRINCIPAL");
    expect(head).toContain("3.20");
    for (const part of [t("accreditationHistory.addTitle"), t("accreditationHistory.correct")]) expect(head).not.toContain(part);
    await owner.school.update({ where: { id: ids.college! }, data: { naacGrade: null, naacValidUntil: null } });
  });

  it("the form that makes an application says that NAAC takes none; one with neither paper says nothing of it", async () => {
    const card = (kinds: string[]) => draw(React.createElement(GenerateFilingCard, { t, locale: "en", council: { items: kinds.map((kind) => ({ kind, applies: true })), nbaDepartments: [] } as unknown as CouncilOverview, cycles: [], year: 2026, back: "/iqac/documents" }));
    expect(await card(["AQAR", "IIQA"])).toContain("last applications on 30 Jun 2024");
    expect(await card(["AISHE"])).not.toContain("naac-notice");
  });
});
