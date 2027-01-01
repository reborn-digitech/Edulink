import "server-only";
import { isCollegeKind } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { getT } from "./i18n/server";
import { audit } from "./audit";
import { recordDeparture, type DepartureInput } from "./school-record";
import { returnOf, type DepositReturn } from "./deposits";
import { readJson, writeJson } from "./json";
import { noDuesFor, cautionReturnFor } from "./no-dues";
import { collegeDesk, kindOf } from "./college-office";
import { myStudentConsent } from "./student-consent";
import type { ActiveContext } from "./session";
import { isModuleOn } from "./modules";
import { programmeCompletion } from "./exam-cell-after";
import { headsShortWords, type HeadShort } from "./academics-credits";
import { lastSemester } from "./programme-facts";
import { dateKeyInZone, isDateKey, todayKey } from "./dates";
import { RuleRefusal } from "./rule-refusal";

/**
 * A COLLEGE STUDENT'S RECORD AND LEAVING (4 October 2026).
 *
 * THE CERTIFICATE'S COLLEGE FIELDS. A college issues the school's
 * certificates (bonafide, character, transfer) and three of its own
 * (migration, provisional, course completion) from the same engine —
 * templates with [[placeholders]], serials under the year's lock, the public
 * check by code. `collegeFacts` is what the [[college.*]] placeholders read:
 * the programme, the university's PRN, the year of entry, the APAAR and ABC
 * ids from the record, and the year of passing and the result from the
 * exams module's published results once the programme is finished. A placeholder
 * that reads nothing prints a dash and is named on the issue screen, as
 * every certificate does.
 *
 * LEAVING. The office records a college student's leaving only when the
 * LEAVING no-dues clearance is complete (library, hostel, accounts, the lab);
 * the departure itself is the school's (school-record.ts `recordDeparture`:
 * the leaving record, the TC's data, and the ALUMNUS membership opened in the
 * same transaction); the programme enrolment closes (COMPLETED for a
 * graduate, LEFT otherwise); and the caution deposit the college returns,
 * net of anything still owed, is RECORDED on the clearance with the bank's
 * reference — paid from the college's own account (decision 0003).
 */

export type CollegeFacts = { programme: string | null; prn: string | null; yearOfEntry: string | null; yearOfPassing: string | null; apaarId: string | null; abcId: string | null; result: string | null };

/**
 * The year of passing and the final result, from the exams module's published
 * results: the year the last of them first came out and the class the whole
 * programme's average earns, once the programme is finished (exam-cell-after.ts
 * programmeCompletion, the degree's own checks). Until then both print a dash:
 * a migration certificate may go to a student who leaves part way.
 */
async function passingOf(schoolId: string, studentMembershipId: string): Promise<{ yearOfPassing: string | null; result: string | null }> {
  const done = await programmeCompletion(schoolId, studentMembershipId);
  if (!done.finished) return { yearOfPassing: null, result: null };
  return { yearOfPassing: done.yearOfPassing === null ? null : String(done.yearOfPassing), result: done.cls ?? "PASS" };
}

/** The certificates whose words say the programme was passed. */
const COMPLETION_KINDS: readonly string[] = ["PROVISIONAL", "COURSE_COMPLETION"];

/**
 * Whether a semester the student has done has no published result of theirs here: a college that began with the
 * platform midway, or took a lateral entrant, has some. Only courses of the student's own programme say so: an elective out of
 * another one stands in that one's semester. The semester they are seated in counts once they have sat it (a
 * term they registered its courses in has ended, or they have left); until then its results are only awaited. With no
 * seat, or with nothing here at all of a student who is not in a term now, nothing here can say, so it is true. It is
 * asked only of a student who has reached the programme's last semester: before that the programme is not completed.
 */
async function earlierTermsMayBeMissing(schoolId: string, studentMembershipId: string): Promise<boolean> {
  const [seat, results, student] = await Promise.all([
    db.studentProgramme.findFirst({ where: { schoolId, studentMembershipId }, select: { semester: true, programmeId: true, programme: { select: { durationYears: true, months: true } } } }),
    db.courseResult.findMany({ where: { schoolId, studentMembershipId, kind: "REGULAR", run: { status: "PUBLISHED" } }, distinct: ["courseId"], select: { courseId: true } }),
    db.membership.findFirstOrThrow({ where: { id: studentMembershipId, schoolId }, select: { leftAt: true, school: { select: { timezone: true } } } }),
  ]);
  if (!seat) return true;
  // Whatever earlier term is missing here, a programme of six semesters is not completed by somebody seated in the third.
  if (seat.semester < lastSemester(seat.programme)) return false;
  const today = todayKey(student.school.timezone);
  const [courses, taken] = await Promise.all([
    db.course.findMany({ where: { schoolId, id: { in: results.map((r) => r.courseId) }, scheme: { programmeId: seat.programmeId } }, select: { semester: true } }),
    db.courseRegistration.findMany({ where: { schoolId, studentMembershipId, status: "REGISTERED", offering: { course: { semester: seat.semester, scheme: { programmeId: seat.programmeId } } } }, select: { term: { select: { endsOn: true } } } }),
  ]);
  const here = new Set(courses.map((c) => c.semester));
  if (here.size === 0 && !taken.some((r) => r.term.endsOn >= today)) return true;
  const last = here.has(seat.semester) || student.leftAt !== null || taken.some((r) => r.term.endsOn < today) ? seat.semester : seat.semester - 1;
  for (let n = 1; n <= last; n += 1) if (!here.has(n)) return true;
  return false;
}

/** Where a paper that says the programme was passed stands. EARLIER_TERMS: short of credits here, or of the scheme's courses where it goes by them (`courses`), or with the credits earned and one of its heads short (`heads`), and the office may answer for the terms with no result here. */
export type CompletionState = { state: "FINE" } | { state: "OPEN_PAPERS"; count: number } | { state: "SHORT" | "EARLIER_TERMS"; earned: number; needed: number | "—"; courses: { passed: number; needed: number } | null; heads: HeadShort[] };

export async function completionState(schoolId: string, studentMembershipId: string, kind: string): Promise<CompletionState> {
  if (!COMPLETION_KINDS.includes(kind) || !isCollegeKind(await kindOf(schoolId)) || !(await isModuleOn(schoolId, "EXAMS"))) return { state: "FINE" };
  const done = await programmeCompletion(schoolId, studentMembershipId);
  if (done.openBacklogs > 0) return { state: "OPEN_PAPERS", count: done.openBacklogs };
  if (done.finished) return { state: "FINE" };
  return { state: (await earlierTermsMayBeMissing(schoolId, studentMembershipId)) ? "EARLIER_TERMS" : "SHORT", earned: done.earned, needed: done.needed ?? "—", courses: done.courses, heads: done.earned >= (done.needed ?? Infinity) ? done.heads : [] };
}

/**
 * A provisional or course completion certificate waits for the programme, as
 * the degree does: refused while a backlog is open or credits (or the courses
 * of a scheme that goes by them) are short. A
 * college without the exams module keeps no results here to check, so its
 * office answers for the paper, whose year and result stay blank. Where some
 * terms have no result here (LEAVING-2) the office may answer for those terms,
 * for this one paper; true when the paper rests on that answer. The degree of
 * an autonomous college asks for the results themselves and has no such answer.
 */
export async function assertProgrammeFinished(schoolId: string, studentMembershipId: string, kind: string, earlierTermsChecked = false): Promise<boolean> {
  const at = await completionState(schoolId, studentMembershipId, kind);
  if (at.state === "OPEN_PAPERS") throw new AccessError("certificates.refuseOpenPapers", "FORBIDDEN", { count: at.count });
  if (at.state === "SHORT" && at.courses) throw new AccessError("certificates.refuseNotFinishedCourses", "FORBIDDEN", { ...at.courses });
  if (at.state === "SHORT" && at.heads.length) throw new AccessError("certificates.refuseHeads", "FORBIDDEN", { heads: headsShortWords(await getT(), at.heads) });
  if (at.state === "SHORT") throw new AccessError("certificates.refuseNotFinished", "FORBIDDEN", { earned: at.earned, needed: at.needed });
  if (at.state === "EARLIER_TERMS" && at.courses && !earlierTermsChecked) throw new RuleRefusal("certificates.refuseEarlierTermsCourses", 422, { ...at.courses }, "earlierTermsChecked");
  if (at.state === "EARLIER_TERMS" && at.heads.length && !earlierTermsChecked) throw new RuleRefusal("certificates.refuseEarlierTermsHeads", 422, { heads: headsShortWords(await getT(), at.heads) }, "earlierTermsChecked");
  if (at.state === "EARLIER_TERMS" && !earlierTermsChecked) throw new RuleRefusal("certificates.refuseEarlierTerms", 422, { earned: at.earned, needed: at.needed }, "earlierTermsChecked");
  return at.state === "EARLIER_TERMS";
}

export async function collegeFacts(schoolId: string, studentMembershipId: string): Promise<CollegeFacts | null> {
  if (!isCollegeKind(await kindOf(schoolId))) return null;
  const [record, seat, enrolment] = await Promise.all([
    db.pupilRecord.findUnique({ where: { studentMembershipId }, select: { prn: true, apaarId: true, abcId: true, yearOfEntry: true } }),
    db.studentProgramme.findUnique({ where: { studentMembershipId }, select: { prn: true, programmeId: true, entryYear: true } }),
    db.programmeEnrolment.findFirst({ where: { studentMembershipId }, orderBy: { createdAt: "desc" }, select: { programmeId: true, yearOfEntry: true } }),
  ]);
  const programmeId = seat?.programmeId ?? enrolment?.programmeId ?? null;
  const programme = programmeId ? await db.programme.findFirst({ where: { id: programmeId, schoolId }, select: { name: true } }) : null;
  const passing = await passingOf(schoolId, studentMembershipId);
  const entry = record?.yearOfEntry ?? enrolment?.yearOfEntry ?? seat?.entryYear ?? null;
  return { programme: programme?.name ?? null, prn: record?.prn ?? seat?.prn ?? null, yearOfEntry: entry === null ? null : String(entry), yearOfPassing: passing.yearOfPassing, apaarId: record?.apaarId ?? null, abcId: record?.abcId ?? null, result: passing.result };
}

/**
 * A college student leaves (see the docblock): the clearance must be
 * complete, then the school's departure, the enrolment closed, the caution
 * deposit recorded. Leaving twice is refused by the departure as it is today.
 *
 * WHAT IS STILL TO BE GIVEN BACK (LEAVING-3). A student who left, had the
 * deposit back, came back and leaves again is owed only what has not gone
 * back yet: `cautionReturnPaise` in the answer is that, while the clearance
 * keeps the whole return, as the list of deposits reads it (deposits.ts).
 * `givenBackPaise` is what of it the reference typed here says was paid
 * already, so that nobody is told to pay it again.
 *
 * A day still to come is refused: the leaving would close the enrolment and settle the deposit at once. The office
 * sets such a day under People, and the night job (school-record.ts, which passes its own `now`) records it when it comes.
 */
export async function leaveCollege(ctx: ActiveContext, studentMembershipId: string, input: { leftOn: string; reason: "TRANSFERRED" | "GRADUATED" | "LEFT"; cautionReturnRef?: string } & Pick<DepartureInput, "conduct" | "destination" | "note">, now: Date = new Date()): Promise<{ studentMembershipId: string; cautionReturnPaise: number; givenBackPaise: number; alumnus: boolean }> {
  const d = await collegeDesk(ctx, ["ADMIN"]);
  const m = await db.membership.findFirst({ where: { id: studentMembershipId, schoolId: d.schoolId, role: "STUDENT" }, select: { id: true, userId: true, leftAt: true, school: { select: { timezone: true } } } });
  if (!m) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  // A day on the calendar (TA-113): new Date("2026-02-30T12:00:00Z") is 2 March, a day nobody typed.
  if (!isDateKey(input.leftOn)) throw new AccessError("refusal.leaveDateInvalid");
  if (input.leftOn > todayKey(m.school.timezone, now)) throw new RuleRefusal("collegeOffice.refuseLeavingFuture", 422, undefined, "leftOn");
  const clearance = await noDuesFor(m.id, "LEAVING");
  if (!clearance.completed) throw new AccessError("collegeOffice.refuseNoDuesOpen");
  const due = await cautionReturnFor(d.schoolId, m.id);
  // The leaving before this one, read before this one closes its record: the day a reference typed then speaks of.
  const before = await db.schoolRecord.findFirst({ where: { schoolId: d.schoolId, OR: [{ formerMembershipId: m.id }, { studentMembershipId: m.id }] }, orderBy: { createdAt: "desc" }, select: { leftAt: true, createdAt: true, supersededReason: true, school: { select: { timezone: true } } } });
  const dayBefore = before ? dateKeyInZone(before.leftAt, before.school.timezone) : null;
  const result = await recordDeparture(ctx, m.id, { reason: input.reason, leftOn: new Date(`${input.leftOn}T12:00:00Z`), conduct: input.conduct ?? null, destination: input.destination ?? null, note: input.note ?? null });
  if (!result.ok) throw new AccessError(result.errorKey);
  const { still, given, closedEnrolmentIds } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    // Named in the leaving's log row, so that an undone leaving opens these again and no other (school-record.ts reopenEnrolments).
    const open = await tx.programmeEnrolment.findMany({ where: { studentMembershipId: m.id, status: "ACTIVE" }, select: { id: true } });
    await tx.programmeEnrolment.updateMany({ where: { id: { in: open.map((e) => e.id) }, status: "ACTIVE" }, data: { status: input.reason === "GRADUATED" ? "COMPLETED" : "LEFT" } });
    // The recording of a return takes the same lock (deposits.ts recordDepositReturn).
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`deposit-return:${m.id}`}))`;
    const stood = await tx.noDuesClearance.findUnique({ where: { studentMembershipId_event_cycleKey: { studentMembershipId: m.id, event: "LEAVING", cycleKey: "" } }, select: { cautionReturnPaise: true, cautionReturnRef: true, clearsJson: true } });
    const back = returnOf(stood);
    // More was given back than is due now: the return stands as it was made, and nothing more is due.
    const cautionReturnPaise = Math.max(due, back.amountPaise);
    const left = cautionReturnPaise - back.amountPaise;
    // Somebody who really left and came back had the deposit then: with nothing more due that return keeps its reference
    // and its day, and does not move to the day of this leaving. After an undone mistake the new day and words are right.
    const settledBefore = left === 0 && back.amountPaise > 0 && before?.supersededReason === "READMITTED";
    const typed = settledBefore ? null : input.cautionReturnRef?.trim() || null;
    // A return with a day of its own, or one that is only a part of what is due now, cannot be told by the reference
    // alone, which speaks of the whole amount on the clearance: it is kept as a recorded return, with the amount given.
    const kept = readJson<{ depositReturn?: DepositReturn }>(stood?.clearsJson, {}).depositReturn;
    const recorded = (amountPaise: number, paidOn: string, reference: string, at = new Date()): DepositReturn => ({ paidOn, reference, amountPaise, recordedByUserId: d.userId, recordedAt: at.toISOString() });
    const depositReturn =
      typed && kept && left > 0
        ? recorded(cautionReturnPaise, input.leftOn, typed)
        : !typed && !kept && (left > 0 || settledBefore) && back.reference && before && dayBefore
          ? // Recorded with the leaving before this one: the file for Tally that held it then still holds it, and today's does not.
            recorded(back.amountPaise, dayBefore, back.reference, before.createdAt)
          : null;
    const returned = { cautionReturnPaise, cautionReturnRef: typed ?? (kept || depositReturn || left === 0 ? back.reference : null), ...(depositReturn ? { clearsJson: writeJson({ ...readJson<Record<string, unknown>>(stood?.clearsJson, {}), depositReturn }) } : {}) };
    await tx.noDuesClearance.upsert({
      where: { studentMembershipId_event_cycleKey: { studentMembershipId: m.id, event: "LEAVING", cycleKey: "" } },
      create: { schoolId: d.schoolId, studentMembershipId: m.id, event: "LEAVING", cycleKey: "", completedAt: new Date(), ...returned },
      update: { ...returned, completedAt: clearance.completedAt ?? new Date() },
    });
    // A reference typed here is a return recorded today, and it is logged as the accounts desk's own is (deposits.ts): the
    // file for Tally reads that log, so the entry stays in this month's file when the leaving is undone or comes again.
    const stands = returnOf({ clearsJson: stood?.clearsJson ?? "{}", ...returned });
    if (typed && stands.reference === typed && stands.amountPaise > 0) {
      const was = back.amountPaise > 0 ? { was: { amountPaise: back.amountPaise, paidOn: back.paidOn ?? dayBefore, reference: back.reference, recordedAt: back.recordedAt ?? before?.createdAt.toISOString() ?? null } } : {};
      await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "deposit.return", targetType: "Membership", targetId: m.id, meta: { amountPaise: stands.amountPaise, paidOn: stands.paidOn ?? input.leftOn, reference: typed, corrected: false, ...was } }, tx);
    }
    return { still: left, given: typed ? left : 0, closedEnrolmentIds: open.map((e) => e.id) };
  });
  const alumnus = Boolean(await db.membership.findFirst({ where: { userId: m.userId, schoolId: d.schoolId, role: "ALUMNUS", status: "ACTIVE" }, select: { id: true } }));
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.leaving", targetType: "Membership", targetId: m.id, meta: { reason: input.reason, cautionReturnPaise: still, recordId: result.recordId, closedEnrolmentIds } });
  return { studentMembershipId: m.id, cautionReturnPaise: still, givenBackPaise: given, alumnus };
}

/**
 * THE ADULT STUDENT'S OWN ACCOUNT (`/student/account`): the grants their
 * guardians hold (the foundation's StudentConsent, changed at
 * /student/consent), whether two-step sign-in is on, where their own data
 * export is (the family export, which covers the student), and whether each
 * no-dues clearance stands complete.
 */
export async function studentAccount(ctx: ActiveContext) {
  if (ctx.role !== "STUDENT" || !ctx.membershipId || !ctx.schoolId) throw new AccessError("access.wrongRoleForThisAction");
  const [consent, user, clearances] = await Promise.all([
    myStudentConsent(ctx),
    db.user.findUniqueOrThrow({ where: { id: ctx.user.id }, select: { totpEnabledAt: true } }),
    isCollegeKind(await kindOf(ctx.schoolId)) ? Promise.all((["EXAM_FORM", "HOSTEL_EXIT", "LEAVING"] as const).map(async (event) => ({ event, completed: (await noDuesFor(ctx.membershipId!, event)).completed }))) : Promise.resolve([]),
  ]);
  return { consentApplies: consent.applies, grants: consent.grants.map((g) => ({ grant: g.grant, on: g.on })), twoFactorOn: Boolean(user.totpEnabledAt), exportPath: "/api/v1/family/export", noDues: clearances };
}
