import "server-only";
import type { CommitteeKind, CommitteeSeatCode, SeatWarning } from "@edulink/contracts";
import { db } from "./db";
import { todayKey } from "./dates";
import { readJson } from "./json";
import type { ListedMember } from "./committee-members";

/**
 * WHO MUST SIT ON A COMMITTEE (24 December 2026), read from the papers themselves and written down once. The internal
 * committee has its own check (committee-members.ts `iccWarnings`). A kind that is not here has no rule on its members
 * that was read, and the page says so: a rule is added here with its paper, never guessed. Nothing here refuses a save.
 */

type Seats = readonly CommitteeSeatCode[];
/** Whom the paper means where the seat's general word does not say it: a key of iqac.ruledSeat. */
type RuledSeat = "YOUTH_BODY" | "FIRST_AND_SENIOR" | "LOCAL_FIELDS" | "COUNCIL_TWO" | "JOINT_DIRECTOR" | "EDUCATIONIST" | "EDUCATIONIST_ANY" | "SENIOR_OFFICE" | "SUBJECT_EXPERT" | "BODY_NAMES" | "FINANCE_OFFICER" | "SENIOR_TEACHER";
/** At least so many members in these seats together; the first is the one named where they are short, or `called`. */
type Need = { seats: Seats; least: number; called?: RuledSeat };
type Rule = {
  needs: readonly Need[];
  /** The seats this rule calls by a name of its own, in the note and where the office chooses a seat. */
  names?: Partial<Record<CommitteeSeatCode, RuledSeat>>;
  /** The longest term of these seats. Whoever sits by their post has none, and is not in the list. */
  terms: readonly { seats: Seats; years: number }[];
  /** A woman must be among the members in these seats; every seat where the list is empty. */
  woman?: Seats;
  /** The one in the chair is a professor. */
  professor?: true;
  /** How many members must come: so many, or half of those who sit; `not` are seats that are not counted. */
  quorum?: { least: number; not: Seats } | { half: true };
  /** How often it must meet: once in so many months, or so many times a year. */
  meets?: { everyMonths: number } | { aYear: number };
};
type CollegeFacts = { kind: string; region: string | null; ownership: string | null; departments: number };

const need = (least: number, ...seats: CommitteeSeatCode[]): Need => ({ seats, least });
/** Named in the note alone: the seat's own word is right for one member. */
const called = (name: RuledSeat, of: Need): Need => ({ ...of, called: name });

/** UGC (Redressal of Grievances of Students) Regulations, 2023, 5(ii) to (v). The seat for a Scheduled Caste, Scheduled Tribe or Other Backward Class member is not recorded anywhere: the page asks for it to be checked on paper. */
const GRIEVANCE: Rule = {
  needs: [need(1, "CHAIR"), need(4, "TEACHER"), need(1, "STUDENT")],
  terms: [{ seats: ["CHAIR", "TEACHER", "MEMBER"], years: 2 }, { seats: ["STUDENT"], years: 1 }],
  woman: ["CHAIR", "TEACHER", "MEMBER"],
  professor: true,
  // 5(vi): three, the chairperson counted and the student, who is the special invitee, not.
  quorum: { least: 3, not: ["STUDENT"] },
};

/** UGC regulations on ragging, 2009, 6.3(a): the one from outside is of a non-government organisation at work with the young; first-year and senior students are two; no term is said. */
const ANTI_RAGGING: Rule = {
  needs: [need(1, "HEAD"), need(1, "ADMINISTRATION"), need(1, "POLICE"), need(1, "PRESS"), need(1, "OUTSIDE"), need(1, "TEACHER"), need(1, "PARENT"), called("FIRST_AND_SENIOR", need(2, "STUDENT")), need(1, "NON_TEACHING")],
  names: { OUTSIDE: "YOUTH_BODY" },
  terms: [],
  woman: [],
};

/** Maharashtra Public Universities Act, 2016, section 97(1), and 97(2) for a college of the State Government; the term is 97(4), of the elected and the nominated. The four from outside are local members from education, industry, research and social service, one of them a former student; the two students are the president and the secretary of the students' council. */
const cdc = (government: boolean): Rule => ({
  needs: [need(1, "CHAIR"), need(1, government ? "GOVERNMENT" : "MANAGEMENT"), ...(government ? [] : [need(1, "DEPARTMENT_HEAD")]), need(3, "TEACHER"), need(1, "NON_TEACHING"), need(4, "OUTSIDE", "ALUMNUS", "INDUSTRY", "EXPERT"), need(1, "ALUMNUS"), need(1, "COORDINATOR"), called("COUNCIL_TWO", need(2, "STUDENT")), need(1, "SECRETARY")],
  names: { OUTSIDE: "LOCAL_FIELDS", ...(government ? { GOVERNMENT: "JOINT_DIRECTOR" as const } : {}) },
  terms: [{ seats: ["DEPARTMENT_HEAD", "TEACHER", "NON_TEACHING", "OUTSIDE", "ALUMNUS", "INDUSTRY", "EXPERT"], years: 5 }],
  // The State's own college elects three teachers too, but only 97(1)(d) asks for a woman among them.
  ...(government ? {} : { woman: ["TEACHER"] as const }),
  // 97(3). No quorum is said for it.
  meets: { aYear: 4 },
});

/* UGC (Conferment of Autonomous Status upon Colleges) Regulations, 2023: 12.3 to 12.6. */
const FIVE_YEARS: Rule["terms"] = [{ seats: ["CHAIR", "MANAGEMENT", "TEACHER", "NON_TEACHING", "EXPERT", "INDUSTRY", "OUTSIDE", "GOVERNMENT", "UNIVERSITY", "MEMBER"], years: 5 }];
/** All four of them. */
const SIX_MONTHS = { everyMonths: 6 };
/** 12.3: by who runs the college; a trust's where that is not said. */
const governingBody = (ownership: string | null): Rule => ({
  needs: [
    need(1, "CHAIR"),
    ...(ownership === "STATE" ? [need(4, "EXPERT", "INDUSTRY", "OUTSIDE", "CHAIR")] : ownership === "UNIVERSITY" ? [need(3, "EXPERT", "INDUSTRY", "OUTSIDE", "CHAIR")] : [need(5, "MANAGEMENT", "CHAIR"), need(1, "EXPERT", "INDUSTRY", "OUTSIDE")]),
    need(2, "TEACHER"),
    need(1, "NON_TEACHING"),
    need(1, "GOVERNMENT"),
    need(1, "UNIVERSITY"),
    need(1, "SECRETARY"),
  ],
  names: { EXPERT: ownership === "STATE" || ownership === "UNIVERSITY" ? "EDUCATIONIST_ANY" : "EDUCATIONIST", NON_TEACHING: "SENIOR_OFFICE" },
  terms: FIVE_YEARS,
  quorum: { half: true },
  meets: SIX_MONTHS,
});
/** 12.4: every head of department sits on it. */
const academicCouncil = (departments: number): Rule => ({
  needs: [need(1, "CHAIR"), ...(departments > 0 ? [need(departments, "DEPARTMENT_HEAD")] : []), need(4, "TEACHER"), need(4, "EXPERT", "INDUSTRY", "OUTSIDE"), need(3, "UNIVERSITY"), need(1, "CONTROLLER"), need(1, "SECRETARY")],
  terms: [{ seats: ["TEACHER", "EXPERT", "INDUSTRY", "OUTSIDE", "UNIVERSITY", "SECRETARY"], years: 3 }],
  meets: SIX_MONTHS,
});
/** 12.5: all the department's teachers sit on it, which one teacher stands for here, as the committee names no department. */
const BOARD_OF_STUDIES: Rule = {
  needs: [need(1, "CHAIR"), need(1, "TEACHER"), need(2, "EXPERT", "OUTSIDE"), need(1, "UNIVERSITY"), need(1, "INDUSTRY"), need(1, "ALUMNUS")],
  names: { EXPERT: "SUBJECT_EXPERT" },
  terms: [{ seats: ["EXPERT", "OUTSIDE", "UNIVERSITY", "INDUSTRY", "ALUMNUS"], years: 3 }],
  meets: SIX_MONTHS,
};
/** 12.6: the one whom the governing body names and the senior teacher sit for two years. */
const FINANCE: Rule = {
  needs: [need(1, "CHAIR"), need(1, "MANAGEMENT"), need(1, "TEACHER"), need(1, "SECRETARY")],
  names: { MANAGEMENT: "BODY_NAMES", TEACHER: "SENIOR_TEACHER", SECRETARY: "FINANCE_OFFICER" },
  terms: [{ seats: ["MANAGEMENT", "TEACHER"], years: 2 }],
  meets: SIX_MONTHS,
};

const inMaharashtra = (c: CollegeFacts) => c.region?.trim().toLowerCase() === "maharashtra";
const autonomous = (c: CollegeFacts) => c.kind === "AUTONOMOUS_COLLEGE";

/** The rule for a committee of this kind at this college, or null where none was read or none binds it. */
export function ruleOf(kind: string, c: CollegeFacts): Rule | null {
  if (kind === "GRIEVANCE") return GRIEVANCE;
  if (kind === "ANTI_RAGGING") return ANTI_RAGGING;
  if (kind === "CDC") return inMaharashtra(c) ? cdc(c.ownership === "STATE") : null;
  if (!autonomous(c)) return null;
  if (kind === "GOVERNING_BODY") return governingBody(c.ownership);
  if (kind === "ACADEMIC_COUNCIL") return academicCouncil(c.departments);
  if (kind === "BOARD_OF_STUDIES") return BOARD_OF_STUDIES;
  return kind === "FINANCE" ? FINANCE : null;
}

/** The kinds a law or a regulation asks of this college whatever its courses are. */
export const kindsAsked = (c: CollegeFacts): CommitteeKind[] => ["GRIEVANCE", "ANTI_RAGGING", "ICC", ...(inMaharashtra(c) ? (["CDC"] as const) : []), ...(autonomous(c) ? (["GOVERNING_BODY", "ACADEMIC_COUNCIL", "BOARD_OF_STUDIES", "FINANCE"] as const) : [])];

export async function collegeFacts(schoolId: string, client: Pick<typeof db, "school" | "department"> = db): Promise<CollegeFacts> {
  const [s, departments] = await Promise.all([client.school.findUniqueOrThrow({ where: { id: schoolId }, select: { kind: true, region: true, identityJson: true } }), client.department.count({ where: { schoolId } })]);
  return { kind: s.kind, region: s.region, ownership: readJson<{ ownership?: string }>(s.identityJson, {}).ownership ?? null, departments };
}

/** The same day so many years on. */
export const yearsOn = (key: string, years: number) => `${Number(key.slice(0, 4)) + years}${key.slice(4)}`;

/** Of those who sit on the day, the ones the quorum counts, and how many of them must come. Null where the rule says none. */
export function quorumOf<M extends { seat: string }>(rule: Rule | null, sat: readonly M[]): { counted: M[]; needed: number } | null {
  if (!rule?.quorum) return null;
  if ("half" in rule.quorum) return { counted: [...sat], needed: Math.max(1, Math.ceil(sat.length / 2)) };
  const { least, not } = rule.quorum;
  return { counted: sat.filter((m) => !(not as readonly string[]).includes(m.seat)), needed: least };
}

/** The same day so many months earlier, the last day of a shorter month where it has none. */
export function monthsBefore(key: string, months: number): string {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 - months, Math.min(d, last))).toISOString().slice(0, 10);
}

/**
 * Whether a meeting the rule asks for is missing on record. `since`: the day of the order, or the day the committee was
 * entered here where the order's is not known; before it nothing is missed. A committee younger than a year is asked for
 * its share of the year's meetings, so that a new one is not late on its first day.
 */
export function meetingWarnings(rule: Rule | null, held: readonly string[], since: string, today: string): SeatWarningView[] {
  if (!rule?.meets) return [];
  if ("everyMonths" in rule.meets) {
    const n = rule.meets.everyMonths;
    const last = [...held].sort().at(-1);
    if ((last && last > since ? last : since) >= monthsBefore(today, n)) return [];
    return [last ? { code: "MEETING_GAP", n, on: last } : { code: "MEETING_NONE", n }];
  }
  const { aYear } = rule.meets;
  let due = 0;
  while (due < aYear && since <= monthsBefore(today, ((due + 1) * 12) / aYear)) due++;
  const n = held.filter((d) => d > monthsBefore(today, 12)).length;
  return n < due ? [{ code: "MEETINGS_YEAR", n, of: aYear }] : [];
}

export type SeatWarningView = { code: SeatWarning; on?: string; names?: string[]; n?: number; of?: number; seats?: { seat: string; has: number; needs: number; called?: string }[] };

/**
 * What the rule asks and the list does not show. Whoever has not begun is left out while somebody has, as a next term
 * entered in time makes no second member. A woman and a professor are looked for in the college's own records alone, so a
 * member entered by name is neither, and the sentences say so.
 */
export async function seatWarnings(schoolId: string, rule: Rule, listed: readonly ListedMember[]): Promise<SeatWarningView[]> {
  const begun = listed.filter((m) => m.startsOn === null);
  const members = begun.length ? begun : listed;
  // An empty list has nothing to compare: the page says that nobody is on it.
  if (members.length === 0) return [];
  const inSeats = (seats: Seats) => members.filter((m) => seats.length === 0 || (seats as readonly string[]).includes(m.seat));
  const accounts = members.flatMap((m) => (m.membershipId ? [m.membershipId] : []));
  const [women, professors, zone] = await Promise.all([
    db.staffRecord.findMany({ where: { schoolId, membershipId: { in: accounts }, gender: "F" }, select: { membershipId: true } }),
    db.facultyRecord.findMany({ where: { schoolId, membershipId: { in: accounts }, designation: { in: ["PROFESSOR", "PRINCIPAL"] } }, select: { membershipId: true } }),
    db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }),
  ]);
  const isIn = (rows: readonly { membershipId: string }[], ms: readonly ListedMember[]) => ms.some((m) => rows.some((r) => r.membershipId === m.membershipId));
  const short = rule.needs.map((n) => {
    const name = n.called ?? rule.names?.[n.seats[0]!];
    return { seat: n.seats[0]!, has: inSeats(n.seats).length, needs: n.least, ...(name ? { called: name } : {}) };
  }).filter((n) => n.has < n.needs);
  const today = todayKey(zone?.timezone ?? "Asia/Kolkata");
  // Each length of term is a line of its own: a student sits for one year where a teacher sits for two.
  const long = rule.terms.flatMap(({ seats, years }) => {
    const names = inSeats(seats).filter((m) => !m.termEndsOn || m.termEndsOn > yearsOn(m.since ?? today, years)).map((m) => m.name);
    return names.length ? [{ code: "TERM" as const, n: years, names }] : [];
  });
  const chair = inSeats(["CHAIR"]);
  const among = rule.woman ? inSeats(rule.woman) : [];
  return [
    ...(short.length ? [{ code: "SEATS" as const, seats: short }] : []),
    ...(rule.professor && chair.length && !isIn(professors, chair) ? [{ code: "PROFESSOR" as const }] : []),
    ...(among.length && !isIn(women, among) ? [{ code: rule.woman!.length === 1 ? ("WOMAN_TEACHER" as const) : ("WOMAN" as const) }] : []),
    ...long,
  ];
}
