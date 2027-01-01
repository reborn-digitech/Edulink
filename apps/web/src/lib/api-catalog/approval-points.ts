import * as c from "@edulink/contracts";
import { COLLEGE_KINDS } from "@edulink/contracts";
import type { Endpoint } from "./types";

/**
 * The points under a letter, a return or a visit, and the page of whoever is named on one (24 December 2026). The office
 * and the quality coordinator write, the principal reads; the person named, of any staff role that signs in to work,
 * reaches the points that name them and no other. A college's, so a school is answered 404.
 */
const K = { kinds: COLLEGE_KINDS } as const;
const WRITE: Endpoint["access"] = ["ADMIN", "IQAC"];
const READ: Endpoint["access"] = ["ADMIN", "IQAC", "PRINCIPAL"];
const STAFF: Endpoint["access"] = ["ADMIN", "PRINCIPAL", "FACULTY", "HOD", "EXAM_CONTROLLER", "IQAC", "TPO", "ACCOUNTS", "DRIVER", "LIBRARIAN", "WARDEN"];
const NONE = "zz-sweep-no-such-point";
export const APPROVAL_POINTS: Endpoint[] = [
  { ...K, method: "GET", path: "/api/v1/approvals/points", summary: "What a council, the university or a visiting team asks of the college: the points still open, the nearest last day first, or ?show=closed; of one letter, return or visit, or of all; 50 a page with the total", access: READ, request: c.pointsQuerySchema, response: c.pointsSchema },
  { ...K, method: "POST", path: "/api/v1/approvals/points", summary: "One point for each line of `texts` (60 at most) under exactly one letter, return or visit, with the day it was received, a last day and the member of staff who answers; a line already open there is left as it stands; the person named is told without a word of the point; audited", access: WRITE, reach: "ownSchool", request: c.pointsAddSchema, response: c.pointsSchema, emptyBodyStatus: 422 },
  { ...K, method: "GET", path: "/api/v1/approvals/points/paper", summary: "The points of one letter with their replies, in English, as a PDF for the affidavit (application/pdf); audited", access: READ, request: c.pointsPaperQuerySchema, response: c.okSchema, sample: `/api/v1/approvals/points/paper?approvalId=${NONE}`, statusByRole: { ADMIN: 404, IQAC: 404, PRINCIPAL: 404 } },
  { ...K, method: "POST", path: "/api/v1/approvals/points/{pointId}", summary: "The words, the last day or the person of an open point; another person named is told, and the one before loses the point and its letter; audited", access: WRITE, reach: "ownSchool", request: c.pointChangeSchema, response: c.pointSchema, emptyBodyStatus: 404, sample: `/api/v1/approvals/points/${NONE}` },
  { ...K, method: "POST", path: "/api/v1/approvals/points/{pointId}/sent", summary: "The day the office sent the reply to the council; refused before there is a reply; audited", access: WRITE, request: c.pointSentSchema, response: c.pointSchema, emptyBodyStatus: 422, sample: `/api/v1/approvals/points/${NONE}/sent` },
  { ...K, method: "POST", path: "/api/v1/approvals/points/{pointId}/close", summary: "What came of the point: accepted, no longer asked, or asked again, which opens the next attempt (`next`) for the same person and answers with it; audited", access: WRITE, request: c.pointCloseSchema, response: c.pointSchema, emptyBodyStatus: 422, sample: `/api/v1/approvals/points/${NONE}/close` },
  { ...K, method: "GET", path: "/api/v1/my-points", summary: "The open points that name the reader, each with the letter it stands under and no other", access: STAFF, reach: "self", response: c.myPointsSchema },
  { ...K, method: "POST", path: "/api/v1/my-points/{pointId}/reply", summary: "The reply of the person named, with a paper they have just uploaded; refused once the office has sent it, and 409 where the reply has changed since `lastReply`; audited", access: STAFF, reach: "self", request: c.pointReplySchema, response: c.myPointSchema, emptyBodyStatus: 422, sample: `/api/v1/my-points/${NONE}/reply` },
  // The college's own dates in the reader's name (29 December 2026): a date is written on the quality cell's page, by the office or the coordinator.
  { ...K, method: "GET", path: "/api/v1/my-dates", summary: "The college's own dates that name the reader and no other: those open, the nearest first, and those done in the last thirty days", access: STAFF, reach: "self", response: c.myDatesSchema },
  { ...K, method: "POST", path: "/api/v1/my-dates/{dateId}/done", summary: "The person named marks their date done today, or opens it again; a date that names somebody else is not found; audited", access: STAFF, reach: "self", request: c.collegeDateDoneSchema, response: c.myDatesSchema, emptyBodyStatus: 422, sample: `/api/v1/my-dates/${NONE}/done` },
];
