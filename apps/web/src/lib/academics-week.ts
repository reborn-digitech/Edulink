import "server-only";
import type { z } from "zod";
import { WEEK_SHEET_MAX_LINES, type TimetableCell, type weekCopySchema, type weekSheetSchema, type WeekCopied, type WeekSheetResult } from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { parseCsv } from "./csv";
import { parseTeachingDays, todayKey } from "./dates";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { academicsCaller, cellsOf, currentTerm, divisionNames, namesOf, tellHour, type Caller } from "./academics";
import { lockWeek, placeOn, putHours, readWeek, refuseHour, sameHour, standingAt, type Week, type WeekHour } from "./timetable-hours";
import { parseWeekdayWord } from "./timetable";
import { getT } from "./i18n/server";
import type { Translate, TranslationKey } from "./i18n/dictionary";
import type { ActiveContext } from "./session";

/**
 * A COLLEGE'S WEEK AT ONCE (ACAD-15): last term's week copied into the next, a pasted sheet read line by line and saved,
 * and the week on paper by division, teacher and room. Each hour is checked and written by timetable-hours.ts, as an hour
 * typed on the page is. Nothing is drawn up here: a college that uses a tool for that pastes what the tool made.
 */
type Tx = typeof db;
/** Several hundred hours are read, checked and written in one transaction. */
const WEEK_WAITS = { timeout: 60_000, maxWait: 10_000 };
const fold = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

type Term = { id: string; name: string; startsOn: string; endsOn: string };
async function termToFill(c: Caller, termId: string): Promise<Term> {
  const term = await db.academicTerm.findFirst({ where: { id: termId, schoolId: c.schoolId }, select: { id: true, name: true, startsOn: true, endsOn: true } });
  if (!term) throw new RuleRefusal("academics.refuseUnknownTerm", 422, undefined, "termId");
  // The past days of a term that is over would be given lectures nobody held.
  if (term.endsOn < todayKey(c.timeZone)) throw new RuleRefusal("academics.refuseWeekOver", 409, { term: term.name }, "termId");
  return term;
}

/** The college's lesson hours, its teaching days, and who teaches there now. */
async function groundOf(tx: Tx, schoolId: string) {
  const [periods, school, staff] = await Promise.all([
    tx.timetablePeriod.findMany({ where: { schoolId, archivedAt: null, kind: "LESSON" }, orderBy: [{ position: "asc" }, { startMinute: "asc" }, { id: "asc" }], select: { id: true, name: true, startMinute: true, endMinute: true } }),
    tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { teachingDays: true } }),
    tx.membership.findMany({ where: { schoolId, role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null }, select: { id: true, user: { select: { name: true, preferredName: true, email: true } } } }),
  ]);
  return { periods, weekdays: parseTeachingDays(school.teachingDays), staff };
}

/** Who has an hour of a colleague's course, by course: read before a write and after it, to tell those it changes. */
const takers = (week: Week) => new Set([...week.hours.values()].flat().flatMap((h) => (h.facultyMembershipId ? [`${h.offeringId}|${h.facultyMembershipId}`] : [])));
async function tellTakers(schoolId: string, was: Set<string>, now: Set<string>): Promise<void> {
  const changes = [...[...now].filter((k) => !was.has(k)).map((k) => ({ k, what: "GIVEN" as const })), ...[...was].filter((k) => !now.has(k)).map((k) => ({ k, what: "TAKEN" as const }))];
  if (!changes.length) return;
  const courses = new Map((await db.courseOffering.findMany({ where: { schoolId, id: { in: changes.map((x) => x.k.split("|")[0]!) } }, select: { id: true, course: { select: { code: true, name: true } } } })).map((o) => [o.id, o.course]));
  for (const { k, what } of changes) {
    const [offeringId, membershipId] = k.split("|") as [string, string];
    if (courses.has(offeringId)) await tellHour(schoolId, membershipId, courses.get(offeringId)!, what);
  }
}

/* ------------------------------------------------------ last term's week */

/**
 * One term's week written into another, for the courses that match by code and division (by its name, as a new year's
 * division is another row). Room, batch and the hour's own teacher go along; an hour of the course's teacher goes to
 * whoever teaches the course in the new term. What stands there already is never written over. What did not fit is
 * answered hour by hour and not kept. A second press finds every hour there and writes nothing.
 */
export async function copyWeek(ctx: ActiveContext, input: z.infer<typeof weekCopySchema>): Promise<WeekCopied> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  if (input.fromTermId === input.toTermId) throw new RuleRefusal("academics.refuseWeekSameTerm", 422, undefined, "fromTermId");
  const from = await db.academicTerm.findFirst({ where: { id: input.fromTermId, schoolId: c.schoolId }, select: { id: true } });
  if (!from) throw new RuleRefusal("academics.refuseUnknownTerm", 422, undefined, "fromTermId");
  const to = await termToFill(c, input.toTermId);
  const t = await getT();
  const select = { id: true, courseId: true, divisionId: true, course: { select: { code: true } } } as const;
  const { out, was, now } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const targets = await tx.courseOffering.findMany({ where: { schoolId: c.schoolId, termId: to.id }, select, orderBy: [{ course: { code: "asc" } }, { id: "asc" }] });
    await lockWeek(tx, to.id, targets.map((o) => o.id));
    const sources = await tx.courseOffering.findMany({ where: { schoolId: c.schoolId, termId: from.id }, select: { ...select, slots: { select: { weekday: true, periodId: true, kind: true, roomId: true, facultyMembershipId: true, labBatch: { select: { name: true } } } } }, orderBy: [{ course: { code: "asc" } }, { id: "asc" }] });
    const [week, { periods, weekdays, staff }, everyPeriod] = [await readWeek(tx, c.schoolId, to.id), await groundOf(tx, c.schoolId), await tx.timetablePeriod.findMany({ where: { schoolId: c.schoolId }, select: { id: true, name: true, startMinute: true } })];
    const names = await divisionNames([...targets, ...sources].map((o) => o.divisionId), tx);
    const was = takers(week);
    const nameOfDivision = (o: { divisionId: string | null }) => (o.divisionId ? (names.get(o.divisionId) ?? null) : null);
    const sameClass = (a: (typeof targets)[number], b: (typeof targets)[number]) => a.divisionId === b.divisionId || (a.divisionId !== null && b.divisionId !== null && fold(nameOfDivision(a) ?? "") === fold(nameOfDivision(b) ?? ""));
    const here = new Set(staff.map((s) => s.id));
    const gone = await namesOf(sources.flatMap((o) => o.slots.map((s) => s.facultyMembershipId)), tx);
    const periodOf = new Map(everyPeriod.map((p) => [p.id, p]));
    const usable = new Set(periods.map((p) => p.id));
    const out: WeekCopied = { copied: 0, already: 0, left: [], unmatched: [], noHours: [] };
    const fresh: WeekHour[] = [];
    const used = new Set<string>();
    for (const target of targets) {
      const same = sources.filter((o) => fold(o.course.code) === fold(target.course.code) && sameClass(o, target));
      // Two schemes may use one code: the very same course before another of its code, and the very same division first.
      const source = same.find((o) => o.courseId === target.courseId && o.divisionId === target.divisionId) ?? same.find((o) => o.courseId === target.courseId) ?? (same.length === 1 ? same[0] : undefined);
      if (!source) continue;
      used.add(source.id);
      const course = { courseCode: target.course.code, divisionName: nameOfDivision(target) };
      const slots = [...source.slots].sort((a, b) => a.weekday - b.weekday || (periodOf.get(a.periodId)?.startMinute ?? 0) - (periodOf.get(b.periodId)?.startMinute ?? 0) || (a.labBatch?.name ?? "").localeCompare(b.labBatch?.name ?? ""));
      for (const s of slots) {
        const batchName = s.labBatch?.name ?? null;
        const batch = batchName === null ? null : [...week.batches].find(([, b]) => b.divisionId === target.divisionId && fold(b.name) === fold(batchName))?.[0];
        const leave = (reason: string) => out.left.push({ ...course, batchName, weekday: s.weekday, periodName: periodOf.get(s.periodId)?.name ?? "—", reason });
        if (!usable.has(s.periodId)) leave(t("academics.refuseUnknownPeriod"));
        else if (!weekdays.includes(s.weekday)) leave(t("academics.refuseNotTeachingDay"));
        else if (batch === undefined) leave(t("academics.weekNoBatch", { batch: batchName! }));
        else if (s.roomId && !week.rooms.has(s.roomId)) leave(t("academics.refuseUnknownRoom"));
        else if (s.facultyMembershipId && !here.has(s.facultyMembershipId)) leave(t("academics.weekTeacherLeft", { teacher: gone.get(s.facultyMembershipId) ?? "" }));
        else {
          const hour: WeekHour = { id: null, offeringId: target.id, weekday: s.weekday, periodId: s.periodId, kind: s.kind, roomId: s.roomId, labBatchId: batch, facultyMembershipId: s.facultyMembershipId === week.courses.get(target.id)!.teacher ? null : s.facultyMembershipId };
          const stands = standingAt(week, hour);
          if (stands) {
            if (sameHour(stands, hour)) out.already += 1;
            else leave(t("academics.weekHourStands"));
            continue;
          }
          const no = refuseHour(week, hour);
          if (no) leave(t(no.key, no.vars));
          else {
            fresh.push(hour);
            placeOn(week, hour);
          }
        }
      }
    }
    out.copied = fresh.length;
    out.unmatched = sources.filter((o) => !used.has(o.id) && o.slots.length > 0).map((o) => ({ courseCode: o.course.code, divisionName: nameOfDivision(o), hours: o.slots.length }));
    const filled = new Set([...week.hours.values()].flat().map((h) => h.offeringId));
    out.noHours = targets.filter((o) => !filled.has(o.id)).map((o) => ({ courseCode: o.course.code, divisionName: nameOfDivision(o) }));
    if (fresh.length) await putHours(tx, { schoolId: c.schoolId, today: todayKey(c.timeZone), termStart: to.startsOn }, await readWeek(tx, c.schoolId, to.id), fresh);
    return { out, was, now: takers(week) };
  }, WEEK_WAITS);
  if (out.copied) {
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.timetable.copy", targetType: "AcademicTerm", targetId: to.id, meta: { from: from.id, copied: out.copied, already: out.already, left: out.left.length } });
    await tellTakers(c.schoolId, was, now);
  }
  return out;
}

/* --------------------------------------------------------- a pasted sheet */

const COLUMNS = {
  day: /^(week ?)?day$|^दिन$|^वार$/,
  hour: /^(period|hour|slot|time)$|^तासिका$|^घंटा$|^तास$|^कालांश$/,
  course: /^(course|subject|paper)( code)?$|^code$|^विषय$|^पाठ्यक्रम$|^अभ्यासक्रम$/,
  division: /^(division|class|section)$|^विभाग$|^डिवीज़न$|^तुकडी$/,
  kind: /^(kind|type)$|^प्रकार$/,
  batch: /^(lab )?batch$|^बैच$|^बॅच$/,
  room: /^(room|venue|lab(oratory)?)$|^कमरा$|^कक्ष$|^खोली$/,
  teacher: /^(teacher|faculty|staff|email)$|^शिक्षक$|^अध्यापक$/,
} as const;
type Column = keyof typeof COLUMNS;
const KIND_WORDS: Record<string, "LECTURE" | "LAB" | "TUTORIAL"> = { lecture: "LECTURE", theory: "LECTURE", l: "LECTURE", lab: "LAB", laboratory: "LAB", practical: "LAB", p: "LAB", tutorial: "TUTORIAL", t: "TUTORIAL" };
/** "9:05" and "09:05" to minutes, "9:05 – 9:55" by where it starts. */
const startOf = (s: string): number | null => {
  const m = /^(\d{1,2})[:.](\d{2})(?!\d)/.exec(s.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

type Line = { line: number; text: string; hour: WeekHour } | { line: number; text: string; no: string };

/**
 * A pasted sheet read against the term: each line an hour of a course, resolved to the college's own days, hours,
 * courses, batches, rooms and teachers, and checked against what stands and against the lines before it. `week` holds the
 * lines that fit when this returns.
 */
function readLines(text: string, week: Week, divisions: Map<string, string>, ground: Awaited<ReturnType<typeof groundOf>>, t: Translate): Line[] {
  // Cells copied from a spreadsheet are parted by tabs, a file's by commas.
  const csv = text.split(/\r?\n/).find((l) => l.trim())?.includes("\t") ? text.split(/\r?\n/).map((l) => l.split("\t").map((f) => `"${f.replace(/^"(.*)"$/, "$1").replace(/"/g, '""')}"`).join(",")).join("\n") : text;
  const sheet = parseCsv(csv);
  const at = Object.fromEntries((Object.keys(COLUMNS) as Column[]).map((k) => [k, sheet.headers.find((h) => COLUMNS[k].test(h)) ?? null])) as Record<Column, string | null>;
  if (!at.day || !at.hour || !at.course) throw new RuleRefusal("academics.refuseWeekColumns", 422, undefined, "text");
  if (sheet.rows.length > WEEK_SHEET_MAX_LINES) throw new RuleRefusal("academics.refuseWeekTooLong", 422, { max: WEEK_SHEET_MAX_LINES }, "text");
  if (!sheet.rows.length) throw new RuleRefusal("academics.refuseWeekEmpty", 422, undefined, "text");
  const byName = <T,>(rows: readonly T[], namesOfRow: (x: T) => (string | null | undefined)[]) => {
    const out = new Map<string, T[]>();
    for (const x of rows) for (const n of new Set(namesOfRow(x).filter((y): y is string => Boolean(y)).map(fold))) out.set(n, [...(out.get(n) ?? []), x]);
    return out;
  };
  const staff = byName(ground.staff, (m) => [m.user.email, m.user.name, m.user.preferredName]);
  const rooms = byName([...week.rooms], ([, r]) => [r.name]);
  const courses = byName([...week.courses], ([, k]) => [k.code]);
  const seen = new Map<string, number>();
  return sheet.rows.map((row, i): Line => {
    const line = sheet.lineNumbers[i] ?? i + 2;
    const cell = (k: Column) => (at[k] ? (row[at[k]!] ?? "").trim() : "");
    const text = (Object.keys(COLUMNS) as Column[]).map(cell).filter(Boolean).join(" · ").slice(0, 200);
    const no = (key: TranslationKey, vars?: Record<string, string | number>): Line => ({ line, text, no: t(key, vars) });
    const weekday = parseWeekdayWord(cell("day"));
    if (weekday === null) return no("academics.weekUnknownDay", { day: cell("day").slice(0, 40) });
    if (!ground.weekdays.includes(weekday)) return no("academics.refuseNotTeachingDay");
    const asked = cell("hour");
    const period = ground.periods.find((p) => fold(p.name) === fold(asked)) ?? (/^\d{1,2}$/.test(asked) ? ground.periods[Number(asked) - 1] : ground.periods.find((p) => p.startMinute === startOf(asked)));
    if (!period) return no("academics.weekUnknownHour", { hour: asked.slice(0, 40) });
    const ofCode = courses.get(fold(cell("course"))) ?? [];
    if (!ofCode.length) return no("academics.weekUnknownCourse", { course: cell("course").slice(0, 40) });
    const division = cell("division");
    const match = division ? ofCode.filter(([, k]) => k.divisionId !== null && fold(divisions.get(k.divisionId) ?? "") === fold(division)) : ofCode;
    if (!match.length) return no("academics.weekUnknownDivision", { course: cell("course").slice(0, 40), division: division.slice(0, 40) });
    if (match.length > 1) return no("academics.weekWhichDivision", { course: cell("course").slice(0, 40) });
    const [offeringId, course] = match[0]!;
    const batchName = cell("batch");
    const batch = batchName ? [...week.batches].find(([, b]) => b.divisionId === course.divisionId && [fold(b.name), `batch ${fold(b.name)}`].includes(fold(batchName))) : null;
    if (batch === undefined) return no("academics.weekNoBatch", { batch: batchName.slice(0, 40) });
    const named = cell("kind") ? KIND_WORDS[fold(cell("kind"))] : batch ? "LAB" : "LECTURE";
    if (!named) return no("academics.weekUnknownKind", { kind: cell("kind").slice(0, 40) });
    const here: WeekHour = { id: null, offeringId, weekday, periodId: period.id, kind: named, roomId: null, labBatchId: batch?.[0] ?? null, facultyMembershipId: null };
    const key = [offeringId, weekday, period.id, here.labBatchId ?? ""].join("|");
    if (seen.has(key)) return no("academics.weekTwice", { line: seen.get(key)! });
    const stands = standingAt(week, here);
    // A sheet without the column says nothing of it: what stands is kept. An empty box says the course's own.
    if (!at.kind && stands) here.kind = stands.kind;
    if (!at.room) here.roomId = stands?.roomId ?? null;
    else if (cell("room")) {
      const found = rooms.get(fold(cell("room")));
      if (found?.length !== 1) return no("academics.weekUnknownRoom", { room: cell("room").slice(0, 40) });
      here.roomId = found[0]![0];
    }
    if (!at.teacher) here.facultyMembershipId = stands?.facultyMembershipId ?? null;
    else if (cell("teacher")) {
      const found = staff.get(fold(cell("teacher"))) ?? [];
      if (found.length !== 1) return no(found.length ? "academics.weekWhichTeacher" : "academics.weekUnknownTeacher", { teacher: cell("teacher").slice(0, 60) });
      here.facultyMembershipId = found[0]!.id === course.teacher ? null : found[0]!.id;
    }
    const refusal = refuseHour(week, here);
    if (refusal) return no(refusal.key, refusal.vars);
    seen.set(key, line);
    placeOn(week, here);
    return { line, text, hour: here };
  });
}

/**
 * The sheet answered line by line; with `save`, the lines that fit are written and the others are not. It adds hours and
 * changes those that stand (the same course, day, hour and batch), and takes none off. Read again under the term's lock
 * when it is saved, so what was shown a minute ago is not taken on trust.
 */
export async function weekSheet(ctx: ActiveContext, input: z.infer<typeof weekSheetSchema>): Promise<WeekSheetResult> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const term = await termToFill(c, input.termId);
  const t = await getT();
  const save = input.save === true;
  const run = async (tx: Tx) => {
    const standing = await readWeek(tx, c.schoolId, term.id);
    const divisions = await divisionNames([...standing.courses.values()].map((k) => k.divisionId), tx);
    const lines = readLines(input.text, await readWeek(tx, c.schoolId, term.id), divisions, await groundOf(tx, c.schoolId), t);
    const was = takers(standing);
    const states = lines.map((l) => {
      if ("no" in l) return { line: l.line, text: l.text, state: "REFUSED" as const, reason: l.no };
      const there = standingAt(standing, l.hour);
      return { line: l.line, text: l.text, state: !there ? ("NEW" as const) : sameHour(there, l.hour) ? ("SAME" as const) : ("CHANGED" as const), reason: null };
    });
    if (save) await putHours(tx, { schoolId: c.schoolId, today: todayKey(c.timeZone), termStart: term.startsOn }, standing, lines.flatMap((l) => ("hour" in l ? [l.hour] : [])));
    return { states, was, now: takers(standing) };
  };
  const { states, was, now } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    if (save) await lockWeek(tx, term.id, (await tx.courseOffering.findMany({ where: { schoolId: c.schoolId, termId: term.id }, select: { id: true } })).map((o) => o.id));
    return run(tx);
  }, WEEK_WAITS);
  const n = (state: string) => states.filter((l) => l.state === state).length;
  const out: WeekSheetResult = { saved: save, fresh: n("NEW"), changed: n("CHANGED"), same: n("SAME"), refused: n("REFUSED"), lines: states };
  if (save && out.fresh + out.changed > 0) {
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.timetable.sheet", targetType: "AcademicTerm", targetId: term.id, meta: { fresh: out.fresh, changed: out.changed, refused: out.refused } });
    await tellTakers(c.schoolId, was, now);
  }
  return out;
}

/* --------------------------------------------------------------- on paper */

export const WEEK_BY = ["division", "teacher", "room"] as const;
export type WeekBy = (typeof WEEK_BY)[number];
/** One week on paper; `name` null: the hours that have no teacher, or no room, yet. */
export type WeekPaper = { id: string; name: string | null; cells: TimetableCell[]; courses: { code: string; name: string }[] };
export type WeekPapers = { terms: { id: string; name: string }[]; term: { id: string; name: string } | null; weekdays: number[]; periods: { id: string; name: string; startMinute: number; endMinute: number }[]; papers: WeekPaper[]; choices: { id: string; name: string | null }[] };

/** A term's week, one paper for each division, teacher or room that has an hour in it; `id` for one of them alone. */
export async function weekPapers(ctx: ActiveContext, query: { termId?: string; by: WeekBy; id?: string }): Promise<WeekPapers> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL"]);
  const terms = await db.academicTerm.findMany({ where: { schoolId: c.schoolId }, orderBy: [{ startsOn: "desc" }, { id: "asc" }], select: { id: true, name: true } });
  const wanted = query.termId ?? (await currentTerm(c.schoolId, todayKey(c.timeZone)))?.id;
  const term = terms.find((x) => x.id === wanted) ?? null;
  if (query.termId && !term) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const { periods, weekdays } = await groundOf(db, c.schoolId);
  if (!term) return { terms, term, weekdays, periods, papers: [], choices: [] };
  const slots = await db.offeringSlot.findMany({ where: { schoolId: c.schoolId, offering: { termId: term.id } }, select: { id: true, offeringId: true, weekday: true, periodId: true, kind: true, roomId: true, facultyMembershipId: true, labBatch: { select: { name: true } }, offering: { select: { termId: true, divisionId: true, facultyMembershipId: true, roomId: true, course: { select: { code: true, name: true } } } } } });
  // A course shared across divisions is in the week of each division that has a student on it.
  const shared = new Map<string, Set<string>>();
  if (query.by === "division") {
    const regs = await db.courseRegistration.findMany({ where: { schoolId: c.schoolId, termId: term.id, status: "REGISTERED", offering: { divisionId: null } }, select: { offeringId: true, student: { select: { academicSeat: { select: { divisionId: true } } } } } });
    for (const r of regs) if (r.student.academicSeat?.divisionId) shared.set(r.offeringId, new Set([...(shared.get(r.offeringId) ?? []), r.student.academicSeat.divisionId]));
  }
  const whose = (s: (typeof slots)[number]): string[] =>
    query.by === "teacher" ? [s.facultyMembershipId ?? s.offering.facultyMembershipId ?? ""] : query.by === "room" ? [s.roomId ?? s.offering.roomId ?? ""] : s.offering.divisionId ? [s.offering.divisionId] : [...(shared.get(s.offeringId) ?? [""])];
  const by = new Map<string, string[]>();
  for (const s of slots) for (const k of whose(s)) by.set(k, [...(by.get(k) ?? []), s.id]);
  const keys = [...by.keys()].filter(Boolean);
  const names = query.by === "teacher" ? await namesOf(keys) : query.by === "room" ? new Map((await db.room.findMany({ where: { schoolId: c.schoolId, id: { in: keys } }, select: { id: true, name: true } })).map((r) => [r.id, r.name])) : await divisionNames(keys);
  const cells = new Map((await cellsOf(slots, periods)).map((x) => [x.slotId, x]));
  const order = new Map([...cells.keys()].map((id, i) => [id, i]));
  const all = [...by.entries()]
    .map(([id, ids]): WeekPaper => {
      const mine = ids.filter((x) => cells.has(x)).sort((a, b) => order.get(a)! - order.get(b)!).map((x) => cells.get(x)!);
      return { id: id || "none", name: id ? (names.get(id) ?? null) : null, cells: mine, courses: [...new Map(mine.map((x) => [x.courseCode, { code: x.courseCode, name: x.courseName }])).values()].sort((a, b) => a.code.localeCompare(b.code)) };
    })
    .filter((p) => p.cells.length > 0)
    .sort((a, b) => Number(a.name === null) - Number(b.name === null) || (a.name ?? "").localeCompare(b.name ?? "", undefined, { numeric: true }) || a.id.localeCompare(b.id));
  return { terms, term, weekdays, periods, papers: query.id ? all.filter((p) => p.id === query.id) : all, choices: all.map(({ id, name }) => ({ id, name })) };
}
