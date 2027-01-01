import { welcomeFor } from "@/lib/student-welcome";
import "server-only";
import { db } from "@/lib/db";
import { AccessError, assertAssignmentAccess, assertGuardianAccess } from "@/lib/tenancy";
import type { CollegeDay, StudentConsentGrant } from "@edulink/contracts";
import { getSession, listContexts, DEFAULT_PREFS, type ActiveContext, type UserPrefs } from "@/lib/session";
import { NotForThisKindError } from "@/lib/access-error";
import { consentAppliesMany, studentsGuardianMaySee } from "@/lib/student-consent";
import { assertPaysOwnFees } from "@/lib/own-fees";
import { familyChildren, institutionKindsForFamily, pickChild } from "@/lib/family-child";
import { collegeDay, collegeWeekGrid, divisionNameOf, familyLectureAttendance, lectureTitle } from "@/lib/family-college";
import { isCollegeKind } from "@edulink/contracts";
import { undertakingsToGive } from "@/lib/ragging-undertakings";
import { getAttendanceSummary, currentStreakFor } from "@/lib/attendance";
import { examMarksFor, dateSheetsFor } from "@/lib/exams";
import { studentWeek, childWeek, weekStartKey, type WeekGrid } from "@/lib/timetable";
import { ownWorkScope, getStudentWork, childWork, teacherWorkUrl, workLabel } from "@/lib/grading";
import { homeworkAverage } from "@/lib/reports";
import { myCards, cardsForChild, getCard } from "@/lib/report-cards";
import { pendingReviews, submitReview } from "@/lib/reviews";
import { openSlotsFor, myBookings } from "@/lib/meetings";
import { pendingConsents } from "@/lib/competitions";
import { listDirectory, directoryPlaces } from "@/lib/school-profile";
import { currentTerms } from "@/lib/terms";
import { getBadges } from "@/lib/badges";
import { myRecords } from "@/lib/school-record";
import { readAttachments } from "@/lib/files";
import type { Attachment } from "@/lib/json";
import { discard, MAX_ATTACHMENTS } from "@/lib/uploads";
import { spendTickets } from "@/lib/api-reads/teaching";
import { mayEditOwnBirthdate, ownBirthdateAnswer, setOwnBirthdate } from "@/lib/birthdate";
import { listTopics, normaliseLanguage, schoolQuizBoard } from "@/lib/quiz";
import { childOnceSets } from "@/lib/practice-once";
import { practiceTenantOf } from "@/lib/practice-audience"; // college-content (12 Oct 2026)
import {
  enrolledGradeLevel,
  continueCard,
  weeklyPracticeCount,
  WEEKLY_GOAL,
  revisionQueue,
  assignmentsForStudent,
  childPracticeProgress,
} from "@/lib/practice-insights";
import { MONTH_KEY, shiftMonth } from "@/lib/attendance-history";
import { addDaysToKey, isDateKey, isTeachingDay, isWithin, parseTeachingDays, todayKey, weekdayOfKey } from "@/lib/dates";
import { readJson, writeJson } from "@/lib/json";
import { audit } from "@/lib/audit";
import { assertChildMayUse } from "@/lib/platform-features"; // plans (16 Oct 2026)
import { notify } from "@/lib/notify";
import { publish, channel } from "@/lib/realtime";
import { AVATAR_PRESETS } from "@/components/ui/avatar";
import type { AttendanceStatus } from "@/lib/constants";
import type { TranslationKey } from "@/lib/i18n/dictionary";

/**
 * The reads behind /api/v1/family — the pupil's and the guardian's pages,
 * each reproduced from its page.tsx with the SAME access checks, so the JSON
 * says what the page says and refuses whom the page refuses.
 *
 * WHERE THE PAGE CALLS A LIBRARY FUNCTION, so does this file. Where the page
 * ran its own queries inline (the two overviews, the profile, the exams tab
 * logic), those queries are here under a name, unchanged. The guardian's
 * child is re-checked through `assertGuardianAccess` on every read that takes
 * one, exactly as the pages do — a `childId` in the query string is a claim.
 */

/* -------------------------------------------------------------------------- */
/* Gates                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * The route-handler shape of `requireParent`: a signed-in PARENT session with
 * at least one ACTIVE guardianship. The page redirects a childless parent to
 * /parent/link; an API answers 403 and lets the app decide where to send them.
 */
export async function requireApiParent(): Promise<ActiveContext & { role: "PARENT" }> {
  const session = await getSession();
  if (!session) throw new AccessError("access.notSignedIn", "UNAUTHENTICATED");
  if (session.role !== "PARENT") throw new AccessError("access.wrongRoleForThisAction");
  const hasChild = await db.guardianship.findFirst({
    where: { parentUserId: session.user.id, status: "ACTIVE" },
    select: { id: true },
  });
  if (!hasChild) throw new AccessError("access.notAllowed");
  return session as ActiveContext & { role: "PARENT" };
}

/**
 * A guardian account, child or no child: the admissions door, where a family
 * that has no pupil anywhere yet is exactly who is knocking.
 */
export async function requireApiFamily(): Promise<ActiveContext & { role: "PARENT" }> {
  const session = await getSession();
  if (!session) throw new AccessError("access.notSignedIn", "UNAUTHENTICATED");
  if (session.role !== "PARENT") throw new AccessError("access.wrongRoleForThisAction");
  return session as ActiveContext & { role: "PARENT" };
}

/** A pupil or a guardian; anybody else is refused, the way the shared pages refuse them. */
export async function requireApiReader(): Promise<ActiveContext & { role: "STUDENT" | "PARENT" }> {
  const session = await getSession();
  if (!session) throw new AccessError("access.notSignedIn", "UNAUTHENTICATED");
  if (session.role === "PARENT") return requireApiParent() as Promise<ActiveContext & { role: "PARENT" }>;
  if (session.role !== "STUDENT") throw new AccessError("access.wrongRoleForThisAction");
  if (!session.schoolId || !session.membershipId) throw new AccessError("access.noActiveSchoolSelected");
  return session as ActiveContext & { role: "STUDENT" };
}

export type FamilyChildRow = Awaited<ReturnType<typeof listContexts>>["children"][number];

/** Whoever pays fees from home: a guardian, or a college student who may pay their own (own-fees.ts); any other pupil is refused 403. */
export async function requireApiFeePayer(): Promise<ActiveContext & { role: "STUDENT" | "PARENT" }> {
  const ctx = await requireApiReader();
  if (ctx.role === "STUDENT") await assertPaysOwnFees(ctx);
  return ctx;
}

/**
 * Which child a guardian page is about. The pages fall back to the first
 * child when the requested one is not theirs; an API says so instead — an id
 * that is not this parent's child is 404, never a hint that it exists.
 */
export async function selectChild(ctx: ActiveContext, childId?: string | null, grant?: StudentConsentGrant) {
  // With no child asked for, the first the guardian may read (DS-1, 10 Oct 2026; lib/family-child.ts): an adult at a
  // college who has granted nothing is skipped, as the web pages skip them. An id asked for is checked as it stands.
  const children = await familyChildren(ctx.user.id);
  const selectedId = childId ?? pickChild(children)?.studentMembershipId;
  if (!selectedId) throw new AccessError("access.notAllowed");
  // The grant the read is covered by, for an adult at a college (DS-9, 6 Oct 2026): the web page passes it, so the door does too.
  const link = await assertGuardianAccess(ctx.user.id, selectedId, grant);
  return { children, selectedId, link };
}

export function childHeader(selectedId: string, link: Awaited<ReturnType<typeof assertGuardianAccess>>) {
  const student = link.student;
  return {
    studentMembershipId: selectedId,
    studentUserId: student.user.id,
    name: student.user.preferredName ?? student.user.name,
    avatarKey: student.user.avatarKey,
    schoolId: student.school.id,
    schoolName: student.school.name,
    gradeLevel: student.gradeLevel,
    leftAt: student.leftAt?.toISOString() ?? null,
  };
}

export function childRows(children: FamilyChildRow[]) {
  return children.map((c) => ({ ...c, leftAt: c.leftAt?.toISOString() ?? null }));
}

/* -------------------------------------------------------------------------- */
/* Pieces the overviews share                                                  */
/* -------------------------------------------------------------------------- */

/** The day's lessons in period order — the card both dashboards carry. */
function lessonsOn(week: WeekGrid, today: string) {
  const weekday = weekdayOfKey(today);
  const dayColumn = week.days.find((day) => day.weekday === weekday);
  const closedToday = dayColumn?.closed ?? false;
  const periodOrder = new Map(week.periods.map((period) => [period.id, period]));
  const lessons = closedToday
    ? []
    : week.slots
        .filter((slot) => slot.weekday === weekday)
        .sort((a, b) => (periodOrder.get(a.periodId)?.position ?? 0) - (periodOrder.get(b.periodId)?.position ?? 0));
  return {
    closedToday,
    closedName: dayColumn?.closedName ?? null,
    lessonsToday: lessons.map((slot) => {
      const period = periodOrder.get(slot.periodId);
      return {
        id: slot.id,
        periodId: slot.periodId,
        periodName: period?.name ?? null,
        startMinute: period?.startMinute ?? null,
        endMinute: period?.endMinute ?? null,
        subject: slot.subject,
        room: slot.room,
        teacherMembershipId: slot.teacherMembershipId,
        teacherName: slot.teacherName,
        coveringMembershipId: slot.coveringMembershipId,
        coveringName: slot.coveringName,
        uncovered: slot.uncovered,
      };
    }),
  };
}

/** A college's day (22 Dec 2026): the lectures again as the lessons, which is all a phone from before `college` reads. */
function collegeOut(day: { closedToday: boolean; closedName: string | null; college: CollegeDay }) {
  return {
    ...day,
    lessonsToday: day.college.lectures.map((l) => ({ id: l.slotId, periodId: l.periodId, periodName: null, startMinute: l.startMinute, endMinute: l.endMinute, subject: lectureTitle(l), room: l.roomName, teacherMembershipId: null, teacherName: l.facultyName, coveringMembershipId: null, coveringName: null, uncovered: false })),
  };
}

/**
 * The same "to do" rule as the Assignments page: published homework not
 * handed in and not marked, exam sittings excluded, undated ones last.
 */
async function dueSoonFor(schoolId: string, studentMembershipId: string, take: number) {
  const rows = await db.assignment.findMany({
    where: {
      schoolId,
      publishedAt: { not: null },
      examSlotId: null,
      submissions: { none: { studentMembershipId, submittedAt: { not: null } } },
      grades: { none: { studentMembershipId } },
      ...(await ownWorkScope(schoolId, studentMembershipId)),
    },
    select: { id: true, title: true, dueAt: true, class: { select: { name: true } }, offering: { select: { course: { select: { code: true, name: true } } } } },
    orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }],
    take,
  });
  return rows.map((a) => ({
    id: a.id,
    title: a.title,
    className: workLabel(a),
    dueAt: a.dueAt?.toISOString() ?? null,
    dueSoon: Boolean(a.dueAt && isWithin(a.dueAt, 2 * 86_400_000)),
  }));
}

function summaryOut(summary: Awaited<ReturnType<typeof getAttendanceSummary>>) {
  return { counts: summary.counts, total: summary.total, percent: summary.percent, recent: summary.recent };
}

function weekOut(grid: WeekGrid) {
  return {
    periods: grid.periods.map((p) => ({ id: p.id, name: p.name, startMinute: p.startMinute, endMinute: p.endMinute, kind: p.kind, position: p.position })),
    days: grid.days,
    slots: grid.slots,
  };
}

/* -------------------------------------------------------------------------- */
/* STUDENT                                                                     */
/* -------------------------------------------------------------------------- */

type StudentCtx = ActiveContext & { role: "STUDENT"; schoolId: string; membershipId: string };

/** /student — the pupil's Today page. */
export async function studentOverview(ctx: StudentCtx) {
  const membership = await db.membership.findUniqueOrThrow({
    where: { id: ctx.membershipId },
    include: {
      user: { select: { name: true, preferredName: true, avatarKey: true } },
      school: { select: { name: true, timezone: true, kind: true } },
      enrollments: { where: { status: "ACTIVE" }, include: { class: { select: { name: true } } } },
    },
  });
  const today = todayKey(membership.school.timezone);
  const college = isCollegeKind(membership.school.kind) ? await collegeDay({ schoolId: ctx.schoolId, userId: ctx.user.id, membershipId: ctx.membershipId, timeZone: membership.school.timezone }) : null;
  const [undertakings, welcome, attendance, streak, todayRecord, upcoming, examMarks, week] = await Promise.all([
    college ? undertakingsToGive(ctx) : [],
    welcomeFor(ctx),
    getAttendanceSummary(ctx.schoolId, ctx.membershipId, addDaysToKey(today, -28), today),
    currentStreakFor(ctx.schoolId, ctx.membershipId, today),
    db.attendanceRecord.findFirst({
      where: { studentMembershipId: ctx.membershipId, session: { dateKey: today } },
      select: { status: true },
    }),
    dueSoonFor(ctx.schoolId, ctx.membershipId, 5),
    examMarksFor(ctx),
    studentWeek(ctx, ctx.membershipId, { weekOf: today, todayKey: today }),
  ]);
  return {
    welcome,
    name: membership.user.preferredName ?? membership.user.name,
    avatarKey: membership.user.avatarKey,
    today,
    className: membership.enrollments[0]?.class.name ?? null,
    todayStatus: (todayRecord?.status as AttendanceStatus | undefined) ?? null,
    streak: streak,
    attendance: summaryOut(attendance),
    ...(college ? collegeOut(college) : lessonsOn(week, today)),
    ...(undertakings.length ? { undertakings } : {}),
    upcoming,
    examMarks,
  };
}

/** /student/assignments — the three tabs, from the one rule in getStudentWork. */
export async function studentAssignments(ctx: StudentCtx) {
  const { todo, handedIn, marked } = await getStudentWork(ctx);
  const out = (item: (typeof todo)[number]) => ({
    ...item,
    dueAt: item.dueAt?.toISOString() ?? null,
    submittedAt: item.submittedAt?.toISOString() ?? null,
  });
  return { todo: todo.map(out), handedIn: handedIn.map(out), marked: marked.map(out) };
}

/**
 * Hands a piece of work in — the submit action of /student/work, with its
 * refusals as errors rather than form messages. `assertAssignmentAccess` with
 * a STUDENT role admits only published work in classes the pupil is enrolled
 * in, so a copied id from another class or school is 404. Re-submitting
 * replaces the body until the teacher has marked it; after that it is refused,
 * because a new body would silently orphan the mark.
 */
export async function submitStudentWork(
  ctx: StudentCtx,
  assignmentId: string,
  body: string,
  wanted?: { fileId: string; name: string }[],
): Promise<{ submittedAt: Date; attachments: Attachment[] }> {
  let assignment;
  try {
    assignment = await assertAssignmentAccess(ctx, assignmentId);
  } catch (error) {
    if (error instanceof AccessError) throw new AccessError("student.workNotAvailable", "NOT_FOUND");
    throw error;
  }

  const existingGrade = await db.grade.findUnique({
    where: { assignmentId_studentMembershipId: { assignmentId, studentMembershipId: ctx.membershipId } },
    select: { id: true },
  });
  if (existingGrade) throw new AccessError("student.alreadyMarked");

  const current = await db.submission.findUnique({
    where: { assignmentId_studentMembershipId: { assignmentId, studentMembershipId: ctx.membershipId } },
    select: { attachments: true },
  });
  const existing = readAttachments(current?.attachments);
  const { attachments, added, removed } = await reconcileHandInFiles(ctx.user.id, existing, wanted);
  if (body.length === 0 && attachments.length === 0) throw new AccessError("student.writeBeforeHandIn", "FORBIDDEN");

  const submittedAt = new Date();
  const submission = await db.submission.upsert({
    where: { assignmentId_studentMembershipId: { assignmentId, studentMembershipId: ctx.membershipId } },
    create: { schoolId: ctx.schoolId, assignmentId, studentMembershipId: ctx.membershipId, body, status: "SUBMITTED", submittedAt, attachments: writeJson(attachments) },
    update: { body, status: "SUBMITTED", submittedAt, attachments: writeJson(attachments) },
  });
  // The row now names the new files, so their tickets are spent; the files it
  // no longer names are nobody's and go now rather than waiting for the reclaim job.
  await spendTickets(added);
  if (removed.length > 0) await discard(removed);

  // Tell the author of the assignment, not every teacher at the school.
  const [author, student] = await Promise.all([
    db.membership.findUnique({ where: { id: assignment.authorMembershipId }, select: { userId: true } }),
    db.membership.findUniqueOrThrow({ where: { id: ctx.membershipId }, select: { user: { select: { name: true, preferredName: true } } } }),
  ]);
  if (author) {
    await notify({
      userId: author.userId,
      schoolId: ctx.schoolId,
      kind: "ASSIGNMENT",
      titleKey: "notifTitle.handedWorkIn",
      titleVars: { name: student.user.preferredName ?? student.user.name },
      body: assignment.title,
      url: teacherWorkUrl({ id: assignmentId, offeringId: assignment.offeringId }),
    });
  }
  // A class's live channel; a college offering's work (R-48) has no class.
  if (assignment.classId) {
    publish([channel.class(assignment.classId), channel.school(ctx.schoolId)], {
      type: "assignment.published",
      classId: assignment.classId,
      assignmentId,
    });
  }
  await audit({
    schoolId: ctx.schoolId,
    actorUserId: ctx.user.id,
    action: "submission.create",
    targetType: "Submission",
    targetId: submission.id,
    meta: { assignmentId, late: Boolean(assignment.dueAt && submittedAt > assignment.dueAt), api: true, files: attachments.length, added: added.length, removed: removed.length },
  });
  return { submittedAt, attachments };
}

/**
 * The hand-in's files after a delivery. `wanted` omitted keeps them as they
 * are. Otherwise each wanted id is either already on this hand-in (kept, its
 * stored name and size untouched) or an unspent upload ticket THIS pupil
 * holds (added, with the sniffed type and size from the ticket, never the
 * phone's word) — any other id is refused as not theirs, because files.ts
 * would otherwise grant the class's teachers a file the pupil merely saw.
 * Files on the hand-in that are not wanted any more are removed.
 */
async function reconcileHandInFiles(
  userId: string,
  existing: Attachment[],
  wanted: { fileId: string; name: string }[] | undefined,
): Promise<{ attachments: Attachment[]; added: string[]; removed: string[] }> {
  if (!wanted) return { attachments: existing, added: [], removed: [] };
  const ids = [...new Set(wanted.map((w) => w.fileId))];
  if (ids.length > MAX_ATTACHMENTS) throw new AccessError("ui.upToFilesMany", "FORBIDDEN", { max: MAX_ATTACHMENTS });
  const have = new Map(existing.map((a) => [a.fileId, a]));
  const fresh = ids.filter((id) => !have.has(id));
  const tickets = fresh.length
    ? await db.uploadTicket.findMany({ where: { fileId: { in: fresh }, userId, consumedAt: null }, select: { fileId: true, mime: true, size: true } })
    : [];
  if (tickets.length !== fresh.length) throw new AccessError("access.fileNotYours", "NOT_FOUND");
  const byTicket = new Map(tickets.map((t) => [t.fileId, t]));
  const attachments = ids.map((id) => {
    const kept = have.get(id);
    if (kept) return kept;
    const ticket = byTicket.get(id)!;
    const name = wanted.find((w) => w.fileId === id)!.name.slice(0, 200).replace(/[\r\n]/g, "");
    return { fileId: id, name, size: ticket.size, mime: ticket.mime };
  });
  return { attachments, added: fresh, removed: existing.map((a) => a.fileId).filter((id) => !ids.includes(id)) };
}

/** /student/profile — how the pupil looks, and what the practising and competing added up to. */
export async function studentProfile(ctx: StudentCtx) {
  const membership = await db.membership.findUniqueOrThrow({
    where: { id: ctx.membershipId },
    include: {
      user: { select: { name: true, preferredName: true, bio: true, avatarKey: true, email: true, birthdate: true } },
      school: { select: { name: true, timezone: true } },
      enrollments: { where: { status: "ACTIVE" }, include: { class: { select: { name: true } } } },
    },
  });
  const [previous, badges, ownBirthdate, topicsPractised, topicsCompleted, competitionEntries] = await Promise.all([
    myRecords(ctx),
    getBadges(ctx.schoolId, ctx.membershipId, membership.school.timezone),
    mayEditOwnBirthdate(ctx),
    db.quizMastery.count({ where: { schoolId: ctx.schoolId, studentMembershipId: ctx.membershipId, seenCount: { gt: 0 } } }),
    db.quizMastery.count({ where: { schoolId: ctx.schoolId, studentMembershipId: ctx.membershipId, cleanCompletionAt: { not: null } } }),
    db.competitionEntry.findMany({
      where: { studentMembershipId: ctx.membershipId },
      select: { id: true, status: true, rank: true, competition: { select: { title: true } } },
      orderBy: { createdAt: "desc" },
      take: 3,
    }),
  ]);
  // A self-joined student's "email" is an internal handle, not a real address.
  const handle = membership.user.email?.endsWith("@edulink.local") ? membership.user.email.replace("@edulink.local", "") : null;
  return {
    name: membership.user.name,
    preferredName: membership.user.preferredName,
    bio: membership.user.bio,
    avatarKey: membership.user.avatarKey,
    birthdate: membership.user.birthdate?.toISOString().slice(0, 10) ?? null,
    ...ownBirthdateAnswer(ownBirthdate),
    handle,
    studentCode: membership.studentCode,
    schoolName: membership.school.name,
    className: membership.enrollments[0]?.class.name ?? null,
    previousSchools: previous.map((r) => ({
      id: r.id,
      schoolName: r.schoolName,
      gradeLevel: r.gradeLevel,
      joinedAt: r.joinedAt.toISOString(),
      leftAt: r.leftAt.toISOString(),
      reason: r.reason,
      attendancePercent: r.attendancePercent,
      reportCardCount: r.reportCardCount,
    })),
    practice: { topicsPractised, topicsCompleted },
    competitions: competitionEntries.map((e) => ({ id: e.id, title: e.competition.title, status: e.status, rank: e.rank })),
    badges,
  };
}

export type FieldIssues = Record<string, TranslationKey>;

/**
 * The profile form's save, for the pupil: preferred name, bio and avatar; a
 * date of birth other than the one on record is answered by birthdate.ts's
 * rule, at its field. The legal name is not here
 * on purpose; it belongs with the office. Returns the field that was refused
 * rather than throwing, because a wrong birthdate is a form error, not an
 * access error.
 */
export async function saveStudentProfile(
  ctx: StudentCtx,
  input: { preferredName: string; bio: string; avatarKey: string; birthdate?: string },
): Promise<{ ok: true } | { ok: false; issues: FieldIssues }> {
  const issues: FieldIssues = {};
  if (!AVATAR_PRESETS.includes(input.avatarKey)) issues.avatarKey = "common.checkTheForm";

  if (typeof input.birthdate === "string") {
    const current = await db.user.findUniqueOrThrow({ where: { id: ctx.user.id }, select: { birthdate: true } });
    const before = current.birthdate?.toISOString().slice(0, 10) ?? "";
    if (input.birthdate !== before) {
      const result = await setOwnBirthdate(ctx, input.birthdate);
      if (!result.ok) issues.birthdate = result.errorKey;
    }
  }
  if (Object.keys(issues).length > 0) return { ok: false, issues };

  await db.user.update({
    where: { id: ctx.user.id },
    data: { preferredName: input.preferredName || null, bio: input.bio || null, avatarKey: input.avatarKey },
  });
  await audit({ schoolId: ctx.schoolId, actorUserId: ctx.user.id, action: "profile.update", targetType: "User", targetId: ctx.user.id, meta: { api: true } });
  return { ok: true };
}

/** /student/practice — every topic with this child's progress, and the cards above the list. */
export async function studentPractice(ctx: StudentCtx) {
  const language = normaliseLanguage(ctx.user.prefs.locale);
  // quiz-board (11 Oct 2026): every board's chapters, each with its board, and the school's board to open on;
  // the phone filters (an older phone ignores both fields and lists everything, as before).
  // college-content (12 Oct 2026): a college is sent only what it lists (its streams' banks and the NCERT prep
  // chapters), each with its section, programme and year or semester; the phone draws the two sections.
  const tenant = await practiceTenantOf(ctx.schoolId);
  const [topics, enrolledGrade, resume, weekly, revision, assigned, schoolBoard] = await Promise.all([
    listTopics(ctx, { language, tenant }),
    enrolledGradeLevel(ctx),
    continueCard(ctx, language),
    weeklyPracticeCount(ctx),
    revisionQueue(ctx, { language }),
    assignmentsForStudent(ctx, language),
    schoolQuizBoard(ctx.schoolId),
  ]);
  const grades = [...new Set(topics.map((t) => t.classLevel))];
  return {
    topics: topics.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      chapter: t.chapter,
      subject: t.subject,
      classLevel: t.classLevel,
      summary: t.summary,
      questionCount: t.questionCount,
      level: t.level,
      seenCount: t.seenCount,
      correctCount: t.correctCount,
      completed: t.completed,
      badgeEarned: t.badgeEarned,
      tierCount: t.tierCount,
      board: t.board,
      // college-content (12 Oct 2026)
      audience: t.audience,
      streams: t.streams,
      programme: t.programme,
      yearOrSemester: t.yearOrSemester,
      section: t.section,
    })),
    schoolBoard,
    practiceKind: tenant.college ? ("COLLEGE" as const) : ("SCHOOL" as const),
    collegeStreams: [...tenant.streams],
    enrolledGrade,
    // No explicit choice lands on the child's OWN grade, when the bank has it.
    defaultGrade: enrolledGrade && grades.includes(enrolledGrade) ? enrolledGrade : null,
    resume,
    weekly,
    weeklyGoal: WEEKLY_GOAL,
    revision,
    assigned: assigned.map((a) => ({
      id: a.id,
      topicSlug: a.topicSlug,
      topicName: a.topicName,
      subject: a.subject,
      classLevel: a.classLevel,
      targetLevel: a.targetLevel,
      targetTierName: a.targetTierName,
      note: a.note,
      dueAt: a.dueAt?.toISOString() ?? null,
      myLevel: a.myLevel,
      reached: a.reached,
    })),
  };
}

/* -------------------------------------------------------------------------- */
/* PARENT                                                                      */
/* -------------------------------------------------------------------------- */

/** /parent — the guardian's dashboard for one child. A child who has left gets the header and nothing else. */
export async function parentOverview(ctx: ActiveContext, childId?: string | null) {
  // Every child's, whichever is on the screen, one who has left among them.
  const [view, undertakings] = await Promise.all([childOverview(ctx, childId), undertakingsToGive(ctx)]);
  return { ...view, ...(undertakings.length ? { undertakings } : {}) };
}

async function childOverview(ctx: ActiveContext, childId?: string | null) {
  const adult = await adultChildOverview(ctx, childId);
  if (adult) return adult;
  const { children, selectedId, link } = await selectChild(ctx, childId);
  const student = link.student;
  const child = childHeader(selectedId, link);
  const today = todayKey(student.school.timezone);
  const empty = {
    children: childRows(children),
    child,
    left: true,
    today,
    todayRecord: null,
    attendance: null,
    streak: 0,
    averagePercent: null,
    scoredCount: 0,
    recentGrades: [],
    closedToday: false,
    closedName: null,
    lessonsToday: [],
    upcoming: [],
    threads: [],
    awaitingConsent: [],
    examMarks: [],
  };
  if (student.leftAt) return empty;

  const week = await childWeek(ctx, selectedId, { weekOf: today, todayKey: today });
  const college = isCollegeKind(student.school.kind) ? await collegeDay({ schoolId: student.schoolId, userId: student.user.id, membershipId: selectedId, timeZone: student.school.timezone }) : null;
  const className = college ? { child: { ...child, className: await divisionNameOf({ schoolId: student.schoolId, membershipId: selectedId }) } } : {};
  const [attendance, streak, todayRecord, grades, homework, upcoming, threads, awaitingConsent] = await Promise.all([
    getAttendanceSummary(student.schoolId, selectedId, addDaysToKey(today, -28), today),
    currentStreakFor(student.schoolId, selectedId, today),
    db.attendanceRecord.findFirst({
      where: { studentMembershipId: selectedId, session: { dateKey: today } },
      select: { status: true, note: true },
    }),
    // Homework only: an exam paper is also a Grade, but its marks belong to
    // the exam card, and the tile's "pieces" are the ongoing work.
    db.grade.findMany({
      where: { studentMembershipId: selectedId, schoolId: student.schoolId, assignment: { examSlotId: null } },
      include: { assignment: { select: { title: true, pointsMilli: true, category: true, classId: true } } },
      orderBy: { gradedAt: "desc" },
      take: 5,
    }),
    // The tile's "average across N pieces" is over EVERY piece of homework
    // with a mark, not the five newest the list shows: the five gave a
    // number that swung with the latest sheet while the label promised the
    // whole. TA-388 (owner's decision, 14 November 2026): the homework of the
    // progress report's twelve weeks, by the report's own reader, as the web
    // home reads it, so the phone's "Homework average" is the report's.
    homeworkAverage(student.schoolId, selectedId, student.school.timezone),
    dueSoonFor(student.schoolId, selectedId, 4),
    db.remarkThread.findMany({
      where: { studentMembershipId: selectedId },
      include: { teacher: { include: { user: { select: { name: true, avatarKey: true } } } } },
      orderBy: { lastMessageAt: "desc" },
      take: 3,
    }),
    // Every child's, not just the one on screen: a consent request has a deadline.
    pendingConsents(ctx),
  ]);

  const examMarks = await examMarksFor(ctx);

  return {
    ...empty,
    ...className,
    left: false,
    todayRecord: todayRecord ? { status: todayRecord.status as AttendanceStatus, note: todayRecord.note } : null,
    attendance: summaryOut(attendance),
    streak: streak,
    averagePercent: homework.percent,
    scoredCount: homework.count,
    recentGrades: grades.map((g) => ({
      assignmentTitle: g.assignment.title,
      category: g.assignment.category,
      scoreMilli: g.scoreMilli,
      pointsMilli: g.assignment.pointsMilli,
      gradedAt: g.gradedAt.toISOString(),
    })),
    ...(college ? collegeOut(college) : lessonsOn(week, today)),
    upcoming,
    threads: threads.map((t) => ({
      id: t.id,
      subject: t.subject,
      teacherName: t.teacher.user.name,
      teacherAvatarKey: t.teacher.user.avatarKey,
      lastMessageAt: t.lastMessageAt.toISOString(),
    })),
    awaitingConsent: awaitingConsent.map((c) => ({ ...c, closesAt: c.closesAt?.toISOString() ?? null })),
    examMarks,
  };
}

/**
 * An adult student at a college (22 Dec 2026): the home says what they share with this guardian, as the web's
 * adult-child.tsx does, where it used to refuse whatever they had shared. Nothing else of theirs is in the answer.
 * Null when the child is not one whose consent is asked; an id that is not this guardian's goes on to selectChild's 404.
 */
async function adultChildOverview(ctx: ActiveContext, childId?: string | null) {
  const children = await familyChildren(ctx.user.id);
  const child = childId ? children.find((c) => c.studentMembershipId === childId) : pickChild(children);
  if (!child?.guarded) return null;
  const timeZone = (await db.school.findUniqueOrThrow({ where: { id: child.schoolId }, select: { timezone: true } })).timezone;
  const day = child.grants.includes("ATTENDANCE") ? await collegeDay({ schoolId: child.schoolId, userId: child.studentUserId, membershipId: child.studentMembershipId, timeZone }, child.grants) : null;
  return {
    children: childRows(children),
    child: { studentMembershipId: child.studentMembershipId, studentUserId: child.studentUserId, name: child.name, avatarKey: null, schoolId: child.schoolId, schoolName: child.schoolName, gradeLevel: null, leftAt: child.leftAt?.toISOString() ?? null },
    left: false,
    today: todayKey(timeZone),
    todayRecord: null,
    attendance: null,
    streak: 0,
    averagePercent: null,
    scoredCount: 0,
    recentGrades: [],
    closedToday: false,
    closedName: null,
    lessonsToday: [],
    ...(day ? collegeOut(day) : {}),
    upcoming: [],
    threads: [],
    awaitingConsent: [],
    examMarks: [],
    shares: child.grants,
  };
}

/** /parent/attendance — one month at a time, any month up to this one. */
export async function parentAttendance(ctx: ActiveContext, childId?: string | null, requestedMonth?: string | null) {
  const { children, selectedId, link } = await selectChild(ctx, childId, "ATTENDANCE");
  const student = link.student;
  const today = todayKey(student.school.timezone);
  const thisMonth = today.slice(0, 7);
  const month = requestedMonth && MONTH_KEY.test(requestedMonth) && requestedMonth <= thisMonth ? requestedMonth : thisMonth;
  const summary = await getAttendanceSummary(student.schoolId, selectedId, `${month}-01`, `${month}-31`);
  const week = parseTeachingDays((await db.school.findUnique({ where: { id: student.schoolId }, select: { teachingDays: true } }))?.teachingDays);
  const next = shiftMonth(month, 1);
  // A college keeps no day register (DS-2, 10 Oct 2026): the lecture attendance rides along, as the web page draws it.
  const lectures = isCollegeKind(student.school.kind) ? await familyLectureAttendance(ctx, selectedId) : undefined;
  return {
    ...(lectures ? { lectures } : {}),
    children: childRows(children),
    child: childHeader(selectedId, link),
    month,
    thisMonth,
    previousMonth: shiftMonth(month, -1),
    nextMonth: next <= thisMonth ? next : null,
    summary: summaryOut(summary),
    // Only days that have a record, newest first.
    days: [...summary.recent]
      .sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1))
      .map((day) => ({ ...day, teachingDay: isTeachingDay(day.dateKey, week) })),
  };
}

/** /parent/assignments — the child's three tabs, read-only, from childWork. */
export async function parentAssignments(ctx: ActiveContext, childId?: string | null) {
  const { children, selectedId } = await selectChild(ctx, childId);
  const { childName, todo, handedIn, marked } = await childWork(ctx.user.id, selectedId);
  const out = (item: (typeof todo)[number]) => ({
    id: item.id,
    title: item.title,
    category: item.category,
    subject: item.subject,
    className: item.className,
    pointsMilli: item.pointsMilli,
    dueAt: item.dueAt?.toISOString() ?? null,
    submittedAt: item.submittedAt?.toISOString() ?? null,
    returned: item.returned,
    scoreMilli: item.scoreMilli,
    comment: item.comment,
    overdue: item.overdue,
  });
  return { children: childRows(children), childName, todo: todo.map(out), handedIn: handedIn.map(out), marked: marked.map(out) };
}

/** /parent/practice — every chapter the child has touched, for their guardian. */
export async function parentPractice(ctx: ActiveContext, childId?: string | null) {
  const { children, selectedId } = await selectChild(ctx, childId, "RESULTS");
  // plans (16 Oct 2026): a guardian reads a child's practice only while the CHILD may use it (402 PLAN_REQUIRED, STUDENT).
  await assertChildMayUse("QUESTION_BANK", selectedId);
  const language = normaliseLanguage(ctx.user.prefs.locale);
  const { childName, topics, weeklyCount, schoolBoard, practiceKind } = await childPracticeProgress(ctx.user.id, selectedId, language);
  // quiz-board (11 Oct 2026): every chapter with its board, and the child's school's board for the phone's switch.
  // college-content (12 Oct 2026): and the child's school's kind of page, each chapter's section at a college.
  return { children: childRows(children), childName, weeklyCount, topics, schoolBoard, practiceKind };
}

/**
 * GET /api/v1/family/practice/once — the sets a teacher assigned to the chosen child and how each went, read-only, as the
 * web's practice page shows a guardian (decision 0008; decision 0012, decision 8): beside the plan card where the child's
 * school is enabled, alone where it is not. Plan-free (the catalog's planFree): the platform's switch alone decides, so a
 * guardian reads them whether the child holds the plan or not. The child is chosen as the practice door chooses it, under
 * RESULTS, and childOnceSets proves the reach again.
 */
export async function parentPracticeOnce(ctx: ActiveContext, childId?: string | null) {
  const { selectedId } = await selectChild(ctx, childId, "RESULTS");
  return { sets: await childOnceSets(ctx.user.id, selectedId, normaliseLanguage(ctx.user.prefs.locale)) };
}

/** /parent/meetings — the open windows of the children's teachers, and the family's own bookings. */
export async function parentMeetings(ctx: ActiveContext) {
  const { children } = await listContexts(ctx.user.id);
  const [open, mine, school] = await Promise.all([
    openSlotsFor(ctx.user.id),
    myBookings(ctx.user.id),
    children[0] ? db.school.findUnique({ where: { id: children[0].schoolId }, select: { timezone: true } }) : Promise.resolve(null),
  ]);
  return {
    timezone: school?.timezone ?? "UTC",
    children: childRows(children),
    open: open.map((s) => ({ ...s, startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString() })),
    mine: mine.map((b) => ({ ...b, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString() })),
  };
}

async function readPrefs(userId: string): Promise<UserPrefs> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { prefs: true } });
  return readJson<UserPrefs>(user.prefs, DEFAULT_PREFS);
}

/** /parent/settings — the channels a guardian is reached on, and the children they hear about. */
export async function familySettings(ctx: ActiveContext) {
  const [prefs, contexts] = await Promise.all([readPrefs(ctx.user.id), listContexts(ctx.user.id)]);
  const adults = await consentAppliesMany(contexts.children.map((c) => c.studentMembershipId));
  return { channels: prefs.channels, quietHours: prefs.quietHours, children: childRows(contexts.children).map((c) => (adults.has(c.studentMembershipId) ? { ...c, ownCopyOnly: true } : c)) };
}

/**
 * The notifications section of the preferences form, merged over the rest of
 * the row the way the account page's save does — appearance is untouched.
 * Quiet hours with identical start and end would silence everything forever.
 */
export async function saveFamilySettings(
  ctx: ActiveContext,
  input: { channels: { push: boolean; email: boolean; sms?: boolean; whatsapp?: boolean }; quietHours: { start: string; end: string } | null },
): Promise<{ ok: true } | { ok: false; issues: FieldIssues }> {
  if (input.quietHours && input.quietHours.start === input.quietHours.end) {
    return { ok: false, issues: { "quietHours.end": "account.quietSameTime" } };
  }
  const current = await readPrefs(ctx.user.id);
  await db.user.update({ where: { id: ctx.user.id }, data: { prefs: writeJson({ ...current, ...input }) } });
  await audit({ schoolId: ctx.schoolId, actorUserId: ctx.user.id, action: "prefs.update", meta: { theme: current.theme, contrast: current.contrast, font: current.font, api: true } });
  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Shared by pupil and guardian                                                */
/* -------------------------------------------------------------------------- */

/** /timetable for a pupil, /parent/timetable for a guardian: the same dated, resolved week. */
export async function familyTimetable(ctx: ActiveContext & { role: "STUDENT" | "PARENT" }, childId?: string | null, week?: string | null) {
  let children: FamilyChildRow[] = [];
  let child: ReturnType<typeof childHeader> | null = null;
  let timezone: string;
  let grid: WeekGrid;
  let today: string;
  // At a college the week is the lectures of the courses registered on (22 Dec 2026); the school's grid is never filled there.
  let termName: string | null | undefined;
  if (ctx.role === "PARENT") {
    const selected = await selectChild(ctx, childId, "ATTENDANCE");
    children = selected.children;
    child = childHeader(selected.selectedId, selected.link);
    timezone = selected.link.student.school.timezone;
    today = todayKey(timezone);
    const anchor = week && isDateKey(week) ? week : today;
    const student = selected.link.student;
    if (isCollegeKind(student.school.kind)) ({ grid, termName } = await collegeWeekGrid({ schoolId: student.schoolId, userId: student.user.id, membershipId: selected.selectedId, timeZone: timezone }, { weekOf: weekStartKey(anchor), todayKey: today }));
    else grid = await childWeek(ctx, selected.selectedId, { weekOf: weekStartKey(anchor), todayKey: today });
  } else {
    if (!ctx.schoolId || !ctx.membershipId) throw new AccessError("access.noActiveSchoolSelected");
    const school = await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timezone: true, kind: true } });
    today = todayKey(school.timezone);
    const anchor = week && isDateKey(week) ? week : today;
    if (isCollegeKind(school.kind)) ({ grid, termName } = await collegeWeekGrid({ schoolId: ctx.schoolId, userId: ctx.user.id, membershipId: ctx.membershipId, timeZone: school.timezone }, { weekOf: weekStartKey(anchor), todayKey: today }));
    else grid = await studentWeek(ctx, ctx.membershipId, { weekOf: weekStartKey(anchor), todayKey: today });
  }
  const monday = weekStartKey(week && isDateKey(week) ? week : today);
  return {
    child,
    children: childRows(children),
    today,
    weekOf: monday,
    previous: addDaysToKey(monday, -7),
    next: addDaysToKey(monday, 7),
    isThisWeek: monday === weekStartKey(today),
    // A college's lecture names its course, never a class.
    spansClasses: termName === undefined && new Set(grid.slots.map((slot) => slot.classId)).size > 1,
    ...(termName === undefined ? {} : { termName }),
    grid: weekOut(grid),
  };
}

const cardRow = (c: { id: string; title: string; publishedAt: Date | null; overallPercentMilli: number | null }) => ({
  id: c.id,
  title: c.title,
  publishedAt: c.publishedAt?.toISOString() ?? null,
  overallPercentMilli: c.overallPercentMilli,
});

/** The cards tab: a pupil's own published cards, or each child's, named per child only when there are several. */
export async function familyReportCards(ctx: ActiveContext & { role: "STUDENT" | "PARENT" }) {
  if (ctx.role === "STUDENT") {
    return { groups: [{ studentMembershipId: ctx.membershipId!, name: null, rows: (await myCards(ctx)).map(cardRow) }] };
  }
  const { children } = await listContexts(ctx.user.id);
  const open = new Set(await studentsGuardianMaySee(children.map((c) => c.studentMembershipId), "RESULTS", ctx.user.id));
  const groups = await Promise.all(
    children.map(async (child) =>
      open.has(child.studentMembershipId)
        ? {
            studentMembershipId: child.studentMembershipId,
            name: children.length > 1 ? child.name : null,
            rows: (await cardsForChild(ctx, child.studentMembershipId)).filter((c) => c.status === "PUBLISHED").map(cardRow),
          }
        : { studentMembershipId: child.studentMembershipId, name: child.name, rows: [], notShared: true },
    ),
  );
  return { groups };
}

/**
 * One card. `getCard` answers null when the reader may not see it — a draft to
 * a family, another child's card, another school's — and that is a 404 here
 * as on the page: a card somebody may not read should not confirm it exists.
 */
export async function familyReportCard(ctx: ActiveContext, cardId: string) {
  const card = await getCard(ctx, cardId);
  if (!card) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  return { ...card, publishedAt: card.publishedAt?.toISOString() ?? null };
}

/** /exams for a reader: marks as they come in, the sittings still ahead, and the report cards. */
export async function familyExams(ctx: ActiveContext & { role: "STUDENT" | "PARENT" }) {
  const [sheets, marks, { groups: cards }] = await Promise.all([dateSheetsFor(ctx), examMarksFor(ctx), familyReportCards(ctx)]);

  // Upcoming only, in each school's own zone; a sheet with nothing left to sit disappears.
  const schoolNames = [...new Set(sheets.map((s) => s.schoolName))];
  const zones = new Map(
    (await db.school.findMany({ where: { name: { in: schoolNames } }, select: { name: true, timezone: true } })).map((s) => [s.name, s.timezone] as const),
  );
  const upcoming = sheets
    .map((sheet) => {
      const today = todayKey(zones.get(sheet.schoolName) ?? "UTC");
      return { ...sheet, slots: sheet.slots.filter((slot) => slot.dateKey >= today) };
    })
    .filter((sheet) => sheet.slots.length > 0);

  // With no cards yet it matters WHY: a term still running means they are coming.
  let awaitingTermName: string | null = null;
  let termIsRunning = false;
  if (cards.reduce((n, c) => n + c.rows.length, 0) === 0) {
    const readerSchoolIds =
      ctx.role === "PARENT"
        ? [...new Set((await listContexts(ctx.user.id)).children.map((c) => c.schoolId))]
        : ctx.schoolId
          ? [ctx.schoolId]
          : [];
    if (readerSchoolIds.length > 0) {
      const tz = new Map((await db.school.findMany({ where: { id: { in: readerSchoolIds } }, select: { id: true, timezone: true } })).map((s) => [s.id, s.timezone]));
      const runningNames = new Set<string>();
      for (const schoolId of readerSchoolIds) {
        for (const term of await currentTerms(schoolId, tz.get(schoolId) ?? "UTC")) {
          if (term.current && !term.finishedAt) runningNames.add(term.name);
        }
      }
      termIsRunning = runningNames.size > 0;
      awaitingTermName = runningNames.size === 1 ? [...runningNames][0]! : null;
    }
  }
  return { marks, upcoming, cards, termIsRunning, awaitingTermName };
}

/** /reviews — a pupil answers within their school; a guardian's page walks each child's school. */
export async function familyReviews(ctx: ActiveContext & { role: "STUDENT" | "PARENT" }) {
  let waiting: Awaited<ReturnType<typeof pendingReviews>> = [];
  if (ctx.role === "STUDENT" && ctx.schoolId) {
    waiting = await pendingReviews(ctx, ctx.schoolId);
  } else if (ctx.role === "PARENT") {
    const children = await db.guardianship.findMany({
      where: { parentUserId: ctx.user.id, status: "ACTIVE" },
      select: { studentSchoolId: true },
      distinct: ["studentSchoolId"],
    });
    // Every child at a college: the door is not here, as the page is not (school-only-page.ts). The gate cannot tell, as a guardian's session names no school.
    const kinds = await institutionKindsForFamily(ctx.user.id);
    if (kinds.length > 0 && kinds.every((kind) => isCollegeKind(kind))) throw new NotForThisKindError(kinds[0]!, "schoolCampus.refuseNotThisKind");
    for (const child of children) waiting = waiting.concat(await pendingReviews(ctx, child.studentSchoolId));
  }
  return { pending: waiting };
}

/**
 * The rate action: submitReview's refusals as statuses. A round that is gone,
 * or a teacher who does not teach this family, is 404 — the id may well be
 * another school's, and the answer must not differ. A closed round or a
 * questionnaire not for this role is 403; an unanswered question is a form
 * error the route turns into 422.
 */
export async function rateTeacher(
  ctx: ActiveContext,
  input: { roundId: string; teacherMembershipId: string; scores: Record<string, number> },
): Promise<{ ok: true } | { ok: false; issues: FieldIssues }> {
  const result = await submitReview(ctx, input);
  if (result.ok) return { ok: true };
  if (result.errorKey === "reviews.roundGone" || result.errorKey === "reviews.notYourTeacher") throw new AccessError(result.errorKey, "NOT_FOUND");
  if (result.errorKey === "reviews.answerEverything") return { ok: false, issues: { scores: result.errorKey } };
  throw new AccessError(result.errorKey);
}

/** /explore — every published school, for anybody signed in with a role; filters are place and words. */
export async function exploreDirectory(ctx: ActiveContext, filters: { q?: string; country?: string; region?: string }) {
  if (!ctx.role) throw new AccessError("access.wrongRoleForThisAction");
  const places = await directoryPlaces();
  const country = filters.country ?? "";
  const regions = country ? (places.regionsByCountry[country] ?? []) : [];
  // A state belongs to its country: a switch of country must not carry the old state along.
  const region = filters.region && regions.includes(filters.region) ? filters.region : "";
  const schools = await listDirectory(ctx, { q: filters.q?.slice(0, 80) ?? "", country: country || undefined, region: region || undefined });
  return { schools, countries: places.countries, regionsByCountry: places.regionsByCountry };
}
