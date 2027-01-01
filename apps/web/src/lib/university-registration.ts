import "server-only";
import { LOCALES } from "@edulink/i18n";
import { UNIVERSITY_RESULTS, type StudentLinesResult, type UniversityList, type UniversityObjection, type UniversityRegistrationView, type UniversitySave, type UniversityStep, type CollegeNumbers } from "@edulink/contracts";
import { academicsCaller, nameOf } from "./academics";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { todayKey } from "./dates";
import { db } from "./db";
import { translator, type TranslationKey } from "./i18n/dictionary";
import { getT } from "./i18n/server";
import { holdsIdentityNumber } from "./identity-number";
import { readJsonArray, writeJson } from "./json";
import { notify } from "./notify";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { PERSON, giveUpNumbers, samePerson, type NumberHolder } from "./number-moves";
import { collegeNumbersOf, linesOf, listedStudents, lockNumbers, no, pageOf, placeOf, resultOf, sharedLines, studentHere, whoIs, type Asked, type ListedStudent, type ListQuery, type Refusal, type Tx } from "./student-numbers";

/**
 * A STUDENT'S REGISTRATION WITH THE UNIVERSITY (ADMIT-15, 24 December 2026): when the college sent the student's papers,
 * what the university objected to and what the college answered, whether the student is eligible, and the number given.
 * One step for a class, a paste for the numbers, and one student's row written whole to correct it or take a step back.
 *
 * THE NUMBER IS THE STUDENT'S PRN: it is kept on the record and copied on the academic seat in one transaction, as
 * academics.ts (saveSeat) does, and no two students of the college hold one, whatever its capitals.
 */
type Result = (typeof UNIVERSITY_RESULTS)[number];
type Row = { sentOn: string | null; reference: string | null; objectionsJson: string; result: string | null; resultOn: string | null; updatedAt: Date } | null;
type State = { sentOn: string | null; reference: string | null; objections: UniversityObjection[]; result: Result | null; resultOn: string | null };

const CHUNK = 25;
const isResult = (v: string | null | undefined): v is Result => (UNIVERSITY_RESULTS as readonly string[]).includes(v ?? "");
const EMPTY: State = { sentOn: null, reference: null, objections: [], result: null, resultOn: null };
const read = (row: Row): State => (row ? { sentOn: row.sentOn, reference: row.reference, objections: readJsonArray<UniversityObjection>(row.objectionsJson).filter((o) => o && typeof o.on === "string" && typeof o.text === "string"), result: isResult(row.result) ? row.result : null, resultOn: row.resultOn } : EMPTY);
const openOne = (s: State) => {
  const last = s.objections.at(-1);
  return last && !last.repliedOn ? last : null;
};
/**
 * The university answers for a course: what it said for a programme the student has left is kept in the same JSON as
 * `{ earlier }`, which `read` passes over, and the row begins again. A write of the row carries these along (putRow).
 */
type Earlier = State & { programmeId: string; programmeCode: string };
const earlierOf = (json: string | undefined): Earlier[] => readJsonArray<{ earlier?: Earlier }>(json ?? "[]").flatMap((o) => (o?.earlier ? [o.earlier] : []));
/** Answered for good: neither a new objection nor another answer is a step after it, only a correction. */
const settled = (s: State) => s.result === "ELIGIBLE" || s.result === "NOT_ELIGIBLE";

function standing(s: State, prn: string | null, moved: boolean): UniversityRegistrationView["state"] {
  if (settled(s)) return s.result!;
  if (openOne(s)) return "OBJECTION";
  if (s.result) return s.result;
  // A number that came with an earlier programme says nothing of this one.
  return s.sentOn ? "WAITING" : prn && !moved ? "NUMBERED" : "NOT_SENT";
}

export function registrationView(row: Row, prn: string | null): UniversityRegistrationView {
  const s = read(row);
  const earlier = earlierOf(row?.objectionsJson).map((e) => ({ programmeCode: e.programmeCode, ...plainState(e) }));
  return { state: standing(s, prn, earlier.length > 0), ...s, updatedAt: row?.updatedAt.toISOString() ?? null, ...(earlier.length ? { earlier } : {}) };
}

/* ------------------------------------------------------------ the list */

type Show = "NOT_SENT" | "WAITING" | "OBJECTION" | "PROVISIONAL" | "NOT_ELIGIBLE" | "NO_NUMBER" | "ALL";

/** GET /api/v1/admin/records/university: the students on the roll by where their registration stands; those not sent first. */
export async function universityList(ctx: ActiveContext, query: ListQuery & { show?: Show }): Promise<UniversityList> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL"]);
  const { students, programmes, divisions } = await listedStudents(c.schoolId, query);
  const all = students.map((s) => ({ s, view: registrationView(s.registration, s.prn) }));
  const is = (show: Show) => (x: { s: ListedStudent; view: UniversityRegistrationView }) => show === "ALL" || (show === "NO_NUMBER" ? !x.s.prn && (x.view.result === "ELIGIBLE" || x.view.result === "PROVISIONAL") : x.view.state === show);
  const { rows, ...paged } = pageOf(all.filter(is(query.show ?? "NOT_SENT")), query);
  const count = (show: Show) => all.filter(is(show)).length;
  return {
    counts: { students: all.length, notSent: count("NOT_SENT"), waiting: count("WAITING"), objection: count("OBJECTION"), provisional: count("PROVISIONAL"), notEligible: count("NOT_ELIGIBLE"), noNumber: count("NO_NUMBER") },
    rows: rows.map(({ s, view }) => ({ ...placeOf(s), state: view.state, sentOn: view.sentOn, reference: view.reference, objection: view.objections.at(-1) ?? null, result: view.result, resultOn: view.resultOn })),
    ...paged,
    canEdit: c.role === "ADMIN",
    programmes,
    divisions,
  };
}

/* ------------------------------------------------------------ what may be written */

/** Whether a registration can stand as it is written: its days in their order and none ahead, an objection answered before the next. */
function problemOf(s: State, today: string): Refusal | null {
  const days = [s.sentOn, s.resultOn, ...s.objections.flatMap((o) => [o.on, o.repliedOn])].filter((d): d is string => Boolean(d));
  if (days.some((d) => d > today)) return no("collegeOffice.uniFuture", s.sentOn && s.sentOn > today ? "sentOn" : s.resultOn && s.resultOn > today ? "resultOn" : "objections");
  if (!s.sentOn && (s.reference || s.objections.length || s.result)) return no("collegeOffice.uniSentFirst", "sentOn");
  if (Boolean(s.result) !== Boolean(s.resultOn)) return no("collegeOffice.uniResultDay", s.result ? "resultOn" : "result");
  let from = s.sentOn ?? "";
  for (const [i, o] of s.objections.entries()) {
    if (o.on < from || (o.repliedOn && o.repliedOn < o.on)) return no("collegeOffice.uniDayOrder", "objections");
    if (Boolean(o.repliedOn) !== Boolean(o.reply)) return no("collegeOffice.uniReplyBoth", "objections");
    if (!o.repliedOn && i < s.objections.length - 1) return no("collegeOffice.uniReplyFirst", "objections");
    if (holdsIdentityNumber(o.text) || holdsIdentityNumber(o.reply)) return no("collegeOffice.uniNoIdentity", "objections");
    from = o.repliedOn ?? o.on;
  }
  if (s.resultOn && s.resultOn < s.sentOn!) return no("collegeOffice.uniDayOrder", "resultOn");
  return null;
}

/** Both as `plainState` writes them, so that the parts stand in one order. */
const same = (a: State, b: State) => writeJson(a) === writeJson(b);
const plainState = (s: State): State => ({ sentOn: s.sentOn, reference: s.reference || null, objections: s.objections.map((o) => ({ on: o.on, text: o.text, repliedOn: o.repliedOn, reply: o.reply })), result: s.result, resultOn: s.resultOn });

/** One step after what stands. The same step again changes nothing; a step that would write over another is refused, and the student's own record corrects it. */
function stepped(s: State, w: Pick<UniversityStep, "step" | "on" | "reference" | "text" | "result">): State | Refusal {
  const last = s.objections.at(-1);
  if (w.step === "SENT") {
    const next = { ...s, sentOn: w.on, reference: w.reference || null };
    return !s.sentOn || (s.sentOn === next.sentOn && s.reference === next.reference) ? next : no("collegeOffice.uniSentAlready", undefined, 409);
  }
  if (!s.sentOn) return no("collegeOffice.uniSentFirst", undefined, 409);
  if (w.step === "OBJECTION") {
    if (last && last.on === w.on && last.text === w.text) return s;
    if (settled(s)) return no("collegeOffice.uniAnsweredAlready", undefined, 409);
    return { ...s, objections: [...s.objections, { on: w.on, text: w.text!, repliedOn: null, reply: "" }] };
  }
  if (w.step === "REPLY") {
    if (last && last.repliedOn === w.on && last.reply === w.text) return s;
    if (!last || last.repliedOn) return no("collegeOffice.uniNoneOpen", undefined, 409);
    return { ...s, objections: [...s.objections.slice(0, -1), { ...last, repliedOn: w.on, reply: w.text! }] };
  }
  if (s.result === w.result && s.resultOn === w.on) return s;
  if (settled(s)) return no("collegeOffice.uniAnsweredAlready", undefined, 409);
  return { ...s, result: w.result!, resultOn: w.on };
}
const isRefusal = (x: State | Refusal): x is Refusal => "key" in x;

/* ------------------------------------------------------------ the write */

type Wanted = { studentMembershipId: string; line: number | null; step?: Parameters<typeof stepped>[1]; prn?: string };
type Done = { userId: string; name: string; studentCode: string | null; left: boolean; was: State; next: State; prn: string | null; numbered: boolean; /** The person's own earlier records that give the number up. */ from: string[]; refusal?: Refusal };

async function putRow(tx: Tx, c: { schoolId: string; userId: string }, id: string, s: State, earlier?: Earlier[]): Promise<void> {
  const kept = earlier ?? earlierOf((await tx.universityRegistration.findUnique({ where: { studentMembershipId: id }, select: { objectionsJson: true } }))?.objectionsJson);
  const data = { sentOn: s.sentOn, reference: s.reference, objectionsJson: writeJson([...kept.map((e) => ({ earlier: e })), ...s.objections]), result: s.result, resultOn: s.resultOn, updatedByUserId: c.userId };
  await tx.universityRegistration.upsert({ where: { studentMembershipId: id }, create: { schoolId: c.schoolId, studentMembershipId: id, ...data }, update: data });
}
async function putNumber(tx: Tx, c: { schoolId: string; userId: string }, id: string, prn: string | null): Promise<void> {
  await tx.pupilRecord.upsert({ where: { studentMembershipId: id }, create: { schoolId: c.schoolId, studentMembershipId: id, prn, updatedByUserId: c.userId }, update: { prn, updatedByUserId: c.userId } });
  await tx.studentProgramme.updateMany({ where: { schoolId: c.schoolId, studentMembershipId: id }, data: { prn } });
}

/**
 * A student goes into another programme (saveSeat, under lockNumbers): what the university said for the old one is put by
 * and the papers for the new one are still to be sent. Back in a programme they were in before, what was said for it stands
 * again. The number itself is not touched.
 */
export async function registrationMoves(tx: Tx, c: { schoolId: string; userId: string }, id: string, from: { id: string; code: string }, toProgrammeId: string): Promise<void> {
  const row = await tx.universityRegistration.findUnique({ where: { studentMembershipId: id } });
  if (!row) return;
  const was = plainState(read(row));
  const earlier = earlierOf(row.objectionsJson);
  const back = earlier.find((e) => e.programmeId === toProgrammeId);
  if (same(was, EMPTY) && !back) return;
  await putRow(tx, c, id, back ? plainState(back) : EMPTY, [...earlier.filter((e) => e !== back), ...(same(was, EMPTY) ? [] : [{ programmeId: from.id, programmeCode: from.code, ...was }])]);
}

/** Whose record or seat holds each of these numbers, whatever the capitals. */
async function holdersOf(client: Tx, schoolId: string, numbers: readonly string[]): Promise<Map<string, (NumberHolder & { id: string; name: string })[]>> {
  if (!numbers.length) return new Map();
  const where = { schoolId, prn: { in: [...numbers], mode: "insensitive" as const } };
  const select = { studentMembershipId: true, prn: true, student: { select: { ...PERSON, user: { select: { name: true, preferredName: true, birthdate: true } } } } } as const;
  const [records, seats] = await Promise.all([client.pupilRecord.findMany({ where, select }), client.studentProgramme.findMany({ where, select })]);
  const out = new Map<string, (NumberHolder & { id: string; name: string })[]>();
  for (const r of [...records, ...seats]) out.set(r.prn!.toLowerCase(), [...(out.get(r.prn!.toLowerCase()) ?? []), { ...r.student, id: r.studentMembershipId, name: nameOf(r.student.user) }]);
  return out;
}
/** A spreadsheet that shortened a long number (2.02602E+15) has lost its last digits. */
const SHORTENED = /^\d+([.,]\d+)?E\+?\d+$/i;

async function decide(client: Tx, schoolId: string, wanted: readonly Wanted[], today: string): Promise<Map<string, Done>> {
  const [students, holders] = await Promise.all([
    client.membership.findMany({ where: { schoolId, role: "STUDENT", status: { not: "REMOVED" }, id: { in: wanted.map((w) => w.studentMembershipId) } }, select: { id: true, userId: true, leftAt: true, studentCode: true, user: { select: { name: true, preferredName: true, birthdate: true } }, universityRegistration: true, pupilRecord: { select: { prn: true } }, academicSeat: { select: { prn: true } } } }),
    holdersOf(client, schoolId, wanted.flatMap((w) => (w.prn ? [w.prn] : []))),
  ]);
  const of = new Map(students.map((s) => [s.id, s]));
  return new Map(
    wanted.flatMap((w): [string, Done][] => {
      const m = of.get(w.studentMembershipId);
      if (!m) return [];
      const was = plainState(read(m.universityRegistration));
      const prn = m.pupilRecord?.prn || m.academicSeat?.prn || null;
      const done: Done = { userId: m.userId, name: nameOf(m.user), studentCode: m.studentCode, left: m.leftAt !== null, was, next: was, prn, numbered: false, from: [] };
      const next = w.step ? stepped(was, w.step) : was;
      const problem = isRefusal(next) ? next : same(was, next) ? null : problemOf(next, today);
      const others = w.prn ? (holders.get(w.prn.toLowerCase()) ?? []).filter((h) => h.id !== m.id) : [];
      const holder = others.find((h) => !samePerson(h, m));
      if (problem) done.refusal = problem;
      else if (holder) done.refusal = no("collegeOffice.uniNumberTaken", "prn", 409, { name: holder.name });
      else if (w.prn && prn && prn.toLowerCase() !== w.prn.toLowerCase()) done.refusal = no("collegeOffice.numbersOtherOnRecord", "prn", 409);
      else {
        done.next = next as State;
        if (w.prn && !prn) Object.assign(done, { prn: w.prn, numbered: true, from: [...new Set(others.map((h) => h.id))] });
      }
      return [[m.id, done]];
    }),
  );
}

/** What was written, in the college's log: the step alone, never a number, an objection's words or the answer. */
function said(was: State, next: State, numbered: boolean): string[] {
  return [...(was.sentOn !== next.sentOn || was.reference !== next.reference ? ["sent"] : []), ...(writeJson(was.objections) !== writeJson(next.objections) ? ["objections"] : []), ...(was.result !== next.result || was.resultOn !== next.resultOn ? ["result"] : []), ...(numbered ? ["number"] : [])];
}

/** The student hears once of a new objection and once of an answer; a correction of a day or a word is not news. The notice names neither. */
async function tellStudent(schoolId: string, d: { userId: string; left: boolean; was: State; next: State }): Promise<void> {
  const objection = d.next.objections.length > d.was.objections.length && openOne(d.next) !== null;
  const answer = d.next.result !== null && d.next.result !== d.was.result;
  if (d.left || (!objection && !answer)) return;
  await notify({ userId: d.userId, schoolId, kind: "SYSTEM", titleKey: "collegeOffice.uniNoticeTitle", bodyKey: "collegeOffice.uniNoticeBody", url: "/student/record" }).catch((error) => console.error("[university-registration] a notice was not sent", error));
}

async function settle(c: { schoolId: string; userId: string; timeZone: string }, wanted: readonly Wanted[], preview: boolean): Promise<Map<string, Done>> {
  const today = todayKey(c.timeZone);
  if (preview) return decide(db, c.schoolId, wanted, today);
  const out = new Map<string, Done>();
  for (let i = 0; i < wanted.length; i += CHUNK) {
    const part = await db.$tenantTransaction(async (raw) => {
      const tx = raw as Tx;
      await lockNumbers(tx, c.schoolId);
      const decided = await decide(tx, c.schoolId, wanted.slice(i, i + CHUNK), today);
      for (const [id, d] of decided) {
        const parts = d.refusal ? [] : said(d.was, d.next, d.numbered);
        if (!parts.length) continue;
        if (!same(d.was, d.next)) await putRow(tx, c, id, d.next);
        for (const from of d.from) await giveUpNumbers(tx, c, from, id, ["prn"]);
        if (d.numbered) await putNumber(tx, c, id, d.prn);
        await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "university.registration", targetType: "Membership", targetId: id, meta: { changed: parts } }, tx);
      }
      return decided;
    });
    for (const [id, d] of part) {
      out.set(id, d);
      if (!d.refusal) await tellStudent(c.schoolId, d);
    }
  }
  return out;
}
const answerOf = (done: Map<string, Done>) => (w: Wanted) => {
  const d = done.get(w.studentMembershipId)!;
  return { refusal: d.refusal, changed: said(d.was, d.next, d.numbered).length > 0, name: d.name, studentCode: d.studentCode, says: { prn: d.prn, result: d.next.result } };
};

/** POST /api/v1/admin/records/university: one step for the students named. Whoever cannot take it is refused by name, and the others are written. */
export async function stepUniversity(ctx: ActiveContext, input: UniversityStep): Promise<StudentLinesResult> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  if ((input.step === "OBJECTION" || input.step === "REPLY") && (input.text ?? "").length < 3) throw new RuleRefusal(input.step === "REPLY" ? "collegeOffice.uniReplyText" : "collegeOffice.uniObjectionText", 422, undefined, "text");
  if (input.step === "RESULT" && !input.result) throw new RuleRefusal("collegeOffice.uniResultPick", 422, undefined, "result");
  if (input.on > todayKey(c.timeZone)) throw new RuleRefusal("collegeOffice.uniFuture", 422, undefined, "on");
  if (input.text && holdsIdentityNumber(input.text)) throw new RuleRefusal("collegeOffice.uniNoIdentity", 422, undefined, "text");
  const wanted = [...new Set(input.studentMembershipIds)].map((studentMembershipId): Wanted => ({ studentMembershipId, line: null, step: input }));
  // Another college's student, and an id of nobody's, are the same answer, before anything is written.
  const here = await db.membership.count({ where: { schoolId: c.schoolId, role: "STUDENT", status: { not: "REMOVED" }, id: { in: wanted.map((w) => w.studentMembershipId) } } });
  if (here !== wanted.length) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  return resultOf(await getT(), false, [], wanted, answerOf(await settle(c, wanted, false)));
}

/** The words of an answer in each language the platform speaks, and the code itself. */
function answerWords(): Map<string, Result> {
  const plain = (x: string) => x.trim().replace(/[\s_-]+/g, " ").toLowerCase();
  return new Map(UNIVERSITY_RESULTS.flatMap((r) => [[plain(r), r] as const, ...LOCALES.map((l) => [plain(translator(l.code, "COLLEGE")(`collegeOffice.uniState${r}` as TranslationKey)), r] as const)]));
}

/** POST /api/v1/admin/records/university/sheet: the numbers of a class, and the university's answer where a line says it. */
export async function pasteUniversity(ctx: ActiveContext, input: { text: string; divisionId?: string; on?: string; preview?: boolean }): Promise<StudentLinesResult> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const lines = linesOf(input.text);
  const words = answerWords();
  const typed = lines.map((l) => ({ prn: l.cells[0] ?? "", answer: l.cells[1] ? (words.get(l.cells[1].trim().replace(/[\s_-]+/g, " ").toLowerCase()) ?? null) : undefined }));
  if (!input.on && typed.some((x) => x.answer)) throw new RuleRefusal("collegeOffice.uniSheetDay", 422, undefined, "on");
  const asked: Asked[] = await whoIs(c.schoolId, lines, input.divisionId);
  const shared = sharedLines(typed.map((x) => x.prn), lines);
  asked.forEach((a, i) => {
    if (a.refusal) return;
    const { prn, answer } = typed[i]!;
    if (!prn && answer === undefined) a.refusal = no("collegeOffice.numbersNone");
    else if (answer === null) a.refusal = no("collegeOffice.uniAnswerWord", undefined, 422, { word: lines[i]!.cells[1]!.slice(0, 40) });
    else if (SHORTENED.test(prn) || prn.length > 40) a.refusal = no("collegeOffice.uniNumberShape");
    else if (shared.has(i)) a.refusal = no("collegeOffice.numbersShared", undefined, 409, { lines: shared.get(i)! });
  });
  const wanted = asked.flatMap((a, i): Wanted[] => (a.refusal || !a.id ? [] : [{ studentMembershipId: a.id, line: a.line, ...(typed[i]!.prn ? { prn: typed[i]!.prn } : {}), ...(typed[i]!.answer ? { step: { step: "RESULT", on: input.on!, result: typed[i]!.answer! } } : {}) }]));
  return resultOf(await getT(), input.preview === true, asked, wanted, answerOf(await settle(c, wanted, input.preview === true)));
}

/** POST /api/v1/admin/records/university/{membershipId}: one student's registration written whole: a correction, or a step taken back. */
export async function saveUniversity(ctx: ActiveContext, studentMembershipId: string, input: UniversitySave): Promise<CollegeNumbers> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const student = await studentHere(db, c.schoolId, studentMembershipId);
  const next = plainState(input);
  // The number as the page read it is not a change: one given since, by a sheet or on the seat, stays.
  const typed = input.prn === undefined || (input.prnWas !== undefined && input.prn === (input.prnWas ?? "")) ? undefined : input.prn || null;
  if (typed && SHORTENED.test(typed)) throw new RuleRefusal("collegeOffice.uniNumberShape", 422, undefined, "prn");
  const problem = problemOf(next, todayKey(c.timeZone));
  if (problem) throw new RuleRefusal(problem.key, problem.status, problem.vars, problem.field);
  const was = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockNumbers(tx, c.schoolId);
    const row = await tx.universityRegistration.findUnique({ where: { studentMembershipId } });
    const [record, seat] = await Promise.all([tx.pupilRecord.findUnique({ where: { studentMembershipId }, select: { prn: true } }), tx.studentProgramme.findUnique({ where: { studentMembershipId }, select: { prn: true } })]);
    const stands = plainState(read(row));
    const number = record?.prn || seat?.prn || null;
    const numbered = typed !== undefined && typed !== number;
    const parts = said(stands, next, numbered);
    if (!parts.length) return stands;
    // Another of the office wrote it since it was read: their words are not written over unseen.
    if (!same(stands, next) && (row?.updatedAt.toISOString() ?? null) !== input.updatedAt) throw new RuleRefusal("collegeOffice.uniChangedSince", 409);
    if (numbered && input.prnWas !== undefined && number !== (input.prnWas || null)) throw new RuleRefusal("collegeOffice.uniChangedSince", 409, undefined, "prn");
    if (numbered && typed) {
      const others = ((await holdersOf(tx, c.schoolId, [typed])).get(typed.toLowerCase()) ?? []).filter((h) => h.id !== studentMembershipId);
      const holder = others.find((h) => !samePerson(h, student));
      if (holder) throw new RuleRefusal("collegeOffice.uniNumberTaken", 409, { name: holder.name }, "prn");
      for (const from of new Set(others.map((h) => h.id))) await giveUpNumbers(tx, c, from, studentMembershipId, ["prn"]);
    }
    if (!same(stands, next)) await putRow(tx, c, studentMembershipId, next);
    if (numbered) await putNumber(tx, c, studentMembershipId, typed);
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "university.registration", targetType: "Membership", targetId: studentMembershipId, meta: { changed: parts } }, tx);
    return stands;
  });
  await tellStudent(c.schoolId, { userId: student.userId, left: student.leftAt !== null, was, next });
  return collegeNumbersOf(c.schoolId, studentMembershipId, c.role);
}
