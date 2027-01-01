import "server-only";
import { z } from "zod";
import { eResourceNameKey, eResourceSaveSchema, eResourceSchema, isbnForms, isbn13, normaliseIsbn, type AntiRaggingRoundSave, type EResourceView, type HostelMedical, type ReadingRoomYear } from "@edulink/contracts";
import { Prisma } from "@prisma/client";
import { db } from "./db";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { audit } from "./audit";
import { parseCsvRecords } from "./csv";
import { addDaysToKey, formatDateKey, formatMonthKey, isDateKey, todayKey } from "./dates";
import { currentAcademicYear } from "./academic-year";
import { purchaseSpend } from "./accounts";
import { dateToDay } from "./fees";
import { collegeZone, onRolls, rollOf, sessionsOf, staffDay, staffOf, teachersOfYear } from "./on-the-rolls";
import { consume } from "./rate-limit";
import { campusDesk, collegeDesk, startYearOfKey, yearKeyOf, type Desk } from "./college-office";
import { removeRound, ROUND, roundView, writeRound, type Round } from "./squad-rounds";
import { assertUnchanged, BOOK_CATEGORY, HELD, HELD_BOOK, libraryVersion, PRESENT_MEMBER, runningJournal } from "./library";
import { usedIn, visitsOf } from "./reading-room";
import { assertCollege } from "./modules";
import { readJsonArray, writeJson } from "./json";
import { toCsv } from "./csv";
import { getLocale, getT } from "./i18n/server";
import type { ExportFile } from "./export-file";
import { bedFits, hostelDoctor, liveAllotmentWhere, settleExpulsions } from "./hostel";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";

/**
 * THE LIBRARY, THE HOSTEL AND THE BUS AT A COLLEGE (4 October 2026). The
 * three modules carry over whole (library.ts, hostel.ts, transport.ts); a
 * college changes what each handles, not how, and every difference is a
 * setting on the module's row or a column with a default:
 *
 * LIBRARY — faculty and college students borrow on their own terms
 * (LibrarySettings faculty… / collegeStudent… columns, read by library.ts);
 * the book bank gives a scholarship holder `bookBankExtra` more books;
 * periodicals are titles of category PERIODICAL; e-resources (N-LIST,
 * DELNET, e-journals) are links whose opens through the app are counted;
 * a publisher's ISBN list is imported in bulk; `libraryTable(year)` is the
 * criterion-4 numbers for the IQAC builder.
 *
 * HOSTEL — an adult boarder's leave needs no guardian's consent (hostel.ts
 * asks whether the boarder counts as under eighteen: under-eighteen.ts); the
 * curfew and whether night-outs are allowed
 * are the hostel's rules; a room change ends one bed and takes another in one
 * transaction; the mess is billed monthly to the ledger (college-fees.ts);
 * the anti-ragging squad's rounds are logged; `hostelTable(year)` is
 * occupancy and discipline for criterion 5.
 *
 * TRANSPORT — a route may be a LOOP (a campus shuttle: no roster, trips
 * without boardings, transport.ts refuses both), staff may hold seats, and a
 * route's fee per term is raised on the riders' ledgers (college-fees.ts).
 *
 * THE ACADEMIC CALENDAR the university publishes is pasted in as the
 * calendar's own entries (Holiday rows of kind HOLIDAY, EXAM or EVENT).
 *
 * AT A SCHOOL TOO (owner-batch-item5, 27 Oct 2026): the e-resources (their list,
 * an open, a link added), a publisher's ISBN list and a boarder's room change are
 * as useful to a school with the module on, so they go through `campusDesk` and
 * their doors carry no `kinds`. What stays a college's — the borrowing terms for
 * faculty and the book bank, the criterion 4 and 5 tables, the anti-ragging
 * squad, a hostel's college rules, a route as a loop, the university's calendar —
 * still goes through `collegeDesk`, and its doors say `kinds: COLLEGE_KINDS`, so
 * the gate answers a school 404 before any of this runs (role-gate.ts).
 */

const LIBRARY_DESK: readonly Role[] = ["LIBRARIAN", "ADMIN"];
const LIBRARY_READ: readonly Role[] = ["LIBRARIAN", "ADMIN", "PRINCIPAL", "IQAC"];
const HOSTEL_DESK: readonly Role[] = ["WARDEN", "ADMIN"];
const HOSTEL_READ: readonly Role[] = ["WARDEN", "ADMIN", "PRINCIPAL", "IQAC"];
/** Who reads the e-resources and opens one: the desk's readers and every member who studies or teaches (a school's TEACHER too, owner-batch-item5). */
const ERESOURCE_READ: readonly Role[] = [...LIBRARY_READ, "STUDENT", "TEACHER", "FACULTY", "HOD"];

/** The academic year a "2026-27" key names, as a day range; the current one when none is named. */
async function yearRange(schoolId: string, key?: string): Promise<{ key: string; from: Date; to: Date }> {
  if (key) {
    const y = startYearOfKey(key);
    const row = await db.academicYear.findFirst({ where: { schoolId, startDate: { gte: new Date(Date.UTC(y, 0, 1)), lt: new Date(Date.UTC(y + 1, 0, 1)) } }, select: { startDate: true, endDate: true } });
    if (row) return { key, from: row.startDate, to: row.endDate };
    return { key, from: new Date(Date.UTC(y, 5, 1)), to: new Date(Date.UTC(y + 1, 4, 31, 23, 59, 59)) };
  }
  const cur = await currentAcademicYear(schoolId);
  if (cur) return { key: yearKeyOf(cur.startDate), from: cur.startDate, to: cur.endDate };
  const now = new Date();
  const y = now.getUTCMonth() >= 5 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return { key: `${y}-${String((y + 1) % 100).padStart(2, "0")}`, from: new Date(Date.UTC(y, 5, 1)), to: new Date(Date.UTC(y + 1, 4, 31, 23, 59, 59)) };
}

/* -------------------------------------------------------------------------- */
/* Library                                                                     */
/* -------------------------------------------------------------------------- */

export async function collegeLibrarySettings(ctx: ActiveContext) {
  const d = await collegeDesk(ctx, LIBRARY_READ, "LIBRARY");
  const row = await db.librarySettings.findUnique({ where: { schoolId: d.schoolId }, select: { facultyLimit: true, facultyLoanDays: true, collegeStudentLimit: true, collegeStudentLoanDays: true, bookBankExtra: true } });
  return row ?? { facultyLimit: 10, facultyLoanDays: 90, collegeStudentLimit: 4, collegeStudentLoanDays: 15, bookBankExtra: 2 };
}

export async function saveCollegeLibrarySettings(ctx: ActiveContext, input: { facultyLimit: number; facultyLoanDays: number; collegeStudentLimit: number; collegeStudentLoanDays: number; bookBankExtra: number }) {
  const d = await collegeDesk(ctx, ["ADMIN"], "LIBRARY");
  await db.librarySettings.upsert({ where: { schoolId: d.schoolId }, create: { schoolId: d.schoolId, ...input, updatedByUserId: d.userId }, update: { ...input, updatedByUserId: d.userId } });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "library.collegeSettings", targetType: "School", targetId: d.schoolId, meta: { ...input } });
  return collegeLibrarySettings(ctx);
}

type EResourceSave = Pick<z.infer<typeof eResourceSaveSchema>, "name" | "url" | "kind"> & Partial<z.infer<typeof eResourceSaveSchema>>;
type ERow = { id: string; name: string; url: string; kind: string; clicks: number; active: boolean; memberNumber: string | null; validFrom: string | null; validUntil: string | null; costPaise: number | null; termsBeforeJson: string | null };
const termSchema = eResourceSchema.shape.membership.unwrap().shape.before.element;
const termsBefore = (raw: string | null) => readJsonArray<unknown>(raw).flatMap((t) => { const read = termSchema.safeParse(t); return read.success ? [read.data] : []; });
const termVersion = (r: ERow) => libraryVersion(r.url, r.kind, r.memberNumber, r.validFrom, r.validUntil, r.costPaise, r.termsBeforeJson);

/** A membership renewed ahead still runs: the earlier term that covers today, and what comes after it. */
function runsNow(before: z.infer<typeof termSchema>[], r: ERow, today: string): NonNullable<EResourceView["membership"]>["runs"] {
  const at = r.validFrom && r.validUntil && r.validFrom > today ? before.findIndex((x) => x.validFrom <= today && x.validUntil >= today) : -1;
  if (at < 0) return undefined;
  const until = before[at]!.validUntil;
  const later = [...before.slice(at + 1), { validFrom: r.validFrom!, validUntil: r.validUntil! }];
  let end = until;
  for (const x of later) if (x.validFrom === addDaysToKey(end, 1)) end = x.validUntil;
  return end > until ? { until, renewedUntil: end, againFrom: null } : { until, renewedUntil: null, againFrom: later[0]!.validFrom };
}

/** `today` for the readers the college's membership is shown to (CAMPUS-29): its number and its cost are not a reader's. */
function eView(r: ERow, today: string | null): EResourceView {
  const base = { id: r.id, name: r.name, url: r.url, kind: r.kind as EResourceView["kind"], clicks: r.clicks, active: r.active };
  if (today === null) return base;
  const before = termsBefore(r.termsBeforeJson);
  const runs = runsNow(before, r, today);
  const standing = runs ? "RUNNING" : r.validFrom && r.validFrom > today ? "COMING" : r.validUntil && r.validUntil < today ? "ENDED" : r.validFrom && r.validUntil ? "RUNNING" : "NOT_SAID";
  return { ...base, membership: { memberNumber: r.memberNumber, validFrom: r.validFrom, validUntil: r.validUntil, costPaise: r.costPaise, standing, ...(runs ? { runs } : {}), before, version: termVersion(r) } };
}

/** The e-resources: every member of the college (or school) reads the list; the desk sees the counts too, and at a college the membership. */
export async function listEResources(ctx: ActiveContext): Promise<{ items: EResourceView[] }> {
  const d = await campusDesk(ctx, ERESOURCE_READ, "LIBRARY");
  const desk = LIBRARY_READ.includes(d.role);
  const [rows, today] = await Promise.all([db.libraryEResource.findMany({ where: { schoolId: d.schoolId, ...(desk ? {} : { active: true }) }, orderBy: [{ name: "asc" }, { id: "asc" }] }), desk && d.college ? collegeZone(d.schoolId).then((zone) => todayKey(zone)) : null]);
  return { items: rows.map((r) => eView(r, today)) };
}

/**
 * Add an e-resource, or correct one: the name is the key, compared in any capitals or spacing (qb-C, QB-12: the
 * `nameKey` column, unique per school), so "zz diksha" or "ZZ  DIKSHA" corrects "ZZ DIKSHA"'s link and kind and
 * keeps the name as it was first written. Two adds of one name at once: the unique key decides, and the loser's
 * upsert is retried once as the correction it now is.
 *
 * THE COLLEGE'S MEMBERSHIP (CAMPUS-29): what a form or a phone does not send stays as it was. A renewal puts the term
 * before among the earlier ones with its cost, and starts after it ended, so a second press writes nothing twice.
 */
export async function saveEResource(ctx: ActiveContext, input: EResourceSave): Promise<EResourceView> {
  const d = await campusDesk(ctx, LIBRARY_DESK, "LIBRARY");
  if (!input.url.startsWith("https://")) throw new AccessError("collegeOffice.refuseUrl");
  const about = (["memberNumber", "validFrom", "validUntil", "costPaise"] as const).filter((k) => input[k] !== undefined);
  if (about.length || input.renew || input.takeBack) await assertCollege(d.schoolId);
  const name = input.name.trim().replace(/\s+/g, " ");
  const where = { schoolId_nameKey: { schoolId: d.schoolId, nameKey: eResourceNameKey(name) } };
  const write = () =>
    db.$tenantTransaction(async (raw) => {
      const tx = raw as typeof db;
      const before = await tx.libraryEResource.findUnique({ where, select: { id: true } });
      if (before) await tx.$queryRaw`SELECT 1 FROM "LibraryEResource" WHERE "id" = ${before.id} FOR UPDATE`;
      const now = before ? await tx.libraryEResource.findUnique({ where: { id: before.id } }) : null;
      const term = membershipAfter(now, input);
      const data = { url: input.url.trim(), kind: input.kind, ...term };
      if (!now) return tx.libraryEResource.create({ data: { schoolId: d.schoolId, name, nameKey: where.schoolId_nameKey.nameKey, ...data } });
      if (termVersion({ ...now, ...data }) !== termVersion(now)) assertUnchanged(input.version, termVersion(now));
      return tx.libraryEResource.update({ where: { id: now.id }, data: { ...data, active: true } });
    });
  const row = await write().catch((e: unknown) => {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return write();
    throw e;
  });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "library.eresource", targetType: "LibraryEResource", targetId: row.id, meta: { kind: input.kind, ...(about.length ? { fields: about.join(", ") } : {}), ...(input.renew ? { renewed: true } : {}), ...(input.takeBack ? { renewalTakenBack: true } : {}) } });
  return eView(row, d.college ? todayKey(await collegeZone(d.schoolId)) : null);
}

/** The membership's columns after a save; empty where the save says nothing of it. */
function membershipAfter(now: ERow | null, input: EResourceSave): Partial<Pick<ERow, "memberNumber" | "validFrom" | "validUntil" | "costPaise" | "termsBeforeJson">> {
  const before = termsBefore(now?.termsBeforeJson ?? null);
  if (input.takeBack) {
    const last = before.at(-1);
    if (!last) throw new RuleRefusal("library.refuseNoTermBefore", 409);
    return { memberNumber: last.memberNumber ?? null, validFrom: last.validFrom, validUntil: last.validUntil, costPaise: last.costPaise ?? null, termsBeforeJson: before.length > 1 ? writeJson(before.slice(0, -1)) : null };
  }
  const next = {
    ...(input.memberNumber !== undefined ? { memberNumber: input.memberNumber || null } : {}),
    ...(input.validFrom !== undefined ? { validFrom: input.validFrom } : {}),
    ...(input.validUntil !== undefined ? { validUntil: input.validUntil } : {}),
    ...(input.costPaise !== undefined ? { costPaise: input.costPaise } : {}),
  };
  const [from, until] = [next.validFrom !== undefined ? next.validFrom : (now?.validFrom ?? null), next.validUntil !== undefined ? next.validUntil : (now?.validUntil ?? null)];
  if (from && until && until < from) throw new RuleRefusal("library.refuseTermDays", 422, undefined, "validUntil");
  if (!input.renew) {
    // The days are corrected, not renewed: they still start after the membership before ended, so no year's cost is counted twice.
    const last = before.at(-1);
    if (last && (next.validFrom !== undefined || next.validUntil !== undefined) && (!from || !until || from <= last.validUntil)) throw new RuleRefusal("library.refuseRenewDays", 422, { date: formatDateKey(last.validUntil, { day: "2-digit", month: "2-digit", year: "numeric" }) }, "validFrom");
    return next;
  }
  if (now && now.validFrom === from && now.validUntil === until && before.length) return next;
  if (!now?.validFrom || !now.validUntil) throw new RuleRefusal("library.refuseRenewNoTerm", 409, undefined, "renew");
  if (!from || !until || from <= now.validUntil) throw new RuleRefusal("library.refuseRenewDays", 422, { date: formatDateKey(now.validUntil, { day: "2-digit", month: "2-digit", year: "numeric" }) }, "validFrom");
  const ended = { ...(now.memberNumber ? { memberNumber: now.memberNumber } : {}), validFrom: now.validFrom, validUntil: now.validUntil, ...(now.costPaise !== null ? { costPaise: now.costPaise } : {}) };
  // The number is most often the same one; the cost never is, so it is empty until typed.
  return { costPaise: null, ...next, termsBeforeJson: writeJson([...before, ended]) };
}

const OPEN_COUNTED_EVERY_MS = 24 * 60 * 60 * 1000;

/**
 * Opening an e-resource through the app: its link back to follow, and one more on its count — once a person a
 * resource a day (TA-507), so a loop of opens or a link clicked from another site cannot make the library's
 * NAAC 4.2 figure whatever anyone likes. The day is a window of the shared limiter's own, keyed by the person.
 */
export async function openEResource(ctx: ActiveContext, id: string) {
  const d = await campusDesk(ctx, ERESOURCE_READ, "LIBRARY");
  const row = await db.libraryEResource.findFirst({ where: { id, schoolId: d.schoolId, active: true }, select: { id: true, url: true, clicks: true } });
  if (!row) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  if (!(await consume(`eresource-open:${d.userId}:${row.id}`, 1, OPEN_COUNTED_EVERY_MS)).allowed) return { url: row.url, clicks: row.clicks };
  const updated = await db.libraryEResource.update({ where: { id: row.id }, data: { clicks: { increment: 1 } }, select: { url: true, clicks: true } });
  return updated;
}

/**
 * A publisher's ISBN list, pasted: one book a line — the ISBN first, then
 * the title, author, publisher and year, by commas or tabs. A title already
 * catalogued under the ISBN is left alone; an ISBN whose check digit fails is
 * named back. Copies are added at the desk as the books arrive.
 */
export async function importIsbnList(ctx: ActiveContext, text: string): Promise<{ added: number; already: number; invalid: string[] }> {
  const d = await campusDesk(ctx, LIBRARY_DESK, "LIBRARY");
  const { records } = parseCsvRecords(text.replace(/\t/g, ","));
  const invalid: string[] = [];
  const rows: { isbn: string; title: string; author: string; publisher: string; year: number | null }[] = [];
  for (const cells of records) {
    const [rawIsbn = "", title = "", author = "", publisher = "", year = ""] = cells.map((c) => c.trim());
    if (!rawIsbn) continue;
    const checked = normaliseIsbn(rawIsbn);
    if (!checked) {
      if (/\d/.test(rawIsbn)) invalid.push(rawIsbn.slice(0, 20));
      continue;
    }
    const isbn = isbn13(checked);
    const y = Number.parseInt(year, 10);
    rows.push({ isbn, title: (title || isbn).slice(0, 200), author: author.slice(0, 120), publisher: publisher.slice(0, 120), year: Number.isFinite(y) && y > 1400 && y < 2100 ? y : null });
  }
  // qb-C (QB-13): a book is one title whichever ISBN the list prints. Each line is read as its ISBN-13 and a title
  // already catalogued under either form (the desk's own add keeps an ISBN-10 as typed) is left alone; a book twice
  // in the list is added once. What is new is stored under its ISBN-13.
  const known = new Set((rows.length ? await db.libraryTitle.findMany({ where: { schoolId: d.schoolId, isbn: { in: [...new Set(rows.flatMap((r) => isbnForms(r.isbn)))] } }, select: { isbn: true } }) : []).map((t) => isbn13(t.isbn!)));
  const fresh: typeof rows = [];
  for (const r of rows) {
    if (known.has(r.isbn)) continue;
    known.add(r.isbn);
    fresh.push(r);
  }
  const created = fresh.length ? await db.libraryTitle.createMany({ data: fresh.map((r) => ({ ...r, schoolId: d.schoolId })), skipDuplicates: true }) : { count: 0 };
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "library.isbnImport", targetType: "School", targetId: d.schoolId, meta: { added: created.count, already: rows.length - created.count, invalid: invalid.length } });
  return { added: created.count, already: rows.length - created.count, invalid };
}

/**
 * What the desk says after an ISBN list (qb-C, QB-11): "1 title added" and "3 titles added" (a One and a Many key, as
 * the dictionaries do for counts), the ISBNs whose check digit failed named after it. Both forms that paste a list
 * — the school's catalogue and a college's campus page — answer with it.
 */
export function isbnImportSentence(r: { added: number; already: number; invalid: string[] }): { key: TranslationKey; vars: Record<string, string | number> } {
  const one = r.added === 1;
  const vars = { added: r.added, already: r.already };
  if (!r.invalid.length) return { key: one ? "campusForms.isbnAddedOne" : "campusForms.isbnAddedMany", vars };
  return { key: one ? "campusForms.isbnAddedOneNamed" : "campusForms.isbnAddedManyNamed", vars: { ...vars, list: r.invalid.slice(0, 20).join(", ") } };
}

/** Whether the year asked for is the one running (or none was asked), and whether it has begun. */
async function yearAsked(schoolId: string, r: { key: string; from: Date }, year?: string) {
  return { current: !year || (await yearRange(schoolId)).key === r.key, begun: r.from <= new Date() };
}

/**
 * THE LIBRARY'S CRITERION-4 NUMBERS for a year (NAAC 4.2; the AICTE norms):
 * the titles held (a catalogued book with no copy is not one) and their copies,
 * which are books alone (library.ts HELD_BOOK), the periodicals taken, theses and
 * bound volumes apart, e-resources and their opens, the year's issues, present members, issues per student, and the year's library spend (by
 * the heads on its bills, accounts.ts purchaseSpend). For the IQAC builder; plain reads.
 *
 * WHAT IS NOT KEPT OF A PAST YEAR IS NULL IN `kept` (CAMPUS-26). The catalogue and the members are today's: nothing
 * says what was held or who had a card on a day gone by. A past year's loans are divided by that year's students
 * (on-the-rolls.ts). The older fields stay numbers, today's, for a phone or a program that reads them as numbers.
 */
export async function libraryTable(schoolId: string, year?: string) {
  const r = await yearRange(schoolId, year);
  const { current, begun } = await yearAsked(schoolId, r, year);
  const inYear = { schoolId, issuedAt: { gte: r.from, lte: r.to } };
  const [firstDay, lastDay] = [dateToDay(r.from), dateToDay(r.to)];
  const [titles, copies, periodicals, theses, boundVolumes, eRows, issues, members, studentIssues, today, lentYet, spend, visits, received] = await Promise.all([
    db.libraryTitle.count({ where: { schoolId, ...HELD_BOOK } }),
    db.libraryCopy.count({ where: { schoolId, ...HELD, title: BOOK_CATEGORY } }),
    db.libraryTitle.count({ where: { schoolId, ...runningJournal(todayKey(await collegeZone(schoolId))) } }),
    db.libraryTitle.count({ where: { schoolId, category: "THESIS", copies: { some: HELD } } }),
    // A year's bound issues are a volume each, under one title or under many.
    db.libraryCopy.count({ where: { schoolId, ...HELD, title: { category: "BOUND_VOLUME" } } }),
    db.libraryEResource.findMany({ where: { schoolId, active: true }, select: { clicks: true, validFrom: true, costPaise: true, termsBeforeJson: true } }),
    db.libraryIssue.count({ where: inYear }),
    db.libraryMember.count({ where: { schoolId, ...PRESENT_MEMBER } }),
    db.libraryIssue.count({ where: { ...inYear, member: { kind: { in: ["PUPIL", "STUDENT_COLLEGE"] } } } }),
    db.membership.count({ where: { schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null } }),
    db.libraryIssue.findFirst({ where: { schoolId, issuedAt: { lte: r.to } }, select: { id: true } }),
    purchaseSpend(schoolId, firstDay, lastDay),
    visitsOf(schoolId, firstDay, lastDay),
    db.libraryCopy.groupBy({ by: ["schoolId"], where: { schoolId, receivedOn: { not: null } }, _count: { _all: true } }).then(async (dated) => (dated.length ? db.libraryCopy.count({ where: { schoolId, receivedOn: { gte: firstDay, lte: lastDay } } }) : null)),
  ]);
  const costs = eRows.flatMap((e) => [{ validFrom: e.validFrom, costPaise: e.costPaise }, ...termsBefore(e.termsBeforeJson)]).filter((m) => m.validFrom && m.validFrom >= firstDay && m.validFrom <= lastDay && typeof m.costPaise === "number");
  const room = usedIn(visits.rows);
  const eResourceClicks = eRows.reduce((a, e) => a + e.clicks, 0);
  // A year before the first loan ever recorded here has no loans on record, which is not the same as none.
  const students = current ? today : begun && lentYet ? await studentsInYear(schoolId, startYearOfKey(r.key)) : 0;
  const issuesPerStudent = students > 0 ? Math.round((studentIssues / students) * 100) / 100 : null;
  return {
    academicYear: r.key,
    titles,
    copies,
    periodicals,
    eResources: eRows.length,
    eResourceClicks,
    issues,
    members,
    issuesPerStudent: issuesPerStudent ?? 0,
    expenditurePaise: spend.libraryPaise ?? 0,
    unheadedPaise: spend.unheadedPaise,
    kept: {
      titles: current ? titles : null,
      copies: current ? copies : null,
      periodicals: current ? periodicals : null,
      theses: current ? theses : null,
      boundVolumes: current ? boundVolumes : null,
      eResources: current ? eRows.length : null,
      eResourceClicks: current ? eResourceClicks : null,
      members: current ? members : null,
      issuesPerStudent: current ? (issuesPerStudent ?? 0) : issuesPerStudent,
      expenditurePaise: spend.libraryPaise,
    },
    // A year that ended before the register's first visit has none on record, which is not the same as none.
    readingRoom: visits.recordedFrom && visits.recordedFrom <= lastDay ? { visits: room.visits, days: room.days, readersADay: room.readersADay } : null,
    eResourceCostPaise: costs.length ? costs.reduce((n, m) => n + m.costPaise!, 0) : null,
    copiesReceived: received,
  };
}

/** The students on the rolls in a year's teaching session, as the councils' returns count them. */
async function studentsInYear(schoolId: string, year: number): Promise<number> {
  const session = (await sessionsOf(schoolId, [year])).get(year)!.session;
  return (await rollOf(schoolId, await collegeZone(schoolId))).filter((s) => onRolls(s, session)).length;
}

/** The years a yearly table can be opened for: those the college keeps that have begun, the newest five, as "2023-24". */
export async function tableYears(schoolId: string): Promise<string[]> {
  const rows = await db.academicYear.findMany({ where: { schoolId, startDate: { lte: new Date() } }, orderBy: { startDate: "desc" }, take: 5, select: { startDate: true } });
  return [...new Set(rows.map((y) => yearKeyOf(y.startDate)))];
}

export async function libraryTableFor(ctx: ActiveContext, year?: string) {
  const d = await collegeDesk(ctx, LIBRARY_READ, "LIBRARY");
  return libraryTable(d.schoolId, year);
}

/**
 * THE READING ROOM'S YEAR (CAMPUS-15): visits, the days with one, and the different readers of such a day on average, by
 * month; beside the students on the rolls and the full-time teachers of that year, as the accreditation of colleges asks
 * for the readers a day out of all of them. Counts alone: whose visit it was stays with the desk's own day page.
 */
export async function readingRoomYear(ctx: ActiveContext, year?: string): Promise<ReadingRoomYear> {
  const d = await collegeDesk(ctx, LIBRARY_READ, "LIBRARY");
  const r = await yearRange(d.schoolId, year);
  const [from, to] = [dateToDay(r.from), dateToDay(r.to)];
  const zone = await collegeZone(d.schoolId);
  const [{ rows, recordedFrom }, students, teachers] = await Promise.all([visitsOf(d.schoolId, from, to), studentsInYear(d.schoolId, startYearOfKey(r.key)), staffOf(d.schoolId, ["FACULTY", "HOD"], zone).then((people) => teachersOfYear(people, startYearOfKey(r.key)).length)]);
  const whole = usedIn(rows);
  const people = students + teachers;
  const readers = usedIn(rows.filter((v) => ["STUDENT", "FACULTY", "HOD"].includes(v.role)));
  // The year's average over the days the room was used, not over the days a teacher or a student alone came.
  const aDay = whole.days ? readers.daysReaders / whole.days : null;
  const last = [to, todayKey(zone)].sort()[0]!.slice(0, 7);
  const months: string[] = [];
  for (let [y, m] = from.split("-").map(Number) as [number, number]; `${y}-${String(m).padStart(2, "0")}` <= last; [y, m] = m === 12 ? [y + 1, 1] : [y, m + 1]) months.push(`${y}-${String(m).padStart(2, "0")}`);
  const line = (list: typeof rows) => { const { visits, days, readersADay, studentVisits, staffVisits } = usedIn(list); return { visits, days, readersADay, studentVisits, staffVisits }; };
  return {
    academicYear: r.key,
    ...line(rows),
    recordedFrom,
    students: students || null,
    teachers: teachers || null,
    percentADay: aDay !== null && people > 0 ? Math.round((aDay / people) * 1000) / 10 : null,
    months: months.map((month) => ({ month, ...line(rows.filter((v) => v.dayKey.startsWith(month))) })),
  };
}

/** The same as a file, a line a month and the year last. Audited. */
export async function readingRoomYearFile(ctx: ActiveContext, year?: string): Promise<ExportFile> {
  const [table, t, locale] = await Promise.all([readingRoomYear(ctx, year), getT(), getLocale()]);
  const heads = [t("readingRoom.colMonth"), t("readingRoom.colVisits"), t("readingRoom.colDays"), t("readingRoom.colReadersADay"), t("readingRoom.colStudentVisits"), t("readingRoom.colStaffVisits")];
  const cells = (name: string, m: Omit<ReadingRoomYear["months"][number], "month">) => [name, m.visits, m.days, m.readersADay ?? "", m.studentVisits, m.staffVisits];
  const rows = [...table.months.map((m) => cells(formatMonthKey(m.month, locale), m)), cells(table.academicYear, table)];
  await audit({ schoolId: ctx.schoolId!, actorUserId: ctx.user.id, action: "library.readingRoom.export", targetType: "School", targetId: ctx.schoolId!, meta: { year: table.academicYear } });
  return { filename: `reading-room-${table.academicYear}.csv`, csv: `\uFEFF${toCsv(rows.map((c) => Object.fromEntries(heads.map((h, i) => [h, c[i]]))), heads)}` };
}

/* -------------------------------------------------------------------------- */
/* Hostel                                                                      */
/* -------------------------------------------------------------------------- */

/** The hostel's rules at a college: the curfew, night-outs, the mess's monthly charge, and the doctor it calls (left as it is where none is sent). */
export async function saveHostelRules(ctx: ActiveContext, hostelId: string, input: { curfewMinute: number; nightOutAllowed: boolean; messMonthlyPaise: number; medical?: HostelMedical | null }) {
  const d = await collegeDesk(ctx, ["ADMIN"], "HOSTEL");
  const h = await db.hostel.findFirst({ where: { id: hostelId, schoolId: d.schoolId }, select: { id: true } });
  if (!h) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  const { medical, ...rules } = input;
  const { medicalJson, ...row } = await db.hostel.update({ where: { id: h.id }, data: { ...rules, ...(medical === undefined ? {} : { medicalJson: medical && JSON.stringify(medical) }) }, select: { id: true, curfewMinute: true, nightOutAllowed: true, messMonthlyPaise: true, medicalJson: true } });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "hostel.rules", targetType: "Hostel", targetId: h.id, meta: { ...rules, ...(medical === undefined ? {} : { doctor: medical !== null }) } });
  return { ...row, medical: hostelDoctor(medicalJson) };
}

/**
 * A boarder moves to another bed (or another hostel): the bed held is given
 * up today and the new one taken from today, in one transaction, with the
 * hostel fee's demand carried over. The new bed must be free; the unique keys
 * decide two moves at once.
 *
 * THE REFUSALS (qb-C, QB-14; QA-54's rule): a person allowed here asking for
 * what cannot be is a RuleRefusal about the `bed` box, not a 403 — a bed the
 * room does not have is 422, a bed somebody holds is 409. Two moves of one
 * place at once: the first ends the place, the second finds it ended inside
 * its own transaction (a conditional end, not a bare update) or meets the
 * pupil's key, and is told 409 that the boarder has just been moved — the
 * same as a press of an old page after the move, rather than "not found".
 */
export async function changeRoom(ctx: ActiveContext, input: { allotmentId: string; roomId: string; bed: number; confirmed?: boolean }): Promise<{ allotmentId: string }> {
  const d = await campusDesk(ctx, HOSTEL_DESK, "HOSTEL");
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: d.schoolId }, select: { timezone: true } });
  const today = todayKey(timezone);
  // A place whose expulsion has taken effect is no longer live (A3-S-15): it cannot move.
  const a = await db.hostelAllotment.findFirst({ where: { id: input.allotmentId, schoolId: d.schoolId, ...liveAllotmentWhere(today) }, select: { id: true, membershipId: true, roomId: true, bed: true, feeDemandId: true, room: { select: { hostelId: true } } } });
  if (!a) {
    if (await justMoved(d.schoolId, input.allotmentId, today)) throw justMovedRefusal();
    throw new AccessError("hostel.refuseNoAllotment", "NOT_FOUND");
  }
  const room = await db.hostelRoom.findFirst({ where: { id: input.roomId, schoolId: d.schoolId }, select: { id: true, beds: true, hostelId: true, hostel: { select: { kind: true } } } });
  if (!room) throw new AccessError("hostel.refuseNoRoom", "NOT_FOUND");
  if (input.bed > room.beds) throw new RuleRefusal("hostel.refuseNoSuchBed", 422, { beds: room.beds }, "bed");
  if (room.id === a.roomId && input.bed === a.bed) return { allotmentId: a.id };
  const bedKey = `${room.id}:${input.bed}`;
  // A bed a live place holds is refused before the transaction; the unique key still decides two moves into one bed.
  if (await db.hostelAllotment.findFirst({ where: { schoolId: d.schoolId, activeBedKey: bedKey, ...liveAllotmentWhere(today) }, select: { id: true } })) throw new RuleRefusal("hostel.refuseBedTaken", 409, undefined, "bed");
  // Into another hostel, the student's record and who that hostel is for are compared as when a bed is given (EXTRA-P09).
  const fitConfirmed = room.hostelId !== a.room.hostelId && (await bedFits(d.schoolId, a.membershipId, room.hostel, input.confirmed === true));
  try {
    const id = await db.$tenantTransaction(async (raw) => {
      const tx = raw as typeof db;
      // The bed asked for may still be held by a place whose expulsion has taken effect: written ended first.
      await settleExpulsions(tx, d.schoolId, today);
      // Ended only while still live: a move that got here first has ended it, and this one is told so.
      const ended = await tx.hostelAllotment.updateMany({ where: { id: a.id, schoolId: d.schoolId, status: "ACTIVE" }, data: { status: "ENDED", toDate: today, activePupilKey: null, activeBedKey: null, endedByUserId: d.userId } });
      if (ended.count !== 1) throw justMovedRefusal();
      const created = await tx.hostelAllotment.create({ data: { schoolId: d.schoolId, membershipId: a.membershipId, roomId: room.id, bed: input.bed, fromDate: today, status: "ACTIVE", activePupilKey: a.membershipId, activeBedKey: bedKey, feeDemandId: a.feeDemandId, allottedByUserId: d.userId }, select: { id: true } });
      // What stands against the place moves with the boarder (TA-050, TA-557): a proposal still asked and an
      // expulsion approved for a day ahead end the new place on that day, and leave not yet back in is read on it.
      await tx.hostelExpulsion.updateMany({ where: { schoolId: d.schoolId, allotmentId: a.id, status: "ASKED" }, data: { allotmentId: created.id, openKey: created.id } });
      await tx.hostelExpulsion.updateMany({ where: { schoolId: d.schoolId, allotmentId: a.id, status: "APPROVED", effectiveOn: { gt: today } }, data: { allotmentId: created.id } });
      await tx.hostelLeave.updateMany({ where: { schoolId: d.schoolId, allotmentId: a.id, inAt: null, status: { in: ["AWAITING_CONSENT", "PENDING", "APPROVED"] } }, data: { allotmentId: created.id } });
      return created.id;
    });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "hostel.roomChange", targetType: "HostelAllotment", targetId: id, meta: { from: a.id, roomId: room.id, bed: input.bed, ...(fitConfirmed ? { fitConfirmed: true } : {}) } });
    return { allotmentId: id };
  } catch (error) {
    if (error instanceof AccessError || error instanceof RuleRefusal) throw error;
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // The pupil's key: another move of this boarder holds it now. Any other key is the bed.
      const target = JSON.stringify(error.meta?.target ?? "");
      if (target.includes("activePupilKey")) throw justMovedRefusal();
      throw new RuleRefusal("hostel.refuseBedTaken", 409, undefined, "bed");
    }
    throw error;
  }
}

const justMovedRefusal = () => new RuleRefusal("campusForms.refuseJustMoved", 409, undefined, "bed");

/** A place ended today by a room change whose boarder holds a live place now: the move a second press is about has just been made. */
async function justMoved(schoolId: string, allotmentId: string, today: string): Promise<boolean> {
  const old = await db.hostelAllotment.findFirst({ where: { id: allotmentId, schoolId, status: "ENDED", toDate: today }, select: { membershipId: true } });
  if (!old) return false;
  return (await db.hostelAllotment.count({ where: { schoolId, membershipId: old.membershipId, ...liveAllotmentWhere(today), fromDate: today } })) > 0;
}

/** The newest 200 rounds. The office and the principal read the rounds of every place; the warden and the quality cell those of a hostel, as what was found on the campus is no business of the hostel's desk. */
export async function listSquadRounds(ctx: ActiveContext) {
  const d = await collegeDesk(ctx, HOSTEL_READ, "HOSTEL");
  const where = { schoolId: d.schoolId, ...(d.role === "ADMIN" || d.role === "PRINCIPAL" ? {} : { OR: [{ hostelId: { not: null } }, { loggedByUserId: d.userId }] }) };
  const [rows, total] = await Promise.all([db.hostelSquadRound.findMany({ where, orderBy: [{ at: "desc" }, { id: "desc" }], take: 200, select: ROUND }), db.hostelSquadRound.count({ where })]);
  return { items: rows.map((r) => deskRound(r, d)), total };
}
/** Whether the reader reads what every round's note says: not the hostel's desk nor the quality cell, as it may be about the warden or name a student. */
const readsRoundNotes = (role: string): boolean => role === "ADMIN" || role === "PRINCIPAL";
// Empty and not left out: a phone installed before asks for a note, and would show the warden no round at all.
const deskRound = (r: Round, d: Desk) => ({ note: "", ...roundView(r, d, readsRoundNotes(d.role)), hostelId: r.hostelId ?? "" });

/** A round of the anti-ragging squad, logged or corrected by the hostel's desk; one that found something tells the office, the principal and the committee (squad-rounds.ts). */
export async function logSquadRound(ctx: ActiveContext, input: AntiRaggingRoundSave) {
  const d = await collegeDesk(ctx, HOSTEL_DESK, "HOSTEL");
  return deskRound(await writeRound(d, input), d);
}

export async function removeSquadRound(ctx: ActiveContext, id: string): Promise<void> {
  await removeRound(await collegeDesk(ctx, HOSTEL_DESK, "HOSTEL"), id);
}

/**
 * THE HOSTEL'S CRITERION-5 NUMBERS for a year: hostels, beds, beds held now
 * and the occupancy, boarders over the year, incidents tagged to a hostel,
 * the squad's rounds of a hostel (not those of the campus) and those flagged, and late returns. Plain reads.
 *
 * `kept` is the strength on ONE NAMED DAY (CAMPUS-26): today for the year running, 31 December for a past one, the day
 * the higher-education survey counts the staff on (staffDay). The beds held then are read from the allotments, which
 * carry their days. How many hostels and beds there were is not kept, and nor is a day before the first allotment.
 */
export async function hostelTable(schoolId: string, year?: string) {
  const r = await yearRange(schoolId, year);
  const { current, begun } = await yearAsked(schoolId, r, year);
  const fromKey = r.from.toISOString().slice(0, 10);
  const toKey = r.to.toISOString().slice(0, 10);
  const today = todayKey((await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata");
  const onKey = current ? today : begun ? staffDay(startYearOfKey(r.key), today) : null;
  const [hostels, rooms, occupied, boarders, incidents, rounds, flagged, late, heldThen, firstBed] = await Promise.all([
    db.hostel.count({ where: { schoolId } }),
    db.hostelRoom.findMany({ where: { schoolId, kind: { not: "SICK_BAY" } }, select: { beds: true } }),
    db.hostelAllotment.count({ where: { schoolId, ...liveAllotmentWhere(today) } }),
    db.hostelAllotment.findMany({ where: { schoolId, fromDate: { lte: toKey }, OR: [{ toDate: null }, { toDate: { gte: fromKey } }] }, select: { membershipId: true }, distinct: ["membershipId"] }),
    db.incident.count({ where: { schoolId, hostelId: { not: null }, occurredAt: { gte: r.from, lte: r.to } } }),
    db.hostelSquadRound.count({ where: { schoolId, hostelId: { not: null }, at: { gte: r.from, lte: r.to } } }),
    db.hostelSquadRound.count({ where: { schoolId, hostelId: { not: null }, flagged: true, at: { gte: r.from, lte: r.to } } }),
    db.hostelLeave.count({ where: { schoolId, late: true, fromAt: { gte: r.from, lte: r.to } } }),
    // A place is given up on its last day, as a move to another bed writes it, so that day is the new bed's alone.
    onKey ? db.hostelAllotment.count({ where: { schoolId, fromDate: { lte: onKey }, OR: [{ toDate: null }, { toDate: { gt: onKey } }], expulsions: { none: { status: "APPROVED", effectiveOn: { lte: onKey } } } } }) : 0,
    db.hostelAllotment.findFirst({ where: { schoolId }, orderBy: { fromDate: "asc" }, select: { fromDate: true } }),
  ]);
  const beds = rooms.reduce((a, x) => a + x.beds, 0);
  const occupancyPercent = beds > 0 ? Math.round((occupied / beds) * 1000) / 10 : 0;
  const then = onKey && firstBed && firstBed.fromDate <= onKey ? heldThen : null;
  return { academicYear: r.key, hostels, beds, occupied, occupancyPercent, boarders: boarders.length, incidents, squadRounds: rounds, flaggedRounds: flagged, lateReturns: late, kept: current ? { onKey, hostels, beds, occupied, occupancyPercent } : { onKey, hostels: null, beds: null, occupied: then, occupancyPercent: null } };
}

export async function hostelTableFor(ctx: ActiveContext, year?: string) {
  const d = await collegeDesk(ctx, HOSTEL_READ, "HOSTEL");
  return hostelTable(d.schoolId, year);
}

/* -------------------------------------------------------------------------- */
/* Transport                                                                   */
/* -------------------------------------------------------------------------- */

/** A route at a college: a fixed route with a roster or a campus loop, and its fee per term. */
export async function saveRouteCollege(ctx: ActiveContext, routeId: string, input: { kind: "FIXED" | "LOOP"; feePerTermPaise: number }) {
  const d = await collegeDesk(ctx, ["ADMIN"], "TRANSPORT");
  const route = await db.transportRoute.findFirst({ where: { id: routeId, schoolId: d.schoolId }, select: { id: true } });
  if (!route) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  if (input.kind === "LOOP" && (await db.transportAllotment.count({ where: { routeId: route.id, toDateKey: null, student: { leftAt: null } } })) > 0) throw new AccessError("collegeOffice.refuseLoopHasRiders");
  const row = await db.transportRoute.update({ where: { id: route.id }, data: { kind: input.kind, feePerTermPaise: input.kind === "LOOP" ? 0 : input.feePerTermPaise }, select: { id: true, kind: true, feePerTermPaise: true } });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "transport.routeCollege", targetType: "TransportRoute", targetId: route.id, meta: { ...input } });
  return row;
}

/* -------------------------------------------------------------------------- */
/* The university's calendar                                                   */
/* -------------------------------------------------------------------------- */

const CALENDAR_KINDS = ["HOLIDAY", "EXAM", "EVENT"] as const;

/**
 * The academic calendar the university publishes, pasted: one entry a line —
 * the first day, the last day (blank for one day), the kind (HOLIDAY, EXAM or
 * EVENT) and the name. An entry already on the calendar with the same first
 * day and name is left alone, so the same sheet pasted twice adds nothing.
 */
export async function importCalendar(ctx: ActiveContext, text: string): Promise<{ added: number; already: number; refused: { line: number; reason: string }[] }> {
  const d = await collegeDesk(ctx, ["ADMIN"]);
  const year = await currentAcademicYear(d.schoolId);
  const { records, lineNumbers } = parseCsvRecords(text.replace(/\t/g, ","));
  const refused: { line: number; reason: string }[] = [];
  let added = 0;
  let already = 0;
  for (const [i, cells] of records.entries()) {
    const line = lineNumbers[i] ?? i + 1;
    const [from = "", to = "", kindRaw = "", name = ""] = cells.map((c) => c.trim());
    if (!from && !name) continue;
    if (i === 0 && !isDateKey(from)) continue; // the heading row
    const kind = kindRaw.toUpperCase();
    if (!isDateKey(from) || (to && (!isDateKey(to) || to < from))) {
      refused.push({ line, reason: "date" });
      continue;
    }
    if (!(CALENDAR_KINDS as readonly string[]).includes(kind)) {
      refused.push({ line, reason: "kind" });
      continue;
    }
    if (name.length < 2) {
      refused.push({ line, reason: "name" });
      continue;
    }
    const exists = await db.holiday.findFirst({ where: { schoolId: d.schoolId, startDateKey: from, name: name.slice(0, 120) }, select: { id: true } });
    if (exists) {
      already += 1;
      continue;
    }
    await db.holiday.create({ data: { schoolId: d.schoolId, academicYearId: year?.id ?? null, name: name.slice(0, 120), startDateKey: from, endDateKey: to || from, kind, note: null } });
    added += 1;
  }
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "calendar.import", targetType: "School", targetId: d.schoolId, meta: { added, already, refused: refused.length } });
  return { added, already, refused };
}
