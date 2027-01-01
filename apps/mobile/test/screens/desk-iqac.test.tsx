import { Linking } from "react-native";
import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import type { RoleCode } from "@edulink/contracts";
import { GrievanceBenchScreen } from "@/screens/iqac/bench";
import { GrievancesDeskScreen } from "@/screens/iqac/grievances";
import { SurveysDeskScreen } from "@/screens/iqac/surveys";
import { FilingsDeskScreen } from "@/screens/iqac/filings";
import { ResearchRegisterScreen } from "@/screens/iqac/research";
import { PredictorScreen } from "@/screens/iqac/predictor";
import { FacultyRecordsScreen } from "@/screens/iqac/faculty-records";
import { FacultyProfileScreen } from "@/screens/iqac/faculty-profile";
import { screenFor } from "@/lib/links";
import { menuFor } from "@/lib/nav";
import { json, me, mountStaff } from "./staff-harness";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

const atCollege = (role: RoleCode, modules: string[] = ["ACADEMICS", "IQAC"]) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules, institutionKind: "COLLEGE" });
const iso = "2026-10-04T05:00:00.000Z";
const grievance = (id: string, over: Record<string, unknown> = {}) => ({ id, kind: "EXAMINATION", text: "ZZ my marks were added wrong", by: "ZZ Riya", status: "OPEN", filedAt: iso, dueOn: "2026-10-25", overdue: false, response: "", ombudspersonNote: "", committee: "GRIEVANCE", fileId: null, ...over });
const desk = (canAct: boolean, items = [grievance("g1"), grievance("g2", { status: "RESOLVED", response: "ZZ retotalled" })]) => ({ items, summary: { month: "2026-10", filed: 2, resolved: 1, withinLimit: 1, overdue: 0, escalated: 0, open: 1 }, canAct });

describe("the grievance line on the phone (the parity batch, 10 Oct 2026)", () => {
  it("the IQAC reads the month and each grievance, with no act", async () => {
    await mountStaff(<GrievancesDeskScreen />, "IQAC", { "GET /api/v1/iqac/grievances": () => json(desk(false)) }, { me: atCollege("IQAC") });
    expect(await screen.findByText("Month October 2026")).toBeTruthy();
    expect(screen.getByText("Open (1)")).toBeTruthy();
    expect(screen.getByText("Resolved (1)")).toBeTruthy();
    expect(screen.getByText("The grievance committee, the office and the principal act on a grievance; the desk reads and counts.")).toBeTruthy();
    expect(screen.getByText("The answer: ZZ retotalled")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Resolve/ })).toBeNull();
  });

  it("the office resolves one with a note", async () => {
    const { calls } = await mountStaff(<GrievancesDeskScreen />, "ADMIN", { "GET /api/v1/iqac/grievances": () => json(desk(true)), "POST /api/v1/iqac/grievances/g1": () => json({ ok: true }) }, { me: atCollege("ADMIN") });
    await fireEvent.press(await screen.findByRole("button", { name: "Resolve: Examinations or marks" }));
    await fireEvent.changeText(screen.getByLabelText("Your reply or decision, for the student"), "ZZ retotalled, two marks added");
    await fireEvent.press(screen.getByRole("button", { name: "Resolve" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/iqac/grievances/g1")?.body).toEqual({ action: "RESOLVE", note: "ZZ retotalled, two marks added" }));
    expect(await screen.findByText("Done, and the student is told.")).toBeTruthy();
  });

  it("keeps a ragging complaint from the Ombudsperson, says its seven days, and counts it apart (22 Dec 2026)", async () => {
    const d = { ...desk(true, [grievance("g3", { kind: "RAGGING", committee: "ANTI_RAGGING", dueOn: "2026-10-11", caseReference: "ARC/2026/3", nextOn: "2026-10-09" })]), apart: [{ kind: "RAGGING", filed: 7, resolved: 0, withinLimit: 0, overdue: 0, escalated: 0, open: 7 }] };
    await mountStaff(<GrievancesDeskScreen />, "ADMIN", { "GET /api/v1/iqac/grievances": () => json(d) }, { me: atCollege("ADMIN") });
    // It is worked in its case (24 Dec 2026): the desk reads its reference and its next day, and acts on nothing.
    expect(await screen.findByText("Reference ARC/2026/3")).toBeTruthy();
    expect(screen.getByText(/The next day the college must keep: 09\/10\/2026/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Ragging/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Ombudsperson/ })).toBeNull();
    expect(screen.getByText(/within 24 hours/)).toBeTruthy();
    expect(screen.getByText(/Inquiry to end by/)).toBeTruthy();
    expect(screen.getByText("Ragging and harassment are counted apart, because they have time limits and an appeal of their own.")).toBeTruthy();
  });
});

describe("a complaint's steps on the phone desk (24 Dec 2026)", () => {
  const step = (id: string, over: Record<string, unknown> = {}) => ({ id, code: "REPLY", side: "COLLEGE", on: "2026-10-08", forOn: null, forTime: null, note: "ZZ first words", paper: false, decision: false, struck: null, canTakeBack: false, ...over });
  const mountDesk = (item: Record<string, unknown>) => mountStaff(<GrievancesDeskScreen />, "ADMIN", { "GET /api/v1/iqac/grievances": () => json(desk(true, [grievance("g1", item)])), "POST /api/v1/iqac/grievances/g1": () => json({ ok: true }) }, { me: atCollege("ADMIN") });
  const sent = (calls: () => { line: string; body?: unknown }[]) => calls().find((c) => c.line === "POST /api/v1/iqac/grievances/g1")?.body;

  it("asks the student a question with its day, and sends back what it read", async () => {
    const { calls } = await mountDesk({ status: "ACKNOWLEDGED", response: "ZZ first words", hasAccount: true, version: "v1", steps: [step("s1")], question: null, appeal: null, withdrawnOn: null });
    expect(await screen.findByText("The college's reply \u00b7 08/10/2026")).toBeTruthy();
    expect(screen.getAllByText(/ZZ first words/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Send a reply: Examinations or marks" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Ask the student a question: Examinations or marks" }));
    await fireEvent.changeText(screen.getByLabelText("Your question"), "ZZ Which paper?");
    await fireEvent.changeText(screen.getByLabelText("Answer by (you may leave this empty)"), "12/10/2026");
    await fireEvent.press(screen.getByRole("button", { name: "Ask the student a question" }));
    await waitFor(() => expect(sent(calls)).toEqual({ action: "ASK", note: "ZZ Which paper?", on: "2026-10-12", version: "v1" }));
  });

  it("where the grievance committee sits the office sends it the college's comments, and does not decide", async () => {
    const { calls } = await mountDesk({ status: "ACKNOWLEDGED", open: true, committeeSits: true, aboutAsked: true, closedTo: ["ZZ Prof"], comments: { dueOn: "2026-10-19", sentOn: null, late: false }, hasAccount: true, version: "v1", steps: [], question: null, appeal: null, withdrawnOn: null });
    expect(await screen.findByText(/The grievance committee decides this one/)).toBeTruthy();
    expect(screen.getByText("It is about ZZ Prof, and is not shown to them.")).toBeTruthy();
    expect(screen.getByText("The college's comments must reach the committee by 19/10/2026.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Resolve|Ombudsperson/ })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Send the college's comments to the committee: Examinations or marks" }));
    await fireEvent.changeText(screen.getByLabelText("What the college says about the complaint"), "ZZ The marks were added twice.");
    await fireEvent.press(screen.getByRole("button", { name: "Send the college's comments to the committee" }));
    await waitFor(() => expect(sent(calls)).toEqual({ action: "COMMENTS", note: "ZZ The marks were added twice.", fileId: null, version: "v1" }));
  });

  it("types a hearing after an appeal, and only what comes next is offered", async () => {
    const { calls } = await mountDesk({ status: "ESCALATED", version: "v2", steps: [step("s2", { code: "APPEAL", side: "STUDENT", note: "ZZ why" })], question: null, withdrawnOn: null, appeal: { dueOn: "2026-11-07", late: false, orderOn: null, compliedOn: null } });
    expect(await screen.findByText("The Ombudsperson aims to decide by 07/11/2026, thirty days from the appeal.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Resolve|carried out/ })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Enter a hearing: Examinations or marks" }));
    await fireEvent.changeText(screen.getByLabelText("Where it is, and what the Ombudsperson's letter asks"), "ZZ Room 4");
    // A hearing without its day is not sent.
    expect(screen.getByRole("button", { name: "Enter a hearing" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Day of the hearing"), "20/10/2026");
    await fireEvent.changeText(screen.getByLabelText("Hour, if it is given"), "11:30");
    await fireEvent.press(screen.getByRole("button", { name: "Enter a hearing" }));
    await waitFor(() => expect(sent(calls)).toEqual({ action: "APPEAL_HEARING", note: "ZZ Room 4", on: "2026-10-20", time: "11:30", fileId: null, version: "v2" }));
  });

  it("takes a wrong decision back with a reason, and leaves a withdrawn complaint alone", async () => {
    const { calls } = await mountDesk({ status: "RESOLVED", response: "ZZ first words", steps: [step("s3", { decision: true, canTakeBack: true })], question: null, appeal: null, withdrawnOn: null });
    await fireEvent.press(await screen.findByRole("button", { name: "Take this back" }));
    expect(screen.getByRole("button", { name: "Take it back" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Why"), "ZZ wrong student");
    await fireEvent.press(screen.getByRole("button", { name: "Take it back" }));
    await waitFor(() => expect(sent(calls)).toEqual({ action: "TAKE_BACK", stepId: "s3", note: "ZZ wrong student" }));
  });

  it("says that a complaint is withdrawn, and offers nothing on it", async () => {
    await mountDesk({ status: "RESOLVED", steps: [step("s4", { code: "WITHDRAWN", side: "STUDENT", note: "" })], question: null, appeal: null, withdrawnOn: "2026-10-08" });
    expect(await screen.findByText("Withdrawn")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /: Examinations or marks/ })).toBeNull();
  });
});

const survey = (id: string, over: Record<string, unknown> = {}) => ({ id, kind: "SSS", title: `ZZ Survey ${id}`, opensOn: "2026-10-01", closesOn: "2026-10-31", offeringId: null, status: "OPEN", responses: 12, anonymous: true, atrPublishedAt: null, ...over });

describe("the surveys on the phone", () => {
  it("opens a survey's aggregates and closes it after one ask", async () => {
    const { calls } = await mountStaff(<SurveysDeskScreen />, "IQAC", {
      "GET /api/v1/iqac/surveys": () => json({ items: [survey("s1"), survey("s2", { status: "CLOSED", responses: 3 })], canEdit: true }),
      "GET /api/v1/iqac/surveys/s1": () => json({ survey: survey("s1"), questions: [{ code: "Q01", label: "ZZ The syllabus was covered", mean: 3.2, counts: [5, 4, 2, 1, 0] }], overall: 3.2, suppressed: false, atr: null }),
      "POST /api/v1/iqac/surveys/s1/close": () => json({ ok: true }),
    }, { me: atCollege("IQAC") });
    expect(await screen.findByText("Open or upcoming (1)")).toBeTruthy();
    await fireEvent.press(screen.getByText("ZZ Survey s1"));
    expect(await screen.findByText("Overall 3.20 of 4")).toBeTruthy();
    expect(screen.getByText("ZZ The syllabus was covered")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Close now: ZZ Survey s1" }));
    expect(screen.getByText(/Close "ZZ Survey s1" now\?/)).toBeTruthy();
    await fireEvent.press(screen.getAllByRole("button", { name: "Close now" })[0]!);
    await waitFor(() => expect(calls().some((c) => c.line === "POST /api/v1/iqac/surveys/s1/close")).toBe(true));
    expect(await screen.findByText(/Closed\. Nobody can answer it now/)).toBeTruthy();
  });
});

const filing = (id: string, over: Record<string, unknown> = {}) => ({ id, kind: "AQAR", year: 2025, format: "PDF", generatedAt: iso, hash: "abcdef0123456789", status: "AWAITING_SIGNOFF", checked: true, principalNote: "", signedOffAt: null, figures: { students: 420 }, departmentId: null, ...over });

describe("the filings on the phone", () => {
  it("shows each filing's state and the principal signs one off", async () => {
    const { calls } = await mountStaff(<FilingsDeskScreen />, "PRINCIPAL", {
      "GET /api/v1/iqac/filings": () => json({ items: [filing("f1"), filing("f2", { kind: "NIRF", status: "FILED", format: "CSV" })], canGenerate: false, canSignOff: true }),
      "POST /api/v1/iqac/filings/f1/signoff": () => json({ ok: true }),
    }, { me: atCollege("PRINCIPAL") });
    expect(await screen.findByText("AQAR (yearly, by 31 December) · 2025-26")).toBeTruthy();
    expect(screen.getByText("With the principal")).toBeTruthy();
    expect(screen.getByText("Filed")).toBeTruthy();
    expect(screen.getAllByText("420").length).toBe(2);
    await fireEvent.press(screen.getByRole("button", { name: "Sign off: AQAR (yearly, by 31 December) 2025-26" }));
    await fireEvent.press(screen.getByRole("button", { name: "Sign off" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/iqac/filings/f1/signoff")?.body).toEqual({ decision: "SIGN", note: "" }));
    expect(await screen.findByText("Signed off.")).toBeTruthy();
  });

  it("STAFF-05: names the teachers whose two records differ, above the filings and on the faculty records", async () => {
    const recordsDiffer = [{ text: 'ZZ Dr Anita: the designation is "Reader" in the staff record and "Professor" in the faculty record.', href: "/admin/faculty-records#faculty-m1" }];
    await mountStaff(<FilingsDeskScreen />, "IQAC", { "GET /api/v1/iqac/filings": () => json({ items: [filing("f1")], canGenerate: true, canSignOff: false, recordsDiffer }) }, { me: atCollege("IQAC") });
    expect(await screen.findByText(recordsDiffer[0]!.text)).toBeTruthy();
    await mountStaff(<FacultyRecordsScreen />, "IQAC", { "GET /api/v1/iqac/faculty-records": () => json({ items: [], canEdit: false, ratio: { students: 0, fullTime: 0 }, recordsDiffer }) }, { me: atCollege("IQAC") });
    expect(await screen.findByText(recordsDiffer[0]!.text)).toBeTruthy();
    expect(screen.getByText("Teachers whose two records differ")).toBeTruthy();
  });

  it("REP-6: names each figure in words, and a metric beside its number", async () => {
    await mountStaff(<FilingsDeskScreen />, "PRINCIPAL", { "GET /api/v1/iqac/filings": () => json({ items: [filing("f1", { figures: { "2.1.1": 63.1, students: 420, innerName: 7 }, figureNames: { "2.1.1": "2.1.1 Seats filled (%)", students: "Students" } })], canGenerate: false, canSignOff: true }) }, { me: atCollege("PRINCIPAL") });
    expect(await screen.findByText("2.1.1 Seats filled (%)")).toBeTruthy();
    expect(screen.getByText("Students")).toBeTruthy();
    expect(screen.queryByText("students")).toBeNull();
    // One the web has no words for is left out.
    expect(screen.queryByText("innerName")).toBeNull();
  });

  it("opens the yearly report's page of the paper's own year on the web, and has no such button on another paper (24 Dec 2026)", async () => {
    const web = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    const papers = [filing("f1", { kind: "AQAR", year: 2025 }), filing("f2", { kind: "AISHE", year: 2025 })];
    await mountStaff(<FilingsDeskScreen />, "IQAC", { "GET /api/v1/iqac/filings": () => json({ items: papers, canGenerate: true, canSignOff: false }) }, { me: atCollege("IQAC") });
    const buttons = await screen.findAllByRole("button", { name: /^Yearly report, part by part/ });
    expect(buttons).toHaveLength(1);
    await fireEvent.press(buttons[0]!);
    expect(web).toHaveBeenCalledWith(expect.stringMatching(/\/iqac\/documents\/yearly\?year=2025$/));
    web.mockRestore();
  });

  it("gives the IQAC the cards and no sign-off", async () => {
    await mountStaff(<FilingsDeskScreen />, "IQAC", { "GET /api/v1/iqac/filings": () => json({ items: [filing("f1")], canGenerate: true, canSignOff: false }) }, { me: atCollege("IQAC") });
    expect(await screen.findByText("With the principal")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Sign off/ })).toBeNull();
  });
});

const item = (id: string, over: Record<string, unknown> = {}) => ({ id, kind: "PUBLICATION", title: `ZZ Paper ${id}`, indexing: "SCOPUS", year: 2026, amountLakhs: null, facultyMembershipId: "m1", facultyName: "ZZ Head", departmentId: null, fileId: null, mine: true, ...over });

describe("the engineering accreditation reports on the phone (24 Dec 2026)", () => {
  const course = (id: string, none: string | null = null) => ({ id, code: id.toUpperCase(), name: `ZZ ${id}`, level: "UG", departmentId: "d1", departmentName: "ZZ Mechanical", none });
  const totals = { all: 212, max: 1000, worked: 150, typed: 12, judged: 50, openItems: 31, openMarks: 600 };
  const report = {
    scope: "be", programme: null, year: 2025, suggestedYear: 2025, years: [2025], format: "TIER2_2025", suggestedFormat: null, formatChoices: [], setUpDone: true, canSetUp: false,
    setUp: { engineeringProgrammeIds: ["be"], alliedDepartmentIds: [], seatKindsAboveApproved: [], teachersTakenOff: [], firstSessions: [] }, courses: [], items: [], seats: [], teachers: [], typable: [], said: [], paper: null, totals,
    criteria: [{ code: "1", text: "ZZ Outcomes", marks: 100, scope: "PROGRAMME", worked: 0, typed: 0, judged: 50.5, openItems: 1, openMarks: 10 }, { code: "4", text: "ZZ Students", marks: 95, scope: "PROGRAMME", worked: 95, typed: 0, judged: 0, openItems: 0, openMarks: 0 }],
  };
  const paper = filing("f9", { kind: "NBA_SAR", programmeId: "be", subject: "BE ZZ be", figures: { totalMarks: 212, workedMarks: 150, typedMarks: 12, judgedMarks: 50, openItems: 31, openMarks: 600 } });
  const filings = (...items: unknown[]) => ({ "GET /api/v1/iqac/filings": () => json({ items, canGenerate: false, canSignOff: true }) });

  it("lists the courses, opens one to its total with its open items, and takes nothing in", async () => {
    const { calls } = await mountStaff(<FilingsDeskScreen />, "PRINCIPAL", {
      ...filings(),
      "GET /api/v1/iqac/council": () => json({ items: [], nbaDepartments: [], nbaProgrammes: [course("be"), course("mtech", "ZZ No report is made for it.")], canEdit: false }),
      "GET /api/v1/iqac/council/nba": () => json({ kind: "NBA_SAR", missing: [{ text: "ZZ No letter for 2023-24", href: "/admin/approvals" }], report }),
    }, { me: atCollege("PRINCIPAL") });
    expect(await screen.findByText("ZZ No report is made for it.")).toBeTruthy();
    expect(calls().some((c) => c.line.startsWith("GET /api/v1/iqac/council/nba"))).toBe(false);
    await fireEvent.press(screen.getByText("BE · ZZ be"));
    expect(await screen.findByText("2025-26 · Marks so far: 212 of 1000. 31 items are open.")).toBeTruthy();
    expect(screen.getByText("1. ZZ Outcomes: Marks so far: 50.5 of 100. 1 item is open.")).toBeTruthy();
    expect(screen.getByText("4. ZZ Students: Marks so far: 95 of 95. No item is open.")).toBeTruthy();
    expect(screen.getByText("ZZ No letter for 2023-24")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Save/ })).toBeNull();
  });

  it("draws nothing of them where the college has none", async () => {
    await mountStaff(<FilingsDeskScreen />, "PRINCIPAL", { ...filings(filing("f1")), "GET /api/v1/iqac/council": () => json({ items: [], nbaDepartments: [], canEdit: false }) }, { me: atCollege("PRINCIPAL") });
    expect(await screen.findByText(/ · 2025-26$/)).toBeTruthy();
    expect(screen.queryByTestId("nba-reports")).toBeNull();
  });

  it("names the course on its paper, and says the paper's total with its open items", async () => {
    await mountStaff(<FilingsDeskScreen />, "PRINCIPAL", filings(paper), { me: atCollege("PRINCIPAL") });
    expect(await screen.findByText(/· BE ZZ be · 2025-26$/)).toBeTruthy();
    expect(screen.getByText("Marks so far: 212 of 1000. 31 items are open.")).toBeTruthy();
    expect(screen.queryByText("totalMarks")).toBeNull();
    expect(screen.getByRole("button", { name: /^Sign off: .*BE ZZ be 2025-26$/ })).toBeTruthy();
  });
});

describe("the research register on the phone", () => {
  it("a teacher adds an item of their own and removes one after one ask", async () => {
    const { calls } = await mountStaff(<ResearchRegisterScreen />, "FACULTY", {
      "GET /api/v1/iqac/research": () => json({ items: [item("r1")], perTeacher: { teachers: 1, publications: 1, books: 0 }, scope: "MINE" }),
      // The door's own answer: the whole register, the new item in it.
      "POST /api/v1/iqac/research": () => json({ items: [item("r2", { title: "ZZ New paper" }), item("r1")], perTeacher: { teachers: 1, publications: 2, books: 0 }, scope: "MINE" }),
      "POST /api/v1/iqac/research/r1/remove": () => json({ ok: true }),
    }, { me: atCollege("FACULTY") });
    expect(await screen.findByText("ZZ Paper r1")).toBeTruthy();
    expect(screen.getByText("My research")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Add to the register" }));
    await fireEvent.changeText(screen.getByLabelText("Title"), "ZZ New paper");
    await fireEvent.press(screen.getByRole("radio", { name: "Scopus" }));
    await fireEvent.press(screen.getAllByRole("button", { name: "Add to the register" })[0]!);
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/iqac/research")?.body).toMatchObject({ kind: "PUBLICATION", title: "ZZ New paper", indexing: "SCOPUS", facultyMembershipId: null }));
    expect(await screen.findByText("Added to the register.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Remove: ZZ Paper r1" }));
    await fireEvent.press(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(calls().some((c) => c.line === "POST /api/v1/iqac/research/r1/remove")).toBe(true));
  });

  const shared = (over: Record<string, unknown> = {}) => item("r1", { detail: { journal: "ZZ Letters", doi: "10.1000/r1", pages: "1-9", citations: [{ source: "SCOPUS", count: 4, on: "2026-12-01" }] }, faculty: [{ id: "m1", name: "ZZ Head" }, { id: "m2", name: "ZZ Mate" }], checkedOn: null, retractedOn: null, canEdit: true, canRemove: false, mine: false, updatedAt: "2026-12-24T06:00:00.000Z", ...over });
  const mine = { perTeacher: { teachers: 1, publications: 1, books: 0 }, scope: "MINE" };

  it("a teacher corrects a paper they share; what the form does not ask goes back as it was (RESEARCH-05, 24 Dec 2026)", async () => {
    const { calls } = await mountStaff(<ResearchRegisterScreen />, "FACULTY", { "GET /api/v1/iqac/research": () => json({ items: [shared()], ...mine }), "POST /api/v1/iqac/research/r1": () => json({ items: [shared()], ...mine }) }, { me: atCollege("FACULTY") });
    expect(await screen.findByText("Publication · 2026 · Scopus · ZZ Head, ZZ Mate · ZZ Letters · DOI 10.1000/r1 · not checked")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove: ZZ Paper r1" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Change ZZ Paper r1" }));
    expect(screen.getByText("Counts in the academic year 2026-27.")).toBeTruthy();
    expect(screen.getByText("Its pages, publisher, citations, a retraction and the other teachers on it are written on the web.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Year"), "2025");
    expect(screen.getByText("Counts in the academic year 2025-26.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("ISSN"), "0378-5955");
    await fireEvent.press(screen.getByRole("button", { name: "Save the correction" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/iqac/research/r1")?.body).toEqual({ kind: "PUBLICATION", title: "ZZ Paper r1", indexing: "SCOPUS", year: 2025, endsOn: null, seen: "2026-12-24T06:00:00.000Z", detail: { journal: "ZZ Letters", doi: "10.1000/r1", issn: "0378-5955", pages: "1-9", authors: [], citations: [{ source: "SCOPUS", count: 4, on: "2026-12-01" }] } }));
    expect(await screen.findByText("The entry is corrected.")).toBeTruthy();
  });

  it("a paper is asked where it is indexed, with no answer that the register refuses, and a row says it only where it is", async () => {
    const teaching = item("r9", { title: "ZZ A teaching case", kind: "BOOK", detailKind: "TEACHING_CASE", indexing: "NONE" });
    await mountStaff(<ResearchRegisterScreen />, "FACULTY", { "GET /api/v1/iqac/research": () => json({ items: [item("r1"), teaching], ...mine }) }, { me: atCollege("FACULTY") });
    expect(await screen.findByText(/^Teaching case · /)).toBeTruthy();
    expect(screen.queryByText(/Not indexed/)).toBeNull();
    await fireEvent.press(await screen.findByRole("button", { name: "Add to the register" }));
    expect(screen.getByRole("radio", { name: "Scopus" })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "Not indexed" })).toBeNull();
    // A conference paper that is indexed nowhere may stand on the register.
    await fireEvent.press(screen.getByRole("radio", { name: "Conference paper" }));
    expect(screen.getByRole("radio", { name: "Not indexed" })).toBeTruthy();
  });

  it("a model without a patent goes by the nearest old kind with its own beside it, and a patent says how far it has come (RESEARCH-15, RESEARCH-18)", async () => {
    const { calls } = await mountStaff(<ResearchRegisterScreen />, "FACULTY", { "GET /api/v1/iqac/research": () => json({ items: [], ...mine }), "POST /api/v1/iqac/research": () => json({ items: [], ...mine }) }, { me: atCollege("FACULTY") });
    const add = async (kind: string, title: string) => {
      await fireEvent.press(await screen.findByRole("button", { name: "Add to the register" }));
      await fireEvent.press(screen.getByRole("radio", { name: kind }));
      await fireEvent.changeText(screen.getByLabelText("Title"), title);
    };
    const sent = () => calls().filter((c) => c.line === "POST /api/v1/iqac/research").map((c) => c.body as Record<string, unknown>);
    await add("Teaching case", "ZZ A case");
    await fireEvent.press(screen.getByRole("button", { name: "Add to the register" }));
    await waitFor(() => expect(sent()[0]).toMatchObject({ kind: "BOOK", detailKind: "TEACHING_CASE", title: "ZZ A case" }));
    await add("Patent", "ZZ A valve");
    await fireEvent.press(screen.getByRole("radio", { name: "Granted" }));
    await fireEvent.changeText(screen.getByLabelText("Granted on"), "2026-05-04");
    await fireEvent.press(screen.getByRole("button", { name: "Add to the register" }));
    await waitFor(() => expect(sent()[1]).toMatchObject({ kind: "PATENT", detail: { patent: { status: "GRANTED", grantedOn: "2026-05-04" } } }));
    expect(sent()[1]).not.toHaveProperty("detailKind");
  });

  it("the desk marks an entry as checked, as it read it, and a retracted paper says it is in no count (RESEARCH-05, RESEARCH-17)", async () => {
    const register = { items: [shared(), shared({ id: "r2", title: "ZZ Withdrawn", retractedOn: "2026-12-01", checkedOn: "2026-12-02" })], perTeacher: { teachers: 12, publications: 0.08, books: 0 }, scope: "COLLEGE", canCheck: true, notChecked: 1, retracted: 1 };
    const { calls } = await mountStaff(<ResearchRegisterScreen />, "IQAC", { "GET /api/v1/iqac/research": () => json(register), "GET /api/v1/iqac/activities": () => json({ items: [], canEdit: true }), "POST /api/v1/iqac/research/r1/check": () => json(register) }, { me: atCollege("IQAC") });
    expect(await screen.findByText(/retracted on 01\/12\/2026, in no count · checked on 02\/12\/2026/)).toBeTruthy();
    expect(screen.getByText("Retracted papers, left out of every count: 1.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Change/ })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Mark as checked: ZZ Paper r1" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/iqac/research/r1/check")?.body).toEqual({ checked: true, seen: "2026-12-24T06:00:00.000Z" }));
    expect(await screen.findByText("Marked as checked.")).toBeTruthy();
  });

  it("the desk reads the college's register with the per-teacher line and the activities", async () => {
    await mountStaff(<ResearchRegisterScreen />, "IQAC", {
      "GET /api/v1/iqac/research": () => json({ items: [item("r1", { mine: false })], perTeacher: { teachers: 12, publications: 1.25, books: 0.5 }, scope: "COLLEGE" }),
      "GET /api/v1/iqac/activities": () => json({ items: [{ id: "a1", kind: "WORKSHOP", title: "ZZ Research ethics", at: "2026-09-20", participants: 60, staffParticipants: 4, theme: null, departmentId: null, fileId: null }], canEdit: true }),
    }, { me: atCollege("IQAC") });
    expect(await screen.findByText(/Teachers: 12 · Publications per teacher: 1.25 · Books per teacher: 0.50/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add to the register" })).toBeNull();
    expect(await screen.findByText("ZZ Research ethics")).toBeTruthy();
  });

  it("an agreement is added with its last day, and the desk reads what NAAC leaves out (NAAC-13, NAAC-17)", async () => {
    const mou = (id: string, over: Record<string, unknown>) => item(id, { kind: "MOU", indexing: "NONE", title: `ZZ MoU ${id}`, facultyName: null, mine: false, ...over });
    const register = { items: [mou("m1", { endsOn: "2099-05-31", activities: 2 }), mou("m2", { endsOn: null, activities: 0 })], perTeacher: { teachers: 1, publications: 0, books: 0 }, scope: "COLLEGE", agreementsNotCounted: 1 };
    await mountStaff(<ResearchRegisterScreen />, "IQAC", {
      "GET /api/v1/iqac/research": () => json(register),
      "GET /api/v1/iqac/activities": () => json({ items: [{ id: "a1", kind: "EXTENSION", title: "ZZ Republic Day", at: "2026-01-26", participants: 60, staffParticipants: 0, theme: null, departmentId: null, fileId: null, mark: "NATIONAL_DAY" }], canEdit: true, coursesNotCounted: 2 }),
    }, { me: atCollege("IQAC") });
    expect(await screen.findByText(/in force until 31\/05\/2099/)).toBeTruthy();
    expect(screen.getByText(/The college · no activity under it/)).toBeTruthy();
    expect(screen.getByText(/^1 agreement has no activity on the register/)).toBeTruthy();
    expect(await screen.findByText(/National day \(NAAC does not count it as extension work\)/)).toBeTruthy();
    expect(screen.getByText(/^2 courses are not counted for NAAC/)).toBeTruthy();

    const { calls } = await mountStaff(<ResearchRegisterScreen />, "FACULTY", { "GET /api/v1/iqac/research": () => json({ ...register, scope: "MINE" }), "POST /api/v1/iqac/research": () => json({ ...register, scope: "MINE" }) }, { me: atCollege("FACULTY") });
    await fireEvent.press((await screen.findAllByRole("button", { name: "Add to the register" }))[0]!);
    await fireEvent.press(screen.getByRole("radio", { name: "MoU" }));
    await fireEvent.changeText(screen.getByLabelText("Title"), "ZZ MoU with a hospital");
    await fireEvent.changeText(screen.getByLabelText("Last day (MoU)"), "2028-05-31");
    await fireEvent.press(screen.getAllByRole("button", { name: "Add to the register" })[0]!);
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/iqac/research")?.body).toMatchObject({ kind: "MOU", endsOn: "2028-05-31" }));
    expect(await screen.findByText("Added to the register.")).toBeTruthy();
  });

  it("an activity's row says the rest, opens its document and its form on the web, and the register opens by year (NAAC-25, NAAC-27)", async () => {
    const web = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    const a = { id: "a1", kind: "FDP", title: "ZZ Teaching week", at: "2026-07-06", endsOn: "2026-07-10", participants: 12, staffParticipants: 1, theme: null, departmentId: null, fileId: "f1.pdf", people: [{ membershipId: "m1", name: "ZZ Asha", part: "SPEAKER" }], detail: { men: 5, women: 7, goals: [4], themes: ["GENDER"] }, version: "v1", closedBy: null };
    await mountStaff(<ResearchRegisterScreen />, "IQAC", {
      "GET /api/v1/iqac/research": () => json({ items: [], perTeacher: { teachers: 0, publications: 0, books: 0 }, scope: "COLLEGE" }),
      "GET /api/v1/iqac/activities": ({ url }) => json(url.searchParams.get("year") === "2024" ? { items: [{ ...a, id: "a2", title: "ZZ Older week", closedBy: "SELF_STUDY", closedAs: "PRINCIPAL" }], canEdit: true, years: [2026, 2024], notShown: 0 } : { items: [a], canEdit: true, years: [2026, 2024], notShown: 3, trainingsNotCounted: 2 }),
    }, { me: atCollege("IQAC") });
    expect(await screen.findByText(/^Older activities not shown here: 3/)).toBeTruthy();
    expect(screen.getByText(/that lasted fewer than five days: 2/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: /ZZ Teaching week/ }));
    expect(screen.getByText("Staff who took part: ZZ Asha (Speaker)")).toBeTruthy();
    expect(screen.getByText("Sustainable Development Goals: 4. Quality education")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Correct or remove it on the web" }));
    expect(web).toHaveBeenLastCalledWith(expect.stringContaining("/iqac/registers?year=2026&activity=a1"));
    await fireEvent.press(screen.getByRole("button", { name: "Open the document on the web" }));
    expect(web).toHaveBeenLastCalledWith(expect.stringContaining("/api/files/f1.pdf"));
    await fireEvent.press(screen.getByRole("radio", { name: "2024-25" }));
    await fireEvent.press(await screen.findByRole("button", { name: /ZZ Older week/ }));
    expect(screen.getByText(/^Closed: the self-study report.* The principal has it now: this opens again if it is returned\.$/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Correct or remove it on the web" })).toBeNull();
    web.mockRestore();
  });

  it("an empty activity register opens the web page where one is recorded: the desk's, and a head's own", async () => {
    const web = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    const opened: string[] = [];
    try {
      for (const role of ["IQAC", "PRINCIPAL", "HOD"] as const) {
        const { unmount } = await mountStaff(<ResearchRegisterScreen />, role, {
          "GET /api/v1/iqac/research": () => json({ items: [], perTeacher: { teachers: 1, publications: 0, books: 0 }, scope: role === "HOD" ? "DEPARTMENT" : "COLLEGE", agreementsNotCounted: 0 }),
          "GET /api/v1/iqac/activities": () => json({ items: [], canEdit: role !== "PRINCIPAL" }),
        }, { me: atCollege(role) });
        await fireEvent.press(await screen.findByRole("button", { name: "Open on the web" }));
        opened.push(`${role} ${String(web.mock.lastCall?.[0]).replace(/^https?:\/\/[^/]+/, "")}`);
        await unmount();
      }
      expect(opened).toEqual(["IQAC /iqac/registers", "PRINCIPAL /iqac/registers", "HOD /hod/research"]);
    } finally {
      web.mockRestore();
    }
  });

  it("the per-teacher line names the years it covers", async () => {
    await mountStaff(<ResearchRegisterScreen />, "IQAC", {
      "GET /api/v1/iqac/research": () => json({ items: [item("r1", { mine: false })], perTeacher: { teachers: 250, publications: 3.6, books: 0, fromYear: 2018, toYear: 2026 }, scope: "COLLEGE" }),
      "GET /api/v1/iqac/activities": () => json({ items: [], canEdit: true }),
    }, { me: atCollege("IQAC") });
    expect(await screen.findByText(/Teachers: 250 · Publications per teacher: 3.60 · Books per teacher: 0.00\s+· all years on the register: 2018–2026/)).toBeTruthy();
  });
});

describe("the predictor, the faculty records and a teacher's public page on the phone", () => {
  it("the predictor shows the open cycle's criteria and opens one to its key indicators", async () => {
    const metric = { code: "1.1.1", ki: "1.1", kind: "QN", weight: 10, text: "ZZ metric", formula: null, window: "FIVE_YEARS", value: 3, score: 3, provisional: false, why: "", inputs: [], evidence: [], files: [], note: "", computedAt: iso, gainPerUnit: 0.01, unit: "course" };
    const cycle = { id: "cy1", framework: "AFFILIATED_UG", institutionType: "AFFILIATED_UG", windowFrom: "2021-06-01", windowTo: "2026-05-31", status: "OPEN", cgpa: 2.84, grade: "B+", computedAt: iso, metricCount: 90, scoredCount: 60 };
    await mountStaff(<PredictorScreen />, "IQAC", {
      "GET /api/v1/iqac/cycles": () => json({ items: [cycle], canEdit: true }),
      "GET /api/v1/iqac/cycles/cy1": () => json({ cycle, criteria: [{ code: "1", name: "ZZ Curricular aspects", weight: 100, score: 3.1, kis: [{ code: "1.1", name: "ZZ Curriculum planning", weight: 20, score: 3, metrics: [metric] }] }], nextBand: { grade: "A", min: 3.01, distance: 0.17 }, cheapest: [{ code: "1.1.1", text: "ZZ metric", gainPerUnit: 0.01, unit: "course" }], trend: [{ term: "ZZ Odd 2025", cgpa: 2.7, computedAt: iso }, { term: "ZZ Even 2026", cgpa: 2.84, computedAt: iso }], entered: [], canEdit: true }),
    }, { me: atCollege("IQAC") });
    expect((await screen.findAllByText("2.84")).length).toBe(2);
    expect(screen.getByText("0.17 below A, which starts at 3.01.")).toBeTruthy();
    await fireEvent.press(screen.getByText("1 ZZ Curricular aspects"));
    expect(await screen.findByText("1.1 ZZ Curriculum planning")).toBeTruthy();
    expect(screen.getByText("ZZ Even 2026")).toBeTruthy();
  });

  it("the predictor names the list of 2023, counts its years, and gives no score where a key indicator can have none (23 Dec 2026)", async () => {
    const metric = { code: "2.2.1", ki: "2.2", kind: "QN", weight: 40, text: "ZZ ratio", formula: null, window: "LATEST_YEAR", value: 30, score: null, provisional: true, why: "", inputs: [], evidence: [], files: [], note: "", computedAt: iso, gainPerUnit: 0, unit: "teacher" };
    const cycle = { id: "cy2", framework: "AFFILIATED_UG", edition: "2023", list: "AFFILIATED_2023", years: { counted: 3, of: 5 }, institutionType: "AFFILIATED_UG", windowFrom: "2024-06-01", windowTo: "2029-05-31", status: "OPEN", cgpa: 2.1, grade: "B", computedAt: iso, metricCount: 56, scoredCount: 20 };
    await mountStaff(<PredictorScreen />, "IQAC", {
      "GET /api/v1/iqac/cycles": () => json({ items: [cycle], canEdit: true }),
      "GET /api/v1/iqac/cycles/cy2": () => json({ cycle, criteria: [{ code: "2", name: "ZZ Teaching", weight: 350, score: 1, kis: [{ code: "2.2", name: "ZZ Ratio", weight: 40, score: 0, noScore: true, metrics: [metric] }] }], nextBand: null, cheapest: [], trend: [], entered: [], canEdit: true }),
    }, { me: atCollege("IQAC") });
    expect(await screen.findByText(/3 of 5 years counted · Affiliated college, NAAC manual of July 2023/)).toBeTruthy();
    await fireEvent.press(screen.getByText("2 ZZ Teaching"));
    expect(await screen.findByText("No score")).toBeTruthy();
  });

  it("a college NAAC grades by a manual of its own reads the sentence and its records, with no score or band (23 Dec 2026)", async () => {
    const cycle = { id: "cy3", framework: "AFFILIATED_UG", ownManual: "ZZ a manual of its own", institutionType: "AFFILIATED_UG", windowFrom: "2024-06-01", windowTo: "2029-05-31", status: "OPEN", cgpa: null, grade: null, computedAt: iso, metricCount: 56, scoredCount: 0 };
    await mountStaff(<PredictorScreen />, "IQAC", {
      "GET /api/v1/iqac/cycles": () => json({ items: [cycle], canEdit: true }),
      "GET /api/v1/iqac/cycles/cy3": () => json({ cycle, criteria: [], nextBand: null, cheapest: [], trend: [], entered: [], records: [{ key: "papers", label: "ZZ Papers", value: 7, source: "ROWS", reason: null }], canEdit: true }),
    }, { me: atCollege("IQAC") });
    expect(await screen.findByText("ZZ a manual of its own")).toBeTruthy();
    expect(screen.getByText("ZZ Papers")).toBeTruthy();
    expect(screen.queryByText("Predicted CGPA")).toBeNull();
    expect(screen.queryByText("At the top band.")).toBeNull();
  });

  it("the faculty records read without a PAN, and search by name", async () => {
    const record = (id: string, name: string, complete = true) => ({ membershipId: id, name, role: "FACULTY", designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification: "PHD", netSetQualified: true, experienceYears: 8, joinedOn: "2018-07-01", departmentId: null, apaarFacultyId: null, panLast4: "1234", apiScore: 310, experienceBeforeYears: 2, apiScoreInputs: { teaching: 100, research: 110, service: 100 }, fdps: 3, publications: 7, complete });
    await mountStaff(<FacultyRecordsScreen />, "IQAC", { "GET /api/v1/iqac/faculty-records": () => json({ items: [record("m1", "ZZ Dr Anita"), record("m2", "ZZ Dr Bhushan", false)], canEdit: false, ratio: { students: 420, fullTime: 21 } }) }, { me: atCollege("IQAC") });
    expect(await screen.findByText("420 students to 21 full-time teachers")).toBeTruthy();
    expect(screen.getAllByText(/Assistant professor · Regular · Ph.D. · NET\/SET · 8 years · API 310 · Publications: 7 · FDPs of five days or more: 3/).length).toBe(2);
    expect(screen.queryByText(/1234/)).toBeNull();
    expect(screen.getByText("Incomplete")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Search"), "bhushan");
    expect(screen.queryByText("ZZ Dr Anita")).toBeNull();
  });

  it("a teacher puts their page up, and takes it down after one ask", async () => {
    const preview = { name: "ZZ Dr Anita", collegeName: "ZZ Vidya College", departmentName: "ZZ Physics", designation: "ASSISTANT_PROFESSOR", qualification: "PHD", netSetQualified: true, experienceYears: 8, research: [{ kind: "PUBLICATION", title: "ZZ Paper", year: 2026, indexing: "SCOPUS" }] };
    let up = false;
    const { calls } = await mountStaff(<FacultyProfileScreen />, "FACULTY", {
      "GET /api/v1/faculty/profile": () => json({ hasRecord: true, publishedAt: up ? iso : null, preview, url: up ? "https://zz.example/public/faculty/zz-vidya" : null }),
      "POST /api/v1/faculty/profile": ({ init }) => {
        up = (JSON.parse(String(init.body)) as { publish: boolean }).publish;
        return json({ hasRecord: true, publishedAt: up ? iso : null, preview, url: up ? "https://zz.example/public/faculty/zz-vidya" : null });
      },
    }, { me: atCollege("FACULTY") });
    expect(await screen.findByText("Not up")).toBeTruthy();
    expect(screen.getByText(/Assistant professor · Ph.D. · NET\/SET · 8 years/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Put it up" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/faculty/profile")?.body).toEqual({ publish: true }));
    expect(await screen.findByText("Your page is up, from today's rows.")).toBeTruthy();
    expect(await screen.findByText("Up")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Take it down" }));
    expect(screen.getByText(/Take your page down\?/)).toBeTruthy();
    await fireEvent.press(screen.getAllByRole("button", { name: "Take it down" })[0]!);
    await waitFor(() => expect(calls().filter((c) => c.line === "POST /api/v1/faculty/profile").length).toBe(2));
    expect(await screen.findByText("Your page is down.")).toBeTruthy();
  });
});

describe("the grievance committee works a complaint on the phone (24 December 2026)", () => {
  const LIST = "GET /api/v1/iqac/grievances/committee";
  const SEND = "POST /api/v1/iqac/grievances/g1/committee";
  const maySit = ["Prof", "Asha", "Ravi"].map((n, i) => ({ memberId: `m${i}`, name: `ZZ ${n}`, seat: i === 0 ? "CHAIR" : "TEACHER" }));
  const mine = (over: Record<string, unknown> = {}) => ({ ...grievance("g1", { kind: "OTHER", kindExact: "REFUND", by: "Name withheld", open: true, committeeSits: true, hasAccount: true, version: "v1", steps: [], question: null, appeal: null, withdrawnOn: null }), maySit, copyOwed: false, ...over });
  const list = (items: unknown[]) => ({ items, needed: 3, older: 0 });
  const mount = (items: unknown[], next: unknown[] = items) => mountStaff(<GrievanceBenchScreen />, "FACULTY", { [LIST]: () => json(list(items)), [SEND]: () => json(list(next)) }, { me: { ...atCollege("FACULTY"), grievanceSeat: true } });

  it("fixes a hearing with its hour, and makes the report with the members who sat", async () => {
    const { calls } = await mount([mine()], [mine({ open: false, status: "RESOLVED" })]);
    expect(await screen.findByText("Fees not given back")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Fix a hearing" }));
    await fireEvent.changeText(screen.getByLabelText("Where it is, and what to bring"), "ZZ Room 4");
    await fireEvent.changeText(screen.getByLabelText("Day of the hearing"), "20/10/2030");
    // A notice without its hour is not sent.
    expect(screen.getByRole("button", { name: "Send the notice" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Hour"), "11:30");
    await fireEvent.press(screen.getByRole("button", { name: "Send the notice" }));
    await waitFor(() => expect(calls().find((c) => c.line === SEND)?.body).toEqual({ action: "HEARING_NOTICE", note: "ZZ Room 4", on: "2030-10-20", time: "11:30", fileId: null, version: "v1" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    // Decided meanwhile: nothing more is offered.
    expect(screen.queryByRole("button", { name: "Make the committee's report" })).toBeNull();
  });

  it("a report needs somebody ticked, and says how many must have sat", async () => {
    const { calls } = await mount([mine()]);
    await fireEvent.press(await screen.findByRole("button", { name: "Make the committee's report" }));
    expect(screen.getByText("Fewest members who must have sat, a student member not counted: 3.")).toBeTruthy();
    expect(screen.getByText(/No hearing is entered yet/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("What the committee found, what it decides, and why"), "ZZ Pay it back.");
    expect(screen.getByRole("button", { name: "Send the report and decide" })).toBeDisabled();
    for (const name of ["ZZ Prof", "ZZ Asha", "ZZ Ravi"]) await fireEvent.press(screen.getByRole("checkbox", { name: new RegExp(name) }));
    await fireEvent.press(screen.getByRole("button", { name: "Send the report and decide" }));
    await waitFor(() => expect(calls().find((c) => c.line === SEND)?.body).toEqual({ action: "REPORT", note: "ZZ Pay it back.", memberIds: ["m0", "m1", "m2"], fileId: null, version: "v1" }));
  });

  it("with too few members free it says who decides, and offers no report", async () => {
    await mount([mine({ committeeSits: false })]);
    expect(await screen.findByText(/Too few members can sit on this complaint for a report/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enter a hearing that was held" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make the committee's report" })).toBeNull();
  });

  it("says when nothing waits, and when the seat has ended; the menu has it for a seat alone", async () => {
    const none = await mount([]);
    expect(await screen.findByText("No complaint is before you")).toBeTruthy();
    await none.unmount();
    await mountStaff(<GrievanceBenchScreen />, "FACULTY", { [LIST]: () => json({ error: "Nothing here", code: "NOT_FOUND" }, 404) }, { me: atCollege("FACULTY") });
    expect(await screen.findByText("You do not sit on the grievance committee")).toBeTruthy();
    const lines = (seat: boolean, modules = ["ACADEMICS", "IQAC"]) => menuFor("FACULTY", modules, [], [], undefined, true, [], [], seat).flatMap((g) => g.items.map((i) => i.labelKey));
    expect([lines(true), lines(false), lines(true, ["ACADEMICS"])].map((x) => x.includes("iqac.navBench"))).toEqual([true, false, false]);
    expect(screenFor("/iqac/grievances/committee")).toEqual({ pathname: "/(app)/iqac-bench" });
  });
});
