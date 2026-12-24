import { screen } from "@testing-library/react-native";
import type { RoleCode } from "@edulink/contracts";
import { HodHomeScreen } from "@/screens/academics/hod";
import { MentoringScreen } from "@/screens/academics/mentoring";
import { ExamAfterScreen } from "@/screens/exams/after";
import { ExamCellHome } from "@/screens/exams/controller-home";
import { ExamSessionScreen } from "@/screens/exams/session";
import { FilingsDeskScreen } from "@/screens/iqac/filings";
import { json, me, mountStaff } from "./staff-harness";

/**
 * What two readers saw on the phone's pages of the college's first wave (24 December 2026): a day cut from an instant by
 * Greenwich, a course without a result read as one nobody passed, and two rows a head could not tell apart.
 */
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: { sessionId: "x1" } as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

const id = (tag: string) => `c${tag.padEnd(24, "0")}`;
const atCollege = (role: RoleCode, modules: string[]) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules, institutionKind: "COLLEGE", timeZone: "Asia/Kolkata" });
/** Four minutes to four in the morning of 24 December in India, still the 23rd by Greenwich. */
const NIGHT = "2026-12-23T22:26:00.000Z";
const noon = "2026-10-04T05:00:00.000Z";
const term = { id: id("zzterm1"), name: "ZZ Odd term", academicYear: "2026–27", startsOn: "2026-07-15", endsOn: "2026-11-30", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-10-31", registrationOpen: true };
const row = (tag: string, divisionName: string | null) => ({ offeringId: id(tag), courseCode: "CE302", courseName: "ZZ Discrete Mathematics", divisionName, registered: 2, planned: 0, taught: 0, behind: false, components: 0, moderated: 0, released: 0, locked: false, defaulters: 0, attainment: null, facultyName: "ZZ Kelkar" });
const hodHome = (extra: Record<string, unknown>) => ({ department: { id: id("zzdept1"), code: "CE", name: "ZZ Computer" }, term, load: [], ratio: [], offerings: [], defaulters: 0, condonationsWaiting: 0, mentoringGroups: 0, mentees: 0, resultsAvailable: false, projects: [], ...extra });
const mountHod = (extra: Record<string, unknown>) =>
  mountStaff(<HodHomeScreen />, "HOD", { "GET /api/v1/academics/hod-home": () => json(hodHome(extra)), "GET /api/v1/academics/condonations": () => json({ items: [], canDecide: true }) }, { me: atCollege("HOD", ["ACADEMICS"]) });

describe("the head's home", () => {
  it("says of a course nobody has a result in that it has none yet, and never 0 of 0", async () => {
    const byCourse = [
      { key: "c1", label: "CE101 · ZZ Programming", appeared: 4, passed: 0, passRatePercent: 0 },
      { key: "c2", label: "CE102 · ZZ Circuits", appeared: 0, passed: 0, passRatePercent: 0 },
    ];
    await mountHod({ resultsAvailable: true, results: { termName: "ZZ Winter 2026", appeared: 4, passed: 0, passRatePercent: 0, byCourse, toppers: [], openBacklogs: 0 } });
    expect(await screen.findByText("CE102 · ZZ Circuits")).toBeTruthy();
    expect(screen.getByText("no result yet")).toBeTruthy();
    expect(screen.queryByText("0 of 0 · 0 %")).toBeNull();
    // A course that was sat and passed by nobody still says so.
    expect(screen.getByText("0 of 4 · 0 %")).toBeTruthy();
  });

  it("names the division of each course, so that one taught to two is told apart", async () => {
    await mountHod({ offerings: [row("zzo1", "SE Computer A"), row("zzo2", "SE Computer B"), { ...row("zzo3", null), courseCode: "CE401" }] });
    expect(await screen.findByText(/^SE Computer A · ZZ Kelkar · /)).toBeTruthy();
    expect(screen.getByText(/^SE Computer B · ZZ Kelkar · /)).toBeTruthy();
    expect(screen.getByText(/^ZZ Kelkar · /)).toBeTruthy();
  });
});

describe("a day on the phone is the college's own", () => {
  it("a run published at four in the morning is of that day on the exam cell's home", async () => {
    const session = { id: id("zzx1"), name: "ZZ Winter 2026", kind: "REGULAR", termId: term.id, termName: "ZZ Odd term", status: "PUBLISHED", formOpensAt: noon, formClosesAt: noon, forms: 3, submitted: 3, approved: 3, publishedAt: NIGHT };
    await mountStaff(<ExamCellHome />, "EXAM_CONTROLLER", {
      "GET /api/v1/exam-cell": () => json({ autonomous: true, canWrite: true, canApproveGrace: false, signatureSet: true, terms: [], feeHeads: [], graceWaiting: [], sessions: [session] }),
      [`GET /api/v1/exam-cell/sessions/${session.id}/results`]: () => json({ run: { id: id("zzr2"), number: 2, status: "PUBLISHED", computedAt: noon, publishedAt: NIGHT, reason: null, students: 10, passed: 8, atkt: 1, failed: 1, passRatePercent: 80 }, rows: [] }),
    }, { me: atCollege("EXAM_CONTROLLER", ["ACADEMICS", "EXAMS"]) });
    expect(await screen.findByText("Run 2 · Published · published 24/12/2026")).toBeTruthy();
  });

  it("so is a form submitted, a revaluation asked for, and a filing made and signed", async () => {
    const form = { id: "f1", studentMembershipId: "m-f1", name: "ZZ Riya", code: "ZZ-1", status: "SUBMITTED", eligible: true, noDues: true, courses: [{ courseId: "c1", code: "ZZ101", name: "ZZ Physics", kind: "REGULAR" }], feePaise: 0, lateFeePaise: 0, feeDemandId: null, demandStatus: null, submittedAt: NIGHT, lockedAt: null, refusalReason: null, waiverReason: null, hallTicket: null };
    const session = { id: "x1", name: "ZZ Winter 2026", kind: "REGULAR", termId: "t1", termName: "ZZ Odd semester", status: "FORMS", formOpensAt: noon, formClosesAt: noon, feePerCoursePaise: 0, feePerBacklogPaise: 0, photocopyFeePaise: 0, revalFeePaise: 0, lateFeeSlabs: [], feeHeadId: null, autonomous: false, canWrite: true, published: false, courses: [], forms: [form], schedule: [], malpractice: [], remuneration: [], staff: [], runs: [], graces: [], notes: [], marks: [] };
    const cell = { me: atCollege("EXAM_CONTROLLER", ["ACADEMICS", "EXAMS"]) };
    await mountStaff(<ExamSessionScreen />, "EXAM_CONTROLLER", { "GET /api/v1/exam-cell/sessions/x1": () => json(session) }, cell);
    expect(await screen.findByText(/24\/12\/2026/)).toBeTruthy();

    const reval = { id: "v1", sessionId: "x1", sessionName: "ZZ Winter 2026", courseId: "c1", courseCode: "ZZ101", studentMembershipId: "m1", studentName: "ZZ Riya", kind: "REVAL", feePaise: 0, demandStatus: null, status: "ASKED", outcome: null, oldExternalMilli: 42_000, newExternalMilli: null, askedAt: NIGHT, decidedAt: null, correction: null };
    await mountStaff(<ExamAfterScreen />, "EXAM_CONTROLLER", { "GET /api/v1/exam-cell/after": () => json({ autonomous: false, canWrite: true, revaluations: [reval], backlogs: [], documents: [], credits: [], abcConnected: false, students: [], convocations: [] }) }, cell);
    expect(await screen.findByText(/asked (on )?24\/12\/2026/i)).toBeTruthy();

    const filing = { id: "f1", kind: "AQAR", year: 2025, format: "PDF", generatedAt: NIGHT, hash: "abcdef0123456789", status: "SIGNED_OFF", checked: true, principalNote: "", signedOffAt: "2026-12-25T21:00:00.000Z", figures: { students: 420 }, departmentId: null };
    await mountStaff(<FilingsDeskScreen />, "PRINCIPAL", { "GET /api/v1/iqac/filings": () => json({ items: [filing], canGenerate: false, canSignOff: true }) }, { me: atCollege("PRINCIPAL", ["ACADEMICS", "IQAC"]) });
    expect(await screen.findByText(/generated 24\/12\/2026 · Signed off 26\/12\/2026/)).toBeTruthy();
  });
});

describe("mentoring", () => {
  const mount = (role: RoleCode, groups: unknown[], canOrganise: boolean) => mountStaff(<MentoringScreen />, role, { "GET /api/v1/academics/mentoring": () => json({ groups, canOrganise }) }, { me: atCollege(role, ["ACADEMICS"]) });

  it("does not tell the head that the head forms the groups; a teacher still reads it", async () => {
    await mount("HOD", [], true);
    expect(await screen.findByText("You form the mentoring groups on the website.")).toBeTruthy();
    expect(screen.queryByText("Your HOD forms the mentoring groups each term.")).toBeNull();
    await mount("FACULTY", [], false);
    expect(await screen.findByText("Your HOD forms the mentoring groups each term.")).toBeTruthy();
  });

  it("counts a group of one as 1 student", async () => {
    await mount("FACULTY", [{ id: id("zzg1"), name: "ZZ Group", termId: term.id, facultyMembershipId: id("zzf1"), facultyName: "ZZ Kelkar", members: [{ studentMembershipId: id("zzs1"), name: "ZZ Riya", flag: "NONE" }], notes: [] }], false);
    expect(await screen.findByText("Mentor ZZ Kelkar · 1 student")).toBeTruthy();
  });

  it("writes a note's day by the college's zone", async () => {
    const note = { id: id("zzn1"), studentMembershipId: id("zzs1"), studentName: "ZZ Riya", note: "ZZ came late", flag: "NONE", at: NIGHT };
    await mount("FACULTY", [{ id: id("zzg1"), name: "ZZ Group", termId: term.id, facultyMembershipId: id("zzf1"), facultyName: "ZZ Kelkar", members: [{ studentMembershipId: id("zzs1"), name: "ZZ Riya", flag: "NONE" }], notes: [note] }], false);
    expect(await screen.findByText("24/12/2026 · ZZ came late")).toBeTruthy();
  });
});
