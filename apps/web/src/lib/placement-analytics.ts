import "server-only";
import { PLACEMENT_SECTORS, PROGRAMME_LEVELS, SALARY_BANDS, salaryBandOf, type PlacementTable, type SalaryBand } from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { readJson } from "./json";
import { toCsvValue } from "./csv";
import { dateKeyInZone } from "./dates";
import { schoolZone } from "./school-zone";
import { BATCH_SEAT, batchStudents, divisionsOf, finalResults, passingYear } from "./placement-record";
import { NBA_COUNTING } from "./module-file-headings";
import { isInternshipOffer, median, offerKindOf, yearlyPayOf } from "./placement-rules";
import { cellOf, listDrives, placementOn, placementSettings } from "./placement";
import { streamsOf } from "./streams";
import type { ActiveContext } from "./session";

/**
 * THE PLACEMENT TABLE (4 October 2026): the same rows in the three shapes the
 * filings ask for — NBA's placement index over three years (X placed, Y
 * higher studies, Z entrepreneurs, N the batch's final-year students:
 * (X + Y + Z) / N), NIRF's graduation outcome (the median salary of the
 * placed, with the companies and their counts), and the cell's own rates by
 * programme, category, salary band and sector. Computed on read, always.
 *
 * WHO COUNTS. N is the batch (src/lib/placement-record.ts `batchStudents`).
 * X is a student holding a JOB offer (placement-rules.ts: an internship is on
 * its own line, an offer nobody marked counts and is reported) that was made and not declined (whether or
 * not the student pressed "accept" in the app; colleges record offers the
 * day they are made). Y is a student going for higher studies who is not
 * placed, Z one starting up who is neither — each student counts once, so
 * the index never passes 1. A student's package is their best offer. A graduate
 * who went on to another course of this college is going for higher studies,
 * whether or not anybody said so.
 *
 * THE SEASON ROW (PlacementSeason) is the table as the cell PUBLISHED it —
 * a stored copy with one writer (`publishSeason`) and a data:audit check
 * (`seasonDrift`).
 *
 * Read by the IQAC builder (`placementTable`, `placementTables`) and the
 * operator (`placementSummary`): plain reads, the caller has bound the person.
 */

/** `only.programmeIds`: the table of those programmes' students alone, as a paper for one council needs it. */
export async function placementTable(schoolId: string, batchYear: number, only?: { programmeIds: readonly string[] }): Promise<PlacementTable> {
  return (await batchTable(schoolId, batchYear, only)).table;
}

/** The table with the highest package among the job offers, which the college's website and the accreditation sheet print. */
export async function batchTable(schoolId: string, batchYear: number, only?: { programmeIds: readonly string[] }) {
  const students = await batchStudents(schoolId, batchYear);
  return tableOf(batchYear, only ? students.filter((s) => s.programmeId !== null && only.programmeIds.includes(s.programmeId)) : students);
}

type BatchStudent = Awaited<ReturnType<typeof batchStudents>>[number];

/** The levels in the order the ranking lists them, a level nobody recorded last. */
const levelPlace = (level: string) => (PROGRAMME_LEVELS as readonly string[]).indexOf(level) + (level ? 0 : 100);

/** The table of the students given: a whole batch, one programme's, or those of a batch who passed. */
async function tableOf(batchYear: number, students: readonly BatchStudent[]): Promise<{ table: PlacementTable; highestRupees: number | null; /** Each student placed, with the best yearly pay among their offers (null: no pay is written). */ placed: Map<string, number | null> }> {
  const ids = students.map((s) => s.id);
  const [everyProfile, everyOffer] = await Promise.all([
    ids.length ? db.placementProfile.findMany({ where: { studentMembershipId: { in: ids } }, select: { studentMembershipId: true, higherStudies: true, entrepreneur: true, updatedAt: true } }) : [],
    ids.length
      ? db.offer.findMany({ where: { studentMembershipId: { in: ids }, declinedAt: null }, select: { studentMembershipId: true, packageRupees: true, kind: true, createdAt: true, drive: { select: { companyId: true, company: { select: { name: true, sectors: true } } } } } })
      : [],
  ]);
  const studentOf = new Map(students.map((s) => [s.id, s]));
  const wentOn = (id: string) => studentOf.get(id)!.wentOnHere !== null;
  // Of a student of two courses here, what was written down in this course's own time.
  const ofThisCourse = (id: string, day: Date) => (studentOf.get(id)!.wentOnHere === null || day < studentOf.get(id)!.wentOnHere!) && (studentOf.get(id)!.cameFromHere === null || day >= studentOf.get(id)!.cameFromHere!);
  const profiles = everyProfile.filter((p) => ofThisCourse(p.studentMembershipId, p.updatedAt));
  const standing = everyOffer.filter((o) => ofThisCourse(o.studentMembershipId, o.createdAt));
  const offers = standing.filter((o) => !isInternshipOffer(o));
  const internships = standing.filter(isInternshipOffer);
  const unmarked = offers.filter((o) => offerKindOf(o.kind) === null);
  const best = new Map<string, number>();
  for (const o of offers) {
    const pay = yearlyPayOf(o);
    if (pay !== null) best.set(o.studentMembershipId, Math.max(best.get(o.studentMembershipId) ?? 0, pay));
  }
  const placedIds = new Set(offers.map((o) => o.studentMembershipId));
  const profileOf = new Map(profiles.map((p) => [p.studentMembershipId, p]));
  const higherIds = new Set<string>();
  let entrepreneurs = 0;
  for (const id of ids) {
    if (placedIds.has(id)) continue;
    const p = profileOf.get(id);
    if (p?.higherStudies || wentOn(id)) higherIds.add(id);
    else if (p?.entrepreneur) entrepreneurs += 1;
  }
  const higherStudies = higherIds.size;
  const N = ids.length;
  const X = placedIds.size;

  const byCompanyMap = new Map<string, number[]>();
  const companyOffers = new Map<string, number>();
  for (const o of offers) {
    const pay = yearlyPayOf(o);
    companyOffers.set(o.drive.company.name, (companyOffers.get(o.drive.company.name) ?? 0) + 1);
    byCompanyMap.set(o.drive.company.name, [...(byCompanyMap.get(o.drive.company.name) ?? []), ...(pay === null ? [] : [pay])]);
  }
  const byCompany = [...byCompanyMap.entries()].map(([company, pkgs]) => ({ company, offers: companyOffers.get(company) ?? 0, medianRupees: median(pkgs) })).sort((a, b) => b.offers - a.offers || a.company.localeCompare(b.company));

  const progMap = new Map<string, { programmeName: string; finalYear: number; placed: number }>();
  const catMap = new Map<string, { finalYear: number; placed: number }>();
  for (const s of students) {
    const pk = s.programmeId ?? "";
    const p = progMap.get(pk) ?? { programmeName: s.programmeName ?? "", finalYear: 0, placed: 0 };
    p.finalYear += 1;
    if (placedIds.has(s.id)) p.placed += 1;
    progMap.set(pk, p);
    const ck = s.category ?? "";
    const c = catMap.get(ck) ?? { finalYear: 0, placed: 0 };
    c.finalYear += 1;
    if (placedIds.has(s.id)) c.placed += 1;
    catMap.set(ck, c);
  }

  const bandCount = new Map<SalaryBand, number>(SALARY_BANDS.map((b) => [b, 0]));
  for (const pkg of best.values()) bandCount.set(salaryBandOf(pkg), (bandCount.get(salaryBandOf(pkg)) ?? 0) + 1);

  const sectorCompanies = new Map<string, Set<string>>();
  const sectorOffers = new Map<string, number>();
  for (const o of offers) {
    const sectors = readJson<string[]>(o.drive.company.sectors, []).filter((x) => (PLACEMENT_SECTORS as readonly string[]).includes(x));
    for (const sector of sectors.length ? sectors : ["OTHER"]) {
      sectorCompanies.set(sector, (sectorCompanies.get(sector) ?? new Set()).add(o.drive.companyId));
      sectorOffers.set(sector, (sectorOffers.get(sector) ?? 0) + 1);
    }
  }

  // Level and length together: a three-year degree and a four-year one are never one line, nor a course of 6 months and
  // one of 12, both of which have one year begun. Twelve months and one year are the same length, whichever was typed.
  const courseIds = [...new Set(students.flatMap((s) => s.programmeId ?? []))];
  const monthsOf = new Map((courseIds.length ? await db.programme.findMany({ where: { id: { in: courseIds } }, select: { id: true, months: true } }) : []).map((p) => [p.id, p.months]));
  const length = (s: BatchStudent) => (s.programmeId ? monthsOf.get(s.programmeId) : null) ?? (s.durationYears ?? 0) * 12;
  const groups = new Map<string, BatchStudent[]>();
  for (const s of students) groups.set(`${s.level ?? ""}|${length(s)}`, [...(groups.get(`${s.level ?? ""}|${length(s)}`) ?? []), s]);
  const byLevel = [...groups.values()]
    .map((of) => {
      const here = new Set(of.map((s) => s.id));
      const count = (list: readonly { studentMembershipId: string }[]) => list.filter((o) => here.has(o.studentMembershipId)).length;
      return {
        level: of[0]!.level ?? "",
        durationYears: of[0]!.durationYears ?? 0,
        ...(length(of[0]!) % 12 ? { months: length(of[0]!) } : {}),
        finalYear: of.length,
        placed: of.filter((s) => placedIds.has(s.id)).length,
        higherStudies: of.filter((s) => higherIds.has(s.id)).length,
        medianSalaryRupees: median(of.flatMap((s) => best.get(s.id) ?? [])),
        internshipOffers: count(internships),
        unmarkedOffers: count(unmarked),
      };
    })
    .sort((a, b) => levelPlace(a.level) - levelPlace(b.level) || (a.months ?? a.durationYears * 12) - (b.months ?? b.durationYears * 12));

  const table: PlacementTable = {
    batchYear,
    finalYear: N,
    placed: X,
    higherStudies,
    entrepreneurs,
    placementIndex: N > 0 ? Math.round(((X + higherStudies + entrepreneurs) / N) * 1000) / 1000 : null,
    medianSalaryRupees: median([...best.values()]),
    offers: offers.length,
    byCompany,
    byProgramme: [...progMap.entries()].map(([programmeId, v]) => ({ programmeId, ...v })),
    byCategory: [...catMap.entries()].map(([category, v]) => ({ category, ...v })),
    bands: SALARY_BANDS.map((band) => ({ band, count: bandCount.get(band) ?? 0 })),
    bySector: [...sectorCompanies.entries()].map(([sector, set]) => ({ sector: sector as PlacementTable["bySector"][number]["sector"], companies: set.size, offers: sectorOffers.get(sector) ?? 0 })),
    offersPerStudent: X > 0 ? Math.round((offers.length / X) * 100) / 100 : null,
    unmarkedOffers: unmarked.length,
    internships: { offers: internships.length, students: new Set(internships.map((o) => o.studentMembershipId)).size },
    byLevel,
  };
  return { table, highestRupees: best.size ? Math.max(...best.values()) : null, placed: new Map([...placedIds].map((who) => [who, best.get(who) ?? null])) };
}

/**
 * What became of the students of a batch who passed: the count NAAC's manual for affiliated colleges asks for (metric
 * 5.2.1), beside the table above, whose N stays the final-year students as the NBA asks. A student whose final result
 * is not on the platform is counted with those who passed, and `noResult` says how many they are, so that the page
 * and the report can say it.
 */
export async function passedOutcome(schoolId: string, batchYear: number): Promise<{ passed: number; placed: number; higherStudies: number; noResult: number; unmarkedOffers: number }> {
  const students = await batchStudents(schoolId, batchYear);
  // Whoever went on to another course here had passed this one, and the papers since then are of the other.
  const results = await finalResults(schoolId, students.filter((s) => s.wentOnHere === null).map((s) => s.id));
  const { table } = await tableOf(batchYear, students.filter((s) => !results.failed.has(s.id)));
  return { passed: table.finalYear, placed: table.placed, higherStudies: table.higherStudies, noResult: results.noResult.size, unmarkedOffers: table.unmarkedOffers ?? 0 };
}

/** `levels`: the same batch by level and length of course, which is how the ranking takes it. */
export type FiledBatch = { batchYear: number; finalYear: number; placed: number; higherStudies: number; medianSalaryRupees: number | null; state: "PUBLISHED" | "CHANGED" | "UNPUBLISHED"; internshipOffers: number; unmarkedOffers: number; levels: NonNullable<PlacementTable["byLevel"]> };

type SeasonFigures = Pick<PlacementTable, "finalYear" | "placed" | "higherStudies" | "medianSalaryRupees">;
/** Whether a published season row still says what the table says. */
const sameFigures = (s: SeasonFigures, t: SeasonFigures) => s.finalYear === t.finalYear && s.placed === t.placed && s.higherStudies === t.higherStudies && s.medianSalaryRupees === t.medianSalaryRupees;

/**
 * The batches as the ranking file and the AICTE disclosure print them: every batch with final-year students, in the
 * figures as they stand, and how the published season row stands to them. A batch nobody published used to be left
 * out without a word, and one published before later offers was printed with its old figures. A college that does not
 * run the placement module records no offers here, so an unpublished batch of its own is not said to have none placed.
 * With `only`, the figures are those programmes' alone; the published row is always the whole college's, so how it
 * stands is read from the whole batch.
 */
export async function filedBatches(schoolId: string, fromBatch: number, toBatch: number, only?: { programmeIds: readonly string[] }): Promise<FiledBatch[]> {
  const seasons = new Map((await db.placementSeason.findMany({ where: { schoolId, batchYear: { gte: fromBatch, lte: toBatch } } })).map((s) => [s.batchYear, s]));
  const on = await placementOn(schoolId);
  const years = Array.from({ length: Math.max(0, toBatch - fromBatch + 1) }, (_, i) => fromBatch + i).filter((y) => on || seasons.has(y));
  const tables = await Promise.all(years.map(async (y) => { const whole = await placementTable(schoolId, y); return { whole, t: only ? await placementTable(schoolId, y, only) : whole }; }));
  return tables
    .filter(({ whole, t }) => t.finalYear > 0 || (seasons.has(whole.batchYear) && !only))
    .map(({ whole, t }): FiledBatch => {
      const s = seasons.get(t.batchYear);
      const same = s && sameFigures(s, whole);
      return { batchYear: t.batchYear, finalYear: t.finalYear, placed: t.placed, higherStudies: t.higherStudies, medianSalaryRupees: t.medianSalaryRupees, state: !s ? "UNPUBLISHED" : same ? "PUBLISHED" : "CHANGED", internshipOffers: t.internships?.offers ?? 0, unmarkedOffers: t.unmarkedOffers ?? 0, levels: t.byLevel ?? [] };
    });
}

/** The batch and the ones before it, newest first: NBA's three years. */
export async function placementTables(schoolId: string, lastYears = 3, newest?: number): Promise<PlacementTable[]> {
  const top = newest ?? (await placementSettings(schoolId)).seasonBatchYear;
  const out: PlacementTable[] = [];
  for (let y = top; y > top - lastYears; y -= 1) out.push(await placementTable(schoolId, y));
  return out;
}

/** For the operator: whether the college runs placement, and this season's progress. */
export async function placementSummary(schoolId: string): Promise<{ on: boolean; batchYear: number | null; drivesOpen: number; drivesClosed: number; offers: number; placed: number; finalYear: number; placedPct: number | null }> {
  if (!(await placementOn(schoolId))) return { on: false, batchYear: null, drivesOpen: 0, drivesClosed: 0, offers: 0, placed: 0, finalYear: 0, placedPct: null };
  const { seasonBatchYear } = await placementSettings(schoolId);
  const [open, closed, table] = await Promise.all([
    db.drive.count({ where: { schoolId, status: { in: ["OPEN", "SHORTLISTING", "ROUNDS", "OFFERS"] } } }),
    db.drive.count({ where: { schoolId, status: "CLOSED" } }),
    placementTable(schoolId, seasonBatchYear),
  ]);
  return { on: true, batchYear: seasonBatchYear, drivesOpen: open, drivesClosed: closed, offers: table.offers, placed: table.placed, finalYear: table.finalYear, placedPct: table.finalYear > 0 ? Math.round((table.placed / table.finalYear) * 1000) / 10 : null };
}

const seasonView = (s: { batchYear: number; placed: number; higherStudies: number; entrepreneurs: number; medianSalaryRupees: number | null; computedAt: Date }) => ({ batchYear: s.batchYear, placed: s.placed, higherStudies: s.higherStudies, entrepreneurs: s.entrepreneurs, medianSalaryRupees: s.medianSalaryRupees, computedAt: s.computedAt.toISOString() });

export async function placementAnalytics(ctx: ActiveContext, batchYear?: number) {
  const cell = await cellOf(ctx, "analytics");
  const tables = await placementTables(cell.schoolId, 4, batchYear);
  const seasons = await db.placementSeason.findMany({ where: { schoolId: cell.schoolId }, orderBy: { batchYear: "desc" } });
  const tableOfBatch = new Map(tables.map((t) => [t.batchYear, t]));
  // `changed`: published before an offer was made, answered or marked; the cell publishes it again.
  return { tables, seasons: seasons.map((s) => ({ ...seasonView(s), changed: tableOfBatch.has(s.batchYear) && !sameFigures(s, tableOfBatch.get(s.batchYear)!) })) };
}

/** THE ONE WRITER of PlacementSeason: the cell publishes a batch's table as it stands. Republishing replaces it. */
export async function publishSeason(ctx: ActiveContext, batchYear: number) {
  const cell = await cellOf(ctx);
  const t = await placementTable(cell.schoolId, batchYear);
  const data = { finalYear: t.finalYear, placed: t.placed, higherStudies: t.higherStudies, entrepreneurs: t.entrepreneurs, offers: t.offers, medianSalaryRupees: t.medianSalaryRupees, computedAt: new Date(), computedByUserId: cell.userId };
  const row = await db.placementSeason.upsert({ where: { schoolId_batchYear: { schoolId: cell.schoolId, batchYear } }, update: data, create: { schoolId: cell.schoolId, batchYear, ...data } });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "placement.season.publish", targetType: "PlacementSeason", targetId: row.id, meta: { batchYear, placed: t.placed, finalYear: t.finalYear } });
  return seasonView(row);
}

/**
 * THE DATA:AUDIT CHECK of the season rows: each recomputed from today's
 * offers and profiles. A difference is FAIL when nothing changed since it was
 * published (the writer stored the wrong figures), and WARN when an offer or
 * a profile changed afterwards (republish to bring it in step).
 */
export async function seasonDrift(schoolId: string): Promise<{ batchYear: number; level: "FAIL" | "WARN"; detail: string }[]> {
  const rows = await db.placementSeason.findMany({ where: { schoolId } });
  const out: { batchYear: number; level: "FAIL" | "WARN"; detail: string }[] = [];
  for (const r of rows) {
    const t = await placementTable(schoolId, r.batchYear);
    const diffs = (["finalYear", "placed", "higherStudies", "entrepreneurs", "offers", "medianSalaryRupees"] as const).filter((k) => (t[k] ?? null) !== (r[k] ?? null)).map((k) => [k, "stored", String(r[k]), "· rows give", String(t[k])].join(" ")); // data:audit detail, read by the developer (English by design)
    if (diffs.length === 0) continue;
    const ids = (await batchStudents(schoolId, r.batchYear)).map((s) => s.id);
    const later =
      (await db.offer.count({ where: { studentMembershipId: { in: ids }, updatedAt: { gt: r.computedAt } } })) +
      (await db.placementProfile.count({ where: { studentMembershipId: { in: ids }, updatedAt: { gt: r.computedAt } } }));
    out.push({ batchYear: r.batchYear, level: later > 0 ? "WARN" : "FAIL", detail: diffs.join("; ") });
  }
  return out;
}

const csv = (rows: (string | number | null)[][]) => `${rows.map((r) => r.map((c) => toCsvValue(c === null ? "" : String(c))).join(",")).join("\n")}\n`;

/** Beside every batch line of the two sheets: the internships that are not in it, and the offers counted that nobody has marked. */
const NOT_COUNTED_HEAD = ["internship_offers_not_counted", "offers_not_marked_job_or_internship"];

const NBA_HEAD = ["batch_year", "programme", "admitted_first_year", "final_year_students_N", "placed_X", "higher_studies_Y", "entrepreneurs_Z", "placement_index", "index_rule", "median_salary_rupees", "highest_salary_rupees", ...NOT_COUNTED_HEAD];

/** The last row of the accreditation board's sheet, which is in English like its headings, as it is handed to the board. */
const WHOLE_COLLEGE = "ALL PROGRAMMES (whole college)";

/**
 * The NBA sheet. The board judges each programme alone, so every programme has its own rows and the college's own
 * figures stand under a name that says they are the whole college's. A postgraduate management programme's index is
 * the board's management formula (its format's item 5.4.1): X + Y + 1.2 Z over the students ADMITTED in the first
 * year, not those who reached the last; every other programme keeps (X + Y + Z) / N. A graduate who went on to
 * another course here is in the rows of both batches, each with what was recorded in its own time (batchStudents), and
 * the sheet says so under its rows (NBA_COUNTING).
 */
async function nbaRows(schoolId: string, batchYears: readonly number[]): Promise<(string | number | null)[][]> {
  const [programmes, seats, enrolments, streams] = await Promise.all([
    db.programme.findMany({ where: { schoolId }, orderBy: { name: "asc" }, select: { id: true, name: true, level: true, durationYears: true, stream: true } }),
    db.studentProgramme.findMany({ where: { schoolId }, select: { studentMembershipId: true, programmeId: true, ...BATCH_SEAT, programme: { select: { durationYears: true } } } }),
    db.programmeEnrolment.findMany({ where: { schoolId }, select: { studentMembershipId: true, programmeId: true, yearOfEntry: true, status: true } }),
    streamsOf(schoolId),
  ]);
  const cancelled = new Set(enrolments.filter((e) => e.status === "CANCELLED").map((e) => `${e.studentMembershipId}|${e.programmeId}`));
  // Who joined a later year of the programme was not admitted to its first.
  const divisions = await divisionsOf(schoolId, seats);
  const joinedLater = new Set(seats.filter((s) => passingYear(s, divisions) !== s.entryYear + s.programme.durationYears).map((s) => `${s.studentMembershipId}|${s.programmeId}`));
  const rows: (string | number | null)[][] = [];
  for (const batchYear of batchYears) {
    const students = await batchStudents(schoolId, batchYear);
    for (const p of programmes) {
      const { table: t, highestRupees } = await tableOf(batchYear, students.filter((s) => s.programmeId === p.id));
      // Everyone the programme took in that year, those who left since included; a cancelled admission is none.
      const entry = batchYear - p.durationYears;
      const admitted = new Set([
        ...seats.filter((s) => s.programmeId === p.id && s.entryYear === entry).map((s) => s.studentMembershipId),
        ...enrolments.filter((e) => e.programmeId === p.id && e.yearOfEntry === entry).map((e) => e.studentMembershipId),
      ].filter((id) => !cancelled.has(`${id}|${p.id}`) && !joinedLater.has(`${id}|${p.id}`))).size;
      if (t.finalYear === 0 && admitted === 0) continue;
      const management = (p.level === "PG" || p.level === "PG_DIPLOMA") && (p.stream ?? (streams.length === 1 ? streams[0] : null)) === "MANAGEMENT";
      const index = !management ? t.placementIndex : admitted > 0 ? Math.round(((t.placed + t.higherStudies + 1.2 * t.entrepreneurs) / admitted) * 1000) / 1000 : null;
      rows.push([batchYear, p.name, admitted, t.finalYear, t.placed, t.higherStudies, t.entrepreneurs, index, management ? "(X + Y + 1.2 Z) / admitted" : "(X + Y + Z) / N", t.medianSalaryRupees, highestRupees, t.internships?.offers ?? 0, t.unmarkedOffers ?? 0]);
    }
    const { table: all, highestRupees } = await tableOf(batchYear, students);
    rows.push([batchYear, WHOLE_COLLEGE, null, all.finalYear, all.placed, all.higherStudies, all.entrepreneurs, all.placementIndex, "(X + Y + Z) / N", all.medianSalaryRupees, highestRupees, all.internships?.offers ?? 0, all.unmarkedOffers ?? 0]);
  }
  return rows;
}

/**
 * The sheets the cell files: NBA (three years of N, X, Y, Z and the index, each programme alone and then the college),
 * NIRF (per batch, a line for each level and length of course: N, placed, the median salary, higher studies; and the
 * companies with their offers), and every offer of a batch.
 */
export async function placementExport(ctx: ActiveContext, kind: "NBA" | "NIRF" | "OFFERS", batchYear?: number): Promise<{ filename: string; csv: string }> {
  // The offers sheet names every student: the cell, the office and the principal read it; the IQAC, which files from
  // the table and "never a student's row" (placement.ts CELL_ANALYTICS), takes NBA and NIRF alone (TA-311).
  const cell = await cellOf(ctx, kind === "OFFERS" ? "read" : "analytics");
  const tables = await placementTables(cell.schoolId, 3, batchYear);
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "placement.export", targetType: "School", targetId: cell.schoolId, meta: { kind, batchYear: tables[0]?.batchYear } });
  if (kind === "NBA") {
    return { filename: "placement-nba.csv", csv: csv([NBA_HEAD, ...(await nbaRows(cell.schoolId, tables.map((t) => t.batchYear))), [], ...NBA_COUNTING.map((line) => ["NOTE", line])]) };
  }
  if (kind === "NIRF") {
    const rows: (string | number | null)[][] = [
      ["batch_year", "level", "course_years", "graduating_students", "placed", "median_salary_rupees", "higher_studies", ...NOT_COUNTED_HEAD, "course_months"],
      // A course that is not of whole years has its length in months alone: its years are years begun.
      ...tables.flatMap((t) => (t.byLevel ?? []).map((l) => [t.batchYear, l.level || "not on record", l.months ? null : l.durationYears || null, l.finalYear, l.placed, l.medianSalaryRupees, l.higherStudies, l.internshipOffers, l.unmarkedOffers, (l.months ?? l.durationYears * 12) || null])),
    ];
    rows.push([], ["batch_year", "company", "offers", "median_package_rupees"]);
    for (const t of tables) for (const c of t.byCompany) rows.push([t.batchYear, c.company, c.offers, c.medianRupees]);
    return { filename: "placement-nirf.csv", csv: csv(rows) };
  }
  const top = tables[0]!.batchYear;
  const ids = (await batchStudents(cell.schoolId, top)).map((s) => s.id);
  const offers = ids.length ? await db.offer.findMany({ where: { studentMembershipId: { in: ids } }, include: { drive: { select: { title: true, company: { select: { name: true } } } }, student: { select: { user: { select: { name: true } } } } }, orderBy: { createdAt: "asc" } }) : [];
  const zone = await schoolZone(cell.schoolId);
  return {
    filename: `placement-offers-${top}.csv`,
    csv: csv([["student", "company", "drive", "kind", "package_rupees", "made_on", "accepted", "declined", "joined", "dream"], ...offers.map((o) => [o.student.user.name, o.drive.company.name, o.drive.title, offerKindOf(o.kind) ?? "NOT_MARKED", o.packageRupees, dateKeyInZone(o.createdAt, zone), o.acceptedAt ? "yes" : "", o.declinedAt ? "yes" : "", o.joinedAt ? o.joinedAt.toISOString().slice(0, 10) : "", o.dreamException ? "yes" : ""])]),
  };
}

/** The cell's home: the season's table, the drives, and what is waiting. */
export async function placementHome(ctx: ActiveContext) {
  const cell = await cellOf(ctx, "read");
  const { seasonBatchYear } = await placementSettings(cell.schoolId);
  const [table, drives, requirements, internshipsWaiting, unverified] = await Promise.all([
    placementTable(cell.schoolId, seasonBatchYear),
    listDrives(ctx),
    db.requirement.findMany({ where: { withdrawnAt: null, targetSchoolIds: { contains: `"${cell.schoolId}"` } }, select: { id: true } }),
    db.internship.count({ where: { schoolId: cell.schoolId, status: "PROPOSED" } }),
    db.company.count({ where: { verifiedAt: null, tenantLinks: { some: { schoolId: cell.schoolId } } } }),
  ]);
  const taken = new Set((await db.drive.findMany({ where: { schoolId: cell.schoolId, requirementId: { in: requirements.map((r) => r.id) } }, select: { requirementId: true } })).map((d) => d.requirementId));
  return { batchYear: seasonBatchYear, table, drives: drives.drives, requirementsWaiting: requirements.filter((r) => !taken.has(r.id)).length, internshipsWaiting, unverifiedCompanies: unverified, canEdit: cell.canEdit };
}
