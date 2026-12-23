import * as c from "@edulink/contracts";
import type { Endpoint } from "./types";

/** Shaped as an id and no row's, so the sweep is answered 404 and writes nothing. */
const NO_CASE = "/api/v1/cases/discipline/czzcasenone0000000000001";
const NO_CODE = "czzconductnone00000000001";
const OFFICE = { kinds: c.COLLEGE_KINDS, access: ["ADMIN", "PRINCIPAL"] } satisfies Partial<Endpoint>;
const DESK = { kinds: c.COLLEGE_KINDS, access: ["ADMIN"], emptyBodyStatus: 422 } satisfies Partial<Endpoint>;
const STUDENT = { kinds: c.COLLEGE_KINDS, access: ["STUDENT"] } satisfies Partial<Endpoint>;

/**
 * A college's code of conduct, its versions and who has signed them, and the matters of discipline (24 December 2026).
 * Discipline has no committee: the office works it and the principal decides, and its steps, finding, orders and appeals
 * go through the doors of every case (cases.ts). No module, so that a matter already open goes on; a school is answered 404.
 */
export const CONDUCT: Endpoint[] = [
  { ...OFFICE, method: "GET", path: "/api/v1/cases/discipline", summary: "The matters of discipline, the open ones first, 50 to a page: each by its reference and state, with no name. A matter that names the caller is not among them. `waitsForDecision`: a punishment is proposed and nobody has decided it", request: c.caseListQuerySchema, response: c.caseListSchema },
  { ...DESK, method: "POST", path: "/api/v1/cases/discipline", summary: "The office opens a matter of discipline about one student, in its own words. It may name the incident it comes from: no words of the incident are copied, and nothing is written there. The student is told nothing before the notice is entered (SHOW_CAUSE, by the steps' own door). The same matter sent twice is one", request: c.caseDisciplineOpenSchema, response: c.caseWrittenSchema, reach: "ownSchool" },
  { ...OFFICE, method: "GET", path: "/api/v1/cases/discipline/{caseId}", summary: "One matter of discipline: people, dated steps, finding, orders, and what the caller may enter now. The opening is written down first, and the principal reads who has looked in. Steps, people, finding, orders, appeals and a hold are entered by the doors under /api/v1/cases/{caseId}. Whoever is named in it is answered 404", response: c.caseDetailSchema, sample: NO_CASE },
  { ...STUDENT, method: "GET", path: "/api/v1/cases/discipline/mine", summary: "The student's own matters of discipline, 50 at most, each from the day its notice was given: what is said of them, their answers, the finding, and what was decided. A proposal still waiting, the office's notes, a witness and what was said at a hearing are not among them", response: c.partyCasesSchema },
  { ...STUDENT, method: "POST", path: "/api/v1/cases/discipline/{caseId}/reply", summary: "The student answers the notice, in words and with a paper they have just uploaded if they wish, until the matter is decided (409 after that). The same words sent twice are one answer. Anybody else's matter is answered 404", request: c.partyReplySchema, response: c.okSchema, emptyBodyStatus: 422, sample: `${NO_CASE}/reply` },
  { ...STUDENT, method: "POST", path: "/api/v1/cases/discipline/{caseId}/appeal", summary: "The student appeals against their punishment (409 while there is none). While one appeal runs, another is not entered", request: c.partyAppealSchema, response: c.okSchema, emptyBodyStatus: 422, sample: `${NO_CASE}/appeal` },
  { method: "GET", path: "/api/v1/conduct", kinds: c.COLLEGE_KINDS, access: ["ADMIN", "PRINCIPAL", "TEACHER", "FACULTY", "HOD", "EXAM_CONTROLLER", "IQAC", "TPO", "ACCOUNTS", "LIBRARIAN", "WARDEN", "DRIVER", "STUDENT"], summary: "The college's code of conduct: the version in force and the ones to come; for a student, their own signature and whether they are asked to sign; for the office and the principal the earlier versions too, 20 at most, how many signed each and how many students have not signed the one in force", response: c.conductSchema },
  { ...DESK, method: "POST", path: "/api/v1/conduct", summary: "A new version of the code, in words or as a file just uploaded. Every student is asked to sign it from its first day, which cannot be before the first day of the version it follows (409). A version is never changed or removed. Sent twice it is one", request: c.conductCodeSaveSchema, response: c.createdIdSchema },
  { ...STUDENT, method: "POST", path: "/api/v1/conduct/sign", summary: "The student signs the version in force. Signed twice, the first signature stands; another version than the one in force is refused (409)", request: c.conductSignSchema, response: c.okSchema, emptyBodyStatus: 422 },
  { ...OFFICE, method: "GET", path: "/api/v1/conduct/signatures", summary: "Who of a class has signed a version, on which day, in the app or on paper, and who of the office marked it; 500 at most. Without a class, the students who are in none", request: c.conductSignersQuerySchema, response: c.conductSignersSchema, reach: "ownSchool", emptyBodyStatus: 422, sample: `/api/v1/conduct/signatures?codeId=${NO_CODE}` },
  { ...DESK, method: "POST", path: "/api/v1/conduct/signatures", summary: "The office marks students, a class at once, as having signed a version on paper, on a day that is not ahead. Whoever had signed before keeps that signature. If one of them is no student of the college, nobody is marked (422)", request: c.conductPaperSchema, response: c.conductPaperDoneSchema, reach: "ownSchool" },
];
