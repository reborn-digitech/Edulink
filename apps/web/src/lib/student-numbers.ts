import "server-only";
import { otherProgrammeSchema, type CollegeNumbers, type OtherProgramme, type StudentLinesResult, type StudentNumbersList, type StudentNumbersSave } from "@edulink/contracts";
import { academicsCaller, nameOf } from "./academics";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { parseCsvRecords } from "./csv";
import { todayKey } from "./dates";
import { db } from "./db";
import type { TranslationKey } from "./i18n/dictionary";
import { getT } from "./i18n/server";
import { readJson, writeJson } from "./json";
import { isModuleOn } from "./modules";
import { PERSON, giveUpNumbers, samePerson } from "./number-moves";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { registrationView } from "./university-registration";

/**
 * THE NATIONAL NUMBERS OF A STUDENT WHO IS ALREADY ON THE ROLL (RANK-07, 24 December 2026): the APAAR and the credit
 * bank's number, which were asked at admission alone. Added or corrected for one student, or pasted for a class; who has
 * none; and a second programme elsewhere (ADMIT-17). The office writes, the student reads. Never Aadhaar, never the
 * assistant (decision 0002).
 */
export type Tx = typeof db;
export type Refusal = { key: TranslationKey; status?: 409 | 422; vars?: Record<string, string | number>; field?: string };
export type Asked = { line: number | null; name: string | null; id: string | null; refusal?: Refusal };
export const no = (key: TranslationKey, field?: string, status: 409 | 422 = 422, vars?: Record<string, string | number>): Refusal => ({ key, field, status, vars });

const PAGE = 100;
/** A division is shown whole, so that a class can be ticked at once. */
const PAGE_OF_DIVISION = 300;
/** Lines written together, well inside a transaction's five seconds. */
const CHUNK = 25;
const MAX_LINES = 2000;

/** One writer of a student's numbers at a time in a college: the lock an admission takes, so that no number is given twice. */
export async function lockNumbers(tx: Tx, schoolId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`college-seats:${schoolId}`}))`;
}

/** A student of the college, one who has left among them: credits of last year still wait for a number. */
export async function studentHere(client: Tx, schoolId: string, id: string) {
  const s = await client.membership.findFirst({ where: { id, schoolId, role: "STUDENT", status: { not: "REMOVED" } }, select: { id: true, userId: true, leftAt: true, studentCode: true, user: { select: { name: true, preferredName: true, birthdate: true } } } });
  if (!s) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  return s;
}

/* ------------------------------------------------------------ the lists */

const LISTED = {
  id: true,
  studentCode: true,
  status: true,
  leftAt: true,
  user: { select: { name: true, preferredName: true } },
  pupilRecord: { select: { prn: true, apaarId: true, abcId: true } },
  academicSeat: { select: { prn: true, programmeId: true, divisionId: true } },
  enrollments: { where: { status: "ACTIVE" }, select: { classId: true, rollNumber: true } },
  universityRegistration: true,
} as const;

export type ListQuery = { programmeId?: string; divisionId?: string; q?: string; page?: number };

/** The college's students with what both lists show of each, cut by programme, division and search; `leftToo` with those who have left. */
export async function listedStudents(schoolId: string, query: ListQuery, leftToo = false) {
  const [rows, programmes, divisions] = await Promise.all([
    db.membership.findMany({ where: { schoolId, role: "STUDENT", ...(leftToo ? { status: { not: "REMOVED" } } : { status: "ACTIVE", leftAt: null }) }, orderBy: [{ user: { name: "asc" } }, { id: "asc" }], select: LISTED }),
    db.programme.findMany({ where: { schoolId }, orderBy: { code: "asc" }, select: { id: true, code: true, archivedAt: true } }),
    db.division.findMany({ where: { schoolId }, select: { id: true, classId: true, programmeId: true, class: { select: { name: true } } } }),
  ]);
  const codeOf = new Map(programmes.map((p) => [p.id, p.code]));
  const divisionOf = new Map(divisions.map((d) => [d.id, d]));
  // Those somebody studies in now: a division of a year gone by has nobody left to choose.
  const inUse = new Set(rows.flatMap((m) => m.academicSeat?.divisionId ?? []));
  const find = query.q?.trim().toLowerCase() ?? "";
  const students = rows
    .map((m) => {
      const division = m.academicSeat?.divisionId ? divisionOf.get(m.academicSeat.divisionId) : undefined;
      return {
        studentMembershipId: m.id,
        name: nameOf(m.user),
        studentCode: m.studentCode,
        programmeId: m.academicSeat?.programmeId ?? null,
        divisionId: division?.id ?? null,
        programmeCode: codeOf.get(m.academicSeat?.programmeId ?? "") ?? null,
        divisionName: division?.class.name ?? null,
        rollNumber: m.enrollments.find((e) => e.classId === division?.classId)?.rollNumber ?? null,
        prn: m.pupilRecord?.prn || m.academicSeat?.prn || null,
        apaarId: m.pupilRecord?.apaarId || null,
        abcId: m.pupilRecord?.abcId || null,
        left: m.leftAt !== null,
        here: m.leftAt === null && m.status === "ACTIVE",
        registration: m.universityRegistration,
      };
    })
    .filter((s) => (!query.programmeId || s.programmeId === query.programmeId) && (!query.divisionId || s.divisionId === query.divisionId) && (!find || [s.name, s.studentCode, s.prn].some((x) => x?.toLowerCase().includes(find))));
  if (query.divisionId) students.sort((a, b) => (a.rollNumber ?? Infinity) - (b.rollNumber ?? Infinity) || 0);
  return {
    students,
    programmes: programmes.filter((p) => p.archivedAt === null || p.id === query.programmeId).map(({ id, code }) => ({ id, code })),
    divisions: divisions.filter((d) => inUse.has(d.id) || d.id === query.divisionId).map((d) => ({ id: d.id, name: d.class.name, programmeId: d.programmeId })).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })),
  };
}
export type ListedStudent = Awaited<ReturnType<typeof listedStudents>>["students"][number];

export function pageOf<T>(all: readonly T[], query: ListQuery): { rows: T[]; total: number; page: number; pages: number } {
  const size = query.divisionId ? PAGE_OF_DIVISION : PAGE;
  const pages = Math.max(1, Math.ceil(all.length / size));
  const page = Math.min(query.page ?? 1, pages);
  return { rows: all.slice((page - 1) * size, page * size), total: all.length, page, pages };
}
export const placeOf = (s: ListedStudent) => ({ studentMembershipId: s.studentMembershipId, name: s.name, studentCode: s.studentCode, programmeCode: s.programmeCode, divisionName: s.divisionName, rollNumber: s.rollNumber, prn: s.prn });

/** GET /api/v1/admin/records/numbers: the students on the roll and which of the two numbers each lacks, and whose credits failed for want of one. */
export async function numbersList(ctx: ActiveContext, query: ListQuery & { show?: "MISSING" | "FAILED" | "ALL" }): Promise<StudentNumbersList> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL"]);
  const [{ students, programmes, divisions }, pushes] = await Promise.all([listedStudents(c.schoolId, query, true), db.creditPush.groupBy({ by: ["studentMembershipId"], where: { schoolId: c.schoolId, status: "FAILED" }, _count: true })]);
  const failed = new Map(pushes.map((p) => [p.studentMembershipId, p._count]));
  const here = students.filter((s) => s.here);
  const show = query.show ?? "MISSING";
  const shown = show === "FAILED" ? students.filter((s) => failed.has(s.studentMembershipId)) : show === "ALL" ? here : here.filter((s) => !s.apaarId || !s.abcId);
  const { rows, ...paged } = pageOf(shown, query);
  return {
    counts: { students: here.length, noApaar: here.filter((s) => !s.apaarId).length, noAbc: here.filter((s) => !s.abcId).length, creditsFailed: students.filter((s) => failed.has(s.studentMembershipId)).length },
    rows: rows.map((s) => ({ ...placeOf(s), apaarId: s.apaarId, abcId: s.abcId, left: s.left, creditsFailed: failed.get(s.studentMembershipId) ?? 0 })),
    ...paged,
    canEdit: c.role === "ADMIN",
    programmes,
    divisions,
  };
}

/* ------------------------------------------------------------ on the record */

function readOtherProgramme(raw: string | null | undefined): OtherProgramme | null {
  const parsed = otherProgrammeSchema.safeParse(readJson<unknown>(raw, null));
  return parsed.success ? parsed.data : null;
}

/** What a college student's record says of the numbers, the registration and the second programme. Who may ask is the caller's to have settled (pupil-records.ts). */
export async function collegeNumbersOf(schoolId: string, studentMembershipId: string, role: string): Promise<CollegeNumbers> {
  const [record, seat, registration, on] = await Promise.all([
    db.pupilRecord.findUnique({ where: { studentMembershipId }, select: { prn: true, apaarId: true, abcId: true, otherProgrammeJson: true } }),
    db.studentProgramme.findUnique({ where: { studentMembershipId }, select: { prn: true } }),
    db.universityRegistration.findUnique({ where: { studentMembershipId } }),
    isModuleOn(schoolId, "ACADEMICS"),
  ]);
  const prn = record?.prn || seat?.prn || null;
  return { prn, apaarId: record?.apaarId || null, abcId: record?.abcId || null, otherProgramme: readOtherProgramme(record?.otherProgrammeJson), university: registrationView(registration, prn), canEdit: role === "ADMIN" && on };
}

/* ------------------------------------------------------------ the two numbers */

/** A number as it is typed or pasted, without the spaces and dashes a card or a sheet puts into it. */
const digitsOf = (typed: string) => typed.replace(/[\s-]+/g, "");
const TWELVE = /^\d{12}$/;
type Field = "apaarId" | "abcId";
const FIELDS: readonly Field[] = ["apaarId", "abcId"];
const TAKEN = { apaarId: "collegeOffice.numbersApaarTaken", abcId: "collegeOffice.numbersAbcTaken" } as const;
const SHAPE = { apaarId: "collegeOffice.numbersApaarShape", abcId: "collegeOffice.numbersAbcShape" } as const;

type Wanted = { studentMembershipId: string; line: number | null; apaarId?: string | null; abcId?: string | null };
type Done = { name: string; studentCode: string | null; apaarId: string | null; abcId: string | null; changed: Field[]; /** The person's own earlier records that give a number up to this one. */ from: { id: string; field: Field }[]; creditsBack: number; refusal?: Refusal };

/** What these lines would do, on what stands now. One student's number may be corrected; for a class blanks are filled and no more. */
async function decide(client: Tx, schoolId: string, wanted: readonly Wanted[], correct: boolean): Promise<Map<string, Done>> {
  const ids = wanted.map((w) => w.studentMembershipId);
  const asked = (f: Field) => wanted.flatMap((w) => (w[f] ? [w[f]!] : []));
  const [students, holders, failed] = await Promise.all([
    client.membership.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, studentCode: true, userId: true, user: { select: { name: true, preferredName: true, birthdate: true } }, pupilRecord: { select: { apaarId: true, abcId: true } } } }),
    client.pupilRecord.findMany({ where: { schoolId, OR: [{ apaarId: { in: asked("apaarId") } }, { abcId: { in: asked("abcId") } }] }, select: { studentMembershipId: true, apaarId: true, abcId: true, student: { select: { ...PERSON, user: { select: { name: true, preferredName: true, birthdate: true } } } } } }),
    client.creditPush.groupBy({ by: ["studentMembershipId"], where: { schoolId, studentMembershipId: { in: ids }, status: "FAILED" }, _count: true }),
  ]);
  const of = new Map(students.map((s) => [s.id, s]));
  const back = new Map(failed.map((f) => [f.studentMembershipId, f._count]));
  const out = new Map<string, Done>();
  for (const w of wanted) {
    const s = of.get(w.studentMembershipId);
    if (!s) continue;
    const done: Done = { name: nameOf(s.user), studentCode: s.studentCode, apaarId: s.pupilRecord?.apaarId || null, abcId: s.pupilRecord?.abcId || null, changed: [], from: [], creditsBack: 0 };
    for (const f of FIELDS) {
      const value = w[f];
      if (value === undefined || value === done[f] || done.refusal) continue;
      const others = value ? holders.filter((h) => h[f] === value && h.studentMembershipId !== s.id) : [];
      const holder = others.find((h) => !samePerson(h.student, s));
      if (holder) done.refusal = no(TAKEN[f], f, 409, { name: nameOf(holder.student.user) });
      else if (!correct && done[f]) done.refusal = no("collegeOffice.numbersOtherOnRecord", f, 409);
      else {
        done[f] = value;
        done.changed.push(f);
        done.from.push(...others.map((h) => ({ id: h.studentMembershipId, field: f })));
      }
    }
    if (!done.refusal && done.changed.includes("apaarId") && done.apaarId) done.creditsBack = back.get(s.id) ?? 0;
    out.set(s.id, done);
  }
  return out;
}

async function put(tx: Tx, c: { schoolId: string; userId: string }, id: string, d: Done): Promise<void> {
  for (const from of new Set(d.from.map((x) => x.id))) await giveUpNumbers(tx, c, from, id, d.from.filter((x) => x.id === from).map((x) => x.field));
  const data = { ...Object.fromEntries(d.changed.map((f) => [f, d[f]])), updatedByUserId: c.userId };
  await tx.pupilRecord.upsert({ where: { studentMembershipId: id }, create: { schoolId: c.schoolId, studentMembershipId: id, ...data }, update: data });
  // Credits not sent yet go under the number as it now stands, and those that failed wait to be sent again.
  if (d.changed.includes("apaarId")) await tx.creditPush.updateMany({ where: { schoolId: c.schoolId, studentMembershipId: id, status: { in: ["PENDING", "FAILED"] } }, data: { apaarId: d.apaarId, ...(d.apaarId ? { status: "PENDING", error: null } : {}) } });
  // Which numbers, and never the numbers.
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "pupilRecord.numbers", targetType: "Membership", targetId: id, meta: { fields: d.changed, creditsBack: d.creditsBack } }, tx);
}

/** POST /api/v1/admin/records/numbers/{membershipId}: one student's numbers and second programme, added, corrected or taken back. */
export async function saveStudentNumbers(ctx: ActiveContext, studentMembershipId: string, input: StudentNumbersSave): Promise<CollegeNumbers> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  await studentHere(db, c.schoolId, studentMembershipId);
  const wanted: Wanted = { studentMembershipId, line: null };
  for (const f of FIELDS) {
    if (input[f] === undefined) continue;
    const typed = digitsOf(input[f]);
    // A page left open sends both numbers as it read them: what was not touched there is not written, nor judged again.
    if (input.was && typed === digitsOf(input.was[f] ?? "")) continue;
    if (typed && !TWELVE.test(typed)) throw new RuleRefusal(SHAPE[f], 422, undefined, f);
    wanted[f] = typed || null;
  }
  const other = input.otherProgramme;
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockNumbers(tx, c.schoolId);
    if (input.was && FIELDS.some((f) => wanted[f] !== undefined)) {
      const stands = await tx.pupilRecord.findUnique({ where: { studentMembershipId }, select: { apaarId: true, abcId: true } });
      const unseen = FIELDS.find((f) => wanted[f] !== undefined && (stands?.[f] || null) !== (input.was![f] || null) && (stands?.[f] || null) !== wanted[f]);
      if (unseen) throw new RuleRefusal("collegeOffice.uniChangedSince", 409, undefined, unseen);
    }
    const done = (await decide(tx, c.schoolId, [wanted], true)).get(studentMembershipId)!;
    if (done.refusal) throw new RuleRefusal(done.refusal.key, done.refusal.status, done.refusal.vars, done.refusal.field);
    if (done.changed.length) await put(tx, c, studentMembershipId, done);
    if (other === undefined) return;
    const stored = (await tx.pupilRecord.findUnique({ where: { studentMembershipId }, select: { otherProgrammeJson: true } }))?.otherProgrammeJson ?? null;
    const was = readOtherProgramme(stored);
    const same = was !== null && other !== null && was.name === other.name && was.institution === other.institution && was.mode === other.mode;
    // The day the hours were seen is of that programme: named anew, it is seen again.
    const hoursClearOn = other?.hoursClear ? ((same && was.hoursClearOn) || todayKey(c.timeZone)) : null;
    if (other === null ? stored === null : same && was.hoursClearOn === hoursClearOn) return;
    const otherProgrammeJson = other === null ? null : writeJson({ name: other.name, institution: other.institution, mode: other.mode, hoursClearOn, byUserId: c.userId });
    const data = { otherProgrammeJson, updatedByUserId: c.userId };
    await tx.pupilRecord.upsert({ where: { studentMembershipId }, create: { schoolId: c.schoolId, studentMembershipId, ...data }, update: data });
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "pupilRecord.otherProgramme", targetType: "Membership", targetId: studentMembershipId, meta: { takenBack: other === null } }, tx);
  });
  return collegeNumbersOf(c.schoolId, studentMembershipId, c.role);
}

/* ------------------------------------------------------------ a class pasted */

export type SheetLine = { line: number; key: string; cells: string[] };
/** The lines of a paste: a heading (a first line with no digit in it) and empty lines are passed over. */
export function linesOf(text: string): SheetLine[] {
  // Cells copied out of a spreadsheet stand apart by tabs; a file read here, by commas.
  const { records, lineNumbers } = text.includes("\t") ? { records: text.split(/\r?\n/).map((l) => l.split("\t")), lineNumbers: [] } : parseCsvRecords(text);
  const lines = records
    .map((raw, i) => ({ line: lineNumbers[i] ?? i + 1, cells: raw.map((x) => x.trim().replace(/^'/, "").trim()) }))
    .filter((l) => l.cells.some(Boolean))
    .filter((l, i) => i > 0 || /\d/.test(l.cells.join("")))
    .map(({ line, cells: [key = "", ...cells] }) => ({ line, key, cells }));
  if (!lines.length) throw new RuleRefusal("collegeOffice.sheetEmpty", 422, undefined, "text");
  if (lines.length > MAX_LINES) throw new RuleRefusal("collegeOffice.sheetTooLong", 422, { max: MAX_LINES }, "text");
  return lines;
}

/**
 * Whom each line means: a roll number of the division chosen, a PRN or a college code. A line that means nobody, or that
 * could mean two students, is refused; so are all the lines that mean one student twice.
 */
export async function whoIs(schoolId: string, lines: readonly SheetLine[], divisionId?: string): Promise<Asked[]> {
  const division = divisionId ? await db.division.findFirst({ where: { id: divisionId, schoolId }, select: { classId: true } }) : null;
  if (divisionId && !division) throw new RuleRefusal("academics.refuseUnknownDivision", 422, undefined, "divisionId");
  const keys = [...new Set(lines.flatMap((l) => (l.key ? [l.key] : [])))];
  const prn = { in: keys, mode: "insensitive" as const };
  const student = { status: { not: "REMOVED" } };
  const [rolls, codes, records, seats] = await Promise.all([
    division ? db.enrollment.findMany({ where: { classId: division.classId, status: "ACTIVE", rollNumber: { not: null } }, select: { studentMembershipId: true, rollNumber: true } }) : [],
    db.membership.findMany({ where: { schoolId, role: "STUDENT", ...student, studentCode: { in: keys, mode: "insensitive" } }, select: { id: true, studentCode: true } }),
    db.pupilRecord.findMany({ where: { schoolId, prn, student }, select: { studentMembershipId: true, prn: true } }),
    db.studentProgramme.findMany({ where: { schoolId, prn, student }, select: { studentMembershipId: true, prn: true } }),
  ]);
  const by = new Map<string, Set<string>>();
  const add = (key: string, id: string) => void by.set(key.toLowerCase(), (by.get(key.toLowerCase()) ?? new Set<string>()).add(id));
  for (const r of rolls) add(String(r.rollNumber), r.studentMembershipId);
  for (const m of codes) add(m.studentCode!, m.id);
  for (const r of [...records, ...seats]) add(r.prn!, r.studentMembershipId);
  const found = lines.map((l) => [...(by.get((/^0+\d+$/.test(l.key) && !by.has(l.key.toLowerCase()) ? String(Number(l.key)) : l.key).toLowerCase()) ?? [])]);
  const names = new Map((await db.membership.findMany({ where: { schoolId, id: { in: [...new Set(found.flat())] } }, select: { id: true, user: { select: { name: true, preferredName: true } } } })).map((m) => [m.id, nameOf(m.user)]));
  const linesFor = new Map<string, number[]>();
  found.forEach((ids, i) => ids.length === 1 && linesFor.set(ids[0]!, [...(linesFor.get(ids[0]!) ?? []), lines[i]!.line]));
  return lines.map((l, i): Asked => {
    const key = l.key.slice(0, 40);
    const [id, second] = found[i]!;
    const at = { line: l.line, id: id ?? null, name: id && !second ? (names.get(id) ?? null) : null };
    if (!l.key) return { ...at, refusal: no("collegeOffice.numbersNoKey") };
    // A line typed with spaces is one part, and its first part is not the whole of it.
    const oneCell = !l.cells.length && /\S[\s;|]+\S/.test(l.key);
    if (!id) return { ...at, refusal: no(oneCell ? "collegeOffice.numbersNotParted" : !divisionId && /^\d{1,4}$/.test(l.key) ? "collegeOffice.numbersPickDivision" : "collegeOffice.numbersNobody", undefined, 422, { key }) };
    if (second) return { ...at, id: null, refusal: no("collegeOffice.numbersTwoMeant", undefined, 409, { key }) };
    const twice = linesFor.get(id)!;
    return twice.length > 1 ? { ...at, refusal: no("collegeOffice.numbersTwice", undefined, 409, { lines: twice.join(", ") }) } : at;
  });
}

/** The lines on which one number stands more than once: nobody can say which is right, so each of them is refused. */
export function sharedLines(values: readonly (string | null | undefined)[], lines: readonly SheetLine[]): Map<number, string> {
  const at = new Map<string, number[]>();
  values.forEach((v, i) => v && at.set(v.toLowerCase(), [...(at.get(v.toLowerCase()) ?? []), i]));
  return new Map([...at.values()].filter((xs) => xs.length > 1).flatMap((xs) => xs.map((i) => [i, xs.map((x) => lines[x]!.line).join(", ")] as const)));
}

/** POST /api/v1/admin/records/numbers: the numbers of a class pasted. `preview` writes nothing and shows every line, the clashes first. */
export async function pasteStudentNumbers(ctx: ActiveContext, input: { text: string; divisionId?: string; preview?: boolean }): Promise<StudentLinesResult> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const t = await getT();
  const lines = linesOf(input.text);
  const asked = await whoIs(c.schoolId, lines, input.divisionId);
  const typed = lines.map((l) => ({ apaarId: digitsOf(l.cells[0] ?? ""), abcId: digitsOf(l.cells[1] ?? "") }));
  const shared = FIELDS.map((f) => sharedLines(typed.map((x) => x[f]), lines));
  asked.forEach((a, i) => {
    if (a.refusal) return;
    const bad = FIELDS.find((f) => typed[i]![f] && !TWELVE.test(typed[i]![f]));
    const both = shared.map((s) => s.get(i)).find(Boolean);
    if (bad) a.refusal = no(SHAPE[bad]);
    else if (both) a.refusal = no("collegeOffice.numbersShared", undefined, 409, { lines: both });
    else if (!typed[i]!.apaarId && !typed[i]!.abcId) a.refusal = no("collegeOffice.numbersNone");
  });
  const wanted = asked.flatMap((a, i): Wanted[] => (a.refusal || !a.id ? [] : [{ studentMembershipId: a.id, line: a.line, ...(typed[i]!.apaarId ? { apaarId: typed[i]!.apaarId } : {}), ...(typed[i]!.abcId ? { abcId: typed[i]!.abcId } : {}) }]));
  const done = new Map<string, Done>();
  if (input.preview) for (const [id, d] of await decide(db, c.schoolId, wanted, false)) done.set(id, d);
  else
    for (let i = 0; i < wanted.length; i += CHUNK) {
      const part = await db.$tenantTransaction(async (raw) => {
        const tx = raw as Tx;
        await lockNumbers(tx, c.schoolId);
        const decided = await decide(tx, c.schoolId, wanted.slice(i, i + CHUNK), false);
        for (const [id, d] of decided) if (!d.refusal && d.changed.length) await put(tx, c, id, d);
        return decided;
      });
      for (const [id, d] of part) done.set(id, d);
    }
  return resultOf(t, input.preview === true, asked, wanted, (w) => {
    const d = done.get(w.studentMembershipId)!;
    return { refusal: d.refusal, changed: d.changed.length > 0, name: d.name, studentCode: d.studentCode, says: { apaarId: d.apaarId, abcId: d.abcId, creditsBack: d.creditsBack } };
  });
}

/** The answer of a paste or a step: what changes, line by line, and what is refused with its reason, in the order of the lines. */
export function resultOf<W extends { studentMembershipId: string; line: number | null }>(t: (key: TranslationKey, vars?: Record<string, string | number>) => string, preview: boolean, asked: readonly Asked[], wanted: readonly W[], of: (w: W) => { refusal?: Refusal; changed: boolean; name: string; studentCode: string | null; says: Partial<StudentLinesResult["lines"][number]> }): StudentLinesResult {
  const out: StudentLinesResult = { preview, changed: 0, unchanged: 0, lines: [], refused: asked.flatMap((a) => (a.refusal ? [{ line: a.line, studentMembershipId: a.id, name: a.name, reason: t(a.refusal.key, a.refusal.vars) }] : [])) };
  for (const w of wanted) {
    const d = of(w);
    if (d.refusal) out.refused.push({ line: w.line, studentMembershipId: w.studentMembershipId, name: d.name, reason: t(d.refusal.key, d.refusal.vars) });
    else if (!d.changed) out.unchanged += 1;
    else {
      out.changed += 1;
      out.lines.push({ line: w.line, studentMembershipId: w.studentMembershipId, name: d.name, studentCode: d.studentCode, ...d.says });
    }
  }
  out.refused.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  return out;
}
