import * as c from "@edulink/contracts";
import type { Endpoint } from "./types";

const SCHOOL_KINDS = c.INSTITUTION_KINDS.filter((kind) => !c.isCollegeKind(kind));

/**
 * The day after the platform's date. f.todayKey is the UTC date, and the
 * school's own today (the day the note door measures "past" from) runs ahead
 * of it in India after 18:30 UTC: run 36903504275 swept at 00:11 IST and the
 * note for "today" was refused as a past day, 403, for the pupil and the
 * parent. Tomorrow by UTC is never before the school's today in any zone and
 * always well inside the sixty days ahead.
 */
const dayAfter = (key: string): string => new Date(Date.parse(`${key}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * family: the pupil's and the guardian's pages, in the order of the nav.
 *
 * A guardian's endpoints take `childId` (the student membership id) as a
 * query parameter and re-check it against their own guardianships; omitted,
 * they open on the first child, as the pages do — so the sweep's PARENT,
 * who has at least one child, gets 200 without a sample. Writes that would
 * leave rows behind on every run (a submission, a booking, a review) carry no
 * sampleBody; the settings save does, because it writes the defaults.
 */
export const FAMILY: Endpoint[] = [
  // ---- STUDENT --------------------------------------------------------------
  { method: "GET", path: "/api/v1/family/student/overview", summary: "The pupil's Today page: attendance, the day's lessons, what is due, the latest exam marks, and the welcome with their login name while they are new; at a college also today's lectures, attendance by course and the next examination, and whose anti-ragging undertaking of the year is still missing", access: ["STUDENT"], response: c.familyStudentOverviewSchema },
  { method: "POST", path: "/api/v1/family/student/welcomed", summary: "The pupil put their welcome away; the overview stops offering it", access: ["STUDENT"], response: c.okSchema },
  { method: "GET", path: "/api/v1/family/student/assignments", summary: "The pupil's work: to do, handed in, marked", access: ["STUDENT"], response: c.familyStudentAssignmentsSchema },
  { method: "POST", path: "/api/v1/family/student/submissions", summary: "Hand a piece of work in: words and/or photographs of it (ids from POST /api/v1/uploads); replaces the body and the file list until it is marked", access: ["STUDENT"], request: c.familyStudentSubmissionSchema, reach: "ownWork", response: c.familyStudentSubmittedSchema, emptyBodyStatus: 422 },
  { method: "GET", path: "/api/v1/family/student/profile", summary: "The pupil's profile, previous schools, practice, competitions and badges", access: ["STUDENT"], response: c.familyStudentProfileSchema },
  { method: "POST", path: "/api/v1/family/student/profile", summary: "Save preferred name, bio and avatar; a date of birth other than the one on record is refused: only the office of a student's school or college adds or changes it", access: ["STUDENT"], request: c.familyStudentProfileSaveSchema, response: c.okSchema, emptyBodyStatus: 422 },
  { method: "GET", path: "/api/v1/family/student/practice", feature: "QUESTION_BANK", summary: "Every practice topic with the pupil's own progress, and the cards above the list", access: ["STUDENT"], response: c.familyStudentPracticeSchema },
  // ---- PARENT ---------------------------------------------------------------
  { method: "GET", path: "/api/v1/family/children", summary: "The guardian's children, as the child switcher lists them", access: ["PARENT"], response: c.familyChildrenSchema },
  { method: "GET", path: "/api/v1/family/overview", summary: "The guardian's dashboard for one child (?childId=; the first child when omitted); at a college today's lectures, attendance by course and the next examination, and for an adult student what they share and only that; and each of the guardian's children at a college whose anti-ragging undertaking of a parent is still missing", access: ["PARENT"], request: c.familyChildQuerySchema, reach: "ownChild", response: c.familyParentOverviewSchema },
  { method: "GET", path: "/api/v1/family/attendance", summary: "One month of a child's register (?childId=&month=YYYY-MM)", access: ["PARENT"], request: c.familyParentAttendanceQuerySchema, reach: "ownChild", response: c.familyParentAttendanceSchema },
  { method: "GET", path: "/api/v1/family/assignments", summary: "A child's work — to do, handed in, marked — read-only (?childId=)", access: ["PARENT"], request: c.familyChildQuerySchema, reach: "ownChild", response: c.familyParentAssignmentsSchema },
  { method: "GET", path: "/api/v1/family/practice", feature: "QUESTION_BANK", summary: "Every chapter a child has practised, the rung they stand on and their badges (?childId=)", access: ["PARENT"], request: c.familyChildQuerySchema, reach: "ownChild", response: c.familyParentPracticeSchema },
  { method: "GET", path: "/api/v1/family/practice/once", feature: "QUESTION_BANK", planFree: "a guardian reads the sets a teacher assigned to their child and how each went, as the web's practice page shows them, whether the child holds the plan or not and whatever their school's enrolment (decision 0008; decision 0012, decision 8)", summary: "The sets a teacher assigned to a child's classes and how each went, read-only (?childId=)", access: ["PARENT"], request: c.familyChildQuerySchema, reach: "ownChild", response: c.practiceOnceListSchema },
  { method: "GET", path: "/api/v1/family/meetings", summary: "Open meeting windows of the children's teachers, and the family's own bookings", access: ["PARENT"], response: c.familyParentMeetingsSchema },
  { method: "POST", path: "/api/v1/family/meetings", summary: "Book a meeting slot for one child", access: ["PARENT"], request: c.familyBookMeetingSchema, reach: "ownChild", response: c.okSchema, emptyBodyStatus: 422 },
  { method: "POST", path: "/api/v1/family/meetings/cancel", summary: "Cancel one of the family's bookings", access: ["PARENT"], request: c.familyCancelMeetingSchema, reach: "self", response: c.okSchema, emptyBodyStatus: 422 },
  { method: "GET", path: "/api/v1/family/settings", summary: "Notification channels, quiet hours and the linked children", access: ["PARENT"], response: c.familySettingsSchema },
  {
    method: "POST",
    path: "/api/v1/family/settings",
    summary: "Save notification channels and quiet hours",
    access: ["PARENT"],
    request: c.familySettingsSaveSchema,
    response: c.okSchema,
    emptyBodyStatus: 422,
    sampleBody: () => ({ channels: { push: true, email: true }, quietHours: null }),
  },
  // ---- shared by pupil and guardian ------------------------------------------
  { method: "GET", path: "/api/v1/family/timetable", summary: "The pupil's own dated week, or a guardian's child's (?childId=&week=YYYY-MM-DD); at a college the lectures of the courses the student is registered on", access: ["STUDENT", "PARENT"], request: c.familyTimetableQuerySchema, reach: "ownChild", reachRefusal: { STUDENT: "filters" }, response: c.familyTimetableSchema },
  { method: "GET", path: "/api/v1/family/exams", summary: "Exam marks as they come in, the sittings still ahead, and the report cards", access: ["STUDENT", "PARENT"], response: c.familyExamsSchema },
  { method: "GET", path: "/api/v1/family/report-cards", summary: "Published report cards — the pupil's own, or each child's; an adult college student's only while they share their results with this guardian, else the group says notShared", access: ["STUDENT", "PARENT"], response: c.familyReportCardsSchema },
  {
    method: "GET",
    path: "/api/v1/family/report-cards/{cardId}",
    summary: "One report card as it will be printed; 403 to the guardian of an adult college student who has not shared their results",
    access: ["STUDENT", "PARENT"],
    reach: "ownChild", response: c.familyReportCardSchema,
    // Pupil 01's published card: the pupil and their parent read it (200).
    sample: (f) => (f.familyReportCardId ? `/api/v1/family/report-cards/${f.familyReportCardId}` : null),
  },
  { method: "GET", path: "/api/v1/family/reviews", summary: "Open teacher questionnaires waiting for this pupil or guardian (a guardian whose children are all at colleges: 404)", access: ["STUDENT", "PARENT"], kinds: SCHOOL_KINDS, response: c.familyReviewsSchema },
  { method: "POST", path: "/api/v1/family/reviews", summary: "Answer, or amend while open, one teacher's questionnaire", access: ["STUDENT", "PARENT"], kinds: SCHOOL_KINDS, request: c.familyReviewSubmitSchema, reach: "ownChild", response: c.okSchema, emptyBodyStatus: 422 },
  { method: "GET", path: "/api/v1/family/explore", summary: "The directory of published schools (?q=&country=&region=)", access: ["ADMIN", "PRINCIPAL", "TEACHER", "STUDENT", "PARENT", "EXPERT"], request: c.familyExploreQuerySchema, response: c.familyExploreSchema },
  // ---- a person's own data (DPDP s.11) ---------------------------------------
  // A JSON attachment, not an envelope; five an hour per person, so the sweep's two passes fit and a third within the hour sees 429.
  { method: "GET", path: "/api/v1/family/export", summary: "A person's own data as one JSON document to keep (DPDP s.11): the pupil's own, or one child of a guardian's (?student=; the first child when omitted) — profile, record, attendance, marks, report cards, work, messages, consents, sessions, certificates and certificate requests, and the health card, incidents and fees for a guardian, or for the pupil where their school lets them read their own; at a college also attendance by course, exam results, scholarships, placement, hostel, library, the e-resources they were given, seats on the students' council and on committees, and requests about the data, the student's own copy also their complaints and their mentor's name (never the mentor's notes), the student's own complaint of ragging or harassment with its result, and an order against them, with nobody else's name and never for a guardian. Answered with the document itself as a JSON attachment, not an envelope", access: ["STUDENT", "PARENT"], request: c.familyExportQuerySchema, reach: "ownChild", response: c.familyExportDocumentSchema },
  // ---- money and time -------------------------------------------------------
  // The family's fee plans and calendar take `student` (the child's membership id; the first child when omitted), re-checked against the guardianship.
  { method: "GET", path: "/api/v1/family/fees/plans", summary: "The fee structures the office has opened to families for this child's grade, with their instalments and dates (?student=)", access: ["PARENT"], request: c.familyChildFeesQuerySchema, reach: "ownChild", response: c.familyFeePlansSchema },
  // Putting a child on a plan is the act itself and holds until the office moves them; no sampleBody, the sweep proves the 422.
  { method: "POST", path: "/api/v1/family/fees/plans/enrol", summary: "Put the child on an open structure, as the office's assign does; refused once a plan is assigned or anything is paid this year", access: ["PARENT"], request: c.familyFeeEnrolBodySchema, reach: "ownChild", response: c.familyFeeEnrolledSchema, emptyBodyStatus: 422 },
  { method: "GET", path: "/api/v1/family/fees/calendar", summary: "The year's payment calendar for one child: instalments, other dues and the reminders still to come, in date order (?student=)", access: ["PARENT"], request: c.familyChildFeesQuerySchema, reach: "ownChild", response: c.familyFeeCalendarSchema },
  { method: "GET", path: "/api/v1/family/fees/mine", summary: "A student's own dues, paid and next due date — at a school only while it lets pupils of their age see fees, and never a way to pay; at a college from 18, by the birth date on record, with the ways to pay and the payments so far", access: ["STUDENT"], response: c.pupilFeesSchema },
  { method: "GET", path: "/api/v1/family/agenda", summary: "The next fortnight for the pupil, or a guardian's child: exams, work due, sessions, meetings, closures and fee dates in date order, each with a link; at a college the papers of the student's own examination form, and for an adult's guardian only what the student shares (?student=&days=14)", access: ["STUDENT", "PARENT"], request: c.familyAgendaQuerySchema, reach: "ownChild", reachRefusal: { STUDENT: "filters" }, response: c.familyAgendaSchema },
  // ---- the family acting on the child's record (family-care.ts) ------------
  // Ending the link is the act itself: no sampleBody. The sample is the parent's own child, and the empty body (no `confirm: true`) is refused (422) before the link is looked at.
  { method: "DELETE", path: "/api/v1/family/children/{membershipId}/link", summary: "The guardian ends their own link to this child; refused when it would leave the child with no guardian and nobody at the school to stand in. The office is told", access: ["PARENT"], request: c.familyUnlinkSchema, reach: "ownChild", response: c.familyUnlinkedSchema, emptyBodyStatus: 422, sample: (f) => (f.studentMembershipId ? `/api/v1/family/children/${f.studentMembershipId}/link` : null) },
  { method: "GET", path: "/api/v1/family/students/{membershipId}/absence-notes", summary: "The coming days the family said the pupil would be away, soonest first — a guardian's child, or the pupil's own", access: ["STUDENT", "PARENT"], reach: "ownChild", response: c.absenceNotesSchema, sample: (f) => (f.studentMembershipId ? `/api/v1/family/students/${f.studentMembershipId}/absence-notes` : null) },
  // One note per day, a second replacing the first, so the sweep's note is the same note every run.
  { method: "POST", path: "/api/v1/family/students/{membershipId}/absence-notes", summary: "Tell the school the pupil will be away on a day (today or up to sixty days ahead), with a coded reason; the register shows it (at a college, that day's lecture registers), and a guardian's note means no absence notice is sent for that day (a pupil's own note does not, TA-028); filing again replaces one's own note until the register marks the pupil, and another filer's note is refused (TA-545)", access: ["STUDENT", "PARENT"], request: c.absenceNoteCreateSchema, reach: "ownChild", response: c.absenceNotesSchema, emptyBodyStatus: 422,
    // The sweep's guardian and pupil both file for pupil 01's same day: whichever comes second meets the other's note (TA-545).
    // And 422, the empty body's: the sweep's call with no body reads this list before the empty-body status, so without it
    // that call was reported unexpected (the features-on API sweep, 15 November 2026), as on the register door.
    statusByRole: { STUDENT: [200, 403, 422], PARENT: [200, 403, 422] }, sample: (f) => (f.studentMembershipId ? `/api/v1/family/students/${f.studentMembershipId}/absence-notes` : null), sampleBody: (f) => ({ dateKey: dayAfter(f.todayKey), reason: "FAMILY", text: "ZZ Sweep: away for the day." }) },
  // A throwaway note pupil 01 wrote for a fortnight ahead, put back before each run (scripts/sweep-doors.ts): the pupil takes it back (200) and the parent, after, finds it gone (404).
  { method: "DELETE", path: "/api/v1/family/students/{membershipId}/absence-notes/{noteId}", summary: "Its author takes a note back, before the day's register has marked the pupil", access: ["STUDENT", "PARENT"], reach: "self", response: c.absenceNotesSchema, sample: (f) => (f.studentMembershipId && f.goneAbsenceNoteId ? `/api/v1/family/students/${f.studentMembershipId}/absence-notes/${f.goneAbsenceNoteId}` : null) },
  { method: "GET", path: "/api/v1/family/students/{membershipId}/health/reads", summary: "Who at the school opened the child's health card in the last ninety days: name, role and time, newest first", access: ["PARENT"], reach: "ownChild", response: c.healthCardReadsSchema, sample: (f) => (f.studentMembershipId ? `/api/v1/family/students/${f.studentMembershipId}/health/reads` : null) },
];
