import "server-only";
import { partsGivenBy, type InternalSheet, type LockTotals, type MarksPart, type MarksPlan } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { notify } from "./notify";
import { readJson, writeJson } from "./json";
import { academicsCaller, departmentsOfMember, divisionNames, headsDepartment, nameOf, namesOf, passingRulesSaved, readCodes, readOutcomes, readPassingRules, registeredStudying, type Caller } from "./academics";
import { inUse } from "./academics-remove";
import { internalTotalHundredths, parseMarks, sumWeights } from "./academics-rules";
import { coursesOf } from "./exam-cell-academics";
import { fixedKey, fixedMarks } from "./internal-corrections";
import { readMarksPlan } from "./marks-plan";
import type { ActiveContext } from "./session";

/**
 * INTERNAL ASSESSMENT (the college's academics, 4 October 2026).
 *
 * An offering's internal marks are components — unit tests, assignments,
 * practicals, a viva, a project — each with its maximum and its WEIGHT, the
 * marks it contributes to the scheme's internal total
 * (passingRules.internalMax); the weights must add to exactly that before
 * the marks can be locked. The faculty member enters marks (by hand or from
 * a pasted sheet of roll numbers or student codes); a SECOND member of the
 * department — not the one who teaches it, not anyone who entered its marks
 * — countersigns a component; only then may the HOD release it to the
 * students; and the HOD locks the offering, which freezes every student's
 * total into InternalLock. After the lock every change is refused 409.
 *
 * A change to marks after the countersign takes the countersign away (the
 * colleague signed for other numbers); a released component's marks are
 * fixed. One student's mark that was typed wrong is put right after either by
 * a correction that somebody else agrees to (internal-corrections.ts).
 *
 * A COURSE WITH ITS OWN TABLE OF MARKS (Course.marksPlan, 24 December 2026):
 * each component counts to one of the parts the college gives, the weights
 * must fill each part, and the lock keeps every student's figure by part
 * beside the sum. A course without a table goes by the scheme's internal
 * total, as it did.
 *
 * FOR THE EXAMS MODULE: InternalLock, one row per offering, read through
 * `internalTotalsFor(offeringId)` — { outOf, lockedAt, totals: [{
 * studentMembershipId, total }] } with `total` in marks to two decimals out
 * of `outOf` (the scheme's internalMax, or the sum of the table's college
 * parts). Stored once by `lockInternal`, the
 * one writer, and recomputed by data:audit "academics-internal-lock".
 */

type Tx = typeof db;

const OFFERING = {
  id: true,
  termId: true,
  facultyMembershipId: true,
  courseId: true,
  course: { select: { code: true, name: true, outcomes: true, marksPlan: true, scheme: { select: { name: true, passingRules: true, programme: { select: { departmentId: true } } } } } },
} as const;

export async function offeringOf(c: Caller, offeringId: string) {
  const o = await db.courseOffering.findFirst({ where: { id: offeringId, schoolId: c.schoolId }, select: OFFERING });
  if (!o) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const departmentId = o.course.scheme.programme.departmentId;
  const isFaculty = o.facultyMembershipId === c.membershipId;
  const isHod = c.role === "HOD" && (await headsDepartment(c, departmentId));
  const sameDepartment = c.role === "FACULTY" || c.role === "HOD" ? (await departmentsOfMember(c.schoolId, c.membershipId)).includes(departmentId) : false;
  const rules = o.course.scheme.passingRules;
  // The course's own table, where the office gave it one, says the maximum; the scheme's stands for every other course.
  const own = o.course.marksPlan ? (await coursesOf(c.schoolId, [o.courseId])).get(o.courseId) : undefined;
  const plan = own?.plan ?? null;
  return { o, departmentId, isFaculty, isHod, sameDepartment, plan, internalMax: plan ? own!.rules.internalMax : readPassingRules(rules).internalMax, rulesSaved: own ? own.rulesSaved : passingRulesSaved(rules) };
}

/** The part of the table a component counts to: the one there is, else the one it names; null where it names none that the college gives. */
function placeOf(plan: MarksPlan, partKey: string | null): MarksPart | null {
  const parts = partsGivenBy(plan, "COLLEGE");
  return parts.length === 1 ? parts[0]! : (parts.find((p) => p.key === partKey) ?? null);
}

/** The components that count to one part. */
const placedIn = <K extends { partKey: string | null }>(plan: MarksPlan, key: string, components: readonly K[]): K[] => components.filter((k) => placeOf(plan, k.partKey)?.key === key);

/** A student's marks by college part, in hundredths. Each is rounded by itself, and the course's internal mark is their sum. */
const byPart = (plan: MarksPlan, components: readonly { id: string; maxMarks: number; weight: number; partKey: string | null }[], marks: ReadonlyMap<string, number | null>): Record<string, number> =>
  Object.fromEntries(partsGivenBy(plan, "COLLEGE").map((p) => [p.key, internalTotalHundredths(placedIn(plan, p.key, components), marks)]));
const sumOf = (parts: Record<string, number>) => Object.values(parts).reduce((a, x) => a + x, 0);

const isLocked = async (offeringId: string) => Boolean(await db.internalLock.findUnique({ where: { offeringId }, select: { id: true } }));

export async function registeredOn(offeringId: string, tx: Pick<Tx, "courseOffering" | "courseRegistration"> = db) {
  // The sheet's roster, the countersign's and the lock's (TA-003): not one who left before the term's last day.
  const term = await tx.courseOffering.findUnique({ where: { id: offeringId }, select: { term: { select: { endsOn: true } } } });
  const regs = await tx.courseRegistration.findMany({
    where: { offeringId, ...registeredStudying(term?.term.endsOn) },
    select: { studentMembershipId: true, student: { select: { studentCode: true, user: { select: { name: true, preferredName: true } }, academicSeat: { select: { divisionId: true } }, enrollments: { where: { status: "ACTIVE", class: { division: { isNot: null } } }, select: { rollNumber: true, class: { select: { division: { select: { id: true } } } } } } } } },
  });
  return regs
    .map((r) => ({ studentMembershipId: r.studentMembershipId, name: nameOf(r.student.user), studentCode: r.student.studentCode, rollNumber: r.student.enrollments.find((e) => e.class.division?.id === r.student.academicSeat?.divisionId)?.rollNumber ?? null }))
    .sort((a, b) => (a.rollNumber ?? 9999) - (b.rollNumber ?? 9999) || a.name.localeCompare(b.name));
}

/** The marks sheet: the faculty member, a colleague of the department (to countersign), the HOD, and the office and head to read. */
export async function internalSheet(ctx: ActiveContext, offeringId: string): Promise<InternalSheet> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD", "ADMIN", "PRINCIPAL"]);
  const { o, isFaculty, isHod, sameDepartment, internalMax, plan } = await offeringOf(c, offeringId);
  const office = c.role === "ADMIN" || c.role === "PRINCIPAL";
  if (!isFaculty && !isHod && !sameDepartment && !office) throw new AccessError("academics.refuseNotYours");
  const [components, students, lock] = await Promise.all([
    db.internalComponent.findMany({ where: { offeringId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, kind: true, maxMarks: true, weight: true, coCodes: true, partKey: true, moderatedByUserId: true, moderatedAt: true, releasedAt: true, marks: { select: { studentMembershipId: true, marksTenths: true, enteredByUserId: true, moderatedAt: true } } } }),
    registeredOn(offeringId),
    db.internalLock.findUnique({ where: { offeringId }, select: { lockedAt: true, lockedByUserId: true } }),
  ]);
  const userNames = await db.user.findMany({ where: { id: { in: [...components.map((k) => k.moderatedByUserId), lock?.lockedByUserId].filter((x): x is string => Boolean(x)) } }, select: { id: true, name: true, preferredName: true } });
  const userName = new Map(userNames.map((u) => [u.id, nameOf(u)]));
  const rules = components.map((k) => ({ id: k.id, maxMarks: k.maxMarks, weight: k.weight }));
  const enteredByMe = components.some((k) => enteredBy(k, c.userId));
  const parts = plan ? partsGivenBy(plan, "COLLEGE").map((p) => ({ key: p.key, name: p.name, short: p.short, kind: p.kind, max: p.max, placed: sumWeights(placedIn(plan, p.key, components)) })) : undefined;
  // A course marked in the examination alone has nothing to enter or lock here.
  const given = !parts || parts.length > 0;
  return {
    offeringId,
    courseCode: o.course.code,
    courseName: o.course.name,
    internalMax,
    weightTotal: sumWeights(components),
    components: components.map((k) => ({ id: k.id, name: k.name, kind: k.kind as "UNIT_TEST", maxMarks: k.maxMarks, weight: k.weight, coCodes: readCodes(k.coCodes), enteredCount: k.marks.length, moderated: Boolean(k.moderatedAt), moderatedByName: k.moderatedByUserId ? (userName.get(k.moderatedByUserId) ?? null) : null, released: Boolean(k.releasedAt), ...(plan ? { partKey: placeOf(plan, k.partKey)?.key ?? null } : {}) })),
    ...(parts ? { parts } : {}),
    students: students.map((s) => {
      const marks: Record<string, number | null> = {};
      const byComponent = new Map<string, number | null>();
      for (const k of components) {
        const m = k.marks.find((x) => x.studentMembershipId === s.studentMembershipId);
        if (m) {
          marks[k.id] = m.marksTenths === null ? null : m.marksTenths / 10;
          byComponent.set(k.id, m.marksTenths);
        }
      }
      const any = byComponent.size > 0;
      const figures = plan && any ? byPart(plan, components, byComponent) : null;
      return { studentMembershipId: s.studentMembershipId, name: s.name, rollNumber: s.rollNumber, marks, total: any ? (figures ? sumOf(figures) : internalTotalHundredths(rules, byComponent)) / 100 : null, ...(figures ? { parts: Object.fromEntries(Object.entries(figures).map(([key, v]) => [key, v / 100])) } : {}) };
    }),
    locked: lock ? { at: lock.lockedAt.toISOString(), byName: userName.get(lock.lockedByUserId) ?? null } : null,
    canEnter: !lock && given && (isFaculty || isHod),
    canModerate: !lock && sameDepartment && !isFaculty && !enteredByMe,
    canRelease: !lock && isHod,
    canLock: !lock && given && isHod,
  };
}

/**
 * What a saved component keeps as its part. A key the college gives no part by is refused, in a course without a table
 * too; with several parts and no key the part is asked for, by name. With one part no key is needed or made up.
 */
async function partKeyFor(tx: Tx, plan: MarksPlan | null, offeringId: string, input: { id?: string; weight: number; partKey?: string | null }): Promise<string | null> {
  const sent = input.partKey || null;
  const parts = plan ? partsGivenBy(plan, "COLLEGE") : [];
  if (plan && !parts.length) throw new RuleRefusal("academics.refuseNoCollegePart", 422);
  if (sent && !parts.some((p) => p.key === sent)) throw new RuleRefusal("academics.refuseUnknownPart", 422, undefined, "partKey");
  // A save that says nothing of the part, as an installed phone's or an older page's, leaves the component where it is.
  const key = input.id && input.partKey === undefined ? ((await tx.internalComponent.findFirst({ where: { id: input.id, offeringId }, select: { partKey: true } }))?.partKey ?? null) : sent;
  if (!plan) return key;
  const part = placeOf(plan, key);
  if (!part) throw new RuleRefusal("academics.refusePartNeeded", 422, { parts: parts.map((p) => p.name).join(", ") }, "partKey");
  const others = await tx.internalComponent.findMany({ where: { offeringId, ...(input.id ? { NOT: { id: input.id } } : {}) }, select: { weight: true, partKey: true } });
  const total = sumWeights(placedIn(plan, part.key, others)) + input.weight;
  if (total > part.max) throw new RuleRefusal("academics.refuseWeightsOverPart", 422, { part: part.name, max: part.max, total }, "weight");
  return parts.some((p) => p.key === key) ? key : null;
}

/**
 * A component added or changed by the faculty member or the HOD; refused once locked or released, or when the weights
 * would pass the scheme's internal total, or the table's part it counts to. Placing a component that stood in no part,
 * as after the office gave the course its table, changes no mark: a released one may be placed, and a countersign stands.
 */
export async function saveComponent(ctx: ActiveContext, offeringId: string, input: { id?: string; name: string; kind: string; maxMarks: number; weight: number; coCodes: string[]; partKey?: string | null }): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const { o, isFaculty, isHod, internalMax, plan } = await offeringOf(c, offeringId);
  if (!isFaculty && !isHod) throw new AccessError("academics.refuseNotYours");
  if (await isLocked(offeringId)) throw new RuleRefusal("academics.refuseLocked", 409);
  const cos = new Set(readOutcomes(o.course.outcomes).map((x) => x.code));
  const stray = input.coCodes.find((code) => !cos.has(code));
  if (stray) throw new RuleRefusal("academics.refuseUnknownOutcome", 422, { code: stray }, "coCodes");
  // Under the offering's lock, as a mark is: two saves at once cannot overfill a part, and none lands after the HOD's lock.
  const write = async (tx: Tx): Promise<{ id: string; partKey: string | null }> => {
    await lockOffering(tx, offeringId);
    if (await tx.internalLock.findUnique({ where: { offeringId }, select: { id: true } })) throw new RuleRefusal("academics.refuseLocked", 409);
    const partKey = await partKeyFor(tx, plan, offeringId, input);
    const others = await tx.internalComponent.findMany({ where: { offeringId, ...(input.id ? { NOT: { id: input.id } } : {}) }, select: { weight: true } });
    if (!plan && sumWeights(others) + input.weight > internalMax) throw new RuleRefusal("academics.refuseWeightsOver", 422, { max: internalMax }, "weight");
    const data = { name: input.name, kind: input.kind, maxMarks: input.maxMarks, weight: input.weight, coCodes: writeJson(input.coCodes), partKey };
    if (input.id) {
      const k = await tx.internalComponent.findFirst({ where: { id: input.id, offeringId }, select: { id: true, name: true, kind: true, maxMarks: true, weight: true, coCodes: true, partKey: true, releasedAt: true, marks: { select: { marksTenths: true } } } });
      if (!k) throw new AccessError("access.entryNotFound", "NOT_FOUND");
      const placing = plan !== null && placeOf(plan, k.partKey) === null && k.name === input.name && k.kind === input.kind && k.maxMarks === input.maxMarks && k.weight === input.weight && writeJson(readCodes(k.coCodes)) === data.coCodes;
      if (k.releasedAt && !placing) throw new RuleRefusal("academics.refuseReleased", 409);
      if (k.marks.some((m) => (m.marksTenths ?? 0) > input.maxMarks * 10)) throw new RuleRefusal("academics.refuseOverMax", 422, { max: input.maxMarks }, "maxMarks");
      if (placing) await tx.internalComponent.update({ where: { id: k.id }, data: { partKey } });
      else await tx.internalComponent.update({ where: { id: k.id }, data: { ...data, moderatedAt: null, moderatedByUserId: null, marks: { updateMany: { where: {}, data: { moderatedAt: null, moderatedByUserId: null } } } } });
      return { id: k.id, partKey };
    }
    return { id: (await tx.internalComponent.create({ data: { schoolId: c.schoolId, offeringId, position: others.length, ...data }, select: { id: true } })).id, partKey };
  };
  let saved: { id: string; partKey: string | null };
  try {
    saved = await db.$tenantTransaction((raw) => write(raw as Tx));
  } catch (e) {
    if (typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002") throw new RuleRefusal("academics.refuseCodeTaken", 409, undefined, "name");
    throw e;
  }
  const { id, partKey } = saved;
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.internal.component", targetType: "InternalComponent", targetId: id, meta: { offeringId, name: input.name, maxMarks: input.maxMarks, weight: input.weight, ...(partKey ? { part: partKey } : {}) } });
  return { id };
}

/** Refuses marks for whoever is not on the course now: by name where they were on it when the page was opened, so that the teacher knows whose line to leave. */
async function assertOnCourse(tx: Pick<Tx, "courseRegistration">, offeringId: string, now: ReadonlyMap<string, string>, ids: readonly string[]): Promise<void> {
  const off = ids.filter((id) => !now.has(id));
  if (!off.length) return;
  const were = await tx.courseRegistration.findMany({ where: { offeringId, studentMembershipId: { in: off } }, select: { student: { select: { user: { select: { name: true, preferredName: true } } } } } });
  if (were.length < new Set(off).size) throw new RuleRefusal("academics.refuseNotRegistered", 422, undefined, "entries");
  throw new RuleRefusal("academics.refuseNoLongerRegistered", 422, { names: were.map((r) => nameOf(r.student.user)).sort((a, b) => a.localeCompare(b)).join(", ") }, "entries");
}

/**
 * Marks for one component: a list of { student, marks } (null for absent),
 * or a pasted sheet whose lines are a roll number or student code and the
 * marks ("AB" absent). Lines that name nobody on the offering, or give no
 * number, or more than the maximum, are skipped and said. A change after the
 * countersign takes it away; a released component is fixed.
 */
export async function saveInternalMarks(ctx: ActiveContext, offeringId: string, input: { componentId: string; entries?: { studentMembershipId: string; marks: number | null; typed?: string }[]; sheet?: string }): Promise<{ saved: number; skipped: { line: number; reason: "UNKNOWN_STUDENT" | "AMBIGUOUS_STUDENT" | "BAD_MARKS" | "OVER_MAX" }[] }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const { o, isFaculty, isHod } = await offeringOf(c, offeringId);
  if (!isFaculty && !isHod) throw new AccessError("academics.refuseNotYours");
  if (await isLocked(offeringId)) throw new RuleRefusal("academics.refuseLocked", 409);
  const k = await db.internalComponent.findFirst({ where: { id: input.componentId, offeringId }, select: { id: true, kind: true, maxMarks: true, releasedAt: true, moderatedAt: true, name: true } });
  if (!k) throw new RuleRefusal("academics.refuseUnknownComponent", 422, undefined, "componentId");
  if (k.releasedAt) throw new RuleRefusal("academics.refuseReleased", 409);
  const students = await registeredOn(offeringId);
  const names = new Map(students.map((s) => [s.studentMembershipId, s.name]));
  const skipped: { line: number; reason: "UNKNOWN_STUDENT" | "AMBIGUOUS_STUDENT" | "BAD_MARKS" | "OVER_MAX" }[] = [];
  const rows: { studentMembershipId: string; tenths: number | null }[] = [];
  if (input.entries) {
    await assertOnCourse(db, offeringId, names, input.entries.map((e) => e.studentMembershipId));
    for (const [i, e] of input.entries.entries()) {
      // What was typed in the box where it is no number and not AB: refused, and never the null of an absent student.
      if (e.typed !== undefined) throw new RuleRefusal("academics.refuseBadMarks", 422, { name: names.get(e.studentMembershipId)!, value: e.typed }, `entries.${i}.marks`);
      const tenths = e.marks === null ? null : Math.round(e.marks * 10);
      if (tenths !== null && tenths > k.maxMarks * 10) throw new RuleRefusal("academics.refuseOverMaxOf", 422, { name: names.get(e.studentMembershipId)!, max: k.maxMarks }, `entries.${i}.marks`);
      rows.push({ studentMembershipId: e.studentMembershipId, tenths });
    }
  } else if (input.sheet) {
    // A roll number is its own division's (TA-055): on an offering shared across divisions two students hold
    // roll 7, so a key held by more than one student names nobody, and its line is skipped as ambiguous.
    const byKey = new Map<string, Set<string>>();
    const keep = (key: string, id: string) => byKey.set(key, (byKey.get(key) ?? new Set<string>()).add(id));
    for (const s of students) {
      if (s.rollNumber !== null) keep(String(s.rollNumber), s.studentMembershipId);
      if (s.studentCode) keep(s.studentCode.toUpperCase(), s.studentMembershipId);
    }
    input.sheet.split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim();
      if (!line) return;
      const [who = "", value = ""] = line.split(/[,\t;]/).map((x) => x.trim().replace(/^"|"$/g, ""));
      const named = byKey.get(who.toUpperCase());
      if (named && named.size > 1) return void skipped.push({ line: i + 1, reason: "AMBIGUOUS_STUDENT" });
      const id = named ? [...named][0] : undefined;
      if (!id) {
        // A header line is not a student; anything else that names nobody is said.
        if (i > 0 || /\d/.test(who)) skipped.push({ line: i + 1, reason: "UNKNOWN_STUDENT" });
        return;
      }
      const tenths = parseMarks(value);
      if (tenths === undefined) return void skipped.push({ line: i + 1, reason: "BAD_MARKS" });
      if (tenths !== null && tenths > k.maxMarks * 10) return void skipped.push({ line: i + 1, reason: "OVER_MAX" });
      rows.push({ studentMembershipId: id, tenths });
    });
  } else throw new RuleRefusal("common.checkTheForm", 422, undefined, "entries");
  if (rows.length) {
    // Under the offering's row lock (TA-238), the lock the countersign and the HOD's lock take too: the lock,
    // the release, the countersign and the earlier marks are read again here, so a countersign or a lock that
    // landed since the reads above is seen, and never stands over marks written after it.
    const written = await db.$tenantTransaction(async (raw) => {
      const tx = raw as Tx;
      await lockOffering(tx, offeringId);
      if (await tx.internalLock.findUnique({ where: { offeringId }, select: { id: true } })) throw new RuleRefusal("academics.refuseLocked", 409);
      const now = await tx.internalComponent.findUniqueOrThrow({ where: { id: k.id }, select: { releasedAt: true, moderatedAt: true } });
      if (now.releasedAt) throw new RuleRefusal("academics.refuseReleased", 409);
      // A course is given up under the offering's row too (withdrawCourse): read again, so that no mark lands for somebody who has.
      await assertOnCourse(tx, offeringId, new Map((await registeredOn(offeringId, tx)).map((s) => [s.studentMembershipId, s.name])), rows.map((r) => r.studentMembershipId));
      const existing = new Map((await tx.internalMark.findMany({ where: { componentId: k.id }, select: { studentMembershipId: true, marksTenths: true } })).map((m) => [m.studentMembershipId, m.marksTenths]));
      const changed = rows.filter((r) => !existing.has(r.studentMembershipId) || existing.get(r.studentMembershipId) !== r.tenths);
      // A mark agreed to by a request, or held by a published result, is not typed over where the student came from another class.
      const fixed = changed.length ? await fixedMarks(tx, { schoolId: c.schoolId, offeringId, termId: o.termId, courseId: o.courseId }, changed.map((r) => r.studentMembershipId)) : new Map<string, number | null>();
      for (const r of changed) {
        const held = fixed.get(fixedKey(r.studentMembershipId, k));
        const stands = existing.has(r.studentMembershipId) ? existing.get(r.studentMembershipId)! : held;
        if (held !== undefined && stands !== r.tenths) throw new RuleRefusal(stands === null ? "academics.refuseMarkFixedAbsent" : "academics.refuseMarkFixed", 409, { name: names.get(r.studentMembershipId)!, mark: String((stands ?? 0) / 10) }, "entries");
      }
      for (const r of changed) {
        await tx.internalMark.upsert({
          where: { componentId_studentMembershipId: { componentId: k.id, studentMembershipId: r.studentMembershipId } },
          create: { schoolId: c.schoolId, componentId: k.id, studentMembershipId: r.studentMembershipId, marksTenths: r.tenths, enteredByUserId: c.userId },
          update: { marksTenths: r.tenths, enteredByUserId: c.userId, enteredAt: new Date(), moderatedByUserId: null, moderatedAt: null },
        });
      }
      // The countersign was for the numbers as they were.
      const cleared = changed.length > 0 && Boolean(now.moderatedAt);
      if (cleared) {
        await tx.internalComponent.update({ where: { id: k.id }, data: { moderatedAt: null, moderatedByUserId: null } });
        await tx.internalMark.updateMany({ where: { componentId: k.id }, data: { moderatedAt: null, moderatedByUserId: null } });
      }
      return { changed: changed.length, cleared };
    });
    if (written.changed) await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.internal.marks", targetType: "InternalComponent", targetId: k.id, meta: { offeringId, changed: written.changed, countersignCleared: written.cleared } });
  }
  return { saved: rows.length, skipped };
}

/** Whether this person entered a mark of the test. One brought from another division (carryMarks) comes with its countersign while the test has none, and does not keep that division's teacher from countersigning here. */
const enteredBy = (k: { moderatedAt: Date | null; marks: { enteredByUserId: string; moderatedAt: Date | null }[] }, userId: string) => k.marks.some((m) => m.enteredByUserId === userId && (m.moderatedAt === null || k.moderatedAt !== null));

/** One test of two classes of a course: the same name, whatever its letters' case, the same kind and the same maximum. */
export const testKey = (k: { name: string; kind: string; maxMarks: number }) => `${k.name.trim().toLowerCase()}|${k.kind}|${k.maxMarks}`;

/**
 * A student's test marks brought along to the classes they are now registered on, from any other class of the same
 * course and term (a change of division; the owner, 22 December 2026). A mark is copied where the class has the same
 * test and no mark stands, never into locked marks; the old class keeps its own row. A mark countersigned there stays
 * countersigned. One that is not takes the test's countersign away, as any later mark does, and does not enter a
 * released test, whose marks are fixed. In a course with its own table of marks, a test that counts to another part in
 * the new class is another test. The tests whose marks stay behind are answered, for the office to be told.
 */
export async function carryMarks(tx: Tx, schoolId: string, studentMembershipId: string, offeringIds: readonly string[]): Promise<{ offeringId: string; courseCode: string; courseName: string; test: string }[]> {
  if (!offeringIds.length) return [];
  const component = { id: true, name: true, kind: true, maxMarks: true, partKey: true, moderatedAt: true, releasedAt: true } as const;
  const mine = await tx.internalMark.findMany({ where: { schoolId, studentMembershipId }, orderBy: { enteredAt: "desc" }, select: { marksTenths: true, enteredByUserId: true, enteredAt: true, moderatedByUserId: true, moderatedAt: true, component: { select: { ...component, offeringId: true, offering: { select: { termId: true, courseId: true, lock: { select: { id: true } } } } } } } });
  if (!mine.length) return [];
  const offerings = await tx.courseOffering.findMany({ where: { schoolId, id: { in: [...offeringIds] } }, orderBy: { id: "asc" }, select: { id: true, termId: true, courseId: true, course: { select: { code: true, name: true, marksPlan: true } } } });
  const left: { offeringId: string; courseCode: string; courseName: string; test: string }[] = [];
  for (const o of offerings) {
    const brought = mine.filter((m) => m.component.offeringId !== o.id && m.component.offering.termId === o.termId && m.component.offering.courseId === o.courseId);
    if (!brought.length) continue;
    await lockOffering(tx, o.id);
    const locked = await tx.internalLock.findUnique({ where: { offeringId: o.id }, select: { id: true } });
    const tests = new Map((await tx.internalComponent.findMany({ where: { offeringId: o.id }, select: component })).map((k) => [testKey(k), k]));
    const stands = new Set((await tx.internalMark.findMany({ where: { studentMembershipId, component: { offeringId: o.id } }, select: { componentId: true } })).map((m) => m.componentId));
    const seen = new Set<string>();
    const plan = readMarksPlan(o.course.marksPlan);
    for (const m of brought) {
      const key = testKey(m.component);
      const named = tests.get(key);
      const [there, here] = plan && named ? [placeOf(plan, m.component.partKey), placeOf(plan, named.partKey)] : [null, null];
      const to = there && here && there.key !== here.key ? undefined : named;
      if (seen.has(key) || (to && stands.has(to.id))) continue;
      seen.add(key);
      const signed = m.moderatedAt !== null;
      if (locked || !to || (to.releasedAt && !signed)) {
        // The old class's own lock already holds the student's total.
        if (!(locked && m.component.offering.lock)) left.push({ offeringId: o.id, courseCode: o.course.code, courseName: o.course.name, test: m.component.name });
        continue;
      }
      await tx.internalMark.create({ data: { schoolId, componentId: to.id, studentMembershipId, marksTenths: m.marksTenths, enteredByUserId: m.enteredByUserId, enteredAt: m.enteredAt, moderatedByUserId: m.moderatedByUserId, moderatedAt: m.moderatedAt } });
      if (to.moderatedAt && !signed) {
        await tx.internalComponent.update({ where: { id: to.id }, data: { moderatedAt: null, moderatedByUserId: null } });
        await tx.internalMark.updateMany({ where: { componentId: to.id }, data: { moderatedAt: null, moderatedByUserId: null } });
      }
    }
  }
  return left;
}

/** The offering's row, held to the end of the transaction: the one lock a save, a countersign, a release and the HOD's lock of its internal marks queue on (TA-238). */
export async function lockOffering(tx: Tx, offeringId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "CourseOffering" WHERE "id" = ${offeringId} FOR UPDATE`;
}

/** An internal test put there by mistake, taken off by the faculty member or the HOD while nobody has a mark in it. */
export async function removeComponent(ctx: ActiveContext, componentId: string): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const k = await db.internalComponent.findFirst({ where: { id: componentId, schoolId: c.schoolId }, select: { name: true, offeringId: true } });
  if (!k) return { changed: false };
  const { isFaculty, isHod } = await offeringOf(c, k.offeringId);
  if (!isFaculty && !isHod) throw new AccessError("academics.refuseNotYours");
  const changed = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockOffering(tx, k.offeringId);
    if (await tx.internalLock.findUnique({ where: { offeringId: k.offeringId }, select: { id: true } })) throw new RuleRefusal("academics.refuseLocked", 409);
    if (await inUse(tx, "COMPONENT", componentId)) throw new RuleRefusal("academics.refuseUsedCOMPONENT", 409, { name: k.name });
    return (await tx.internalComponent.deleteMany({ where: { id: componentId } })).count > 0;
  });
  if (changed) await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.internal.componentRemove", targetType: "InternalComponent", targetId: componentId, meta: { offeringId: k.offeringId, name: k.name } });
  return { changed };
}

/** A second member of the department countersigns a component: not its teacher, not anyone who entered its marks; every registered student must have an entry. */
export async function moderateComponent(ctx: ActiveContext, componentId: string): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const k = await db.internalComponent.findFirst({ where: { id: componentId, schoolId: c.schoolId }, select: { id: true, offeringId: true, moderatedAt: true, marks: { select: { studentMembershipId: true, enteredByUserId: true, moderatedAt: true } } } });
  if (!k) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const { isFaculty, sameDepartment } = await offeringOf(c, k.offeringId);
  if (!sameDepartment) throw new AccessError("academics.refuseOtherDepartment");
  if (isFaculty || enteredBy(k, c.userId)) throw new RuleRefusal("academics.refuseOwnModeration", 409);
  if (await isLocked(k.offeringId)) throw new RuleRefusal("academics.refuseLocked", 409);
  if (k.moderatedAt) return { changed: false };
  const students = await registeredOn(k.offeringId);
  const now = new Date();
  // The marks the countersign stands over are read under the offering's lock (TA-238): a save waiting on it
  // writes after, and takes the countersign away; one that went first is what is countersigned.
  const changed = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockOffering(tx, k.offeringId);
    if (await tx.internalLock.findUnique({ where: { offeringId: k.offeringId }, select: { id: true } })) throw new RuleRefusal("academics.refuseLocked", 409);
    const fresh = await tx.internalComponent.findUniqueOrThrow({ where: { id: k.id }, select: { moderatedAt: true, marks: { select: { studentMembershipId: true, enteredByUserId: true, moderatedAt: true } } } });
    if (fresh.moderatedAt) return false;
    if (enteredBy(fresh, c.userId)) throw new RuleRefusal("academics.refuseOwnModeration", 409);
    const entered = new Set(fresh.marks.map((m) => m.studentMembershipId));
    if (!students.length || students.some((s) => !entered.has(s.studentMembershipId))) throw new RuleRefusal("academics.refuseIncomplete", 409);
    const moved = await tx.internalComponent.updateMany({ where: { id: k.id, moderatedAt: null }, data: { moderatedAt: now, moderatedByUserId: c.userId } });
    if (!moved.count) return false;
    await tx.internalMark.updateMany({ where: { componentId: k.id }, data: { moderatedAt: now, moderatedByUserId: c.userId } });
    return true;
  });
  if (!changed) return { changed: false };
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.internal.moderate", targetType: "InternalComponent", targetId: k.id, meta: { offeringId: k.offeringId } });
  return { changed: true };
}

/** The HOD releases a countersigned component to the students, who are told. */
export async function releaseComponent(ctx: ActiveContext, componentId: string): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["HOD"]);
  const k = await db.internalComponent.findFirst({ where: { id: componentId, schoolId: c.schoolId }, select: { id: true, name: true, offeringId: true, moderatedAt: true, releasedAt: true } });
  if (!k) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const { o, isHod } = await offeringOf(c, k.offeringId);
  if (!isHod) throw new AccessError("academics.refuseOtherDepartment");
  if (k.releasedAt) return { changed: false };
  if (!k.moderatedAt) throw new RuleRefusal("academics.refuseNotModerated", 409);
  // Released only while still countersigned, read under the offering's lock (TA-238): a save that took the countersign away since is seen.
  const released = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockOffering(tx, k.offeringId);
    const fresh = await tx.internalComponent.findUniqueOrThrow({ where: { id: k.id }, select: { moderatedAt: true, releasedAt: true } });
    if (fresh.releasedAt) return false;
    if (!fresh.moderatedAt) throw new RuleRefusal("academics.refuseNotModerated", 409);
    await tx.internalComponent.update({ where: { id: k.id }, data: { releasedAt: new Date(), releasedByUserId: c.userId } });
    return true;
  });
  if (!released) return { changed: false };
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.internal.release", targetType: "InternalComponent", targetId: k.id, meta: { offeringId: k.offeringId } });
  const students = await db.courseRegistration.findMany({ where: { offeringId: k.offeringId, status: "REGISTERED" }, select: { student: { select: { userId: true } } } });
  const vars = { course: `${o.course.code} ${o.course.name}`, component: k.name };
  for (const s of students) await notify({ userId: s.student.userId, schoolId: c.schoolId, kind: "GRADE", titleKey: "academics.notifyReleasedTitle", titleVars: vars, bodyKey: "academics.notifyReleasedBody", bodyVars: vars, url: "/student/academics" });
  return { changed: true };
}

/** A table's lock: every component in a part of it, and every part full to its maximum. */
function checkPartsFull(plan: MarksPlan, components: readonly { name: string; weight: number; partKey: string | null }[]): void {
  const stray = components.filter((k) => !placeOf(plan, k.partKey));
  if (stray.length) throw new RuleRefusal("academics.refuseNotPlaced", 409, { tests: stray.map((k) => k.name).join(", ") });
  for (const p of partsGivenBy(plan, "COLLEGE")) {
    const placed = sumWeights(placedIn(plan, p.key, components));
    if (placed !== p.max) throw new RuleRefusal("academics.refusePartNotFull", 409, { part: p.name, placed, max: p.max });
  }
}

/** The lock waits for a mark or AB of every student in every test, and says whose is missing: one student who joined late holds up the class. */
function refuseMissing(components: readonly { name: string; marks: { studentMembershipId: string }[] }[], students: readonly { studentMembershipId: string; name: string }[]): void {
  const missing = students.flatMap((s) => {
    const tests = components.filter((k) => !k.marks.some((m) => m.studentMembershipId === s.studentMembershipId)).map((k) => k.name);
    return tests.length ? [`${s.name} (${tests.join(", ")})`] : [];
  });
  if (!missing.length) return;
  const names = missing.slice(0, 10).join("; ");
  if (missing.length > 10) throw new RuleRefusal("academics.refuseLockMissingMore", 409, { names, more: missing.length - 10 });
  throw new RuleRefusal("academics.refuseLockMissing", 409, { names });
}

/**
 * The HOD locks an offering's internal marks: the weights add to the
 * scheme's internal total, or fill each college part of the course's own
 * table, every component is countersigned, every
 * registered student has an entry in each. The totals are frozen into
 * InternalLock (the exams module's to read); from here every change is 409.
 */
export async function lockInternal(ctx: ActiveContext, offeringId: string): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["HOD"]);
  const { o, isHod, internalMax, rulesSaved, plan } = await offeringOf(c, offeringId);
  if (!isHod) throw new AccessError("academics.refuseOtherDepartment");
  if (await isLocked(offeringId)) return { changed: false };
  // No lock on a guessed maximum (the owner's choice on TA-070): the totals would be frozen out of a figure nobody saved.
  if (!rulesSaved) throw new RuleRefusal("academics.refuseRulesUnsaved", 409, { schemes: o.course.scheme.name });
  if (plan && !partsGivenBy(plan, "COLLEGE").length) throw new RuleRefusal("academics.refuseNoCollegePart", 409);
  const students = await registeredOn(offeringId);
  // The marks are read and the totals frozen under the offering's lock (TA-238), so a save that passed its own
  // lock check either wrote before (and is in the totals, or took a countersign away) or waits and is refused.
  const locked = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockOffering(tx, offeringId);
    if (await tx.internalLock.findUnique({ where: { offeringId }, select: { id: true } })) return null;
    // The course's table stands still from here on: the office's save takes the same row, and refuses once a lock is there.
    const [table] = await tx.$queryRaw<{ marksPlan: string | null }[]>`SELECT "marksPlan" FROM "Course" WHERE "id" = ${o.courseId} FOR SHARE`;
    if ((table?.marksPlan ?? null) !== o.course.marksPlan) throw new RuleRefusal("academics.refuseTableChanged", 409);
    // So does the scheme, whose save takes its courses' rows: its maximum is read again here, and a new one is what the tests must add to.
    const { scheme } = await tx.course.findUniqueOrThrow({ where: { id: o.courseId }, select: { scheme: { select: { passingRules: true } } } });
    const outOf = plan ? internalMax : readPassingRules(scheme.passingRules).internalMax;
    const components = await tx.internalComponent.findMany({ where: { offeringId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, maxMarks: true, weight: true, partKey: true, moderatedAt: true, marks: { select: { studentMembershipId: true, marksTenths: true } } } });
    if (plan) checkPartsFull(plan, components);
    else if (!components.length || sumWeights(components) !== outOf) throw new RuleRefusal("academics.refuseWeightsNotTotal", 409, { max: outOf, total: sumWeights(components) });
    if (components.some((k) => !k.moderatedAt)) throw new RuleRefusal("academics.refuseNotModerated", 409);
    refuseMissing(components, students);
    const frozen = lockTotals(components, students.map((s) => s.studentMembershipId), plan);
    await tx.internalLock.create({ data: { schoolId: c.schoolId, offeringId, termId: o.termId, outOf, totalsJson: writeJson(frozen), lockedByUserId: c.userId } });
    return { students: frozen.length, outOf };
  });
  if (!locked) return { changed: false };
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.internal.lock", targetType: "CourseOffering", targetId: offeringId, meta: locked });
  return { changed: true };
}

/** The frozen totals, in the order of the students: the one computation the lock and the audit share. By the course's own table, each student's figure by part is beside their sum. */
export function lockTotals(components: { id: string; maxMarks: number; weight: number; partKey?: string | null; marks: { studentMembershipId: string; marksTenths: number | null }[] }[], studentIds: string[], plan: MarksPlan | null = null): LockTotals {
  return studentIds.map((sid) => {
    const marks = new Map<string, number | null>();
    for (const k of components) {
      const m = k.marks.find((x) => x.studentMembershipId === sid);
      if (m) marks.set(k.id, m.marksTenths);
    }
    if (!plan) return { studentMembershipId: sid, totalHundredths: internalTotalHundredths(components, marks) };
    const parts = byPart(plan, components.map((k) => ({ ...k, partKey: k.partKey ?? null })), marks);
    return { studentMembershipId: sid, totalHundredths: sumOf(parts), parts };
  });
}

/**
 * THE EXAMS MODULE'S READ: an offering's locked internal totals, or null
 * while it is not locked. `total` is in marks to two decimals, out of
 * `outOf`.
 */
export async function internalTotalsFor(offeringId: string): Promise<{ offeringId: string; termId: string; outOf: number; lockedAt: string; totals: { studentMembershipId: string; total: number }[] } | null> {
  const lock = await db.internalLock.findUnique({ where: { offeringId }, select: { offeringId: true, termId: true, outOf: true, lockedAt: true, totalsJson: true } });
  if (!lock) return null;
  const totals = readJson<{ studentMembershipId: string; totalHundredths: number }[]>(lock.totalsJson, []);
  return { offeringId: lock.offeringId, termId: lock.termId, outOf: lock.outOf, lockedAt: lock.lockedAt.toISOString(), totals: totals.map((t) => ({ studentMembershipId: t.studentMembershipId, total: t.totalHundredths / 100 })) };
}

/** What a student sees: the components released to them, with their marks, and the part each counts to where the course's own table has several. */
export async function releasedMarksFor(studentMembershipId: string, termId: string) {
  const regs = await db.courseRegistration.findMany({ where: { studentMembershipId, termId, status: "REGISTERED" }, select: { offeringId: true, schoolId: true, offering: { select: { courseId: true, course: { select: { code: true, name: true, marksPlan: true } }, components: { where: { releasedAt: { not: null } }, orderBy: { position: "asc" }, select: { name: true, kind: true, maxMarks: true, weight: true, partKey: true, marks: { where: { studentMembershipId }, select: { marksTenths: true } }, corrections: { where: { studentMembershipId, status: "AGREED" }, orderBy: { decidedAt: "desc" }, take: 1, select: { fromTenths: true, decidedAt: true } } } } } } } });
  const own = regs.filter((r) => r.offering.course.marksPlan);
  const facts = own.length ? await coursesOf(own[0]!.schoolId, own.map((r) => r.offering.courseId)) : new Map<string, never>();
  const partOf = (courseId: string, partKey: string | null) => {
    const plan = facts.get(courseId)?.plan;
    const part = plan && partsGivenBy(plan, "COLLEGE").length > 1 ? placeOf(plan, partKey) : null;
    return part ? { part: part.name } : {};
  };
  return regs
    .filter((r) => r.offering.components.length)
    .map((r) => ({ offeringId: r.offeringId, courseCode: r.offering.course.code, courseName: r.offering.course.name, components: r.offering.components.map((k) => ({ name: k.name, kind: k.kind as "UNIT_TEST", maxMarks: k.maxMarks, weight: k.weight, marks: k.marks[0]?.marksTenths === null || k.marks[0] === undefined ? null : k.marks[0].marksTenths / 10, ...partOf(r.offering.courseId, k.partKey), ...(k.corrections[0]?.decidedAt ? { corrected: { from: k.corrections[0].fromTenths === null ? null : k.corrections[0].fromTenths / 10, at: k.corrections[0].decidedAt.toISOString() } } : {}) })) }));
}

/** The components of the department's offerings this member may countersign (for their home). */
export async function toModerateFor(c: Caller): Promise<{ componentId: string; offeringId: string; courseCode: string; name: string; divisionName: string | null; facultyName: string | null }[]> {
  const depts = await departmentsOfMember(c.schoolId, c.membershipId);
  if (!depts.length) return [];
  const rows = await db.internalComponent.findMany({
    where: { schoolId: c.schoolId, moderatedAt: null, offering: { lock: null, course: { scheme: { programme: { departmentId: { in: depts } } } }, NOT: { facultyMembershipId: c.membershipId } }, marks: { some: {}, none: { enteredByUserId: c.userId, moderatedAt: null } } },
    select: { id: true, name: true, offeringId: true, offering: { select: { facultyMembershipId: true, divisionId: true, course: { select: { code: true } } } } },
    take: 50,
  });
  const [names, divisions] = await Promise.all([namesOf(rows.map((r) => r.offering.facultyMembershipId)), divisionNames(rows.map((r) => r.offering.divisionId))]);
  return rows.map((r) => ({ componentId: r.id, offeringId: r.offeringId, courseCode: r.offering.course.code, name: r.name, divisionName: divisions.get(r.offering.divisionId ?? "") ?? null, facultyName: r.offering.facultyMembershipId ? (names.get(r.offering.facultyMembershipId) ?? null) : null }));
}
