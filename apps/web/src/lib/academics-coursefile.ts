import "server-only";
import { coursePlanWeekSchema, partsGivenBy, type Attainment, type CourseFile } from "@edulink/contracts";
import type { z } from "zod";
import { db } from "./db";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { notify } from "./notify";
import { readJson, writeJson } from "./json";
import { isDateKey, todayKey } from "./dates";
import { academicsCaller, departmentsOfMember, divisionNames, headsDepartment, nameOf, namesOf, readAttainmentRules, readCodes, readOutcomes, type Caller } from "./academics";
import { ATTAINMENT_TARGET_PERCENT, attainmentLevel, combinedLevel, coverage, marksLevel, poAttainment, termElapsed } from "./academics-rules";
import { coursesOf, type CourseFacts } from "./exam-cell-academics";
import type { ActiveContext } from "./session";

/**
 * THE COURSE FILE (the college's academics, 4 October 2026): an offering's
 * teaching plan by week with the course outcomes each week serves and the
 * day it was taught, its resources, lecture notes, question papers and model
 * answers (stored files or links, tagged by outcome), and the HOD's review.
 * Coverage is weeks taught against the term's elapsed fraction, on the
 * syllabus module's rule (behind at two or more weeks short), read each
 * time and never stored.
 *
 * ATTAINMENT, computed on read. DIRECT: for each course outcome, of the
 * students with marks on the internal components that test it, how many
 * reached 60 % of those components' marks, a student absent from a component
 * being left out of its figure and not given nought (in the internal mark an
 * absence stays nought) — level 3 at 70 % of students,
 * 2 at 60 %, 1 at 50 %. FINAL (NBA-02, 22 December 2026): the same count
 * over the final examination's published marks, at the share the college
 * sets; until it sets one the final examination is not counted, and every
 * place that shows a level says so (`basis`). INDIRECT: the course-exit
 * survey, which is the IQAC module's to collect; `indirectAttainment` below
 * is its seam and returns nothing until that module fills it. The level is
 * 80:20 when both exist. The figures are the scheme's own once the college
 * sets them (`readAttainmentRules`). A programme outcome's attainment is its course outcomes' levels
 * weighted by the articulation matrix. `attainmentForOffering(offeringId)`
 * is the read other modules call.
 */

type Week = z.infer<typeof coursePlanWeekSchema>;
const readPlan = (raw: string): Week[] =>
  readJson<unknown[]>(raw, []).flatMap((x) => {
    const p = coursePlanWeekSchema.safeParse(x);
    return p.success ? [p.data] : [];
  });

/**
 * THE IQAC MODULE'S SEAM: the course-exit survey's level (0–3) for each
 * course outcome of an offering — the IQAC module's course feedback, read
 * through iqac.ts `indirectLevelsByOutcome` (an empty map below five answers).
 */
export async function indirectAttainment(offeringId: string): Promise<Map<string, number>> {
  const { indirectLevelsByOutcome } = await import("./iqac");
  return indirectLevelsByOutcome(offeringId);
}

/** Each offering's attainment, read together: the principal's page lists a whole term's courses. */
export async function attainmentForOfferings(offeringIds: readonly string[]): Promise<Map<string, Attainment>> {
  const out = new Map<string, Attainment>();
  for (let i = 0; i < offeringIds.length; i += 40) for (const [k, v] of await attainmentBatch(offeringIds.slice(i, i + 40))) out.set(k, v);
  return out;
}

async function attainmentBatch(offeringIds: string[]): Promise<Map<string, Attainment>> {
  const offerings = await db.courseOffering.findMany({
    where: { id: { in: offeringIds } },
    select: { id: true, schoolId: true, termId: true, courseId: true, course: { select: { outcomes: true, mapping: { select: { coCode: true, poCode: true, level: true } }, scheme: { select: { programmeId: true, passingRules: true } } } }, components: { select: { id: true, maxMarks: true, coCodes: true, marks: { select: { studentMembershipId: true, marksTenths: true } } } } },
  });
  const facts = new Map((await Promise.all([...new Set(offerings.map((o) => o.schoolId))].map((s) => coursesOf(s, offerings.filter((o) => o.schoolId === s).map((o) => o.courseId))))).flatMap((m) => [...m]));
  const [surveyed, pos, finals] = await Promise.all([
    db.survey.findMany({ where: { offeringId: { in: offeringIds }, kind: "COURSE_FEEDBACK" }, distinct: ["offeringId"], select: { offeringId: true } }),
    db.programmeOutcome.findMany({ where: { programmeId: { in: [...new Set(offerings.map((o) => o.course.scheme.programmeId))] } }, orderBy: { code: "asc" }, select: { code: true, programmeId: true } }),
    finalMarks(offerings.filter((o) => readAttainmentRules(o.course.scheme.passingRules).finalPercent), facts),
  ]);
  const indirectOf = new Map(await Promise.all(surveyed.map(async (s) => [s.offeringId!, await indirectAttainment(s.offeringId!)] as const)));
  return new Map(
    offerings.map((o) => {
      const rules = readAttainmentRules(o.course.scheme.passingRules);
      const indirect = indirectOf.get(o.id) ?? new Map<string, number>();
      const final = finals.get(o.id);
      // A course whose own table has no examination part has none to wait for.
      const plan = facts.get(o.courseId)?.plan;
      const noFinal = Boolean(plan && !partsGivenBy(plan, "EXAMINATION").length);
      const finalPercent = noFinal ? 0 : rules.finalPercent;
      const outcomes = readOutcomes(o.course.outcomes);
      const listed = outcomes.some((co) => final?.tests.has(co.code));
      const cos = outcomes.map((co) => {
        const tests = o.components.filter((k) => readCodes(k.coCodes).includes(co.code));
        // Each student's share of the marks on the components that test this outcome.
        const per = new Map<string, { gotTenths: number; max: number }>();
        for (const k of tests) {
          for (const m of k.marks) {
            if (m.marksTenths === null) continue;
            const v = per.get(m.studentMembershipId) ?? { gotTenths: 0, max: 0 };
            v.gotTenths += m.marksTenths;
            v.max += k.maxMarks;
            per.set(m.studentMembershipId, v);
          }
        }
        const assessed = per.size;
        const reached = [...per.values()].filter((v) => v.max > 0 && v.gotTenths * 10 >= rules.targetPercent * v.max).length;
        const direct = attainmentLevel(reached, assessed, rules);
        // The paper's marks are kept as one total, so the total stands for each outcome its question list names; for all of them where it names none.
        const sat = final && (!listed || final.tests.has(co.code)) ? final.marks : [];
        const finalReached = sat.filter((m) => m.milli * 100 >= rules.targetPercent * m.maxMilli).length;
        const finalLevel = attainmentLevel(finalReached, sat.length, rules);
        const ind = indirect.get(co.code) ?? null;
        return { code: co.code, text: co.text, assessed, reached, direct, final: finalLevel, finalAssessed: sat.length, finalReached, indirect: ind, level: combinedLevel(marksLevel(direct, finalLevel, finalPercent), ind, rules.surveyPercent) };
      });
      const levelBy = new Map(cos.map((c) => [c.code, c.level]));
      const basis = finalPercent === null ? "UNSET" : finalPercent === 0 ? "INTERNAL" : final?.marks.length ? "BOTH" : "WAITING";
      const attainment: Attainment = {
        targetPercent: rules.targetPercent,
        cos,
        pos: pos.filter((p) => p.programmeId === o.course.scheme.programmeId).map((p) => ({ code: p.code, attainment: poAttainment(o.course.mapping.filter((m) => m.poCode === p.code).map((m) => ({ coLevel: levelBy.get(m.coCode) ?? null, mapLevel: m.level }))) })),
        basis,
        ...(noFinal ? { noFinal } : {}),
        rules,
      };
      return [o.id, attainment] as const;
    }),
  );
}

/**
 * The final examination's marks of each offering's students, from the published results of the term's regular sessions:
 * the first attempt of a student who sat the paper. An absent student has not appeared, an old paper is another year's
 * examination, a grace mark is not attainment, and a paper cancelled for unfair means attains nothing. `tests` is the outcomes the paper's question list names.
 */
async function finalMarks(offerings: { id: string; schoolId: string; termId: string; courseId: string }[], facts: ReadonlyMap<string, CourseFacts>): Promise<Map<string, { marks: { milli: number; maxMilli: number }[]; tests: Set<string> }>> {
  const out = new Map<string, { marks: { milli: number; maxMilli: number }[]; tests: Set<string> }>();
  if (!offerings.length) return out;
  const schoolId = { in: [...new Set(offerings.map((o) => o.schoolId))] };
  const courseId = { in: [...new Set(offerings.map((o) => o.courseId))] };
  const runs = await db.resultRun.findMany({ where: { schoolId, status: "PUBLISHED", session: { kind: "REGULAR", termId: { in: [...new Set(offerings.map((o) => o.termId))] } } }, orderBy: { session: { createdAt: "asc" } }, select: { id: true, sessionId: true, session: { select: { termId: true } } } });
  if (!runs.length) return out;
  const [rows, papers, registered, cancelled] = await Promise.all([
    db.courseResult.findMany({ where: { runId: { in: runs.map((r) => r.id) }, courseId, kind: "REGULAR", status: { not: "ABSENT" }, externalMilli: { not: null } }, select: { runId: true, courseId: true, studentMembershipId: true, externalMilli: true, maxMilli: true, status: true } }),
    db.questionPaper.findMany({ where: { sessionId: { in: runs.map((r) => r.sessionId) }, status: { in: ["SUBMITTED", "MODERATED"] }, schedule: { courseId } }, select: { sessionId: true, status: true, coMapJson: true, schedule: { select: { courseId: true } } } }),
    db.courseRegistration.findMany({ where: { offeringId: { in: offerings.map((o) => o.id) }, status: "REGISTERED" }, select: { offeringId: true, studentMembershipId: true } }),
    db.malpractice.findMany({ where: { sessionId: { in: runs.map((r) => r.sessionId) }, decision: { in: ["CANCEL_PAPER", "CANCEL_SESSION"] } }, select: { sessionId: true, studentMembershipId: true, decision: true, schedule: { select: { courseId: true } } } }),
  ]);
  for (const o of offerings) {
    const mine = new Set(registered.filter((r) => r.offeringId === o.id).map((r) => r.studentMembershipId));
    const internalMilli = facts.get(o.courseId)!.rules.internalMax * 1000;
    const marks = new Map<string, { milli: number; maxMilli: number }>();
    const ofTerm = runs.filter((r) => r.session.termId === o.termId);
    for (const run of ofTerm) for (const r of rows) {
      if (r.runId !== run.id || r.courseId !== o.courseId || !mine.has(r.studentMembershipId) || marks.has(r.studentMembershipId) || r.maxMilli <= internalMilli) continue;
      // The published row keeps the marks of a cancelled paper beside its failure.
      const struck = r.status !== "PASS" && cancelled.some((x) => x.sessionId === run.sessionId && x.studentMembershipId === r.studentMembershipId && (x.decision === "CANCEL_SESSION" || x.schedule.courseId === r.courseId));
      marks.set(r.studentMembershipId, { milli: struck ? 0 : r.externalMilli!, maxMilli: r.maxMilli - internalMilli });
    }
    const set = papers.filter((p) => p.schedule.courseId === o.courseId && ofTerm.some((r) => r.sessionId === p.sessionId));
    const used = set.some((p) => p.status === "MODERATED") ? set.filter((p) => p.status === "MODERATED") : set;
    const outcomes = new Set(used.flatMap((p) => readJson<{ co?: unknown }[]>(p.coMapJson, [])).flatMap((q) => String(q?.co ?? "").toUpperCase().split(/[^A-Z0-9]+/)).filter(Boolean));
    out.set(o.id, { marks: [...marks.values()], tests: outcomes });
  }
  return out;
}

export async function attainmentForOffering(offeringId: string): Promise<Attainment> {
  return (await attainmentBatch([offeringId])).get(offeringId) ?? { targetPercent: ATTAINMENT_TARGET_PERCENT, cos: [], pos: [] };
}

async function fileAccess(c: Caller, offeringId: string) {
  const o = await db.courseOffering.findFirst({ where: { id: offeringId, schoolId: c.schoolId }, select: { id: true, termId: true, divisionId: true, facultyMembershipId: true, course: { select: { code: true, name: true, outcomes: true, scheme: { select: { programme: { select: { departmentId: true } } } } } }, term: { select: { startsOn: true, endsOn: true } } } });
  if (!o) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const dept = o.course.scheme.programme.departmentId;
  const isFaculty = o.facultyMembershipId === c.membershipId;
  const isHod = c.role === "HOD" && (await headsDepartment(c, dept));
  let canRead = isFaculty || isHod || c.role === "ADMIN" || c.role === "PRINCIPAL";
  if (!canRead && (c.role === "FACULTY" || c.role === "HOD")) canRead = (await departmentsOfMember(c.schoolId, c.membershipId)).includes(dept);
  if (!canRead && c.role === "STUDENT") canRead = Boolean(await db.courseRegistration.findFirst({ where: { offeringId, studentMembershipId: c.membershipId, status: "REGISTERED" }, select: { id: true } }));
  if (!canRead) throw new AccessError("academics.refuseNotYours");
  return { o, isFaculty, isHod };
}

/** The course file: its faculty member and the department write and read; the office and head read; a registered student reads the plan and resources. */
export async function courseFile(ctx: ActiveContext, offeringId: string): Promise<CourseFile> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD", "ADMIN", "PRINCIPAL", "STUDENT"]);
  return courseFileFor(c, offeringId);
}

export async function courseFileFor(c: Caller, offeringId: string): Promise<CourseFile> {
  const { o, isFaculty, isHod } = await fileAccess(c, offeringId);
  const file = await db.courseFile.findUnique({ where: { offeringId }, select: { planJson: true, reviewedAt: true, reviewedByUserId: true, reviewNote: true, items: { orderBy: { createdAt: "desc" }, select: { id: true, kind: true, title: true, url: true, fileId: true, coCodes: true, createdAt: true } } } });
  const plan = file ? readPlan(file.planJson) : [];
  const elapsed = termElapsed(o.term.startsOn, o.term.endsOn, todayKey((await db.school.findUniqueOrThrow({ where: { id: c.schoolId }, select: { timezone: true } })).timezone));
  const taught = plan.filter((w) => w.taughtOn).length;
  const cov = coverage(plan.length, taught, elapsed);
  const [divisions, faculty, reviewer] = await Promise.all([divisionNames([o.divisionId]), namesOf([o.facultyMembershipId]), file?.reviewedByUserId ? db.user.findUnique({ where: { id: file.reviewedByUserId }, select: { name: true, preferredName: true } }) : Promise.resolve(null)]);
  // A student reads the plan and the resources; the question papers and model answers are the department's.
  const items = (file?.items ?? []).filter((i) => c.role !== "STUDENT" || !["QUESTION_PAPER", "MODEL_ANSWER"].includes(i.kind));
  return {
    offeringId,
    courseCode: o.course.code,
    courseName: o.course.name,
    divisionName: divisions.get(o.divisionId ?? "") ?? null,
    facultyName: o.facultyMembershipId ? (faculty.get(o.facultyMembershipId) ?? null) : null,
    outcomes: readOutcomes(o.course.outcomes),
    plan,
    taught,
    expected: cov.expected,
    behind: plan.length > 0 && cov.behind,
    termElapsedPercent: Math.round(elapsed * 100),
    // Only a web link is handed on: a row stored before the schema refused other schemes (javascript:,
    // intent:, another app's deep link) is read as no link (campaign S-21, PH-7).
    items: items.map((i) => ({ id: i.id, kind: i.kind as "RESOURCE", title: i.title, url: i.url && WEB_LINK.test(i.url) ? i.url : null, fileId: i.fileId, coCodes: readCodes(i.coCodes), createdAt: i.createdAt.toISOString() })),
    review: file?.reviewedAt ? { at: file.reviewedAt.toISOString(), byName: reviewer ? nameOf(reviewer) : null, note: file.reviewNote ?? "" } : null,
    attainment: c.role === "STUDENT" ? { targetPercent: ATTAINMENT_TARGET_PERCENT, cos: [], pos: [] } : await attainmentForOffering(offeringId),
    canEdit: isFaculty || isHod,
    canReview: isHod,
  };
}

/** The plan, replaced whole by the faculty member or the HOD: weeks in order, outcomes the course has, taught days not in the future. */
export async function saveCoursePlan(ctx: ActiveContext, offeringId: string, input: { plan: Week[] }): Promise<{ weeks: number }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const { o, isFaculty, isHod } = await fileAccess(c, offeringId);
  if (!isFaculty && !isHod) throw new AccessError("academics.refuseNotYours");
  // Every week as the reader keeps it (TA-062): one readPlan would drop is refused here, whoever the caller, rather than stored and lost.
  const bad = input.plan.find((w) => !coursePlanWeekSchema.safeParse(w).success || (w.taughtOn !== null && !isDateKey(w.taughtOn)));
  if (bad) throw new RuleRefusal("academics.refusePlanWeek", 422, { week: String(bad.week) }, "plan");
  const cos = new Set(readOutcomes(o.course.outcomes).map((x) => x.code));
  const stray = input.plan.flatMap((w) => w.coCodes).find((code) => !cos.has(code));
  if (stray) throw new RuleRefusal("academics.refuseUnknownOutcome", 422, { code: stray }, "plan");
  const weeks = input.plan.map((w) => w.week);
  if (new Set(weeks).size !== weeks.length) throw new RuleRefusal("academics.refuseDuplicateWeek", 422, undefined, "plan");
  const today = todayKey(c.timeZone);
  if (input.plan.some((w) => w.taughtOn && w.taughtOn > today)) throw new RuleRefusal("academics.refuseFutureTaught", 422, undefined, "plan");
  const plan = [...input.plan].sort((a, b) => a.week - b.week);
  await db.courseFile.upsert({ where: { offeringId }, create: { schoolId: c.schoolId, offeringId, planJson: writeJson(plan) }, update: { planJson: writeJson(plan) } });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.coursefile.plan", targetType: "CourseOffering", targetId: offeringId, meta: { weeks: plan.length, taught: plan.filter((w) => w.taughtOn).length } });
  return { weeks: plan.length };
}

/** A resource, notes, a question paper or a model answer: a stored file (an upload ticket of the caller's, spent here, or a file the web page just stored) or a link. */
/** A link a reader may follow: http or https, nothing else. */
const WEB_LINK = /^https?:\/\//i;

export async function addCourseFileItem(ctx: ActiveContext, offeringId: string, input: { kind: string; title: string; url: string | null; fileId: string | null; coCodes: string[] }, stored: { fileId?: string | null } = {}): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const { o, isFaculty, isHod } = await fileAccess(c, offeringId);
  if (!isFaculty && !isHod) throw new AccessError("academics.refuseNotYours");
  const cos = new Set(readOutcomes(o.course.outcomes).map((x) => x.code));
  const stray = input.coCodes.find((code) => !cos.has(code));
  if (stray) throw new RuleRefusal("academics.refuseUnknownOutcome", 422, { code: stray }, "coCodes");
  let fileId = stored.fileId ?? null;
  if (!fileId && input.fileId) {
    const spent = await db.uploadTicket.updateMany({ where: { fileId: input.fileId, userId: c.userId, consumedAt: null }, data: { consumedAt: new Date() } });
    if (spent.count === 0) throw new RuleRefusal("academics.refuseTicket", 422, undefined, "fileId");
    fileId = input.fileId;
  }
  if (!fileId && !input.url) throw new RuleRefusal("academics.refuseNoFileOrLink", 422, undefined, "url");
  if (!fileId && input.url && !WEB_LINK.test(input.url)) throw new RuleRefusal("academics.refuseNoFileOrLink", 422, undefined, "url");
  const file = await db.courseFile.upsert({ where: { offeringId }, create: { schoolId: c.schoolId, offeringId }, update: {}, select: { id: true } });
  const row = await db.courseFileItem.create({ data: { schoolId: c.schoolId, courseFileId: file.id, kind: input.kind, title: input.title, url: fileId ? null : input.url, fileId, coCodes: writeJson(input.coCodes), createdByUserId: c.userId }, select: { id: true } });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.coursefile.item", targetType: "CourseFileItem", targetId: row.id, meta: { offeringId, kind: input.kind, file: Boolean(fileId) } });
  return row;
}

/** The HOD marks the file reviewed, with a note the faculty member is sent. */
export async function reviewCourseFile(ctx: ActiveContext, offeringId: string, note: string): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["HOD"]);
  const { o, isHod } = await fileAccess(c, offeringId);
  if (!isHod) throw new AccessError("academics.refuseOtherDepartment");
  await db.courseFile.upsert({ where: { offeringId }, create: { schoolId: c.schoolId, offeringId, reviewedAt: new Date(), reviewedByUserId: c.userId, reviewNote: note }, update: { reviewedAt: new Date(), reviewedByUserId: c.userId, reviewNote: note } });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.coursefile.review", targetType: "CourseOffering", targetId: offeringId });
  if (o.facultyMembershipId && o.facultyMembershipId !== c.membershipId) {
    const f = await db.membership.findUnique({ where: { id: o.facultyMembershipId }, select: { userId: true } });
    if (f) await notify({ userId: f.userId, schoolId: c.schoolId, kind: "SYSTEM", titleKey: "academics.notifyReviewedTitle", titleVars: { course: o.course.code }, bodyKey: "academics.notifyReviewedBody", bodyVars: { course: `${o.course.code} ${o.course.name}`, note: note || "—" }, url: `/faculty/offerings/${offeringId}` });
  }
  return { changed: true };
}

/** Coverage for many offerings at once, for the homes: planned and taught weeks, and whether behind. */
export async function coverageBy(schoolId: string, offeringIds: string[], term: { startsOn: string; endsOn: string } | null, today: string): Promise<Map<string, { planned: number; taught: number; behind: boolean }>> {
  const out = new Map<string, { planned: number; taught: number; behind: boolean }>();
  if (!offeringIds.length) return out;
  const files = await db.courseFile.findMany({ where: { schoolId, offeringId: { in: offeringIds } }, select: { offeringId: true, planJson: true } });
  const elapsed = term ? termElapsed(term.startsOn, term.endsOn, today) : 0;
  for (const f of files) {
    const plan = readPlan(f.planJson);
    const taught = plan.filter((w) => w.taughtOn).length;
    out.set(f.offeringId, { planned: plan.length, taught, behind: plan.length > 0 && coverage(plan.length, taught, elapsed).behind });
  }
  return out;
}
