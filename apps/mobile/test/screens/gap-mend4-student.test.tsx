/**
 * Mends of the joined second wave as the walkers saw it, the student's part on the phone: the undertaking against ragging
 * asked for on the first screen of whoever gives it, short words on the buttons of a claim for activity points, and the
 * count of a registration's credits.
 */
import { screen, within } from "@testing-library/react-native";
import { calls, child, HEADER, ID, ME_PARENT, ME_STUDENT, mockParams, mockRouter, press, renderFamily } from "./family-helpers";
import { FamilyAcademicsScreen } from "@/screens/academics/family";
import { RegistrationScreen } from "@/screens/academics/registration";
import { StudentPointsScreen } from "@/screens/academics/points";
import { ParentHome } from "@/screens/family/parent-home";
import { StudentHome } from "@/screens/family/student-home";

const NONE = { counts: { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 }, total: 0, percent: null, recent: [] };
const COLLEGE = { termName: "ZZ Odd", lectures: [], attendance: [], nextExam: null };
const STUDENT = { welcome: null, name: "ZZ Asha", avatarKey: null, today: "2026-12-24", className: null, todayStatus: null, streak: 0, attendance: NONE, closedToday: false, closedName: null, lessonsToday: [], upcoming: [], examMarks: [], college: COLLEGE };
const CHILDREN = { children: [child(ID.child, "ZZ Asha"), child(ID.child2, "ZZ Ravi")] };
const PARENT = { ...CHILDREN, child: { ...HEADER, schoolName: "ZZ College", gradeLevel: null }, left: false, today: "2026-12-24", todayRecord: null, attendance: NONE, streak: 0, averagePercent: null, scoredCount: 0, recentGrades: [], closedToday: false, closedName: null, lessonsToday: [], upcoming: [], threads: [], awaitingConsent: [], examMarks: [], college: COLLEGE };
const ask = (studentMembershipId: string, name: string, missing: string[]) => ({ studentMembershipId, name, year: 2026, missing });
const student = (over: object = {}) => ({ "/api/v1/family/student/overview": () => ({ ...STUDENT, ...over }) });
const guardian = (over: object = {}) => ({ "/api/v1/family/children": () => CHILDREN, "/api/v1/family/overview": () => ({ ...PARENT, ...over }) });

describe("the undertaking against ragging on the first screen (vstudent1)", () => {
  it("a student is told whose is missing and led to where it is said how it is given", async () => {
    await renderFamily(<StudentHome />, ME_STUDENT, student({ undertakings: [ask(ID.child, "ZZ Asha", ["STUDENT", "PARENT"])] }));
    expect(await screen.findByText("Undertaking not complete")).toBeTruthy();
    expect(screen.getByText("Anti-ragging undertaking, 2026-27. Not recorded yet: the student's, a parent's.")).toBeTruthy();
    await press(screen.getByRole("button", { name: "How to give it" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/academics");
  });

  it("a guardian reads it for each child it concerns, and each opens that child's page", async () => {
    await renderFamily(<ParentHome />, ME_PARENT, guardian({ undertakings: [ask(ID.child, "ZZ Asha", ["PARENT"]), ask(ID.child2, "ZZ Ravi", ["STUDENT", "PARENT", "LODGING"])] }));
    expect(await screen.findAllByText("Undertaking not complete")).toHaveLength(2);
    await press(screen.getByRole("button", { name: "How to give it: ZZ Ravi" }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/academics", params: { child: ID.child2 } });
  });

  it("the page it leads to opens at that child", async () => {
    mockParams.child = ID.child2;
    try {
      const { fetch } = await renderFamily(<FamilyAcademicsScreen />, ME_PARENT, { "/api/v1/academics/family": () => ({ children: CHILDREN.children.map((c) => ({ studentMembershipId: c.studentMembershipId, name: c.name })), childId: ID.child2, allowed: true, attendance: [] }), "/api/v1/college/undertakings/mine": () => ({ allowed: true, thisYear: 2026, years: [] }) });
      expect(await screen.findByText("The percentage appears once lectures are marked.")).toBeTruthy();
      expect(calls(fetch, "/api/v1/academics/family").map((c) => c.url.searchParams.get("childId"))).toEqual([ID.child2]);
    } finally {
      delete mockParams.child;
    }
  });

  it("nothing is asked when nothing is missing, nor by a server of before that says nothing of it", async () => {
    const { unmount } = await renderFamily(<StudentHome />, ME_STUDENT, student());
    expect(await screen.findByText("Today's lectures")).toBeTruthy();
    expect(screen.queryByText("Undertaking not complete")).toBeNull();
    await unmount();
    await renderFamily(<ParentHome />, ME_PARENT, guardian());
    expect(await screen.findByText("Today's lectures")).toBeTruthy();
    expect(screen.queryByText("Undertaking not complete")).toBeNull();
  });
});

describe("the buttons of a claim (vstudent7)", () => {
  it("say a word or two, and the whole of it to who has the screen read", async () => {
    const TITLE = "ZZ Cleaning of the village tank with the panchayat";
    const claim = { id: ID.slot, kind: "WATER", title: TITLE, onDay: "2026-10-10", hours: 40, asked: 20, given: null, status: "CLAIMED", teacherName: "ZZ Neha", teacherMembershipId: null, decisionNote: null, decidedAt: null, hasProof: true, fileId: "czzfile1" };
    await renderFamily(<StudentPointsScreen />, ME_STUDENT, { "/api/v1/student/points": () => ({ applies: true, programmeCode: "BTECH", target: 75, entrySaid: true, total: 0, waiting: 20, hours: null, items: [claim], teachers: [] }) });
    for (const [word, whole] of [["Open the proof", `Open the proof of ${TITLE}`], ["Take back", `Take back the claim for ${TITLE}`]] as const) expect(within(await screen.findByRole("button", { name: whole })).getByText(word)).toBeTruthy();
  });
});

describe("the credits of a registration (vstudent6)", () => {
  const row = (tag: string, over: object = {}) => ({ offeringId: `czz${tag.padEnd(22, "0")}`, courseCode: `ZZ${tag}`, courseName: `ZZ Course ${tag}`, kind: "CORE", credits: 4, facultyName: null, divisionName: null, seatsLeft: null, chosen: false, required: false, ...over });
  const view = (over: object) => ({ studentMembershipId: ID.child, name: "ZZ Asha", programme: { code: "BTECH", name: "ZZ B.Tech.", schemeName: "ZZ 2026", semester: 1, yearOfStudy: 1, divisionName: null, rollNumber: 1, prn: null }, term: { id: ID.slot, name: "ZZ Winter", academicYear: "2026–27", startsOn: "2026-12-01", endsOn: "2027-04-30", registrationOpensOn: "2026-12-20", registrationClosesOn: "2026-12-30", registrationOpen: true }, open: true, lateUntil: null, minCredits: 16, maxCredits: 26, chosenCredits: 8, offerings: [row("1", { required: true }), row("2", { required: true }), row("2b", { courseCode: "ZZ2", required: true }), row("3", { kind: "ELECTIVE" })], exitPoints: [], creditsEarned: 0, ...over });

  it("a required course counts before the first save, once though it has two classes, as on the web", async () => {
    await renderFamily(<RegistrationScreen />, ME_STUDENT, { "/api/v1/academics/registration": () => view({}) });
    expect(await screen.findByText(/^8 credits chosen/)).toBeTruthy();
    await press(screen.getByRole("switch", { name: /ZZ Course 3/ }));
    expect(await screen.findByText(/^12 credits chosen/)).toBeTruthy();
  });
});
