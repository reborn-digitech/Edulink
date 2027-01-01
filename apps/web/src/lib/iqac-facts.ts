import "server-only";
import { OLDER_LIST, type NaacListCode } from "@edulink/contracts";
import { aid } from "./iqac-facts/aid";
import { activities } from "./iqac-facts/activities";
import { campus } from "./iqac-facts/campus";
import { committees } from "./iqac-facts/committees";
import { factsContext, type FactGroup, type GatherOptions, type GroupFacts, type UnsureCounts, type YearPeople, type YearTeachers } from "./iqac-facts/context";
import { courses } from "./iqac-facts/courses";
import { withEntered, type Entered } from "./iqac-facts/entered";
import { exams } from "./iqac-facts/exams";
import { governance } from "./iqac-facts/governance";
import { mentors } from "./iqac-facts/mentors";
import { people, peopleByYear } from "./iqac-facts/people";
import { placement } from "./iqac-facts/placement";
import { posts } from "./iqac-facts/posts";
import { projects } from "./iqac-facts/projects";
import { research } from "./iqac-facts/research";
import { seats } from "./iqac-facts/seats";
import { surveys } from "./iqac-facts/surveys";
import { windowYears } from "./iqac-facts/window";

export { academicYears, MAX_WINDOW_YEARS, type EvidenceRow, type FactReason, type FactSource, type UnsureCounts, type YearPeople, type YearTeachers } from "./iqac-facts/context";
export { documentsBehind, ENTERED_FACT, readEntered, WINDOW_SUM_INPUTS, type Entered } from "./iqac-facts/entered";
export { nirfFacts, rankingBasis, rankingOf, type Ranking } from "./iqac-facts/nirf";

/**
 * WHERE THE PREDICTOR'S FACTS COME FROM (the IQAC module, 4 October 2026).
 *
 * Every fact a NAAC formula reads (lib/iqac-rules.ts) is counted here from
 * the college's own rows, over the cycle's window: students on the rolls and
 * teachers on the staff of each year (on-the-rolls.ts); programmes, schemes, courses and mentoring from ACADEMICS;
 * results and revaluations from EXAMS; the placement table from PLACEMENT;
 * the students helped from SCHOLARSHIPS and the college's fee concessions
 * (student-aid.ts); research, activities, committees, surveys and grievances from this module's own
 * registers. A figure the platform does not hold is one the IQAC entered for
 * the cycle (`enteredJson`, IQAC_ENTERED_INPUTS) with evidence; where neither
 * exists the fact is null, its metric reads 0, and `reasons` says why.
 *
 * Most modules' rows are counted directly — each fact is a count of rows
 * those modules own (one writer each), the same count their own pages make.
 * Where a module exposes the figure as a function, that function is read:
 * placement's `placementTable` (placement-analytics.ts). What was spent and the
 * computers are typed from the college's own papers and never read from its
 * bills or its asset register (campus.ts).
 *
 * ONE FILE FOR EACH GROUP (23 December 2026), under lib/iqac-facts/: a group owns the names it lists and counts them,
 * context.ts holds what they all read (the years, the days, the people of each year), entered.ts lays the typed
 * figures over the counted ones and nirf.ts cuts the ranking's shares. This file only joins what they give back.
 */

export type GatheredFacts = GroupFacts & { /** The people of each year that has begun, for the college to check against its own lists. */ byYear: YearPeople[]; /** Its teachers who served part of a year, by name, and how many the college took off. */ teachersBy: YearTeachers[]; /** How many the record cannot place, for the filing to say so. */ unsure: UnsureCounts };

/** The groups, in the steps they are read in: those of one step together, the steps one after another, so that one gathering never asks for every table at once. */
const STEPS: readonly (readonly FactGroup[])[] = [[people, windowYears, research, activities, committees, surveys, governance], [courses, mentors, seats, posts], [projects], [exams], [placement], [aid], [campus]];
export const FACT_GROUPS: readonly FactGroup[] = STEPS.flat();

export async function gatherFacts(schoolId: string, windowFrom: string, windowTo: string, entered: Entered, now = new Date(), opts: GatherOptions = {}): Promise<GatheredFacts> {
  const c = await factsContext(schoolId, windowFrom, windowTo, entered, now, opts);
  const counted: GroupFacts = { facts: {}, source: {}, reasons: {}, evidence: {} };
  for (const step of STEPS) {
    for (const g of await Promise.all(step.map((group) => group.gather(c)))) {
      Object.assign(counted.facts, g.facts);
      Object.assign(counted.source, g.source);
      Object.assign(counted.reasons, g.reasons);
      Object.assign(counted.evidence, g.evidence);
    }
  }
  const { facts, source, reasons, evidence } = withEntered(counted, entered);
  for (const [k, v] of Object.entries(facts)) if (v === 0 && source[k] === "ROWS") reasons[k] = reasons[k] ?? "zero";
  return { facts, source, reasons, evidence, ...peopleByYear(c) };
}

/**
 * The figures as one NAAC manual counts them. The manual for affiliated colleges divides the students placed or gone
 * on to higher study by the final-year students who PASSED (metric 5.2.1); the autonomous colleges' manual is read
 * over every final-year student, as before. The older lists' self-study asks for the sports and cultural events the college
 * organised; the lists of 2023 and the yearly report (`yearly`) for those its students took part in. NIRF reads the gathered figures themselves.
 */
export function naacFacts(framework: NaacListCode, gathered: GatheredFacts, yearly = false): GatheredFacts {
  const facts = { ...gathered.facts };
  const evidence = { ...gathered.evidence };
  const { placedPassed, sportsCulturalHeld, valueAddedHeld, valueAddedHeldParticipants, ...reasons } = gathered.reasons;
  if (OLDER_LIST[framework] === "AFFILIATED_UG" && facts.outgoingPassed !== undefined) {
    facts.placed = facts.placedPassed ?? null;
    facts.higherStudies = facts.higherPassed ?? null;
    delete reasons.placed;
    if (placedPassed) reasons.placed = placedPassed;
  } else delete facts.outgoingPassed;
  if (!yearly && OLDER_LIST[framework] === framework && facts.sportsCulturalHeld !== undefined) {
    facts.sportsCulturalEvents = facts.sportsCulturalHeld;
    evidence.sportsCulturalEvents = evidence.sportsCulturalHeld ?? [];
    if (sportsCulturalHeld) reasons.sportsCulturalEvents = sportsCulturalHeld;
  }
  // The yearly form and the older autonomous list ask for the courses offered; the others count the online ones completed elsewhere too.
  if ((yearly || framework === "AUTONOMOUS") && facts.valueAddedHeld !== undefined) {
    for (const [k, held, why] of [["valueAddedCourses", "valueAddedHeld", valueAddedHeld], ["valueAddedParticipants", "valueAddedHeldParticipants", valueAddedHeldParticipants]] as const) {
      facts[k] = facts[held] ?? null;
      evidence[k] = evidence[held] ?? [];
      delete reasons[k];
      if (why) reasons[k] = why;
    }
  }
  for (const k of ["valueAddedHeld", "valueAddedHeldParticipants"] as const) {
    delete facts[k];
    delete evidence[k];
  }
  delete facts.sportsCulturalHeld;
  delete evidence.sportsCulturalHeld;
  delete facts.placedPassed;
  delete facts.higherPassed;
  return { ...gathered, facts, reasons, evidence };
}
