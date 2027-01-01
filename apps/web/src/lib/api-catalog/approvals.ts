import * as c from "@edulink/contracts";
import type { Endpoint } from "./types";

/**
 * The approvals register: a college's letters from its councils, the university and the State, its certificates and
 * their last days (24 December 2026). It hangs on no module, so that a college without the quality desk has it; a school
 * is answered 404. The office and the quality coordinator write, the principal reads, every other role is refused.
 */
const COLLEGE = { kinds: c.COLLEGE_KINDS };
const READ: c.RoleCode[] = ["ADMIN", "IQAC", "PRINCIPAL"];
const WRITE: c.RoleCode[] = ["ADMIN", "IQAC"];
/** Shaped as an id and no row's, so the sweep is answered 404 and withdraws nothing: a withdrawal has no way back. */
const NOBODY = "czzapprovalnone0000000001";

export const APPROVALS: Endpoint[] = [
  { ...COLLEGE, method: "GET", path: "/api/v1/approvals", summary: "The approvals register for a session (this one when none is named): the papers with a last day, nearest first, NAAC's grade among them; what the session needs and whether it is on file, with the usual day; each programme's seats by the council, the State and the university, the lowest of them, the letters missing and the students admitted; and the letters found by kind, body or words, the newest 200 with how many there are", access: READ, request: c.approvalsQuerySchema, response: c.approvalsSchema },
  { ...COLLEGE, method: "POST", path: "/api/v1/approvals", summary: "Enter a letter, certificate or application, or put one right with its id. A programme left out is not named by the letter; 0 seats admits nobody. The same letter sent twice is one row. fileId is a file the caller has just uploaded; left out, the paper on file stays", access: WRITE, request: c.approvalSaveSchema, response: c.approvalSchema, emptyBodyStatus: 422 },
  { ...COLLEGE, method: "GET", path: "/api/v1/approvals/export", summary: "The register as it was searched (sheet=letters), or the seats by programme and session with the letters' numbers (sheet=seats), as CSV, or a workbook with format=xlsx (audited)", access: READ, request: c.approvalsExportQuerySchema, response: c.okSchema },
  { ...COLLEGE, method: "GET", path: "/api/v1/approvals/{approvalId}", summary: "One letter, certificate or application, with its seats, its paper and how many points wait for an answer", access: READ, response: c.approvalSchema, sample: `/api/v1/approvals/${NOBODY}` },
  { ...COLLEGE, method: "POST", path: "/api/v1/approvals/{approvalId}/withdraw", summary: "Withdraw a wrong entry with a reason: it stays in the list and counts for nothing. Withdrawn again, nothing changes", access: WRITE, request: c.approvalWithdrawSchema, response: c.approvalSchema, emptyBodyStatus: 422, sample: `/api/v1/approvals/${NOBODY}/withdraw` },
  // The college's working sheet for AICTE (24 December 2026).
  { ...COLLEGE, method: "GET", path: "/api/v1/approvals/aicte", summary: "The college's own reckoning of what AICTE asks for one session (this one when none is named), and no form of the council's: the papers on file, seats and admissions, teachers by rank and by department against those on the staff in the year, computers against the number the quality desk typed, the rooms and areas against what the approved seats ask (null with no room on record), what the college typed for the session (library books, a charge, a penalty, its national rank, past admissions), the five tests of which one is enough for an approval of three years (met null: not on record), whether the college may offer a degree with apprenticeship, and what is short with the open point it already is", access: READ, request: c.aicteSheetQuerySchema, response: c.aicteSheetSchema },
  { ...COLLEGE, method: "POST", path: "/api/v1/approvals/aicte", summary: "Make points of the session's shortfalls named by `codes`, under exactly one letter, return or visit. A line no longer short is refused 409; one that is an open point already, under whatever letter, stays as it is, so sent twice it makes no second point. Answers the sheet as it then stands", access: WRITE, request: c.aictePointsSchema, response: c.aicteSheetSchema, emptyBodyStatus: 422, reach: "ownSchool" },
  { ...COLLEGE, method: "POST", path: "/api/v1/approvals/aicte/typed", summary: "One part of what the college types for a session's sheet: books, charge, penalty, rank or admittedPercent; null takes the part away. `version` is the part as it was read (typed.versions), refused 409 if somebody changed it since; the same words again change nothing. A charge and a penalty are records of a payment made elsewhere: no money moves. Audited without the words. Answers the sheet as it then stands", access: WRITE, request: c.aicteTypedSaveSchema, response: c.aicteSheetSchema, emptyBodyStatus: 422, reach: "ownSchool" },
  { ...COLLEGE, method: "GET", path: "/api/v1/approvals/aicte/export", summary: "The same sheet as a PDF in English, or as CSV or a workbook in the reader's language (format=csv, format=xlsx; audited)", access: READ, request: c.aicteSheetExportQuerySchema, response: c.okSchema },
];
