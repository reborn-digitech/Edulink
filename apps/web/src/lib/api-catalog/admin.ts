import * as c from "@edulink/contracts";
import type { Endpoint } from "./types";

/** A school's kinds, as the nav names them (nav.ts SCHOOL_KINDS): every institution kind but a college's. */
const SCHOOL_KINDS = c.INSTITUTION_KINDS.filter((kind) => !c.isCollegeKind(kind));

/**
 * admin: the office's navigation pages, in the nav's order. One GET per page
 * (what it shows), one POST per primary action, each thin over the same lib
 * function or server action the page uses. Access mirrors the page's
 * requireRole exactly; the leave queue, the staff roster, the calendar, the
 * reviews and the vacancies desk are the head's too.
 *
 * Writes that would create rows on every sweep carry no sampleBody, so the
 * sweep proves their 422 and leaves the ZZ fixture as it found it.
 */
export const ADMIN: Endpoint[] = [
  // ---- /admin ---------------------------------------------------------------
  { method: "GET", path: "/api/v1/admin/overview", summary: "The school overview: year, setup checklist, today's counts, staffing gap", access: ["ADMIN"], response: c.adminOverviewSchema },
  // ---- /admin/people, /admin/invites, /admin/intake ------------------------
  { method: "GET", path: "/api/v1/admin/people", summary: "The directory, one page, with role, status, class and search filters; ?member= is that one member's row of the caller's school, whatever the other filters, the row a checked school's notice of a pupil's changed date of birth opens; at a school Shalaghar has checked, a former pupil's row, not left and not removed, carries birthdateElsewhere where the person is a student at another school or college now, whose office adds or changes their date of birth; `guiding` counts the running internships and unmarked projects a member of a college's staff guides; `government` says that the institution is the Government's", access: ["ADMIN"], request: c.adminPeopleQuerySchema, reach: "ownSchool", reachRefusal: "filters", response: c.adminPeopleSchema },
  { method: "GET", path: "/api/v1/admin/people/invites", summary: "Invitations by status, with per-tab counts", access: ["ADMIN"], request: c.adminInvitesQuerySchema, response: c.adminInvitesSchema },
  { method: "POST", path: "/api/v1/admin/people/invites", summary: "Invite a pasted list, reporting every row's fate; a college's principal is told by a notice when somebody is invited to that post", access: ["ADMIN"], request: c.inviteCreateBodySchema, reach: "ownSchool", response: c.inviteCreatedSchema, emptyBodyStatus: 422 },
  // Sampled with the fixture's invitation that is already revoked (scripts/sweep-doors.ts): the office's call is refused as not pending (422), so the pending one stays pending.
  { method: "POST", path: "/api/v1/admin/people/invites/{inviteId}/revoke", summary: "Withdraw a pending invitation", access: ["ADMIN"], response: c.okSchema, sample: (f) => (f.revokedInviteId ? `/api/v1/admin/people/invites/${f.revokedInviteId}/revoke` : null) },
  // The staff record and a pupil's leaving, for the phone: the rules are the web's own (lib/staff-records.ts, lib/leaving.ts).
  { method: "GET", path: "/api/v1/admin/people/{membershipId}/staff-record", summary: "A member of staff's record as it stands; the head reads, the office edits; `facultyRecord` is what a college teacher's other record, which the returns read, says", access: ["ADMIN", "PRINCIPAL"], reach: "ownSchool", response: c.staffRecordViewSchema, sample: (f) => (f.teacherMembershipId ? `/api/v1/admin/people/${f.teacherMembershipId}/staff-record` : null) },
  { method: "POST", path: "/api/v1/admin/people/{membershipId}/staff-record", summary: "The office writes the whole staff record, every key present; a null clears a field; `checkInMinute`, a college's alone, stays as it was when left out, and so does `staffGroup`, the national survey's group (A to D) of a member of a college's staff who does not teach; a changed joining day is kept in the faculty record too", access: ["ADMIN"], request: c.staffRecordSaveSchema, reach: "ownSchool", response: c.okSchema, emptyBodyStatus: 422, sample: (f) => (f.teacherMembershipId ? `/api/v1/admin/people/${f.teacherMembershipId}/staff-record` : null), probe: { body: () => ({ staffNumber: null, designation: null, qualification: null, joinedOnKey: null, birthdateKey: null, serviceJoinedOnKey: null, leaveDaysPerYear: null, gender: null, socialCategory: null, academicQualification: null, professionalQualification: null, appointmentType: null, appointedSubject: null }) } },
  { method: "POST", path: "/api/v1/admin/people/{membershipId}/leaving", summary: "Record that a pupil has left and issue the leaving certificate, or keep a later last day until it comes", access: ["ADMIN"], request: c.leavingBodySchema, reach: "ownSchool", reachRefusal: "unprocessable", response: c.leavingResultSchema, emptyBodyStatus: 422, sample: (f) => (f.studentMembershipId ? `/api/v1/admin/people/${f.studentMembershipId}/leaving` : null), probe: { body: () => ({ reason: "LEFT" }) } },
  // Neither takes a body, so the call is the act. Sampled with pupil 01, who is on the roll with no last day kept (the sweep's /leaving sends no valid body): undo is refused as not left and cancel as nothing kept (422 each). Were either ever true, the act puts the pupil back as the fixture has them.
  { method: "POST", path: "/api/v1/admin/people/{membershipId}/leaving/undo", summary: "Undo a leaving recorded by mistake: back on the roll, the certificate withdrawn, and at a college the programme enrolment that leaving closed open again, and a research guide who has no place left taken off, which the office is told; refused for a pupil who is on another school's roll now", access: ["ADMIN"], reach: "ownSchool", response: c.okSchema, sample: (f) => (f.studentMembershipId ? `/api/v1/admin/people/${f.studentMembershipId}/leaving/undo` : null), probe: { path: (f) => (f.studentMembershipId ? `/api/v1/admin/people/${f.studentMembershipId}/leaving/undo` : null) } },
  { method: "POST", path: "/api/v1/admin/people/{membershipId}/leaving/cancel", summary: "Give up a last day kept for later, before it comes", access: ["ADMIN"], reach: "ownSchool", reachRefusal: "unprocessable", response: c.okSchema, sample: (f) => (f.studentMembershipId ? `/api/v1/admin/people/${f.studentMembershipId}/leaving/cancel` : null), probe: { path: (f) => (f.studentMembershipId ? `/api/v1/admin/people/${f.studentMembershipId}/leaving/cancel` : null) } },
  // TA-046: a member of staff's leaving. Sampled with pupil 01 so that no body the sweep or a probe sends ever ends a real member of staff's access: the empty body is the 422 asserted, and a valid body is refused for a pupil (422) or for another school's id.
  { method: "POST", path: "/api/v1/admin/people/{membershipId}/staff-leaving", summary: "Record a member of staff's last working day with a coded reason: a past day ends access at once, today or a later day is kept and ends it the morning after; payroll pays them up to that day, and a pupil is refused, as are the last admin and a college's only principal", access: ["ADMIN"], request: c.staffLeavingBodySchema, reach: "ownSchool", reachRefusal: "unprocessable", response: c.staffLeavingResultSchema, emptyBodyStatus: 422, sample: (f) => (f.studentMembershipId ? `/api/v1/admin/people/${f.studentMembershipId}/staff-leaving` : null), probe: { body: () => ({ lastDay: "2026-01-05", reason: "RESIGNED" }) } },
  // ---- the directory's row menu, from the phone -----------------------------
  // Each valid body is the act itself (a name corrected, a day set, access paused), so none carries a sampleBody: the sweep asserts the empty-body 422 alone, and the cross probes send a body with another school's id, where a refusal is the right answer.
  { method: "POST", path: "/api/v1/admin/people/{membershipId}/legal-name", summary: "The office corrects a legal name for a coded reason (spelling, the admission record, a legal change); the person and a pupil's guardians are told; papers already issued keep theirs; at a school Shalaghar has not checked, refused for a person who is or was at another school or college here, or who has a child at one", access: ["ADMIN"], request: c.legalNameBodySchema, reach: "ownSchool", reachRefusal: "unprocessable", response: c.okSchema, emptyBodyStatus: 422, sample: (f) => (f.studentMembershipId ? `/api/v1/admin/people/${f.studentMembershipId}/legal-name` : null), probe: { body: () => ({ name: "ZZ Probe Name", reason: "SPELLING" }) } },
  { method: "POST", path: "/api/v1/admin/people/{membershipId}/birthdate", summary: "The office sets a member's date of birth, or clears it with null; a day in the future or before 1900 is refused; at a school Shalaghar has not checked, refused for a person who is or was at another school or college here, or who has a child at one; on a former pupil's row, refused while the person is a student at another school or college; 429 with Retry-After once one member of the office has changed one person's date of birth too often", access: ["ADMIN"], request: c.birthdateBodySchema, reach: "ownSchool", reachRefusal: "unprocessable", response: c.okSchema, emptyBodyStatus: 422, sample: (f) => (f.studentMembershipId ? `/api/v1/admin/people/${f.studentMembershipId}/birthdate` : null), probe: { body: () => ({ dateKey: "2015-06-01" }) } },
  { method: "POST", path: "/api/v1/admin/people/{membershipId}/subjects", summary: "A teacher's subjects replaced as a set: trimmed, de-duplicated, at most twenty", access: ["ADMIN"], request: c.subjectsBodySchema, reach: "ownSchool", reachRefusal: "unprocessable", response: c.okSchema, emptyBodyStatus: 422, sample: (f) => (f.teacherMembershipId ? `/api/v1/admin/people/${f.teacherMembershipId}/subjects` : null), probe: { path: (f) => (f.teacherMembershipId ? `/api/v1/admin/people/${f.teacherMembershipId}/subjects` : null), body: () => ({ subjects: ["ZZ Probe"] }) } },
  { method: "POST", path: "/api/v1/admin/people/{membershipId}/pause", summary: "Pause somebody's access to this school with a reason the audit log keeps; not the office's own, and a blank reason is refused", access: ["ADMIN"], request: c.pauseBodySchema, reach: "ownSchool", reachRefusal: "unprocessable", response: c.okSchema, emptyBodyStatus: 422, sample: (f) => (f.studentMembershipId ? `/api/v1/admin/people/${f.studentMembershipId}/pause` : null), probe: { body: () => ({ reason: "ZZ probe" }) } },
  // Neither takes a body, so the call is the act; each is sampled where the rule refuses it. Restore: pupil 01, whom the sweep never pauses (its /pause sends no valid body), is "not paused" (422). Remove: the grade-3 lead, a teacher, is refused before anything is counted, since only a pupil is ever removed (422) — a pupil with no history would really go.
  { method: "POST", path: "/api/v1/admin/people/{membershipId}/restore", summary: "Restore paused access; somebody not paused is a 422", access: ["ADMIN"], reach: "ownSchool", response: c.okSchema, sample: (f) => (f.studentMembershipId ? `/api/v1/admin/people/${f.studentMembershipId}/restore` : null), probe: { path: (f) => (f.studentMembershipId ? `/api/v1/admin/people/${f.studentMembershipId}/restore` : null) } },
  { method: "POST", path: "/api/v1/admin/people/{membershipId}/remove", summary: "Remove a pupil who was never really here; refused, with what stood in the way as issues, the moment a register mark, a grade, a hand-in, a report card or any other record the delete would take (a fee paid, a certificate, an exam mark, a lecture attended, an incident) exists, and for anybody but a pupil", access: ["ADMIN"], reach: "ownSchool", reachRefusal: "unprocessable", response: c.okSchema, sample: (f) => (f.teacherMembershipId ? `/api/v1/admin/people/${f.teacherMembershipId}/remove` : null), probe: { path: (f) => (f.studentMembershipId ? `/api/v1/admin/people/${f.studentMembershipId}/remove` : null) } },
  { method: "POST", path: "/api/v1/admin/people/intake", summary: "Admit pupils from a pasted CSV; at a college an `email` column is the student's own address and a parent is invited only by a `guardian_email` column; at a school Shalaghar has not checked, a row's PEN is left off, and the row says so, for a returning pupil who is or was at another school or college here, or who has a child at one, and for any other pupil whose PEN no account holds is kept on the school's record until the check, the row saying so", access: ["ADMIN"], request: c.intakeBodySchema, response: c.intakeResultSchema, emptyBodyStatus: 422 },
  // owner-batch-item2a (27 Oct 2026): support staff without a login. No sampleBody: a valid body makes a person.
  { method: "POST", path: "/api/v1/admin/people/support", summary: "Add a support worker (cleaner, cook, guard, peon…) with no login: an account nobody signs in as, an ACTIVE SUPPORT membership and a staff record with the job, the joining day and a contact phone, and the salary when one is given (payroll on); the same worker pressed twice within ten minutes answers the first", access: ["ADMIN"], request: c.supportStaffCreateSchema, response: c.supportStaffCreatedSchema, emptyBodyStatus: 422 },
  // end owner-batch-item2a
  // ---- /admin/classes, /admin/promotion ------------------------------------
  { method: "GET", path: "/api/v1/admin/classes", summary: "The class list, running or archived, with leads and sizes", access: ["ADMIN"], request: c.adminClassesQuerySchema, response: c.adminClassesSchema },
  { method: "POST", path: "/api/v1/admin/classes", summary: "Create a class", access: ["ADMIN"], request: c.classCreateBodySchema, response: c.classCreatedSchema, emptyBodyStatus: 422 },
  {
    method: "POST",
    path: "/api/v1/admin/classes/{classId}/archive",
    summary: "Archive a class (archived: true) or restore it (false)",
    access: ["ADMIN"],
    request: c.classArchiveBodySchema,
    reach: "ownSchool", response: c.okSchema,
    emptyBodyStatus: 422,
    sample: (f) => (f.classId ? `/api/v1/admin/classes/${f.classId}/archive` : null),
    // Restoring a running class is a no-op, so the sweep can prove the 200 without changing the fixture.
    sampleBody: () => ({ archived: false }),
  },
  {
    method: "POST",
    path: "/api/v1/admin/classes/{classId}/teacher",
    summary: "Put a teacher in charge of a class, or take them off it",
    access: ["ADMIN"],
    request: c.classTeacherBodySchema,
    reach: "ownSchool", response: c.okSchema,
    emptyBodyStatus: 422,
    sample: (f) => (f.classId ? `/api/v1/admin/classes/${f.classId}/teacher` : null),
  },
  { method: "GET", path: "/api/v1/admin/classes/promotion", summary: "The year-end promotion plan of a school; a college's divisions do not move by it", access: ["ADMIN"], kinds: SCHOOL_KINDS, response: c.promotionPlanSchema },
  // ---- /admin/timetable ----------------------------------------------------
  { method: "GET", path: "/api/v1/admin/timetable", summary: "The school day, the classes, and one class's week", access: ["ADMIN"], request: c.adminTimetableQuerySchema, reach: "ownSchool", reachRefusal: "filters", response: c.adminTimetableSchema },
  { method: "POST", path: "/api/v1/admin/timetable/periods", summary: "Add a period to the school day", access: ["ADMIN"], request: c.periodCreateBodySchema, response: c.savedIdSchema, emptyBodyStatus: 422 },
  { method: "POST", path: "/api/v1/admin/timetable/slots", summary: "Put a lesson in a cell of a class's week", access: ["ADMIN"], request: c.slotSaveBodySchema, reach: "ownSchool", reachRefusal: "unprocessable", response: c.savedIdSchema, emptyBodyStatus: 422 },
  // ---- /admin/exams --------------------------------------------------------
  { method: "GET", path: "/api/v1/admin/exams", summary: "Every live exam series with its papers", access: ["ADMIN"], request: c.adminExamsQuerySchema, response: c.adminExamsSchema },
  // A school's exam series is not made at a college (the owner, 15 November 2026: "Yes, close it"): the school kinds
  // alone, so the session's gate answers 404 NOT_FOUND at a college (role-gate.ts rule 4), as its pages do since d714f25f.
  { method: "POST", path: "/api/v1/admin/exams", summary: "Schedule an exam series", access: ["ADMIN"], kinds: SCHOOL_KINDS, request: c.examSeriesCreateBodySchema, response: c.examSeriesCreatedSchema, emptyBodyStatus: 422 },
  {
    method: "POST",
    path: "/api/v1/admin/exams/{seriesId}/slots",
    summary: "Add a paper to a series",
    access: ["ADMIN"],
    request: c.examSlotCreateBodySchema,
    response: c.okSchema,
    emptyBodyStatus: 422,
    sample: (f) => (f.examSeriesId ? `/api/v1/admin/exams/${f.examSeriesId}/slots` : null),
  },
  // No body: the call is the act. Sampled with a series already out, where publishing twice is a no-op (200); the fixture's unpublished series is never named.
  { method: "POST", path: "/api/v1/admin/exams/{seriesId}/publish", summary: "Put a date sheet out", access: ["ADMIN"], response: c.okSchema, sample: (f) => (f.publishedExamSeriesId ? `/api/v1/admin/exams/${f.publishedExamSeriesId}/publish` : null) },
  // ---- /admin/attendance, /attendance/history ------------------------------
  { method: "GET", path: "/api/v1/admin/attendance", summary: "The school's attendance trend and the children slipping", access: ["ADMIN"], request: c.adminAttendanceQuerySchema, response: c.adminAttendanceSchema },
  {
    method: "GET",
    path: "/api/v1/admin/attendance/history",
    summary: "The registers already taken: one class, one month",
    access: ["ADMIN", "PRINCIPAL"],
    request: c.attendanceHistoryQuerySchema,
    reach: "ownSchool", response: c.attendanceHistorySchema,
    sample: (f) => (f.classId ? `/api/v1/admin/attendance/history?classId=${f.classId}` : "/api/v1/admin/attendance/history"),
  },
  // ---- /admin/calendar -----------------------------------------------------
  { method: "GET", path: "/api/v1/admin/calendar", summary: "The years, terms, closures, staff leave and birthdays", access: ["ADMIN", "PRINCIPAL"], request: c.adminCalendarQuerySchema, response: c.adminCalendarSchema },
  { method: "POST", path: "/api/v1/admin/calendar/closures", summary: "Add a closure, exam window or event to the calendar", access: ["ADMIN"], request: c.closureCreateBodySchema, response: c.createdIdSchema, emptyBodyStatus: 422 },
  // decision 0007 (6 Nov 2026): a competition is a calendar event — the Competition and its calendar row made, edited and removed together. No sampleBody on the add (each run would add an event); the edit's sampleBody is the fixture event's own values, so a 200 changes nothing; the removal names a row no school holds.
  { method: "POST", path: "/api/v1/admin/calendar/competitions", summary: "Add a competition to the school calendar: the event and the competition pupils enrol in, together", access: ["ADMIN"], request: c.competitionEventBodySchema, response: c.competitionEventCreatedSchema, emptyBodyStatus: 422 },
  { method: "POST", path: "/api/v1/admin/calendar/competitions/{holidayId}", summary: "Edit a competition event and its competition in step", access: ["ADMIN"], request: c.competitionEventBodySchema, response: c.okSchema, emptyBodyStatus: 422, sample: (f) => (f.competitionEventHolidayId ? `/api/v1/admin/calendar/competitions/${f.competitionEventHolidayId}` : null), sampleBody: (f) => f.competitionEvent },
  { method: "DELETE", path: "/api/v1/admin/calendar/competitions/{holidayId}", summary: "Take a competition event off the calendar; its competition is deleted while nobody has entered, archived otherwise", access: ["ADMIN"], response: c.competitionEventRemovedSchema, sample: "/api/v1/admin/calendar/competitions/zz-sweep-no-such-event" },
  // ---- /admin/reviews ------------------------------------------------------
  { method: "GET", path: "/api/v1/admin/reviews", summary: "The ratings dashboard and the review rounds", access: ["ADMIN", "PRINCIPAL"], kinds: SCHOOL_KINDS, duties: ["HEAD_PAGES"], request: c.adminReviewsQuerySchema, response: c.adminReviewsSchema },
  { method: "POST", path: "/api/v1/admin/reviews", summary: "Open a review round", access: ["ADMIN", "PRINCIPAL"], kinds: SCHOOL_KINDS, duties: ["HEAD_PAGES"], request: c.reviewRoundOpenBodySchema, reach: "ownSchool", reachRefusal: "unprocessable", response: c.reviewRoundOpenedSchema, emptyBodyStatus: 422 },
  // ---- /admin/safety -------------------------------------------------------
  { method: "GET", path: "/api/v1/admin/safety", summary: "The safety centre: operator visits, reports, the audit trail 200 rows a page (?tab=audit&before= the auditNext of the page read&action= a prefix), never a row about a harassment or a ragging complaint", access: ["ADMIN", "PRINCIPAL"], duties: ["HEAD_PAGES"], request: c.adminSafetyQuerySchema, response: c.adminSafetySchema },
  // ---- /admin/settings -----------------------------------------------------
  { method: "GET", path: "/api/v1/admin/settings", summary: "The school's details, directory profile and housekeeping thresholds", access: ["ADMIN"], response: c.adminSettingsSchema },
  { method: "POST", path: "/api/v1/admin/settings", summary: "Save the school's details", access: ["ADMIN"], request: c.schoolDetailsBodySchema, response: c.okSchema, emptyBodyStatus: 422 },
  // ---- /admin/vacancies ----------------------------------------------------
  { method: "GET", path: "/api/v1/admin/vacancies", feature: "JOB_BOARD", summary: "The school's own vacancies, with enquiry counts", access: ["ADMIN", "PRINCIPAL"], request: c.adminVacanciesQuerySchema, response: c.adminVacanciesSchema },
  { method: "POST", path: "/api/v1/admin/vacancies", feature: "JOB_BOARD", summary: "Post a vacancy", access: ["ADMIN"], request: c.vacancyCreateBodySchema, reach: "ownSchool", reachRefusal: "unprocessable", response: c.vacancyCreatedSchema, emptyBodyStatus: 422 },
  // No body: the call is the act. Sampled with the fixture's vacancy that is already filled and closed (scripts/sweep-doors.ts), which closing again refuses (422).
  { method: "POST", path: "/api/v1/admin/vacancies/{postingId}/close", feature: "JOB_BOARD", summary: "Take a vacancy off the board", access: ["ADMIN"], response: c.okSchema, sample: (f) => (f.vacancyId ? `/api/v1/admin/vacancies/${f.vacancyId}/close` : null) },
  // ---- /principal/leave, /principal/staff ----------------------------------
  { method: "GET", path: "/api/v1/admin/leave", summary: "The leave queue with balances, duty counts, cover suggestions and, at a college, the lectures on the leave days", access: ["ADMIN", "PRINCIPAL"], duties: ["HEAD_PAGES"], response: c.adminLeaveSchema },
  // Deciding the fixture's request is a one-way door, so no sampleBody: the sweep's empty body is refused (422) before the request is looked at, and the suite covers the decision.
  { method: "POST", path: "/api/v1/admin/leave/{leaveId}/decide", summary: "Approve or decline a leave request, arranging cover; a lecturer chosen to cover is kept as the suggestion the lecture substitution board shows", access: ["ADMIN", "PRINCIPAL"], duties: ["HEAD_PAGES"], request: c.leaveDecideBodySchema, reach: "ownSchool", response: c.leaveDecidedSchema, emptyBodyStatus: 422, sample: (f) => `/api/v1/admin/leave/${f.leaveRequestId ?? "zz-sweep-no-such-leave"}/decide`, probe: { path: (f) => (f.leaveRequestId ? `/api/v1/admin/leave/${f.leaveRequestId}/decide` : null), body: () => ({ decision: "DECLINED", note: "ZZ probe" }) } }, // R-30: zz:fixtures makes no leave request, so the sweep proves the empty body's 422 on an id no school holds; the cross probe declines another school's request where one exists
  { method: "GET", path: "/api/v1/admin/staff", summary: "The staff roster with records and leave balances", access: ["ADMIN", "PRINCIPAL"], request: c.adminStaffQuerySchema, response: c.adminStaffSchema },
  // ---- /admin/settings/modules (3 Oct 2026) ---------------------------------
  { method: "GET", path: "/api/v1/admin/modules", summary: "Every optional module the school switches and whether this school has it on (the assistant is not listed: the platform's operator switches it)", access: ["ADMIN", "PRINCIPAL"], response: c.schoolModulesSchema },
  // Switching ALUMNI on where it is on already: a no-op, so the sweep's valid body changes nothing at Northgate (zz-fixtures switches every module on).
  { method: "POST", path: "/api/v1/admin/modules", summary: "Switch one module on or off; the answer is every module as it now stands; ASSISTANT is refused (403), the platform's operator switches it", access: ["ADMIN"], request: c.schoolModuleSwitchSchema, response: c.schoolModulesSchema, emptyBodyStatus: 422, sampleBody: () => ({ module: "ALUMNI", on: true }) },
  // ---- /admin/records/numbers and /admin/records/university, a college's (24 Dec 2026) ----
  { method: "GET", path: "/api/v1/admin/records/numbers", summary: "A college's students and which of the two national numbers, the APAAR and the credit bank's, each has none of; ?show=FAILED is whose credits could not go to the credit bank for want of a number, those who have left among them", access: ["ADMIN", "PRINCIPAL"], module: "ACADEMICS", request: c.studentNumbersQuerySchema, reach: "ownSchool", reachRefusal: "filters", response: c.studentNumbersListSchema },
  { method: "POST", path: "/api/v1/admin/records/numbers", summary: "The national numbers of a class pasted, each line a roll number of the division named, a PRN or a college code: blanks are filled, and a number that another student has, that stands twice or that differs from the one on record is refused by its line. `preview` writes nothing. Failed credits of a student who gets the number wait to be sent again", access: ["ADMIN"], module: "ACADEMICS", request: c.studentNumbersSheetSchema, reach: "ownSchool", response: c.studentLinesResultSchema, emptyBodyStatus: 422 },
  { method: "POST", path: "/api/v1/admin/records/numbers/{membershipId}", summary: "One student's APAAR and credit bank number added, corrected or, with a blank, taken back; and a second programme at another institution, with whether its hours were seen not to clash (null takes it back)", access: ["ADMIN"], module: "ACADEMICS", request: c.studentNumbersSaveSchema, reach: "ownSchool", response: c.collegeNumbersSchema, sample: (f) => `/api/v1/admin/records/numbers/${f.studentMembershipId ?? "zz-sweep-no-such-student"}` },
  { method: "GET", path: "/api/v1/admin/records/university", summary: "Where each student's registration with the university stands: not sent, waiting, an objection open, eligible for now or for good, not eligible, or no number yet", access: ["ADMIN", "PRINCIPAL"], module: "ACADEMICS", request: c.universityQuerySchema, reach: "ownSchool", reachRefusal: "filters", response: c.universityListSchema },
  { method: "POST", path: "/api/v1/admin/records/university", summary: "One step for the students named: sent to the university, an objection, the college's reply, or the university's answer; whoever cannot take the step is refused by name, and the student is told of an objection and of an answer", access: ["ADMIN"], module: "ACADEMICS", request: c.universityStepSchema, reach: "ownSchool", response: c.studentLinesResultSchema, emptyBodyStatus: 422 },
  { method: "POST", path: "/api/v1/admin/records/university/sheet", summary: "The numbers the university gave a class, pasted by roll number, PRN or college code, with its answer where a line says it; a number another student has is refused by its line. `preview` writes nothing", access: ["ADMIN"], module: "ACADEMICS", request: c.universitySheetSchema, reach: "ownSchool", response: c.studentLinesResultSchema, emptyBodyStatus: 422 },
  { method: "POST", path: "/api/v1/admin/records/university/{membershipId}", summary: "One student's registration with the university written whole, to correct it or take a step back, and the number; refused where it was changed since it was read", access: ["ADMIN"], module: "ACADEMICS", request: c.universitySaveSchema, reach: "ownSchool", response: c.collegeNumbersSchema, emptyBodyStatus: 422, sample: (f) => `/api/v1/admin/records/university/${f.studentMembershipId ?? "zz-sweep-no-such-student"}` },
];
