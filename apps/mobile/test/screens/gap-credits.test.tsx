import { screen, userEvent, waitFor } from "@testing-library/react-native";
import { HodHomeScreen } from "@/screens/academics/hod";
import { OfferingScreen } from "@/screens/academics/offering";
import { RegistrationScreen } from "@/screens/academics/registration";
import { PointsDeskScreen, StudentPointsScreen } from "@/screens/academics/points";
import { StudentAcademicsScreen } from "@/screens/academics/student";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

/** ACAD-05 (24 December 2026): the phone says 1.5 credits where the whole number says 2, and the hours held against those prescribed. */
const OFFERING = "czzoffering1000000000000";
const TERM = "czzterm10000000000000000";
const fileWith = (attainment: Record<string, unknown>) => ({ offeringId: OFFERING, courseCode: "PHY101", courseName: "ZZ Mechanics", facultyName: "ZZ Neha", outcomes: [{ code: "CO1", text: "ZZ Apply laws" }], plan: [], taught: 0, expected: 0, behind: false, termElapsedPercent: 60, items: [], review: null, attainment, canEdit: false, canReview: false });
const signed = (role: "FACULTY" | "HOD" | "STUDENT") => ({ me: { ...me(role), modules: ["ACADEMICS"], institutionKind: "COLLEGE" } });
const term = { id: TERM, name: "ZZ Odd term", academicYear: "2026–27", startsOn: "2026-07-15", endsOn: "2026-11-30", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-10-31", registrationOpen: true };
const row = { offeringId: OFFERING, courseCode: "PHY101", courseName: "ZZ Mechanics", divisionName: "ZZ FY A", facultyName: "ZZ Neha", parts: [{ kind: "LECTURE", prescribed: 45, held: 1.8, toCome: 43.2, short: 0 }, { kind: "LAB", prescribed: 30, held: 2, toCome: 12, short: 16, batchName: "A2" }] };
const offered = (id: string, credits: number, creditsTenths?: number, chosen = false) => ({ offeringId: `czz${id.padEnd(22, "0")}`, courseCode: `ZZ${id}`, courseName: `ZZ Course ${id}`, kind: "ELECTIVE", credits, ...(creditsTenths === undefined ? {} : { creditsTenths }), facultyName: null, divisionName: null, seatsLeft: null, chosen, required: false });

describe("exact credits and prescribed hours on the phone", () => {
  it("registration adds 1.5 and 1.5 to 3, and a course answered without the exact figure counts by its whole number", async () => {
    const view = { studentMembershipId: "czzstudent10000000000000", name: "ZZ Ishaan", programme: { code: "BSCPHY", name: "ZZ BSc Physics", schemeName: "ZZ NEP", semester: 1, yearOfStudy: 1, divisionName: "ZZ FY A", rollNumber: 1, prn: null }, term, open: true, lateUntil: null, minCredits: 2, maxCredits: 26, chosenCredits: 3, offerings: [offered("one", 2, 15, true), offered("two", 2, 15, true), offered("old", 4)], exitPoints: [], creditsEarned: 0 };
    await mountStaff(<RegistrationScreen />, "STUDENT", { "GET /api/v1/academics/registration": () => json(view) }, signed("STUDENT"));
    expect(await screen.findByText(/3 credits chosen/)).toBeTruthy();
    expect(screen.getAllByText(/1\.5 credits/)).toHaveLength(2);
    await userEvent.setup().press(screen.getByRole("switch", { name: /ZZ Course old/ }));
    expect(await screen.findByText(/7 credits chosen/)).toBeTruthy();
  });

  it("the teacher reads the hours of each kind beside the course file, and what will be missing", async () => {
    await mountStaff(<OfferingScreen offeringId={OFFERING} />, "FACULTY", { [`GET /api/v1/academics/offerings/${OFFERING}/course-file`]: () => json(fileWith({ targetPercent: 60, cos: [], pos: [] })), "GET /api/v1/academics/hours": () => json({ termId: TERM, rows: [row], notPrescribed: 0 }) }, signed("FACULTY"));
    expect(await screen.findByText("Hours held and hours prescribed")).toBeTruthy();
    expect(screen.getByText("Lecture, hours held: 1.8 of 45, still to come: 43.2")).toBeTruthy();
    expect(screen.getByText(/^Lab, .*A2.*, hours held: 2 of 30, still to come: 12 · hours missing: 16$/)).toBeTruthy();
  });

  const home = { department: { id: "czzdept10000000000000000", code: "PHY", name: "ZZ Physics" }, term, load: [], ratio: [], offerings: [], defaulters: 0, condonationsWaiting: 0, mentoringGroups: 0, mentees: 0, resultsAvailable: false, projects: [] };
  const routes = (rows: object[]) => ({ "GET /api/v1/academics/hod-home": () => json(home), "GET /api/v1/academics/condonations": () => json({ items: [], canDecide: true }), "GET /api/v1/academics/hours": () => json({ termId: TERM, rows, notPrescribed: 0 }) });

  it("the head reads the courses that will fall short, by the kind that does", async () => {
    await mountStaff(<HodHomeScreen />, "HOD", routes([row]), signed("HOD"));
    expect(await screen.findByText("Courses that will fall short of their hours")).toBeTruthy();
    expect(screen.getByText("PHY101 · ZZ Mechanics")).toBeTruthy();
    expect(screen.getByText(/^ZZ FY A · ZZ Neha · Lab, .*hours missing: 16$/)).toBeTruthy();
  });

  it("the head of a department with none prescribed sees no card", async () => {
    const { calls } = await mountStaff(<HodHomeScreen />, "HOD", routes([]), signed("HOD"));
    expect((await screen.findAllByText("ZZ Physics")).length).toBeGreaterThan(0);
    await waitFor(() => expect(calls().some((c) => c.line.includes("/academics/hours"))).toBe(true));
    expect(screen.queryByText("Courses that will fall short of their hours")).toBeNull();
  });
});

/** ACAD-03 (24 December 2026): the credits earned under each head of the scheme, beside the least it asks. */
describe("credits by head on the phone", () => {
  const mine = { registration: { studentMembershipId: "czzstudent10000000000000", name: "ZZ Ishaan", programme: { code: "BSCPHY", name: "ZZ BSc Physics", schemeName: "ZZ NEP", semester: 1, yearOfStudy: 1, divisionName: "ZZ FY A", rollNumber: 1, prn: null }, term, open: false, lateUntil: null, minCredits: 0, maxCredits: 0, chosenCredits: 0, offerings: [], exitPoints: [], creditsEarned: 0 }, today: [], week: { termId: TERM, termName: term.name, weekdays: [], periods: [], cells: [] }, attendance: [], condonations: [], marks: [], mentor: null };
  const open = (creditHeads?: object) => mountStaff(<StudentAcademicsScreen />, "STUDENT", { "GET /api/v1/academics/mine": () => json({ ...mine, ...(creditHeads ? { creditHeads } : {}) }) }, signed("STUDENT"));

  it("each head with what is earned, what it asks and what is to go; a head this app does not know by its code", async () => {
    await open({ hasResult: true, rows: [{ head: "UGC_MAJOR", earnedTenths: 300, leastTenths: 300 }, { head: "UGC_SKILL", earnedTenths: 60, leastTenths: 90 }, { head: "UGC_MINOR", earnedTenths: 15, leastTenths: null }, { head: "UGC_LATER", earnedTenths: 0, leastTenths: null }], noHeadTenths: 30 });
    expect(await screen.findByText("My credits by head")).toBeTruthy();
    expect(screen.getByText("Credits earned: 30, least asked: 30 · Reached")).toBeTruthy();
    expect(screen.getByText("Credits earned: 6, least asked: 9 · 3 to go")).toBeTruthy();
    expect(screen.getByText("Credits earned: 1.5")).toBeTruthy();
    expect(screen.getByText("UGC_LATER")).toBeTruthy();
    expect(screen.getByText(/no head yet: 3\./)).toBeTruthy();
  });

  it("before any result it says so and shows no nought", async () => {
    await open({ hasResult: false, rows: [{ head: "UGC_MAJOR", earnedTenths: 0, leastTenths: 300 }], noHeadTenths: 0 });
    expect(await screen.findByText(/^No result of yours is published here yet/)).toBeTruthy();
    expect(screen.getByText("Credits earned: —, least asked: 30")).toBeTruthy();
  });

  it("a scheme without heads has no card", async () => {
    await open();
    expect(await screen.findByText("My mentor")).toBeTruthy();
    expect(screen.queryByText("My credits by head")).toBeNull();
  });
});

/** ACAD-08 (24 December 2026): the courses opened from other programmes, one to be passed first, and a course given up. */
describe("open electives on the phone", () => {
  const view = (over: object) => ({ studentMembershipId: "czzstudent10000000000000", name: "ZZ Ishaan", programme: { code: "BCOM", name: "ZZ BCom", schemeName: "ZZ Commerce", semester: 3, yearOfStudy: 2, divisionName: null, rollNumber: null, prn: null }, term, open: true, lateUntil: null, minCredits: 2, maxCredits: 26, chosenCredits: 2, offerings: [offered("own", 2, 20, true)], exitPoints: [], creditsEarned: 0, ...over });

  it("lists the opened courses under their own heading with the programme, and one not to be chosen yet says what must be passed", async () => {
    const outside = { kind: "OPEN", openFrom: "BSCPHY · ZZ BSc Physics", semester: 1, seatsLeft: 3 };
    const { calls } = await mountStaff(<RegistrationScreen />, "STUDENT", {
      "GET /api/v1/academics/registration": () => json(view({ creditsEarned: 20, creditsEarnedTenths: 195, offerings: [offered("own", 2, 20, true), { ...offered("astro", 3), ...outside }, { ...offered("optics", 3), ...outside, needs: { code: "PHY101", name: "ZZ Mechanics", passed: false } }] })),
      "POST /api/v1/academics/registration": () => json(view({})),
    }, signed("STUDENT"));
    expect(await screen.findByText("Courses open to you from other programmes and years")).toBeTruthy();
    expect(screen.getAllByText(/BSCPHY · ZZ BSc Physics · Semester 1/)).toHaveLength(2);
    expect(screen.getByText(/PHY101 ZZ Mechanics must be passed first/)).toBeTruthy();
    expect(screen.getByText(/19\.5/)).toBeTruthy();
    expect(screen.getByRole("switch", { name: /ZZ Course optics/ }).props.accessibilityState).toMatchObject({ disabled: true });
    await userEvent.setup().press(screen.getByRole("switch", { name: /ZZ Course astro/ }));
    expect(await screen.findByText(/5 credits chosen/)).toBeTruthy();
    expect(screen.queryByText("Give up a course")).toBeNull();
    expect(calls().some((c) => c.line.includes("withdraw"))).toBe(false);
  });

  it("a course is given up after a second press, and the card then names the day", async () => {
    const closed = { term: { ...term, registrationOpen: false, registrationClosesOn: "2026-10-10", withdrawBy: "2026-10-25" }, open: false };
    const course = { ...offered("own", 2, 20, true), mayWithdraw: true };
    let now = view({ ...closed, offerings: [course] });
    const { calls } = await mountStaff(<RegistrationScreen />, "STUDENT", {
      "GET /api/v1/academics/registration": () => json(now),
      "POST /api/v1/academics/registration/withdraw": () => json((now = view({ ...closed, offerings: [], withdrawn: [{ offeringId: course.offeringId, courseCode: course.courseCode, courseName: course.courseName, on: "2026-10-20" }] }))),
    }, signed("STUDENT"));
    const user = userEvent.setup();
    await user.press(await screen.findByRole("button", { name: "Give up ZZown" }));
    expect(calls().some((c) => c.line.includes("withdraw"))).toBe(false);
    await user.press(screen.getAllByRole("button", { name: "Give up ZZown" }).at(-1)!);
    expect(await screen.findByText(/ZZown ZZ Course own: given up on 20\/10\/2026/)).toBeTruthy();
    expect(calls().find((c) => c.line.includes("withdraw"))?.body).toMatchObject({ offeringId: course.offeringId });
    expect(screen.queryByText("Give up a course")).toBeNull();
  });
});

/** ACAD-07 (29 December 2026): a student's minor, honours or research year, and which course is taken for it. */
describe("minors and honours on the phone", () => {
  const T1 = "czztrack10000000000000000";
  const T2 = "czztrack20000000000000000";
  const view = (over: object = {}) => ({ studentMembershipId: "czzstudent10000000000000", name: "ZZ Ishaan", programme: { code: "BSCPHY", name: "ZZ BSc Physics", schemeName: "ZZ NEP", semester: 5, yearOfStudy: 3, divisionName: "ZZ FY A", rollNumber: 1, prn: null }, term, open: true, lateUntil: null, minCredits: 0, maxCredits: 26, chosenCredits: 3, creditsEarned: 0, exitPoints: [], offerings: [offered("a", 3, undefined, true), offered("b", 4)], tracks: [{ id: T1, kind: "MINOR", name: "ZZ Data Science" }, { id: T2, kind: "HONOURS_RESEARCH", name: "ZZ Physics" }], ...over });

  it("a course chosen for the minor is outside the term's credits, one for the research year is not, and the save says which", async () => {
    const { calls } = await mountStaff(<RegistrationScreen />, "STUDENT", { "GET /api/v1/academics/registration": () => json(view()), "POST /api/v1/academics/registration": () => json(view()) }, signed("STUDENT"));
    const user = userEvent.setup();
    expect(await screen.findByText(/3 credits chosen/)).toBeTruthy();
    await user.press(screen.getByRole("switch", { name: /ZZ Course b/ }));
    expect(await screen.findByText(/7 credits chosen/)).toBeTruthy();
    const picks = screen.getAllByText("Minor in ZZ Data Science");
    expect(picks).toHaveLength(2);
    await user.press(picks[1]!);
    expect(await screen.findByText(/3 credits chosen.* · 4 for a minor or honours/)).toBeTruthy();
    await user.press(screen.getAllByText("Honours with research in ZZ Physics")[0]!);
    expect(screen.getByText(/3 credits chosen.* · 4 for a minor or honours/)).toBeTruthy();
    await user.press(screen.getByRole("button", { name: "Save my registration" }));
    const sent = () => calls().find((x) => x.line.startsWith("POST /api/v1/academics/registration"));
    await waitFor(() => expect(sent()).toBeTruthy());
    expect((sent()!.body as { forTracks: unknown }).forTracks).toEqual([{ offeringId: view().offerings[0]!.offeringId, trackId: T2 }, { offeringId: view().offerings[1]!.offeringId, trackId: T1 }]);
  });

  it("the student's own card, and none for a student with none", async () => {
    const mine = { registration: view({ tracks: undefined }), week: { termId: TERM, termName: term.name, weekdays: [], periods: [], cells: [] }, today: [], attendance: [], condonations: [], marks: [], mentor: null };
    await mountStaff(<StudentAcademicsScreen />, "STUDENT", { "GET /api/v1/academics/mine": () => json({ ...mine, tracks: [{ id: T1, kind: "MINOR", name: "ZZ Data Science", fromSemester: 3, creditsTenths: 180, earnedTenths: 75, status: "ACTIVE", finishedOn: null, guideName: null }] }) }, signed("STUDENT"));
    expect(await screen.findByText("My minor and honours")).toBeTruthy();
    expect(screen.getByText("Under way · From semester 3 · Credits passed: 7.5 of 18")).toBeTruthy();
  });
});

/** WELFARE-22 (29 December 2026): the council's activity points, claimed and decided on the phone. */
describe("activity points on the phone", () => {
  const user = () => userEvent.setup();
  const claim = (over: object = {}) => ({ id: "czzpoint1000000000000000", kind: "WATER", title: "ZZ Village tank", onDay: "2026-10-18", hours: 60, asked: 20, given: null, status: "CLAIMED", hasProof: false, fileId: null, teacherMembershipId: "czzteacher10000000000000", teacherName: "ZZ Neha", decidedAt: null, decisionNote: null, ...over });
  const mine = (over: object = {}) => ({ applies: true, programmeCode: "BTECH", target: 75, entrySaid: true, total: 15, waiting: 0, hours: { from: 80, to: 90 }, items: [], teachers: [{ membershipId: "czzteacher10000000000000", name: "ZZ Neha", mentor: true }], ...over });

  it("the student reads the total beside what is asked, and claims points from the mentor", async () => {
    const sent = jest.fn();
    await mountStaff(<StudentPointsScreen />, "STUDENT", { "GET /api/v1/student/points": () => json(mine()), "POST /api/v1/student/points": ({ init }: { init: RequestInit }) => { sent(JSON.parse(String(init.body))); return json({ id: "czzpoint1000000000000000", changed: true }); } }, signed("STUDENT"));
    expect(await screen.findByText("Points: 15 of 75")).toBeTruthy();
    expect(screen.getByText(/Points still to earn: 60\./)).toBeTruthy();
    await user().press(screen.getByRole("radio", { name: "Saving energy" }));
    await user().type(screen.getByLabelText("What you did"), "ZZ Lamps");
    await user().type(screen.getByLabelText("Last day of it"), "2026-10-12");
    await user().type(screen.getByLabelText("Points asked"), "10");
    await user().press(screen.getByRole("button", { name: "Send the claim" }));
    await waitFor(() => expect(sent).toHaveBeenCalledWith({ kind: "ENERGY", title: "ZZ Lamps", onDay: "2026-10-12", hours: null, asked: 10, teacherMembershipId: "czzteacher10000000000000" }));
    expect(await screen.findByText("Sent. You will be told the answer.")).toBeTruthy();
  });

  it("one refused shows the note and is sent again on its own row; a programme that asks for none says so", async () => {
    const sent = jest.fn();
    await mountStaff(<StudentPointsScreen />, "STUDENT", { "GET /api/v1/student/points": () => json(mine({ target: null, entrySaid: false, items: [claim({ status: "REFUSED", decisionNote: "ZZ no proof" })] })), "POST /api/v1/student/points": ({ init }: { init: RequestInit }) => { sent(JSON.parse(String(init.body))); return json({ id: "czzpoint1000000000000000", changed: true }); } }, signed("STUDENT"));
    expect(await screen.findByText("Answer: ZZ no proof")).toBeTruthy();
    expect(screen.getByText(/which is not recorded yet/)).toBeTruthy();
    await user().press(screen.getByRole("button", { name: "Send it again" }));
    await user().press(screen.getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(sent).toHaveBeenCalledWith(expect.objectContaining({ id: "czzpoint1000000000000000", title: "ZZ Village tank", asked: 20 })));
  });

  it("a programme the policy is not for: no form", async () => {
    await mountStaff(<StudentPointsScreen />, "STUDENT", { "GET /api/v1/student/points": () => json(mine({ applies: false, target: null, hours: null, teachers: [] })) }, signed("STUDENT"));
    expect(await screen.findByText("Not asked of your programme")).toBeTruthy();
    expect(screen.queryByText("Claim points")).toBeNull();
  });

  it("the teacher gives fewer points with a note", async () => {
    const sent = jest.fn();
    const rows = { items: [{ ...claim(), studentMembershipId: "czzstudent10000000000000", studentName: "ZZ Ishaan", studentCode: "ZZ01", programmeCode: "BTECH", mayDecide: true, version: "2026-10-20T06:30:00.000Z" }], total: 1, page: 1, pageSize: 25 };
    await mountStaff(<PointsDeskScreen />, "FACULTY", { "GET /api/v1/academics/points": () => json(rows), "POST /api/v1/academics/points/decide": ({ init }: { init: RequestInit }) => { sent(JSON.parse(String(init.body))); return json({ changed: true }); } }, signed("FACULTY"));
    const box = await screen.findByLabelText("Points given");
    await user().clear(box);
    await user().type(box, "15");
    await user().type(screen.getByLabelText("Note to the student"), "ZZ 60 hours are shown");
    await user().press(screen.getByRole("button", { name: "Approve the claim of ZZ Ishaan" }));
    await waitFor(() => expect(sent).toHaveBeenCalledWith({ id: "czzpoint1000000000000000", version: "2026-10-20T06:30:00.000Z", status: "APPROVED", given: 15, note: "ZZ 60 hours are shown" }));
    expect(await screen.findByText("Saved. The student has been told.")).toBeTruthy();
  });
});
