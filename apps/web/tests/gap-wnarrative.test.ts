/**
 * What the pages of the NAAC cycle left out:
 *
 *   N-1  A college NAAC grades by a manual of its own (law, teacher education, health sciences) writes the described
 *        questions of its yearly report, without a score.
 *   N-2  The older questions the lists of 2023 have no place for are written for the yearly report alone.
 *   N-3  A line of the peer-visit file keeps the list its metric was linked under.
 *   N-4  A band is read from the figure as computed, not from the figure as shown.
 *
 * Scratch ZZ colleges of this suite's own, removed after by the ids collected here.
 */
import { randomUUID } from "node:crypto";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { FILING_TEXT, iqacPredictorSchema, NAAC_FRAMEWORKS } from "@edulink/contracts";
import { ENDPOINTS } from "@/lib/api-catalog";
import { YearlyQuestionsCard } from "@/components/iqac/yearly-questions";
import { I18nProvider } from "@/lib/i18n";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { ToastProvider } from "@/components/ui/toast";
import { saveYearlyAnswerAction } from "@/app/(app)/iqac/actions";
import { cgpaFromRows, moveCycle, openCycle, predictorFor, recomputeCycle, scoreQualitative } from "@/lib/iqac";
import { buildFiling, type FilingDocument } from "@/lib/iqac-filings";
import { evaluate } from "@/lib/iqac-rules";
import { addVisitItem, createVisit, visitDetail } from "@/lib/peer-visits";
import { actionKey } from "@/lib/safety-labels";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
(globalThis as { React?: typeof React }).React = React;
const db = new PrismaClient();
const STAMP = Date.now();
const t = translator("en");
const schools: string[] = [];
const users: string[] = [];
const id = () => `zzgwn${randomUUID().replaceAll("-", "")}`;
type College = { id: string; user: string; membership: string; activity: string };
const c = {} as Record<"arts" | "autonomous" | "law", College>;

const now = new Date();
const YEAR = now.getUTCMonth() >= 5 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
const WINDOW = { windowFrom: `${YEAR - 2}-06-01`, windowTo: `${YEAR + 3}-05-31` };

const ctx = (at: College, role = "IQAC"): ActiveContext =>
  ({ sessionId: "zz", membershipId: at.membership, schoolId: at.id, role, user: { id: at.user, name: "ZZ Gap wnarrative", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } } }) as ActiveContext;

async function college(name: string, stream: string, kind = "COLLEGE"): Promise<College> {
  const n = schools.length + 1;
  const s = await db.school.create({ data: { name: `ZZ Gap wnarrative ${name} ${STAMP}`, slug: `zz-gap-wnarrative-${n}-${STAMP}`, code: `ZGWN${n}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-wnarrative-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true, streamsJson: JSON.stringify([stream]) }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: s.id, module })) });
  const dept = (await db.department.create({ data: { schoolId: s.id, code: "ZZW", name: "ZZ Narrative" }, select: { id: true } })).id;
  await db.programme.create({ data: { schoolId: s.id, departmentId: dept, code: "ZZW1", name: "ZZ Programme", level: "UG", durationYears: 3, intake: 60, regulator: "UGC", stream } });
  const [user, membership] = [id(), id()];
  await db.user.create({ data: { id: user, name: "ZZ Coordinator", email: `${user}@test.invalid`, prefs: "{}" } });
  users.push(user);
  await db.membership.create({ data: { id: membership, userId: user, schoolId: s.id, role: "IQAC", status: "ACTIVE", joinedAt: new Date("2015-07-01T06:00:00Z") } });
  const activity = (await db.activity.create({ data: { schoolId: s.id, kind: "NSS", title: "ZZ camp", at: `${YEAR}-08-01`, participants: 5 }, select: { id: true } })).id;
  return { id: s.id, user, membership, activity };
}
const closeAll = (at: College) => db.accreditationCycle.updateMany({ where: { schoolId: at.id }, data: { status: "CLOSED" } });
const newCycle = async (at: College) => {
  await closeAll(at);
  return (await openCycle(ctx(at), WINDOW)).items.find((x) => x.status === "OPEN")!.id;
};
/** A cycle as one opened before the list of 2023 stood. */
const olderCycle = async (at: College, framework = "AFFILIATED_UG") => {
  await closeAll(at);
  return (await db.accreditationCycle.create({ data: { schoolId: at.id, framework, institutionType: "COLLEGE", ...WINDOW, createdByUserId: at.user }, select: { id: true } })).id;
};
const signIn = async (at: College) => {
  __resetCookies();
  __setHeaders({});
  await createSession(at.user, { schoolId: at.id, role: "IQAC" as never });
};
/** The coordinator's answer sent to the door. */
async function write(at: College, cycleId: string, metricCode: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const { POST } = await import("@/app/api/v1/iqac/cycles/[cycleId]/yearly/[metricCode]/route");
  await signIn(at);
  const res = await POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ cycleId, metricCode }) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
const cited = (at: College) => [{ type: "Activity", id: at.activity }];
/** As the yearly report prints an answer kept with the cycle: none of these was typed for the year itself. */
const ofCycle = (words: string) => `${words} (${FILING_TEXT.yearly.ofCycle})`;
const printed = async (at: College, cycleId: string, code: string, kind: "AQAR" | "SSR" = "AQAR") =>
  (JSON.parse((await buildFiling(at.id, kind, YEAR, cycleId)).body) as FilingDocument).sections.flatMap((s) => s.table?.rows ?? []).find((r) => r[0] === code)?.[4];
const described = (list: "AFFILIATED_UG" | "AUTONOMOUS") => NAAC_FRAMEWORKS[list].metrics.filter((m) => m.kind === "QL").map((m) => m.code);
const draw = (node: React.ReactElement) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", asset: dictionaryAsset("en") } as never, React.createElement(ToastProvider, null, node))).replace(/&#x27;/g, "'");

beforeAll(async () => {
  c.arts = await college("Arts", "ARTS");
  c.autonomous = await college("Autonomous", "ARTS", "AUTONOMOUS_COLLEGE");
  c.law = await college("Law", "LAW");
}, 120_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (users.length) await db.session.deleteMany({ where: { userId: { in: users } } });
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("N-1: a college NAAC grades by a manual of its own writes its yearly report's described questions", () => {
  it("every described question of the yearly report is there to write, is printed, and has no score anywhere", async () => {
    const cycle = await newCycle(c.law);
    expect(await printed(c.law, cycle, "1.1.1")).toBe("Not recorded in the platform");
    const res = await write(c.law, cycle, "1.1.1", { note: "ZZ how the syllabus is delivered", evidence: cited(c.law) });
    expect(res.status).toBe(200);
    const p = iqacPredictorSchema.parse(res.body);
    expect(p.yearly!.map((q) => q.code)).toEqual(described("AFFILIATED_UG"));
    expect(p.yearly!.find((q) => q.code === "1.1.1")).toMatchObject({ note: "ZZ how the syllabus is delivered", evidence: [{ label: `ZZ camp (01/08/${YEAR})` }] });
    expect(p).toMatchObject({ criteria: [], cheapest: [], trend: [], cycle: { cgpa: null, grade: null, scoredCount: 0 } });
    expect(await printed(c.law, cycle, "1.1.1")).toBe(ofCycle("ZZ how the syllabus is delivered"));
    expect(await db.metricScore.count({ where: { cycleId: cycle, score: { not: null } } })).toBe(0);
    expect(await db.metricScore.count({ where: { cycleId: cycle, kind: "QL", value: { not: null } } })).toBe(0);
    // A score is still refused there.
    await expect(scoreQualitative(ctx(c.law), cycle, "1.1.1", { score: 3, note: "", fileIds: [], evidence: [] })).rejects.toMatchObject({ key: "iqac.refuseOwnManual" });
    expect(await db.auditLog.count({ where: { schoolId: c.law.id, action: "iqac.yearly.write" } })).toBe(1);
    expect(actionKey("iqac.yearly.write")).toBe("audit.iqacYearlyWrite");
  }, 60_000);

  it("what was written before is still there, also what was scored, and its score is not shown; a correction keeps the evidence", async () => {
    const cycle = await olderCycle(c.law);
    await db.metricScore.create({ data: { schoolId: c.law.id, cycleId: cycle, metricCode: "7.2.1", kind: "QL", runId: "ql_zz", value: 3, score: 3, note: "ZZ written before", evidenceJson: JSON.stringify({ rows: [{ type: "Activity", id: c.law.activity, label: "ZZ camp" }], files: [], inputs: [] }) } });
    const before = (await predictorFor(ctx(c.law), cycle)).yearly!.find((q) => q.code === "7.2.1")!;
    expect(before).toMatchObject({ note: "ZZ written before", evidence: [{ label: "ZZ camp" }] });
    expect(before).not.toHaveProperty("score");
    expect((await write(c.law, cycle, "7.2.1", { note: "ZZ corrected" })).status).toBe(200);
    expect((await predictorFor(ctx(c.law), cycle)).yearly!.find((q) => q.code === "7.2.1")).toMatchObject({ note: "ZZ corrected", evidence: [{ label: "ZZ camp" }] });
    expect(await printed(c.law, cycle, "7.2.1")).toBe(ofCycle("ZZ corrected"));
  }, 60_000);

  it("a cycle moved to the list of 2023 keeps the answer as last corrected, not the one scored before it", async () => {
    const cycle = await olderCycle(c.law);
    const evidenceJson = JSON.stringify({ rows: [{ type: "Activity", id: c.law.activity, label: "ZZ camp" }], files: [], inputs: [] });
    await db.metricScore.createMany({ data: ["7.2.1", "7.3.1"].map((metricCode) => ({ schoolId: c.law.id, cycleId: cycle, metricCode, kind: "QL", runId: "ql_zz", value: 3, score: 3, note: `ZZ before ${metricCode}`, evidenceJson })) });
    expect((await write(c.law, cycle, "7.2.1", { note: "ZZ corrected" })).status).toBe(200);
    await moveCycle(ctx(c.law), cycle);
    expect(await printed(c.law, cycle, "7.2.1")).toBe(ofCycle("ZZ corrected"));
    expect(await printed(c.law, cycle, "7.3.1")).toBe(ofCycle("ZZ before 7.3.1"));
  }, 60_000);

  it("a file cited before it became the minutes of an ICC's meeting has no link here any more", async () => {
    const cycle = await newCycle(c.law);
    const [code] = described("AFFILIATED_UG");
    const fileId = `${randomUUID()}.pdf`;
    await db.iqacFile.create({ data: { fileId, schoolId: c.law.id, title: "ZZ meeting note", uploadedByUserId: c.law.user, purpose: "EVIDENCE" } });
    expect((await write(c.law, cycle, code!, { note: "ZZ answer with a file", evidence: [], fileIds: [fileId] })).status).toBe(200);
    const linked = async () => (await predictorFor(ctx(c.law), cycle)).yearly!.find((y) => y.code === code)!.files.map((f) => f.fileId);
    expect(await linked()).toEqual([fileId]);
    const icc = await db.committee.create({ data: { schoolId: c.law.id, kind: "ICC", name: "ZZ ICC" }, select: { id: true } });
    await db.committeeMeeting.create({ data: { schoolId: c.law.id, committeeId: icc.id, at: `${YEAR}-09-01`, minutesFileId: fileId, createdByUserId: c.law.user } });
    expect(await linked()).toEqual([]);
  });

  it("the note, the evidence and the open cycle are asked for, and only the coordinator writes", async () => {
    const cycle = await newCycle(c.law);
    expect((await write(c.law, cycle, "1.1.1", { note: "ZZ no evidence" })).body).toMatchObject({ error: t("iqac.refuseYearlyEvidence") });
    expect((await write(c.law, cycle, "1.1.1", { note: "  ", evidence: cited(c.law) })).status).toBe(422);
    expect((await write(c.law, cycle, "1.1.1", { note: "ZZ", evidence: cited(c.arts) })).status).toBe(422);
    const { writeYearlyAnswer } = await import("@/lib/iqac");
    const input = { note: "ZZ", fileIds: [], evidence: [{ type: "Activity" as const, id: c.law.activity }] };
    for (const role of ["PRINCIPAL", "ADMIN", "HOD", "FACULTY", "STUDENT"]) await expect(writeYearlyAnswer(ctx(c.law, role), cycle, "1.1.1", input), role).rejects.toMatchObject({ key: "access.wrongRoleForThisAction" });
    await expect(writeYearlyAnswer(ctx(c.arts), cycle, "2.2.1", input)).rejects.toMatchObject({ key: "iqac.refuseNoCycle" });
    await closeAll(c.law);
    expect((await write(c.law, cycle, "1.1.1", { note: "ZZ", evidence: cited(c.law) })).status).toBe(409);
    expect(ENDPOINTS.find((e) => e.path === "/api/v1/iqac/cycles/{cycleId}/yearly/{metricCode}")).toMatchObject({ method: "POST", access: ["IQAC"] });
  }, 60_000);

  it("the form asks for no score, answers a refusal at its field, and the principal reads without one", async () => {
    const cycle = await newCycle(c.law);
    const form = new FormData();
    for (const [k, v] of Object.entries({ back: "/iqac/predictor", cycleId: cycle, metricCode: "1.1.1", note: "ZZ typed", evidenceRow: "" })) form.set(k, v);
    await signIn(c.law);
    expect(await saveYearlyAnswerAction({ ok: false }, form)).toMatchObject({ ok: false, field: "file", message: t("iqac.refuseYearlyEvidence"), values: { note: "ZZ typed" } });
    form.set("evidenceRow", `Activity:${c.law.activity}`);
    expect(await saveYearlyAnswerAction({ ok: false }, form)).toMatchObject({ ok: true, message: t("iqac.yearlySaved") });
    const card = async (role: string) => draw(React.createElement(YearlyQuestionsCard, { t, predictor: await predictorFor(ctx(c.law, role), cycle), rows: [], back: "/iqac/predictor" }));
    const shown = await card("IQAC");
    expect(shown).toContain("ZZ typed");
    expect(shown).toContain(t("iqac.yearlyOwnIntro"));
    expect(shown).not.toContain('name="score"');
    expect(await card("PRINCIPAL")).not.toContain("<form");
  }, 60_000);
});

describe("N-2: the older questions a list of 2023 has no place for", () => {
  it.each([["arts", ["2.2.1", "4.4.2"]], ["autonomous", ["2.5.4"]]] as const)("%s writes them for the yearly report, and the estimate does not move", async (key, codes) => {
    const at = c[key];
    const cycle = await newCycle(at);
    const before = await predictorFor(ctx(at), cycle);
    expect(before.yearly!.map((q) => q.code)).toEqual(codes);
    for (const code of codes) {
      // The autonomous form joins the older list's 2.5.3 and 2.5.4 in one question.
      const asked = code === "2.5.4" ? "2.5.3" : code;
      expect(await printed(at, cycle, asked)).toBe("Not recorded in the platform");
      expect((await write(at, cycle, code, { note: `ZZ answer ${code}`, evidence: cited(at) })).status).toBe(200);
      expect(await printed(at, cycle, asked)).toBe(ofCycle(`ZZ answer ${code}`));
    }
    const after = await predictorFor(ctx(at), cycle);
    expect(after.cycle).toMatchObject({ cgpa: before.cycle.cgpa, scoredCount: before.cycle.scoredCount });
    expect(after.criteria).toEqual(before.criteria);
    expect(after.trend).toEqual(before.trend);
    // The new 2.2.1 is another question, and the self-study prints that one.
    expect(await printed(at, cycle, codes[0], "SSR")).not.toBe(`ZZ answer ${codes[0]}`);
    // A question the new list asks is written there, once.
    expect((await write(at, cycle, "7.2.1", { note: "ZZ", evidence: cited(at) })).status).toBe(404);
    const shown = draw(React.createElement(YearlyQuestionsCard, { t, predictor: after, rows: [], back: "/iqac/predictor" }));
    expect(shown).toContain(t("iqac.yearlyIntro"));
  }, 60_000);

  it("a cycle on the older list has them among its metrics, so nothing stands apart, and a move keeps what was written", async () => {
    const cycle = await olderCycle(c.arts);
    expect((await predictorFor(ctx(c.arts), cycle)).yearly).toBeUndefined();
    await scoreQualitative(ctx(c.arts), cycle, "4.4.2", { score: 2, note: "ZZ upkeep", fileIds: [], evidence: [{ type: "Activity", id: c.arts.activity }] });
    const moved = await moveCycle(ctx(c.arts), cycle);
    expect(moved.yearly!.find((q) => q.code === "4.4.2")).toMatchObject({ note: "ZZ upkeep" });
  }, 60_000);

  it("an answer without a score takes no score away from a cycle on the older list", async () => {
    const cycle = await olderCycle(c.arts);
    await scoreQualitative(ctx(c.arts), cycle, "7.2.1", { score: 4, note: "ZZ scored", fileIds: [], evidence: [{ type: "Activity", id: c.arts.activity }] });
    const before = await recomputeCycle(ctx(c.arts), cycle);
    await db.metricScore.create({ data: { schoolId: c.arts.id, cycleId: cycle, metricCode: "7.2.1", kind: "QL", runId: "aqar:ql_zz", note: "ZZ for the report", evidenceJson: "{}" } });
    expect(await cgpaFromRows(cycle, "AFFILIATED_UG")).toBe(before.cycle.cgpa);
    expect(await printed(c.arts, cycle, "7.2.1")).toBe(ofCycle("ZZ for the report"));
  }, 60_000);
});

describe("N-3: a line of the peer-visit file keeps the list its metric was linked under", () => {
  it("after a move the older 3.2.1 is not shown with the score of the new one", async () => {
    const at = c.arts;
    await db.researchItem.create({ data: { schoolId: at.id, kind: "PUBLICATION", title: "ZZ paper", year: YEAR, indexing: "UGC_CARE" } });
    const cycle = await olderCycle(at);
    await scoreQualitative(ctx(at), cycle, "7.2.1", { score: 3, note: "ZZ", fileIds: [], evidence: [{ type: "Activity", id: at.activity }] });
    await recomputeCycle(ctx(at), cycle);
    await db.metricScore.create({ data: { schoolId: at.id, cycleId: cycle, metricCode: "3.2.1", kind: "QN", runId: "run_zz", value: 12, score: 2.5 } });
    const visit = await createVisit(ctx(at), { framework: "NAAC", cycleId: cycle, year: YEAR, title: "ZZ peer team", fromDate: `${YEAR}-12-07`, toDate: `${YEAR}-12-08`, team: [] } as never);
    const line = (code: string) => addVisitItem(ctx(at), visit.id, { kind: "EVIDENCE", criterion: code, title: `ZZ ${code}`, linkKind: "METRIC", linkId: code, note: "" } as never);
    await line("3.2.1");
    await line("7.2.1");
    const shown = async () => (await visitDetail(ctx(at), visit.id)).evidence.map((e) => e.resolved);
    expect(await shown()).toEqual([
      { ok: true, label: "3.2.1 · 2.5", href: "/iqac/predictor#metric-3-2-1" },
      { ok: true, label: "7.2.1 · 3", href: "/iqac/predictor#metric-7-2-1" },
    ]);
    await moveCycle(ctx(at), cycle);
    // The new 3.2.1 is the innovation ecosystem, a described metric scored on its own.
    await scoreQualitative(ctx(at), cycle, "3.2.1", { score: 4, note: "ZZ new", fileIds: [], evidence: [{ type: "Activity", id: at.activity }] });
    await line("3.2.1");
    expect(await shown()).toEqual([
      { ok: true, label: "3.2.1 of NAAC's older list, as it stood before the cycle moved to the list of 2023 · 2.5", href: null },
      { ok: true, label: "3.2.1 · 4", href: "/iqac/predictor#metric-3-2-1" },
      // Asked in the same words on both lists, so it is the same metric.
      { ok: true, label: "7.2.1 · 3", href: "/iqac/predictor#metric-7-2-1" },
    ]);
  }, 90_000);
});

describe("N-4: a band is read from the figure as computed", () => {
  it.each([
    ["one paper among 300 teachers", "PAPERS_PER_TEACHER_ONCE", { papers: 1, teachersOnce: 300 }, 1],
    ["one book among 300 teachers", "BOOKS_PER_TEACHER_ONCE", { books: 1, teachersOnce: 300 }, 1],
    ["no paper at all", "PAPERS_PER_TEACHER_ONCE", { papers: 0, teachersOnce: 300 }, 0],
    ["just under three papers a teacher", "PAPERS_PER_TEACHER_ONCE", { papers: 2999, teachersOnce: 1000 }, 1],
    ["2.9967 papers a teacher, shown as 3", "PAPERS_PER_TEACHER_ONCE", { papers: 899, teachersOnce: 300 }, 1],
  ] as const)("%s", (_, formula, facts, score) => {
    expect(evaluate(formula, facts, "AFFILIATED_2023")).toMatchObject({ score });
  });

  it("a figure on a band's edge stays on it: 7 of 20 students on projects is 35 per cent, and 3 of 5 posts 60", () => {
    for (let whole = 1; whole <= 400; whole++)
      for (const [edge, score] of [[35, 4], [20, 3], [10, 2], [5, 1]] as const)
        if ((whole * edge) % 100 === 0) expect(evaluate("PROJECT_WORK_PCT", { projectStudents: (whole * edge) / 100, studentsLatest: whole }, "AFFILIATED_2023").score, `${edge} of ${whole}`).toBe(score);
  });

  it("the predictor says such a figure is less than 0.01, not 0", async () => {
    const at = c.arts;
    await db.researchItem.deleteMany({ where: { schoolId: at.id } });
    await db.researchItem.create({ data: { schoolId: at.id, kind: "PUBLICATION", title: "ZZ one paper", year: YEAR, indexing: "UGC_CARE" } });
    const people = Array.from({ length: 250 }, () => ({ user: id(), membership: id() }));
    await db.user.createMany({ data: people.map((p, i) => ({ id: p.user, name: `ZZ Teacher ${i}`, email: `${p.user}@test.invalid`, prefs: "{}" })) });
    users.push(...people.map((p) => p.user));
    await db.membership.createMany({ data: people.map((p) => ({ id: p.membership, userId: p.user, schoolId: at.id, role: "FACULTY", status: "ACTIVE", joinedAt: new Date("2015-07-01T06:00:00Z") })) });
    const p = await predictorFor(ctx(at), await newCycle(at));
    const papers = p.criteria.flatMap((x) => x.kis.flatMap((k) => k.metrics)).find((m) => /research papers/i.test(m.text) && m.kind === "QN")!;
    expect(papers.score).toBe(1);
    expect(papers.why).toBe("The figure is less than 0.01. On NAAC's benchmark sheet 4 needs ≥ 10: 1 of 4.");
  }, 90_000);
});
