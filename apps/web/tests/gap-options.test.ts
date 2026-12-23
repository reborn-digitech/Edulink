/**
 * Four faults of the college gap review of 22 December 2026, each held by its entry's own figures at a ZZ college of
 * this suite's: what the NAAC metrics graded by options count (NAAC-12), the grievance figure (NAAC-16), the green
 * campus (NAAC-35) and the satisfaction survey that is used (EXTRA-Q10). And one point left over from the exit survey
 * (WELFARE-11): the desk is told how many answers are left out, and why.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { IQAC_OPTION_LISTS, iqacOptionSaveSchema, NAAC_FRAMEWORKS, surveyResultsSchema, surveysSchema, type IqacOptionList } from "@edulink/contracts";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies } from "./stubs/next-headers";
import { I18nProvider } from "@/lib/i18n";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { saveTickAction } from "@/app/(app)/iqac/actions";
import SurveyResultsPage from "@/app/(app)/iqac/surveys/[surveyId]/page";
import SurveysPage from "@/app/(app)/iqac/surveys/page";
import { gatherFacts, readEntered } from "@/lib/iqac-facts";
import { closeSurvey, listSurveys, predictorFor, recomputeCycle, respondentHash, saveEnteredInputs, surveyResults } from "@/lib/iqac";
import { benchmarkListVersion } from "@/lib/iqac-rules";
import { naacInsights } from "@/lib/iqac-insights";
import { discard } from "@/lib/uploads";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { getT } from "@/lib/i18n/server";
import { EnteredOptions } from "@/components/iqac/entered-options";
import { EnteredFigures } from "@/components/iqac/entered-figures";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
(globalThis as { React?: typeof React }).React = React;
const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const mail = (who: string) => `zz-gap-options-${who}-${STAMP}@test.invalid`;
const TODAY = todayKey("Asia/Kolkata");
const FROM = "2025-06-01";
const TO = "2026-05-31";
const made = { school: "", cycle: "", file: "", user: "", desk: "", student: "", users: [] as string[] };
const ctx = (role = "IQAC"): ActiveContext =>
  ({ sessionId: "zz", membershipId: made.desk, schoolId: made.school, role, user: { id: made.user, name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } } }) as unknown as ActiveContext;

const entered = async () => readEntered((await db.accreditationCycle.findUniqueOrThrow({ where: { id: made.cycle }, select: { enteredJson: true } })).enteredJson);
const gathered = async () => gatherFacts(made.school, FROM, TO, await entered());
const fact = async (key: string) => (await gathered()).facts[key];
const tick = (list: string, code: string, on = true) => saveEnteredInputs(ctx(), made.cycle, { values: [], fileIds: [], options: [{ list: list as IqacOptionList, code, on, fileId: null, link: on ? `https://zz.example.invalid/${code.toLowerCase()}` : null }] });
const meeting = (committeeId: string, at: string, minutesFileId: string | null = null) => db.committeeMeeting.create({ data: { schoolId: made.school, committeeId, at, minutesFileId, actionTaken: "ZZ words nobody may read here" } });
const committee = async (kind: string) => (await db.committee.create({ data: { schoolId: made.school, kind, name: `ZZ ${kind}` }, select: { id: true } })).id;
const activity = (kind: string) => db.activity.create({ data: { schoolId: made.school, kind, title: `ZZ ${kind}`, at: "2026-01-10" } });
type Filed = { kind?: string; status?: string; filed?: string; due?: string; resolved?: string | null };
const grievance = ({ kind = "FEES", status = "RESOLVED", filed = "2025-09-01", due = "2025-09-18", resolved = "2025-09-10" }: Filed) => ({ schoolId: made.school, byMembershipId: made.student, kind, committeeKind: kind === "HARASSMENT" ? "ICC" : "GRIEVANCE", text: "ZZ words nobody may read here", status, filedAt: new Date(`${filed}T06:00:00Z`), dueOn: due, resolvedAt: resolved ? new Date(`${resolved}T06:00:00Z`) : null });
const signIn = async () => {
  __resetCookies();
  await createSession(made.user, { schoolId: made.school, role: "IQAC" });
};
const html = (tree: React.ReactNode) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, tree))).replaceAll("&#x27;", "'");
/** A survey with `values.length` answers, each answering every question with its one value. */
const survey = async (kind: string, title: string, closesOn: string, values: number[], closedAt: Date | null = null) => {
  const s = await db.survey.create({ data: { schoolId: made.school, kind, title, opensOn: addDaysToKey(closesOn, -10), closesOn, closedAt, questionsJson: JSON.stringify(["Q01", "Q02"]) }, select: { id: true } });
  if (values.length) await db.surveyResponse.createMany({ data: values.map((v, n) => ({ schoolId: made.school, surveyId: s.id, respondentHash: `zz-${title}-${n}-${STAMP}`, answersJson: JSON.stringify({ Q01: v, Q02: v }) })) });
  return s.id;
};

beforeAll(async () => {
  made.school = (await db.school.create({ data: { name: `ZZ Gap options ${STAMP}`, slug: `zz-gap-options-${STAMP}`, code: `ZGOP${SUFFIX}`, contactEmail: mail("office"), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "ADMISSIONS", "EXAMS", "PAYROLL", "IQAC"].map((module) => ({ schoolId: made.school, module })) });
  for (const [who, role] of [["desk", "IQAC"], ["student", "STUDENT"]] as const) {
    const user = (await db.user.create({ data: { name: `ZZ Gap options ${who}`, email: mail(who) }, select: { id: true } })).id;
    made.users.push(user);
    made[who] = (await db.membership.create({ data: { userId: user, schoolId: made.school, role, status: "ACTIVE" }, select: { id: true } })).id;
    if (who === "desk") made.user = user;
  }
  made.file = `zz-gap-options-${STAMP}`;
  await db.iqacFile.create({ data: { schoolId: made.school, fileId: made.file, title: "ZZ proof", purpose: "EVIDENCE", uploadedByUserId: made.user, uploadedByMembershipId: made.desk } });
}, 60_000);

/** Every case starts at a college with no register, no committee, no survey, no complaint and nothing typed. */
beforeEach(async () => {
  const schoolId = made.school;
  if (!schoolId) throw new Error("the college was not made");
  const where = { schoolId };
  await db.accreditationCycle.deleteMany({ where });
  await db.committee.deleteMany({ where });
  await db.activity.deleteMany({ where });
  await db.survey.deleteMany({ where });
  await db.grievance.deleteMany({ where });
  await db.collegeFiling.deleteMany({ where });
  made.cycle = (await db.accreditationCycle.create({ data: { schoolId, framework: "AFFILIATED_UG", institutionType: "COLLEGE", windowFrom: FROM, windowTo: TO, enteredJson: "{}", createdByUserId: made.user }, select: { id: true } })).id;
}, 60_000);

afterAll(async () => {
  if (made.school) await db.school.delete({ where: { id: made.school } });
  if (made.users.length) await db.user.deleteMany({ where: { id: { in: made.users } } });
  await db.$disconnect();
}, 60_000);

describe("NAAC-12: a graded metric counts what its manual lists", () => {
  it("one gender audit and one academic audit are no audit on environment and energy; a green and an energy audit are two", async () => {
    await activity("AUDIT_GENDER");
    await activity("AUDIT_ACADEMIC");
    expect(await fact("auditOptions")).toBe(0);
    await activity("AUDIT_GREEN");
    await activity("AUDIT_ENERGY");
    expect(await fact("auditOptions")).toBe(2);
  });

  it("with both audits done, no advice asks for a third, and the page says that no step here raises the score", async () => {
    const code = NAAC_FRAMEWORKS.AFFILIATED_UG.metrics.find((m) => m.formula === "QUALITY_AUDITS")!.code;
    const advice = async () => {
      await recomputeCycle(ctx(), made.cycle);
      const p = await predictorFor(ctx(), made.cycle);
      const gain = p.criteria.flatMap((c) => c.kis.flatMap((k) => k.metrics)).find((m) => m.code === code)!.gainPerUnit;
      const ranked = (await naacInsights(ctx(), { cycleId: made.cycle })).ranked.find((x) => x.code === code)!;
      return { gain: (gain ?? 0) > 0, units: ranked.nextStep?.units ?? null, sentence: ranked.sentence };
    };
    await activity("AUDIT_GREEN");
    expect(await advice()).toMatchObject({ gain: true, units: 1 });
    await activity("AUDIT_ENERGY");
    const full = await advice();
    expect(full).toMatchObject({ gain: false, units: null });
    expect(full.sentence).toContain("already the most the platform counts");
  }, 60_000);

  it("the academic audit counts among the quality initiatives once it is shown that it was followed up, and not before", async () => {
    await activity("AUDIT_ACADEMIC");
    expect(await fact("qaOptions")).toBe(0);
    await tick("QUALITY", "AUDIT_FOLLOWED_UP");
    expect(await fact("qaOptions")).toBe(1);
    await db.activity.deleteMany({ where: { schoolId: made.school } });
    expect(await fact("qaOptions")).toBe(0);
  });

  it("the ranking counts when it is filed, not when its sheet is drafted", async () => {
    const sheet = await db.collegeFiling.create({ data: { schoolId: made.school, kind: "NIRF", year: 2025, format: "CSV", body: "", hash: "zz" }, select: { id: true } });
    expect(await fact("qaOptions")).toBe(0);
    await db.collegeFiling.update({ where: { id: sheet.id }, data: { status: "FILED" } });
    expect(await fact("qaOptions")).toBe(1);
  });

  it("quality work done jointly with another college counts, and five initiatives are still the four that give full marks", async () => {
    await tick("QUALITY", "JOINT_WORK");
    expect(await fact("qaOptions")).toBe(1);
    await tick("QUALITY", "AUDIT_FOLLOWED_UP");
    await activity("AUDIT_ACADEMIC");
    const iqac = await committee("IQAC");
    await meeting(iqac, "2025-08-01");
    await meeting(iqac, "2026-02-01");
    await db.collegeFiling.create({ data: { schoolId: made.school, kind: "NIRF", year: 2025, format: "CSV", body: "", hash: "zz", status: "FILED" } });
    await saveEnteredInputs(ctx(), made.cycle, { values: [{ key: "QA_CERTIFICATIONS", value: 1 }], fileIds: [made.file] });
    expect(await fact("qaOptions")).toBe(4);
  });

  it("feedback collected, analysed and acted on is three steps; the fourth is the college's own website, by its link", async () => {
    const s = await survey("TEACHER", "ZZ teachers", "2025-12-01", [3, 3, 4, 4, 2]);
    await db.actionTakenReport.create({ data: { schoolId: made.school, surveyId: s, text: "ZZ longer library hours", publishedAt: new Date("2025-12-10T06:00:00Z") } });
    const before = await gathered();
    expect(before.facts.feedbackProcess).toBe(3);
    await tick("FEEDBACK", "ON_WEBSITE");
    expect(await fact("feedbackProcess")).toBe(4);
    expect(iqacOptionSaveSchema.safeParse({ list: "FEEDBACK", code: "ON_WEBSITE", on: true, fileId: "f", link: null }).success).toBe(false);
  });

  it("the steps of the feedback count in their order: a page on the website with nothing collected is none", async () => {
    await tick("FEEDBACK", "ON_WEBSITE");
    expect(await fact("feedbackProcess")).toBe(0);
    await survey("TEACHER", "ZZ few", "2025-12-01", [3, 3]);
    expect(await fact("feedbackProcess")).toBe(1); // two answers: the results stay hidden, so nothing was analysed
  });

  it("a module switched on is no administration run electronically; the year's own records are, or a tick with its document", async () => {
    expect(await fact("egovOptions")).toBe(0);
    await db.staffAttendance.create({ data: { schoolId: made.school, membershipId: made.desk, dateKey: "2025-09-01", status: "PRESENT" } });
    await db.feePayment.create({ data: { schoolId: made.school, studentMembershipId: made.student, amountPaise: 100, method: "CASH", status: "PAID", paidAt: new Date("2025-09-01T06:00:00Z") } });
    expect(await fact("egovOptions")).toBe(2);
    await db.scholarshipClaim.create({ data: { schoolId: made.school, studentMembershipId: made.student, scheme: "ZZ", academicYear: "2025-26", appliedAt: new Date("2025-09-01T06:00:00Z") } });
    expect(await fact("egovOptions")).toBe(3);
    await tick("EGOVERNANCE", "EXAMINATION");
    expect(await fact("egovOptions")).toBe(4);
    // Rows of another year are not this one's.
    expect((await gatherFacts(made.school, "2023-06-01", "2024-05-31", {})).facts.egovOptions).toBe(0);
    const session = await db.examSession.create({ data: { schoolId: made.school, name: "ZZ Winter", termId: "zz-term" }, select: { id: true } });
    await db.resultRun.create({ data: { schoolId: made.school, sessionId: session.id, number: 1, status: "PUBLISHED", publishedAt: new Date("2024-01-10T06:00:00Z"), computedByUserId: made.user } });
    expect((await gatherFacts(made.school, "2023-06-01", "2024-05-31", {})).facts.egovOptions).toBe(1);
  });

  it("the skill is named with both wordings, the yearly report's and the manual's of 2023", async () => {
    expect((await getT())("iqac.theme.ICT")).toMatch(/computing.*trends in technology/i);
  });
});

describe("NAAC-16: the grievance figure counts what was done", () => {
  it("three committees that never met give nothing; when all three have met in the period, one", async () => {
    const all = [await committee("GRIEVANCE"), await committee("ANTI_RAGGING"), await committee("ICC")];
    expect(await fact("grievanceOptions")).toBe(0);
    await meeting(all[0]!, "2025-09-01");
    await meeting(all[1]!, "2025-09-01");
    await meeting(all[2]!, "2024-09-01"); // the year before
    expect(await fact("grievanceOptions")).toBe(0);
    await meeting(all[2]!, "2025-09-01");
    expect(await fact("grievanceOptions")).toBe(1);
  });

  it("ten decided in time, two appealed afterwards: ten of ten, and the point is given", async () => {
    await db.grievance.createMany({ data: Array.from({ length: 10 }, (_, n) => grievance(n < 2 ? { status: "ESCALATED" } : {})) });
    const g = await gathered();
    expect(g.facts.grievanceOptions).toBe(2); // a way to complain, shown by the complaints, and settled in time
    expect(g.reasons.grievanceOptions).toBe("steps:WAY_TO_SUBMIT,SETTLED_IN_TIME|COMMITTEES_MET,AWARENESS");
  });

  it("one still inside its days is left out, one past them counts as late, and a harassment complaint has its own ninety days", async () => {
    await db.grievance.createMany({ data: [...Array.from({ length: 9 }, () => grievance({})), grievance({ kind: "HARASSMENT", due: "2025-09-18", resolved: "2025-11-20" }), grievance({ status: "OPEN", filed: TO, due: "2099-01-01", resolved: null })] });
    expect(await fact("grievanceOptions")).toBe(2);
    await db.grievance.createMany({ data: [grievance({ status: "OPEN", resolved: null }), grievance({ status: "OPEN", resolved: null })] });
    expect(await fact("grievanceOptions")).toBe(1);
  });

  it("with no complaint at all, only the minutes of the grievance committee show that it settles them", async () => {
    const c = await committee("GRIEVANCE");
    await meeting(c, "2025-09-01");
    expect(await fact("grievanceOptions")).toBe(0);
    await meeting(c, "2025-10-01", made.file);
    expect(await fact("grievanceOptions")).toBe(1);
  });

  it("the awareness work is the coordinator's tick, and no complaint's or meeting's words reach the desk", async () => {
    await db.grievance.create({ data: grievance({ kind: "HARASSMENT" }) });
    await meeting(await committee("ICC"), "2025-09-01");
    await tick("RULES", "AWARENESS");
    const g = await gathered();
    expect(g.facts.grievanceOptions).toBe(3);
    expect(JSON.stringify([g, await predictorFor(ctx(), made.cycle)])).not.toMatch(/words nobody may read|HARASSMENT|Gap options student/);
  });
});

describe("NAAC-35: the green campus, one facility at a time", () => {
  it("solar power and low-energy bulbs are two kinds of energy facility, and the campus counts its groups", async () => {
    await saveEnteredInputs(ctx(), made.cycle, { values: [{ key: "GREEN_OPTIONS", value: 4 }], fileIds: [made.file] });
    // The number typed before stands until the first tick.
    expect((await gathered()).facts).toMatchObject({ greenOptions: 4, energyFacilities: null });
    await tick("GREEN_ENERGY", "SOLAR");
    await tick("GREEN_ENERGY", "LED");
    expect((await gathered()).facts).toMatchObject({ greenOptions: 1, energyFacilities: 2, waterFacilities: null });
    await tick("GREEN", "WASTE");
    await tick("GREEN_WATER", "RAIN_WATER");
    await tick("GREEN_GROUNDS", "PLANTING");
    expect((await gathered()).facts).toMatchObject({ greenOptions: 4, energyFacilities: 2, waterFacilities: 1, groundsFacilities: 1, accessFacilities: null });
    await tick("GREEN_WATER", "RAIN_WATER", false);
    expect((await gathered()).facts).toMatchObject({ greenOptions: 3, waterFacilities: 0 });
  }, 60_000);

  it("the page asks for each facility with its own proof and says what the typed number still does", async () => {
    await saveEnteredInputs(ctx(), made.cycle, { values: [{ key: "GREEN_OPTIONS", value: 3 }], fileIds: [made.file] });
    const t = await getT();
    const page = async () => {
      const predictor = await predictorFor(ctx(), made.cycle);
      return html([EnteredFigures({ t, predictor, back: "/iqac/predictor" }), EnteredOptions({ t, locale: "en", predictor, back: "/iqac/predictor" })]);
    };
    const before = await page();
    expect(before).toContain("The number typed earlier, 3, counts until you tick the first of these.");
    expect(before).toContain('name="in_GREEN_OPTIONS"');
    for (const [list, codes] of Object.entries(IQAC_OPTION_LISTS)) for (const code of codes) if (list !== "GREEN" || code === "WASTE") expect(before).toContain(t(`iqac.tick.${list}.${code}` as never));
    expect(before).not.toMatch(/iqac\.(tick|step)/);
    await saveEnteredInputs(ctx(), made.cycle, { values: [], fileIds: [], options: [{ list: "GREEN_ENERGY" as never, code: "SOLAR", on: true, fileId: made.file, link: null }] });
    const after = await page();
    expect(after).toContain("The number typed earlier, 3, no longer counts.");
    expect(after).not.toContain('name="in_GREEN_OPTIONS"');
    expect(after).toContain(`/api/files/${made.file}`);
  }, 60_000);

  it("the form of one tick is refused beside its link without a proof, and kept with one", async () => {
    await signIn();
    const send = (link: string) => {
      const form = new FormData();
      for (const [k, v] of Object.entries({ back: "/iqac/predictor", cycleId: made.cycle, list: "GREEN_WATER", code: "RAIN_WATER", on: "1", link })) form.set(k, v);
      return saveTickAction(FORM_IDLE, form);
    };
    expect(JSON.stringify(await send(""))).toContain("Give a link that starts with https://, or attach a document.");
    expect(JSON.stringify(await send("http://zz.example.invalid/"))).toContain("Give a link that starts with https://");
    expect(await fact("waterFacilities")).toBeNull();
    await send("https://zz.example.invalid/tank");
    expect(await fact("waterFacilities")).toBe(1);
  }, 60_000);

  it("a tick's document is listed under its own name, not under the tick's code", async () => {
    await signIn();
    const form = new FormData();
    for (const [k, v] of Object.entries({ back: "/iqac/predictor", cycleId: made.cycle, list: "GREEN_ENERGY", code: "LED", on: "1", link: "" })) form.set(k, v);
    form.set("file", new File([Buffer.from("%PDF-1.4\n%%EOF\n")], "zz-bulbs-bill.pdf", { type: "application/pdf" }));
    await saveTickAction(FORM_IDLE, form);
    expect(await fact("energyFacilities")).toBe(1);
    const { fileId } = (await entered()).options!.GREEN_ENERGY!.LED!;
    try {
      expect((await db.iqacFile.findUniqueOrThrow({ where: { fileId: fileId! }, select: { title: true } })).title).toBe("zz-bulbs-bill.pdf");
    } finally {
      await discard([fileId!]);
    }
  }, 60_000);

  it("the scales the coordinator signed are as they were", () => {
    expect(benchmarkListVersion()).toBe(BENCHMARKS_BEFORE);
  });
});
/** New figures alone must not end a signature. The bands of NAAC's own sheets, entered on 23 December 2026, ended the one that stood at 7c1ed92e, on purpose; so did the lowest band of papers and books, which begins above 0 and no longer at 0.01 (6799bff8). */
const BENCHMARKS_BEFORE = "637b0b68";

describe("EXTRA-Q10: the satisfaction survey that is used is the last one with enough answers", () => {
  it("400 answers averaging 3.2 closed on 31 March stand when a trial with 2 answers closes on 10 April, and the page names the trial", async () => {
    await survey("SSS", "ZZ Full survey", "2026-03-31", Array.from({ length: 400 }, (_, n) => (n % 5 === 0 ? 4 : 3)));
    await survey("SSS", "ZZ Trial", "2026-04-10", [1, 1]);
    const g = await gathered();
    expect(g.facts.sssMean).toBe(3.2);
    expect(g.evidence.sssMean?.map((e) => e.label)).toEqual(["ZZ Full survey"]);
    const p = await saveEnteredInputs(ctx(), made.cycle, { values: [{ key: "BANDWIDTH_MBPS", value: 10 }], fileIds: [made.file] });
    const code = NAAC_FRAMEWORKS.AFFILIATED_UG.metrics.find((m) => m.formula === "SSS")!.code;
    const m = p.criteria.flatMap((c) => c.kis.flatMap((k) => k.metrics)).find((x) => x.code === code)!;
    expect({ value: m.value, score: m.score }).toEqual({ value: 3.2, score: 3.2 });
    expect(m.inputs[0]!.reason).toContain("ZZ Trial");
  }, 60_000);

  it("with no survey of five answers the figure is missing, and the page says which survey was too small", async () => {
    await survey("SSS", "ZZ Trial", "2026-04-10", [1, 1]);
    const g = await gathered();
    expect(g.facts.sssMean).toBeNull();
    expect(g.reasons.sssMean).toBe("passed:ZZ Trial");
  });

  it("a survey still open is not read, also by the paper of a year that has not ended", async () => {
    await survey("SSS", "ZZ Open", addDaysToKey(TODAY, 5), [4, 4, 4, 4, 4]);
    const year = Number(TODAY.slice(0, 4)) - (TODAY.slice(5, 7) < "06" ? 1 : 0);
    const facts = (await gatherFacts(made.school, `${year}-06-01`, `${year + 1}-05-31`, {}, new Date(`${year + 1}-05-31T23:59:59.999Z`))).facts;
    expect(facts.sssMean).toBeNull();
  });
});

describe("the exit survey says which answers it leaves out (WELFARE-11)", () => {
  it("open, how many will go when it closes; closed, how many went; other surveys say nothing", async () => {
    const programme = await db.department.create({ data: { schoolId: made.school, code: "ZZO", name: "ZZ Options", programmes: { create: { schoolId: made.school, code: "ZZOBA", name: "ZZ BA", level: "UG", durationYears: 3, intake: 60, regulator: "UGC", stream: "ARTS" } } }, select: { programmes: { select: { id: true } } } });
    const programmeId = programme.programmes[0]!.id;
    const schemeId = (await db.scheme.create({ data: { schoolId: made.school, programmeId, name: "ZZ 2024", effectiveYear: 2024 }, select: { id: true } })).id;
    const s = await db.survey.create({ data: { schoolId: made.school, kind: "EXIT", title: "ZZ Exit", opensOn: addDaysToKey(TODAY, -5), closesOn: addDaysToKey(TODAY, 5), questionsJson: JSON.stringify(["PO_KNOWLEDGE"]), salt: "zz-salt" }, select: { id: true } });
    for (const year of [1, 1, 3]) {
      const user = await db.user.create({ data: { name: "ZZ Gap options seat", email: mail(`seat${made.users.length}`) }, select: { id: true } });
      made.users.push(user.id);
      const m = await db.membership.create({ data: { userId: user.id, schoolId: made.school, role: "STUDENT", status: "ACTIVE" }, select: { id: true } });
      await db.studentProgramme.create({ data: { schoolId: made.school, studentMembershipId: m.id, programmeId, schemeId, entryYear: 2024, yearOfStudy: year } });
      await db.surveyResponse.create({ data: { schoolId: made.school, surveyId: s.id, respondentHash: respondentHash(s.id, m.id, "zz-salt"), answersJson: JSON.stringify({ PO_KNOWLEDGE: 3 }) } });
    }
    await survey("SSS", "ZZ Other", addDaysToKey(TODAY, 5), [3]);
    const open = surveysSchema.parse(await listSurveys(ctx())).items;
    expect(open.map((x) => [x.title, x.responses, x.leftOut]).sort()).toEqual([["ZZ Exit", 3, 2], ["ZZ Other", 1, undefined]]);
    expect(surveyResultsSchema.parse(await surveyResults(ctx(), s.id)).survey).toMatchObject({ status: "OPEN", responses: 3, leftOut: 2 });
    await signIn();
    const pages = async () => html([await SurveysPage({ searchParams: Promise.resolve({}) } as never), await SurveyResultsPage({ params: Promise.resolve({ surveyId: s.id }), searchParams: Promise.resolve({}) })]);
    expect((await pages()).split("Answers here from students who are not in the last year: 2. They will be left out when the survey closes").length).toBe(3);
    await closeSurvey(ctx(), s.id);
    expect(surveyResultsSchema.parse(await surveyResults(ctx(), s.id)).survey).toMatchObject({ status: "CLOSED", responses: 1, leftOut: 2 });
    expect((await pages()).split("Answers left out, from students who were not in the last year: 2. They are kept but not counted").length).toBe(3);
  }, 60_000);
});
