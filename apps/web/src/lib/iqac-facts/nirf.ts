import "server-only";
import { NIRF_ESTIMATED_CATEGORIES, type RankingBasis } from "@edulink/contracts";
import { approvedSeats } from "../approval-seats";
import { db } from "../db";
import { finishedInTime, type FinishedBatch } from "../final-year-results";
import type { Translate, TranslationKey } from "../i18n/dictionary";
import type { NirfFacts } from "../iqac-rules";
import { naacLevelsOut, ranIn } from "../programme-facts";
import { collegeZone, countedTeachers, leftOutOf, leftOutReason, onRolls, onStaff, rollOf, sessionsOf, staffOf, yearSpan, yearsHere, type StaffPerson } from "../on-the-rolls";
import { academicYearAt, factsContext, TEACHER_ROLES, type GroupFacts, type UnsureCounts, type YearTeachers } from "./context";
import { people as peopleFacts, peopleByYear } from "./people";
import { placement } from "./placement";

/** The full-time teachers the ranking does not count, by why: the office can fill the records of the first two. */
export type TeachersNotCounted = { noMasters: number; noQualification: number; oneSemester: number };
type Figures = { inputs: NirfFacts; teachers: StaffPerson[]; notCounted: TeachersNotCounted; batches: FinishedBatch[]; /** The years of entry in the strength whose seats were the number typed on a course, no approval letter giving them. */ noLetter: number; /** The levels of the college's programmes that stand in neither the students nor the seats (naacLevelsOut). */ levelsOut: string[] };

/** What the ranking's sheet and every page that shows its estimate read, over the same three years. */
export type Ranking = Figures & {
  /** The academic years, by the year each begins in; the sheet's own year is the last. */
  years: number[];
  category: string | null;
  /** Whether the marks held are those of the college's own category. */
  estimated: boolean;
  students: number | null;
  /** As every paper says whom it counts, but of the teachers the ranking counts alone. */
  teachersBy: YearTeachers[];
  unsure: UnsureCounts;
};

const MASTERS = ["PHD", "MPHIL", "PG"];
/** Appointed for a time: the ranking counts such a teacher only where they taught both semesters of the year. */
const FOR_A_TIME = ["CONTRACT", "ADHOC"];

/**
 * THE RANKING'S FIGURES (EXTRA-Q13, 23 December 2026): of the year of its sheet and the two before it, whether or not
 * an accreditation cycle is open. Without a year it is the last one that is over, as the sheet's own default is.
 */
export async function rankingOf(schoolId: string, year = academicYearAt(new Date()) - 1): Promise<Ranking> {
  const end = new Date(`${year + 1}-05-31T23:59:59.999Z`);
  const c = await factsContext(schoolId, `${year - 2}-06-01`, `${year + 1}-05-31`, {}, end, {});
  const [on, placed, { nirfCategory: category }] = await Promise.all([peopleFacts.gather(c), placement.gather(c), db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { nirfCategory: true } })]);
  const { teachersBy, unsure } = peopleByYear(c);
  const figures = await figuresOf(schoolId, placed, end);
  const counted = new Set(figures.teachers.map((p) => p.id));
  return {
    ...figures,
    years: c.years,
    category,
    estimated: (NIRF_ESTIMATED_CATEGORIES as readonly (string | null)[]).includes(category),
    students: on.facts.studentsLatest ?? null,
    teachersBy: teachersBy.map((y) => ({ ...y, partYear: y.partYear.filter((p) => counted.has(p.id)) })),
    unsure: { ...unsure, teachersNoJoiningDay: figures.teachers.filter((p) => p.joined === null).length, teachersNoRecord: 0 },
  };
}

/** What a page says beside the ranking's figures, in the reader's language. */
export function rankingBasis(t: Translate, r: Ranking): RankingBasis {
  const [first, second, third] = r.years.map((y) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`);
  const counted = r.batches.filter((b) => b.admitted > 0);
  const sum = (f: (b: FinishedBatch) => number) => r.batches.reduce((a, b) => a + f(b), 0);
  const noFinals = r.batches.flatMap((b) => b.noFinals.map((p) => `${p.code} ${b.batchYear}`));
  const line = (key: string, n: number) => (n > 0 ? [t(`insights.${key}` as TranslationKey, { n })] : []);
  return {
    years: r.years,
    noEstimate: r.estimated ? null : r.category === null ? t("insights.nirfNoCategory") : t("insights.nirfNoEstimate", { category: t(`college.nirf.${r.category}` as TranslationKey) }),
    lines: [
      t("insights.nirfYears", { first: first!, second: second!, third: third! }),
      t(counted.length ? "insights.nirfBatches" : "insights.nirfNoBatch", { n: counted.length }),
      ...(counted.length && noFinals.length ? [t("insights.nirfNoFinals", { programmes: noFinals.join(", ") })] : []),
      ...(r.levelsOut.length ? [t("insights.nirfLevelsOut", { levels: r.levelsOut.map((l) => t(`academics.level${l}` as TranslationKey)).join(", ") })] : []),
      ...line("nirfNoLetter", r.noLetter),
      ...line("nirfFinishNotKnown", sum((b) => b.notKnown)),
      ...line("nirfHeldBack", sum((b) => b.heldBack)),
      ...line("nirfNoMasters", r.notCounted.noMasters),
      ...line("nirfNoQualification", r.notCounted.noQualification),
      ...line("nirfOneSemester", r.notCounted.oneSemester),
    ],
  };
}

/** The shares alone, of the year `now` falls in. */
export const nirfFacts = async (schoolId: string, gathered: Pick<GroupFacts, "facts">, now = new Date()): Promise<NirfFacts> => (await figuresOf(schoolId, gathered, now)).inputs;

/** For NIRF's published formulas: the faculty and student shares of the year `now` falls in, and whom they leave out. */
async function figuresOf(schoolId: string, gathered: Pick<GroupFacts, "facts">, now: Date): Promise<Figures> {
  const zone = await collegeZone(schoolId);
  const year = Math.min(academicYearAt(now), academicYearAt(new Date()));
  const [{ kind }, people, students, sessions, programmes, leftOut, seatsIn, batches] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { kind: true } }),
    staffOf(schoolId, TEACHER_ROLES, zone),
    rollOf(schoolId, zone),
    sessionsOf(schoolId, [year]),
    db.programme.findMany({ where: { schoolId, ...ranIn(year) }, select: { id: true, level: true, intake: true, durationYears: true } }),
    leftOutOf(schoolId, [year]),
    approvedSeats(schoolId),
    // The batches that passed out in the year and the two before it, as the placement figures beside them.
    finishedInTime(schoolId, [year - 1, year, year + 1], zone),
  ]);
  const onStaffThen = people.filter((p) => onStaff(p, yearSpan(year)) && leftOutReason(p, leftOut.get(year)) === null);
  // F is the full-time faculty, as the NAAC facts count them (TA-074): neither a visiting nor a part-time teacher is one.
  const fullTime = countedTeachers(people, year, leftOut.get(year));
  // RANK-08: nor is one without a master's degree, or whose contract did not reach over both semesters.
  const { odd, even } = sessions.get(year)!;
  const why = (p: (typeof fullTime)[number]): keyof TeachersNotCounted | null => (!p.qualification ? "noQualification" : !MASTERS.includes(p.qualification) ? "noMasters" : FOR_A_TIME.includes(p.appointment ?? "") && !(onStaff(p, odd) && onStaff(p, even)) ? "oneSemester" : null);
  const notCounted: TeachersNotCounted = { noMasters: 0, noQualification: 0, oneSemester: 0 };
  const teachers = fullTime.filter((p) => {
    const reason = why(p);
    if (reason) notCounted[reason] += 1;
    return reason === null;
  });
  const n = teachers.length;
  const exp = teachers.map((t) => t.experienceBeforeYears + yearsHere(t, now));
  const frac = (p: (x: number) => boolean) => (n ? exp.filter(p).length / n : null);
  /** Gender as the record holds it (the UDISE+ codes M, F, T); a share over the records that say. */
  const women = (xs: { gender: string | null }[]) => { const known = xs.filter((x) => x.gender); return known.length ? (known.filter((x) => x.gender === "F").length / known.length) * 100 : null; };
  // N is the sanctioned strength of every year of every programme (TA-074), each year of study by the seats approved for
  // the year its students entered in (RANK-05), not one year's intake, which made a college of one teacher to sixty read
  // one to twenty. The students set against it are NAAC's own count (iqac-facts/people.ts), so the seats and the share of
  // women leave out the same levels.
  const out = naacLevelsOut(kind === "AUTONOMOUS_COLLEGE");
  const levelsOut = out.filter((l) => programmes.some((p) => p.level === l));
  const batchSeats = programmes.filter((p) => !out.includes(p.level)).flatMap((p) => Array.from({ length: Math.max(1, p.durationYears) }, (_, i) => ({ year: year - i, ...seatsIn(p, year - i) })));
  const strength = batchSeats.reduce((a, s) => a + s.seats, 0);
  const noLetter = new Set(batchSeats.filter((s) => s.from === "typed" && s.seats > 0).map((s) => s.year)).size;
  const intake = strength > 0 ? strength : null;
  const outgoing = gathered.facts.outgoing;
  const shares = batches.filter((b) => b.admitted > 0).map((b) => (b.finished / b.admitted) * 100);
  const inputs: NirfFacts = {
    faculty: n || null,
    intake,
    phdPct: n ? (teachers.filter((t) => t.qualification === "PHD").length / n) * 100 : null,
    f1: frac((x) => x <= 8),
    f2: frac((x) => x > 8 && x <= 15),
    f3: frac((x) => x > 15),
    placedPct: outgoing ? ((gathered.facts.placed ?? 0) / outgoing) * 100 : null,
    higherPct: outgoing ? ((gathered.facts.higherStudies ?? 0) / outgoing) * 100 : null,
    // The average over the batches on record; with none there is no figure, never a nought.
    passInTimePct: shares.length ? shares.reduce((a, x) => a + x, 0) / shares.length : null,
    womenStudentsPct: women(students.filter((x) => !out.includes(x.seat?.level ?? "") && onRolls(x, sessions.get(year)!.odd))),
    womenFacultyPct: women(onStaffThen),
  };
  return { inputs, teachers, notCounted, batches, noLetter, levelsOut };
}
