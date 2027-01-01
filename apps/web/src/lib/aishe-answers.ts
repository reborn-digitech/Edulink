import "server-only";
import type { z } from "zod";
import { AISHE_ANSWERS_KIND, aisheAnswerFits, aisheAnswersSchema, type AisheAnswers, type aisheAnswersSaveSchema, type AisheSurvey } from "@edulink/contracts";
import { gapWords } from "./aishe-blocks";
import { audit } from "./audit";
import { assertFilingApplies, withOpenReturn } from "./council-filings";
import { todayKey } from "./dates";
import { db } from "./db";
import { iqacActor, iqacHash } from "./iqac";
import { surveyBlocksOf } from "./iqac-filings";
import { getLocale, getT } from "./i18n/server";
import { readJson } from "./json";
import { collegeZone } from "./on-the-rolls";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";

/**
 * WHAT THE NATIONAL SURVEY ASKS AND NO RECORD HOLDS (24 December 2026): partner industry, foreign collaborations,
 * foreign students by country and the yes-or-no questions, typed once for each year and kept whole in FilingWorksheet.
 * They may be changed until the year's survey is marked filed.
 */
const LISTS = ["industryPartners", "foreignCollaborations", "foreignStudents"] as const;
const keyOf = (schoolId: string, year: number) => ({ schoolId, kind: AISHE_ANSWERS_KIND, year, departmentId: "" });
/** What the three lists held when they were read: a list is written whole, so one read before somebody else's save must not undo it. */
const listsVersion = (a: AisheAnswers) => iqacHash(JSON.stringify(LISTS.map((l) => a[l] ?? []))).slice(0, 16);

/** The stored answers; a part that cannot be read is left out, and the rest stands. */
function readAnswers(itemsJson: string | undefined): AisheAnswers {
  const raw = readJson<Record<string, unknown>>(itemsJson, {});
  const out: Record<string, unknown> = {};
  for (const [part, schema] of Object.entries(aisheAnswersSchema.shape)) {
    const read = schema.safeParse(raw[part]);
    if (read.success && read.data !== undefined) out[part] = read.data;
  }
  return out as AisheAnswers;
}

export async function readAisheAnswers(schoolId: string, year: number, client: typeof db = db): Promise<{ answers: AisheAnswers; updatedAt: Date | null }> {
  const row = await client.filingWorksheet.findUnique({ where: { schoolId_kind_year_departmentId: keyOf(schoolId, year) }, select: { itemsJson: true, updatedAt: true } });
  return { answers: readAnswers(row?.itemsJson), updatedAt: row?.updatedAt ?? null };
}

/** The year asked, never one that has not begun; none asked: the last one that is over, which the survey now open is for. */
export async function yearOf(schoolId: string, asked?: number): Promise<number> {
  const today = todayKey(await collegeZone(schoolId));
  const now = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 6 ? 1 : 0);
  const year = asked ?? now - 1;
  if (year > now) throw new RuleRefusal("iqac.countedRefuseYear", 422, undefined, "year");
  return year;
}

export async function aisheSurvey(ctx: ActiveContext, asked?: number): Promise<AisheSurvey> {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN", "PRINCIPAL"]);
  await assertFilingApplies(desk.schoolId, "AISHE");
  const year = await yearOf(desk.schoolId, asked);
  const [{ answers, updatedAt }, { blocks, warnings }, sheets, t, locale] = await Promise.all([
    readAisheAnswers(desk.schoolId, year),
    surveyBlocksOf(desk.schoolId, year),
    db.collegeFiling.findMany({ where: { schoolId: desk.schoolId, kind: "AISHE", year }, orderBy: { generatedAt: "desc" }, select: { generatedAt: true, status: true } }),
    getT(),
    getLocale(),
  ]);
  const filed = sheets.some((s) => s.status === "FILED");
  const sheet = sheets[0];
  return {
    year,
    canEdit: desk.role !== "PRINCIPAL" && !filed,
    filed,
    answers,
    listsVersion: listsVersion(answers),
    blocks: blocks.map((b) => ({ code: b.code, lines: b.lines, missing: b.missing.map((g) => gapWords(t, locale, year, g)) })),
    warnings: warnings.map((g) => gapWords(t, locale, year, g)),
    sheet: sheet ? { generatedAt: sheet.generatedAt.toISOString(), behind: !filed && updatedAt !== null && updatedAt > sheet.generatedAt } : null,
  };
}

export async function saveAisheAnswers(ctx: ActiveContext, input: z.infer<typeof aisheAnswersSaveSchema>): Promise<AisheSurvey> {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN"]);
  await assertFilingApplies(desk.schoolId, "AISHE");
  const year = await yearOf(desk.schoolId, input.year);
  const policy = Object.entries(input.policy ?? {});
  const wrong = policy.find(([code, value]) => !aisheAnswerFits(code, value));
  if (wrong) throw new RuleRefusal("aisheSurvey.refuseAnswer", 422, undefined, `policy.${wrong[0]}`);
  const sent = LISTS.filter((l) => input[l] !== undefined);
  const key = keyOf(desk.schoolId, year);
  const changed = await withOpenReturn({ schoolId: desk.schoolId, kind: "AISHE", year, departmentId: null }, async (tx) => {
    const { answers: before } = await readAisheAnswers(desk.schoolId, year, tx);
    const after: AisheAnswers = { ...before };
    for (const l of sent) Object.assign(after, { [l]: input[l] });
    const answers = Object.fromEntries(Object.entries({ ...before.policy, ...input.policy }).filter(([, value]) => value !== ""));
    if (policy.length) after.policy = answers;
    // Apart, as two questions are named like the list they ask about.
    const named = { lists: sent.filter((l) => JSON.stringify(after[l]) !== JSON.stringify(before[l] ?? [])), questions: policy.filter(([code, value]) => (before.policy?.[code] ?? "") !== value).map(([code]) => code) };
    // Pressed twice: what it asks for stands already.
    if (!named.lists.length && !named.questions.length) return null;
    if (named.lists.length && (input.listsVersion ?? listsVersion({})) !== listsVersion(before)) throw new RuleRefusal("aisheSurvey.refuseChanged", 409);
    const itemsJson = JSON.stringify(after);
    // The hour is read here and not by the database client, by the same clock as a sheet's.
    const updatedAt = new Date();
    await tx.filingWorksheet.upsert({ where: { schoolId_kind_year_departmentId: key }, create: { ...key, itemsJson, updatedAt, updatedByUserId: desk.userId }, update: { itemsJson, updatedAt, updatedByUserId: desk.userId } });
    return named;
  });
  if (changed) await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.survey.answers", targetType: "FilingWorksheet", targetId: `${AISHE_ANSWERS_KIND}:${year}`, meta: { year, ...changed } });
  return aisheSurvey(ctx, year);
}
