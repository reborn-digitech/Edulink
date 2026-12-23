/** A student's and a guardian's screens at a college, as a reader found them on 23 December 2026 (FAM-1 to FAM-22). */
import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { MENU, menuFor } from "@/lib/nav";
import { calls, child, HEADER, ID, ME_PARENT, ME_STUDENT, mockParams, mockRouter, press, refused, renderFamily, type } from "./family-helpers";
import { ToastProvider } from "@/components";
import { FamilyExams } from "@/screens/family/exams";
import { FamilyFees } from "@/screens/family/fees";
import { ParentHome } from "@/screens/family/parent-home";
import { StudentHome } from "@/screens/family/student-home";
import { StudentStudiosScreen } from "@/screens/college/studios";
import { StudentMoneyScreen } from "@/screens/college-office/money";
import { StudentScholarshipsScreen } from "@/screens/college-office/scholarships";
import { CollegeExamsScreen } from "@/screens/exams/mine";
import { FamilyHostelScreen } from "@/screens/hostel/family";

const NONE = { counts: { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 }, total: 0, percent: null, recent: [] };
const DAY = { today: "2026-12-23", closedToday: false, closedName: null, lessonsToday: [], upcoming: [], examMarks: [], streak: 0, attendance: NONE };
const COLLEGE = { termName: "ZZ Odd", lectures: [], attendance: [], nextExam: null };
const STUDENT = { ...DAY, welcome: null, name: "ZZ Asha", avatarKey: null, className: "ZZ FY BSc Physics A", todayStatus: null };
const CHILDREN = { children: [child(ID.child, "ZZ Asha", { schoolName: "ZZ College" })] };
const PARENT = { ...DAY, ...CHILDREN, child: { ...HEADER, schoolName: "ZZ College", gradeLevel: "11" }, left: false, todayRecord: null, averagePercent: null, scoredCount: 0, recentGrades: [], threads: [], awaitingConsent: [] };
const atCollege = { ...ME_STUDENT, modules: ["ACADEMICS", "SCHOLARSHIPS", "EXAMS", "HOSTEL"], institutionKind: "COLLEGE" };

beforeEach(() => {
  mockRouter.push.mockClear();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
});

describe("FAM-1: a guardian whose adult child shares nothing", () => {
  const FEES = "/api/v1/fees/family";
  const notShared = [{ studentMembershipId: ID.child, name: "ZZ Omkar" }];
  it("is told who has not shared, not that no child is linked", async () => {
    await renderFamily(<FamilyFees />, ME_PARENT, { [FEES]: () => ({ children: [], child: null, notShared }) });
    expect(await screen.findByText("Not shared with you")).toBeTruthy();
    expect(screen.getByText(/ZZ Omkar is an adult student and has not shared this with you/)).toBeTruthy();
    expect(screen.queryByText("No child is linked to your account yet.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Link to your child" })).toBeNull();
  });
  it("with another child whose fees are shown, a line names the one who does not share; with no link at all the old words stand", async () => {
    const one = { studentMembershipId: ID.child2, name: "ZZ Bela", schoolId: "s1", schoolName: "ZZ School" };
    const kid = { ...one, year: null, options: { online: false, upi: null, bankNote: null }, demands: [], totals: { outstandingPaise: 0, overduePaise: 0, paidPaise: 0 }, payments: [] };
    const { unmount } = await renderFamily(<FamilyFees />, ME_PARENT, { [FEES]: () => ({ children: [one], child: kid, notShared }) });
    expect(await screen.findByText(/ZZ Omkar is an adult student and has not shared this with you/)).toBeTruthy();
    await unmount();
    await renderFamily(<FamilyFees />, ME_PARENT, { [FEES]: () => ({ children: [], child: null }) });
    expect(await screen.findByText("No child is linked to your account yet.")).toBeTruthy();
  });
  it("their money page names the student too, and offers no second try", async () => {
    await renderFamily(<StudentMoneyScreen />, ME_PARENT, { "/api/v1/family/children": () => CHILDREN, "/api/v1/student/ledger": refused(403, "This student has not let their guardians see this.") });
    expect(await screen.findByText(/ZZ Asha is an adult student and has not shared this with you/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

describe("FAM-2: the marks tile", () => {
  it("leads a college student to the college's exams and a pupil to the school's", async () => {
    const { unmount } = await renderFamily(<StudentHome />, atCollege, { "/api/v1/family/student/overview": () => ({ ...STUDENT, college: COLLEGE }) });
    await press(await screen.findByRole("button", { name: "My exam marks" }));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/(app)/college-exams");
    await unmount();
    await renderFamily(<StudentHome />, ME_STUDENT, { "/api/v1/family/student/overview": () => STUDENT });
    await press(await screen.findByRole("button", { name: "My exam marks" }));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/(app)/exams");
  });
  it("leads a guardian where the child chosen belongs, and names the child", async () => {
    const open = (overview: object) => renderFamily(<ParentHome />, ME_PARENT, { "/api/v1/family/children": () => CHILDREN, "/api/v1/family/overview": () => overview });
    const { unmount } = await open({ ...PARENT, college: COLLEGE });
    await press(await screen.findByRole("button", { name: "Exam marks" }));
    expect(mockRouter.push).toHaveBeenLastCalledWith(`/(app)/college-exams?child=${ID.child}`);
    await unmount();
    await open(PARENT);
    await press(await screen.findByRole("button", { name: "Exam marks" }));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/(app)/exams");
  });
  it("the guardian's More has the school's exams only while a child is at a school", () => {
    const screens = (college: boolean) => menuFor("PARENT", ["ACADEMICS", "EXAMS"], [], [], [], college).flatMap((g) => g.items.map((i) => i.screen));
    expect(MENU.PARENT.some((i) => i.screen === "/(app)/exams")).toBe(true);
    expect(screens(false)).toContain("/(app)/exams");
    expect(screens(true)).not.toContain("/(app)/exams");
    expect(screens(true)).toContain("/(app)/college-exams");
  });
});

describe("FAM-3: an empty studio submission", () => {
  const PATH = `/api/v1/family/studios/${ID.work}/submissions`;
  const page = { today: "2026-12-23", offered: true, studios: [{ id: ID.work, title: "ZZ Studio", courseCode: "AR1", courseName: "ZZ Design", termName: "Odd", brief: "", maxMarks: 100, coordinatorName: "ZZ R", stages: [{ stage: "FINAL_SUBMISSION", on: "2026-12-30", state: "AHEAD" }], submissions: [], canSubmit: true, openStages: ["FINAL_SUBMISSION"], results: [] }] };
  it("is not sent: the note says what is missing, and a note then goes", async () => {
    const { fetch } = await renderFamily(<ToastProvider><StudentStudiosScreen /></ToastProvider>, atCollege, { "/api/v1/family/studios": () => page, [PATH]: () => ({ id: ID.work, state: "SUBMITTED" }) });
    await press(await screen.findByRole("button", { name: "Submit" }));
    expect(await screen.findByText(/There is nothing to submit yet\./)).toBeTruthy();
    expect(calls(fetch, PATH)).toHaveLength(0);
    await type(screen.getByLabelText(/Note$/), "ZZ plans");
    await press(screen.getByRole("button", { name: "Submit" }));
    expect(await screen.findByText("Your work is submitted.")).toBeTruthy();
    expect(calls(fetch, PATH)).toHaveLength(1);
  });
});

describe("FAM-5, FAM-10, FAM-20: the scholarships", () => {
  const scheme = (over: object) => ({ scheme: "GOI_POST_MATRIC_SC", categories: ["SC"], incomeCeilingRupees: 250000, coversPercent: 0, portal: "ZZ", eligible: false, heads: [], missing: [], ...over });
  const open = (over: object) => renderFamily(<StudentScholarshipsScreen />, atCollege, { "/api/v1/student/scholarships": () => ({ claims: [], schemes: [scheme({})], category: "OPEN", socialCategory: "OPEN", ...over }) });
  it("with no scheme open, the college's schemes are still listed, none marked as open", async () => {
    await open({});
    expect(await screen.findByText("Schemes")).toBeTruthy();
    expect(screen.getByText(/₹2,50,000/)).toBeTruthy();
    expect(screen.getByText(/The schemes the college files/)).toBeTruthy();
    expect(screen.queryByText("Open to you")).toBeNull();
  });
  it("where only the fee group is known it is named so, and a missing category is not called a lower share", async () => {
    await open({ category: "OBC", socialCategory: null, schemes: [scheme({ eligible: true, coversPercent: 100, heads: ["TUITION", "EXAM"], missing: ["category"] })] });
    expect(await screen.findByText("The office has not recorded your category. Your fee group is OBC.")).toBeTruthy();
    expect(screen.queryByText(/Your category: OBC/)).toBeNull();
    expect(screen.getByText(/Open to you/)).toBeTruthy();
    expect(screen.getByText(/fee group is used until the office records it/)).toBeTruthy();
    expect(screen.queryByText(/lower share/)).toBeNull();
  });
  it("a missing income still says the lower share is used", async () => {
    await open({ schemes: [scheme({ eligible: true, coversPercent: 50, heads: ["TUITION"], missing: ["income"] })] });
    expect(await screen.findByText(/Not on record: family income\. The lower share is used/)).toBeTruthy();
  });
});

describe("the money page: FAM-7, FAM-17, FAM-21, FAM-22", () => {
  const LEDGER = "/api/v1/student/ledger";
  const MINE = "/api/v1/family/fees/mine";
  const zero = { demandPaise: 0, scholarshipReceivablePaise: 0, paidPaise: 0, netDuePaise: 0 };
  const term = { demandId: "d1", label: "ZZ Term 1", dueDateKey: "2026-10-15", demandPaise: 7_700_000, scholarshipReceivablePaise: 0, paidPaise: 0, netDuePaise: 7_700_000, status: "OPEN", overdue: false, lateFeePaise: 0 };
  const ledger = (over: object = {}) => ({ student: { studentMembershipId: ID.child, name: "ZZ Asha", programmeId: null, category: null, yearOfStudy: 1 }, year: { id: "y1", name: "2026–27" }, terms: [term], claims: [], totals: { ...zero, demandPaise: 7_700_000, netDuePaise: 7_700_000 }, todayKey: "2026-12-23", ...over });
  const fees = (over: object = {}) => ({ allowed: false, reason: "NO_BIRTHDATE", fromAge: 18, schoolName: "ZZ College", college: true, year: null, todayKey: "2026-12-23", demands: [], totals: { outstandingPaise: 0, overduePaise: 0, paidPaise: 0 }, nextDue: null, ...over });

  it("FAM-7: a student with no birth date is told about paying alone, not that the figures above are hidden", async () => {
    await renderFamily(<StudentMoneyScreen />, atCollege, { [LEDGER]: () => ledger(), [MINE]: () => fees() });
    expect(await screen.findByText(/date of birth is not on your college's record/)).toBeTruthy();
    expect(screen.queryByText(/you can see your fees here/)).toBeNull();
  });
  it("FAM-17: with no fee year set nothing stands where the year would", async () => {
    await renderFamily(<StudentMoneyScreen />, atCollege, { [LEDGER]: () => ledger({ year: null, terms: [], totals: zero }), [MINE]: () => fees() });
    expect(await screen.findByText("Nothing asked yet")).toBeTruthy();
    expect(screen.queryByText(/^—, term by term/)).toBeNull();
  });
  it("FAM-21: the counter alone is named where the college has set up no other way", async () => {
    await renderFamily(<StudentMoneyScreen />, atCollege, { [LEDGER]: () => ledger({ payFromHome: false }), [MINE]: () => fees({ reason: null }) });
    expect(await screen.findByText("Pay at the college's counter. Shalaghar never holds the money.")).toBeTruthy();
    expect(screen.queryByText(/gateway or UPI/)).toBeNull();
  });
  it("FAM-22: a guardian reads of the student, by name, and never of themself", async () => {
    const open = (l: object) => renderFamily(<StudentMoneyScreen />, ME_PARENT, { "/api/v1/family/children": () => CHILDREN, [LEDGER]: () => l });
    const { unmount } = await open(ledger({ payFromHome: true }));
    expect(await screen.findByText(/^ZZ Asha at ZZ College\. 2026–27, term by term/)).toBeTruthy();
    expect(screen.queryByText(/you owe|your scholarship/i)).toBeNull();
    await unmount();
    await open(ledger({ terms: [], totals: zero }));
    expect(await screen.findByText("The accounts office has not raised this year's fees for ZZ Asha yet.")).toBeTruthy();
    expect(screen.queryByText(/for you\./)).toBeNull();
  });
});

describe("FAM-8: the examination form's card", () => {
  const form = { id: ID.work, sessionId: ID.card, sessionName: "ZZ Winter", status: "REFUSED", courses: [], eligible: true, eligibilityNote: null, noDues: false, noDuesLines: [{ desk: "ACCOUNTS", cleared: false, owedPaise: 5000, itemsOut: 0 }, { desk: "LIBRARY", cleared: false, owedPaise: 0, itemsOut: 1 }], feePaise: 0, lateFeePaise: 0, demandStatus: null, opensAt: null, closesAt: null, windowOpen: false, refusalReason: "ZZ photo missing", backlogsToAdd: [] };
  it("names the desks and says that the reason is a refusal, as the web does", async () => {
    await renderFamily(<CollegeExamsScreen />, atCollege, { "/api/v1/exam-cell/mine": () => ({ name: "ZZ Asha", canAct: true, forms: [form], tickets: [], seating: [], results: [], cgpa: null, creditsEarned: 0, documents: [], revaluations: [], backlogs: [], credits: [] }) });
    expect(await screen.findByText("No-dues not complete: Accounts, Library")).toBeTruthy();
    expect(screen.queryByText(/ACCOUNTS|LIBRARY/)).toBeNull();
    expect(screen.getByText("Refused: ZZ photo missing")).toBeTruthy();
  });
});

describe("FAM-13: Upcoming, for a guardian nobody shares results with", () => {
  it("says it is not shared, and not that there are no exams", async () => {
    await renderFamily(<FamilyExams />, ME_PARENT, { "/api/v1/family/exams": () => ({ marks: [], upcoming: [], cards: [{ studentMembershipId: ID.child, name: "ZZ Omkar", rows: [], notShared: true }], termIsRunning: false, awaitingTermName: null }) });
    expect(await screen.findByText(/ZZ Omkar is an adult student and has not shared this with you/)).toBeTruthy();
    expect(screen.queryByText("No exams coming up")).toBeNull();
    expect(screen.queryByText(/the next date sheet/)).toBeNull();
  });
});

describe("FAM-14: the line under a college student's name", () => {
  it("is the division the student's own home shows; a pupil keeps the grade", async () => {
    const open = (overview: object) => renderFamily(<ParentHome />, ME_PARENT, { "/api/v1/family/children": () => CHILDREN, "/api/v1/family/overview": () => overview });
    const { unmount } = await open({ ...PARENT, child: { ...PARENT.child, className: "ZZ FY BSc Physics A" }, college: COLLEGE });
    expect(await screen.findByText("ZZ College · ZZ FY BSc Physics A")).toBeTruthy();
    expect(screen.queryByText(/Grade 11/)).toBeNull();
    await unmount();
    await open(PARENT);
    expect(await screen.findByText("ZZ College · Grade 11")).toBeTruthy();
  });
});

describe("FAM-19: asking for hostel leave", () => {
  const HOSTEL = { child: { membershipId: ID.child, name: "ZZ Asha" }, allotment: { hostelName: "ZZ House", hostelKind: "GIRLS", roomNumber: "1", floor: "1", bed: 1, fromDate: "2026-06-15", wardenName: null }, tonight: { dateKey: "2026-12-23", slot: "NIGHT", status: "NOT_TAKEN" }, leave: [], menuToday: [], canRequestLeave: true, canConsent: false };
  it("each field says what is wrong with itself, and the example is a day to come", async () => {
    const { fetch } = await renderFamily(<FamilyHostelScreen />, atCollege, { "/api/v1/family/hostel": () => HOSTEL, "/api/v1/family/hostel/leave": refused(409, "Check the dates: leave starts no earlier than yesterday, ends after it starts, and lasts at most sixty days.") });
    const ask = await screen.findByRole("button", { name: "Ask for the leave" });
    const example = screen.getAllByText(/^\d{2}\/\d{2}\/\d{4} 16:00$/).map((n) => String(n.props.children));
    expect(example).toHaveLength(2);
    for (const e of example) expect(Date.parse(`${e.slice(6, 10)}-${e.slice(3, 5)}-${e.slice(0, 2)}T16:00:00`)).toBeGreaterThan(Date.now());
    await press(ask);
    expect(await screen.findByText("This is required.")).toBeTruthy();
    expect(screen.getAllByText(/^Write the day and the time like this: /)).toHaveLength(2);
    await type(screen.getByLabelText("Going to"), "ZZ Pune");
    await type(screen.getByLabelText("Leaving"), "26/12/2026 16:00");
    await type(screen.getByLabelText("Back by"), "25/12/2026 16:00");
    await press(ask);
    expect(await screen.findByText(/^Check the dates: /)).toBeTruthy();
    expect(screen.queryByText("This is required.")).toBeNull();
    expect(screen.queryByText(/^Write the day and the time/)).toBeNull();
    expect(calls(fetch, "/api/v1/family/hostel/leave")).toHaveLength(0);
    // Only the server's clock says that a leave starts too long ago; its words stand at the field too, once.
    const back = screen.getByLabelText("Back by");
    await fireEvent.changeText(back, "27/12/2026 16:00");
    await press(ask);
    await waitFor(() => expect(calls(fetch, "/api/v1/family/hostel/leave")).toHaveLength(1));
    expect(await screen.findAllByText(/^Check the dates: /)).toHaveLength(1);
  });
});
