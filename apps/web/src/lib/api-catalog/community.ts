import * as c from "@edulink/contracts";
import type { Endpoint } from "./types";

/**
 * community: endpoints added for the phone's remaining screens (September
 * 2026) — the flows it used to hand to the web. Each is thin over the same
 * src/lib function the web's server action or page calls: mentoring
 * (lib/mentoring.ts), enquiries (lib/enquiries.ts), the school profile
 * (lib/school-profile.ts), one vacancy (lib/vacancies.ts), and linking a
 * child (lib/claim-child.ts, moved out of app/join/actions.ts so both doors
 * share its rate limits). Asking a school about admission or a vacancy is
 * the existing POST /api/v1/shared/enquiries.
 *
 * Writes carry no sampleBody: pairing, asking, deciding, agreeing and closing
 * are one-way doors, so the sweep proves the reads and the 422s and the suite
 * (tests/api-v1-community.test.ts) proves the rest with rows of its own. The
 * thread and enquiry doors are sampled with rows in a state where the call
 * changes nothing (scripts/sweep-doors.ts): deciding is the empty body's 422;
 * agreeing names a mentorship already agreed to (a no-op, 200); closing an
 * enquiry names one already closed (422). Ending a mentorship stays skipped,
 * for the reason on its entry.
 */
/**
 * AN ADULT AT A COLLEGE AGREES TO A MENTOR, AND ENDS IT, FOR THEMSELF (22 Dec 2026). The two doors ask the platform's
 * switch alone: a mentorship already paired stays the pupil's without the plan (shared.ts PAIRED), and so does answering it.
 */
const ANSWERED = "a mentorship the school has paired is answered, and ended, whatever the plan and the school's enrolment, by those its own rules let; asking for a mentor stays behind the plan (mentoring, 22 Dec 2026)";
const EVERY_ROLE: c.RoleCode[] = ["ADMIN", "PRINCIPAL", "TEACHER", "STUDENT", "PARENT", "EXPERT"];

export const COMMUNITY: Endpoint[] = [
  // ---- /mentoring: set-up, asking, pairing, deciding, agreeing, ending -----
  { method: "GET", path: "/api/v1/community/mentoring/options", feature: "EXPERT_SESSIONS", summary: "What mentoring set-up offers me: pairing lists (staff), the mentors I may ask (a pupil)", access: "signed-in", response: c.communityMentoringOptionsSchema },
  { method: "POST", path: "/api/v1/community/mentoring/pair", feature: "EXPERT_SESSIONS", summary: "Pair a pupil with a published expert; the guardians are asked next, or an adult college student themself. A pupil's own ask of that expert still waiting is the office's to approve, and pairing them is refused 403", access: ["ADMIN", "TEACHER"], request: c.communityMentorPairSchema, reach: "teachesClass", response: c.communityMentorThreadSchema, emptyBodyStatus: 422 },
  { method: "POST", path: "/api/v1/community/mentoring/ask", feature: "EXPERT_SESSIONS", summary: "A pupil asks their school for a mentor", access: ["STUDENT"], request: c.communityMentorAskSchema, response: c.communityMentorThreadSchema, emptyBodyStatus: 422 },
  { method: "POST", path: "/api/v1/community/mentoring/{threadId}/decide", feature: "EXPERT_SESSIONS", summary: "The office agrees to a pupil's request (asking the family, or an adult college student themself) or declines with a reason", access: ["ADMIN", "PRINCIPAL"], request: c.communityMentorDecideSchema, response: c.okSchema, emptyBodyStatus: 422, sample: (f) => (f.mentorThreadId ? `/api/v1/community/mentoring/${f.mentorThreadId}/decide` : null) },
  { method: "POST", path: "/api/v1/community/mentoring/{threadId}/consent", feature: "EXPERT_SESSIONS", planFree: ANSWERED, summary: "A guardian agrees to the mentoring going ahead. A college student of eighteen or more agrees for themself, and their guardian is refused 403, or 404 where the student shares no messages with them; any other pupil is refused 403", access: ["PARENT", "STUDENT"], reach: { PARENT: "ownChild", STUDENT: "self" }, response: c.okSchema, statusByRole: { STUDENT: [403, 404] }, sample: (f) => (f.mentorThreadId ? `/api/v1/community/mentoring/${f.mentorThreadId}/consent` : null) },
  // LEFT SKIPPED ON PURPOSE. Only a mentorship already ended makes the call harmless (a no-op), and an ended
  // one is a 404 to its own expert by policy (the expert's reach ends with the engagement: EXPERT_READABLE in
  // scripts/gen-rls.ts), where the sweep expects 403 from a role outside `access`; a live one would be ended.
  // tests/api-v1-community.test.ts proves the door.
  { method: "POST", path: "/api/v1/community/mentoring/{threadId}/close", feature: "EXPERT_SESSIONS", planFree: ANSWERED, summary: "The school or a guardian ends a mentorship; a college student of eighteen or more ends their own, in the guardian's place, and any other pupil is refused 403", access: ["ADMIN", "PRINCIPAL", "TEACHER", "PARENT", "STUDENT"], reach: { ADMIN: "ownSchool", PRINCIPAL: "ownSchool", TEACHER: "teachesClass", PARENT: "ownChild", STUDENT: "self" }, response: c.okSchema, emptyBodyStatus: 404, statusByRole: { STUDENT: [403, 404] }, sample: "/api/v1/community/mentoring/zz-sweep-no-such-thread/close" }, // R-30: the fixture's one mentorship is ACTIVE and closing it is the act (it frees the expert's place); an id no school holds, 404
  // ---- /enquiries -----------------------------------------------------------
  // Closing is a one-way door, so the sample is the fixture's enquiry already closed, about the vacancy whose hiring contact is the sweep's teacher: the school's side is refused as closed (422), and the suite covers the close.
  { method: "POST", path: "/api/v1/community/enquiries/{enquiryId}/close", summary: "The school's side closes an enquiry; nobody can reply after", access: ["ADMIN", "PRINCIPAL", "TEACHER", "FACULTY", "HOD"], reach: { ADMIN: "ownSchool", PRINCIPAL: "ownSchool", TEACHER: "self", FACULTY: "self", HOD: "self" }, response: c.okSchema, sample: (f) => (f.closedEnquiryId ? `/api/v1/community/enquiries/${f.closedEnquiryId}/close` : null) },
  // ---- /explore/[schoolId], /vacancies/[postingId] --------------------------
  {
    method: "GET",
    path: "/api/v1/community/schools/{schoolId}",
    summary: "One school's public profile, and (for a guardian) the admissions door",
    access: EVERY_ROLE,
    response: c.communitySchoolProfileSchema,
    // Northgate answers 200 once published or hiring, 404 otherwise; the sweep accepts both for a GET.
    sample: (f) => `/api/v1/community/schools/${f.schoolId}`,
  },
  {
    method: "GET",
    path: "/api/v1/community/vacancies/{postingId}", feature: "JOB_BOARD",
    summary: "One vacancy: the post, the school, and the door to the hiring team or the enquiries it drew; a lecturer or a head of department reads only a vacancy of their own college they are the hiring contact for",
    access: ["TEACHER", "ADMIN", "PRINCIPAL", "FACULTY", "HOD"],
    response: c.communityVacancySchema,
    sample: (f) => (f.vacancyId ? `/api/v1/community/vacancies/${f.vacancyId}` : null),
  },
  // ---- /parent/link -----------------------------------------------------------
  { method: "GET", path: "/api/v1/community/link-child", summary: "The children this account is already linked to, and its claims still waiting or declined", access: "signed-in", response: c.communityLinkChildPageSchema },
  { method: "POST", path: "/api/v1/community/link-child", summary: "Ask to be linked to a child by student code and date of birth (rate-limited per caller and per code); the claim waits for the office or a guardian the child already has", access: "signed-in", request: c.communityLinkChildSchema, response: c.communityChildLinkedSchema, emptyBodyStatus: 422 },
];
