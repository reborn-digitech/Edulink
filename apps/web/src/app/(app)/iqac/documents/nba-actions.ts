"use server";

import { nbaAnswerRefusal, nbaFigureSaveSchema, nbaFiguresSaveSchema, nbaFormatSchema, nbaItem, nbaSetUpSaveSchema, worksheetSaveSchema, type NbaFiguresSave, type NbaSetUp } from "@edulink/contracts";
import { db } from "@/lib/db";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { FIRST_YEAR_TYPED, readNbaReport } from "@/lib/nba-facts";
import { plain, storedMark } from "@/lib/nba-pages";
import { saveNbaAnswers, saveNbaFigures, saveNbaSetUp } from "@/lib/nba-report";
import { RuleRefusal } from "@/lib/rule-refusal";
import type { ActiveContext } from "@/lib/session";
import { requireApiUser } from "@/lib/tenancy";

/**
 * The engineering report's forms (24 December 2026). Each sends only what the reader changed: a box's `was.` beside it
 * says what it held when the page was drawn. Who may write what is decided in lib/nba-report.ts, as for the doors.
 */

const PAGES = ["/iqac/documents/nba", "/hod/nba"];
const str = (f: FormData, name: string) => String(f.get(name) ?? "").trim();
const of = (f: FormData) => ({ programmeId: str(f, "programmeId"), year: Number(str(f, "year")) });
/** The boxes whose content is not what they held: their names without the `was.`. */
const changed = (f: FormData, start: string, now: (name: string) => string): string[] => [...f.keys()].filter((k) => k.startsWith(`was.${start}`)).map((k) => k.slice("was.".length)).filter((name) => now(name) !== str(f, `was.${name}`));
const nothing = () => new RuleRefusal("nbaReport.page.nothingChanged", 422);

export async function saveNbaAnswersAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const format = nbaFormatSchema.parse(str(form, "format"));
    const codes = changed(form, "answer.", (name) => {
      const code = name.slice("answer.".length);
      const score = str(form, `score.${code}`);
      return storedMark(score === "" ? null : Number(score), plain(str(form, `words.${code}`)));
    }).map((name) => name.slice("answer.".length));
    if (!codes.length) throw nothing();
    const items = codes.map((code) => {
      const typed = str(form, `score.${code}`);
      const score = typed === "" ? null : Number(typed);
      if (score !== null && (!Number.isFinite(score) || score < 0 || nbaAnswerRefusal(format, code, { marks: score }) === "ABOVE_THE_MOST")) throw new RuleRefusal("nbaReport.page.refuseMark", 422, { marks: nbaItem(format, code)?.marks ?? 0 }, `score.${code}`);
      return { code, answer: null, score, note: plain(str(form, `words.${code}`)) };
    });
    const { programmeId, year } = of(form);
    await saveNbaAnswers(await requireApiUser(), { ...worksheetSaveSchema.parse({ year, departmentId: null, programmeId, items }), programmeId });
    return "nbaReport.page.answersSaved";
  }, { revalidate: PAGES });
}

export async function saveNbaFiguresAction(previous: FormState, form: FormData): Promise<FormState> {
  const names = changed(form, "figure|", (name) => str(form, name));
  return answerForm(previous, form, async () => {
    if (!names.length) throw nothing();
    const figures = names.map((name): NbaFiguresSave["figures"][number] => {
      const [, item, figure, year, programmeId] = name.split("|");
      const typed = str(form, name);
      const read = nbaFigureSaveSchema.safeParse({ item, figure, year: Number(year), value: typed === "" ? null : Number(typed), ...(programmeId ? { programmeId } : {}) });
      if (!read.success) throw new RuleRefusal("nbaReport.page.refuseNumber", 422, undefined, name);
      return read.data;
    });
    await saveNbaFigures(await requireApiUser(), nbaFiguresSaveSchema.parse({ ...of(form), figures }));
    return "nbaReport.page.figuresSaved";
  }, { revalidate: PAGES, fields: Object.fromEntries(names.map((name, i) => [`figures.${i}`, name])) });
}

/** The set-up as it stands now, over which only the changed lines are laid; null before the first save. */
const kept = async (ctx: ActiveContext, form: FormData) => {
  const { programmeId, year } = of(form);
  return ctx.schoolId ? readNbaReport({ schoolId: ctx.schoolId, departmentIds: null }, { year, scopeKey: programmeId }) : null;
};

const LISTS = ["engineeringProgrammeIds", "alliedDepartmentIds", "seatKindsAboveApproved"] as const;
export async function saveNbaSetUpAction(previous: FormState, form: FormData): Promise<FormState> {
  const firsts = changed(form, "first.", (name) => str(form, name));
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    const row = await kept(ctx, form);
    const format = str(form, "format");
    if (!format) throw new RuleRefusal("nbaReport.page.refuseChooseFormat", 422, undefined, "format");
    const now = (list: (typeof LISTS)[number]) => form.getAll(list).map(String).filter(Boolean).sort();
    const lists = LISTS.filter((l) => form.has(`was.${l}`) && (!row || now(l).join(",") !== str(form, `was.${l}`)));
    // The courses a report may count follow the departments counted with it, so the two are checked together.
    if (lists.includes("alliedDepartmentIds") && !lists.includes("engineeringProgrammeIds")) lists.push("engineeringProgrammeIds");
    if (row && !lists.length && !firsts.length && row.format === format) throw nothing();
    const parts: Partial<NbaSetUp> = Object.fromEntries(lists.map((l) => [l, now(l)]));
    if (firsts.length) {
      const typed = firsts.map((name) => ({ programmeId: name.slice("first.".length), year: str(form, name) }));
      const latest = of(form).year;
      const wrong = typed.find((f) => f.year !== "" && !(/^\d{4}$/.test(f.year) && Number(f.year) >= FIRST_YEAR_TYPED && Number(f.year) <= latest));
      if (wrong) throw new RuleRefusal("nbaReport.refuseFirstYear", 422, { from: FIRST_YEAR_TYPED, to: latest }, `first.${wrong.programmeId}`);
      parts.firstSessions = [...(row?.setUp.firstSessions ?? []).filter((f) => !typed.some((x) => x.programmeId === f.programmeId)), ...typed.filter((f) => f.year !== "").map((f) => ({ programmeId: f.programmeId, year: Number(f.year) }))];
    }
    await saveNbaSetUp(ctx, nbaSetUpSaveSchema.parse({ ...of(form), format, ...parts }));
    return "nbaReport.page.setUpSaved";
  }, { revalidate: PAGES, fields: { firstSessions: firsts.length === 1 ? firsts[0]! : "" } });
}

/** The teachers taken off in one year (`of`), each by a reason, or counted again (""). */
export async function saveNbaTeachersAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ids = changed(form, "off.", (name) => str(form, name)).map((name) => name.slice("off.".length));
    if (!ids.length) throw nothing();
    const ctx = await requireApiUser();
    const row = await kept(ctx, form);
    if (!row) throw new RuleRefusal("nbaReport.refuseNotSetUp", 409);
    const year = Number(str(form, "of"));
    // One person may hold two places at the college: taken off under one, they are counted again under either.
    const people = await db.membership.findMany({ where: { schoolId: ctx.schoolId!, id: { in: [...ids, ...row.setUp.teachersTakenOff.map((x) => x.membershipId)] } }, select: { id: true, userId: true } });
    const personOf = (id: string) => people.find((p) => p.id === id)?.userId ?? id;
    const named = new Set(ids.map(personOf));
    const teachersTakenOff = [...row.setUp.teachersTakenOff.filter((x) => x.year !== year || !named.has(personOf(x.membershipId))), ...ids.filter((id) => str(form, `off.${id}`) !== "").map((membershipId) => ({ membershipId, year, reason: str(form, `off.${membershipId}`) }))];
    await saveNbaSetUp(ctx, nbaSetUpSaveSchema.parse({ ...of(form), format: row.format, teachersTakenOff }));
    return "nbaReport.page.teachersSaved";
  }, { revalidate: PAGES });
}
