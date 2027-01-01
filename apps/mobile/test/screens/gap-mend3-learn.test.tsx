import { screen, userEvent, waitFor } from "@testing-library/react-native";
import { RegistrationScreen } from "@/screens/academics/registration";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

/** The mends of 29 December 2026: a core course is taken for no minor, and one passed already is not asked again. */
const MINOR = "czztrack10000000000000000";
const RESEARCH = "czztrack20000000000000000";
const signed = { me: { ...me("STUDENT"), modules: ["ACADEMICS"], institutionKind: "COLLEGE" } };
const term = { id: "czzterm10000000000000000", name: "ZZ Odd term", academicYear: "2026–27", startsOn: "2026-07-15", endsOn: "2026-11-30", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-10-31", registrationOpen: true };
const course = (id: string, over: object = {}) => ({ offeringId: `czz${id.padEnd(22, "0")}`, courseCode: `ZZ${id}`, courseName: `ZZ Course ${id}`, kind: "ELECTIVE", credits: 3, facultyName: null, divisionName: null, seatsLeft: null, chosen: true, required: false, ...over });
const view = (over: object = {}) => ({ studentMembershipId: "czzstudent10000000000000", name: "ZZ Ishaan", programme: { code: "BSCPHY", name: "ZZ BSc Physics", schemeName: "ZZ NEP", semester: 5, yearOfStudy: 3, divisionName: "ZZ FY A", rollNumber: 1, prn: null }, term, open: true, lateUntil: null, minCredits: 4, maxCredits: 26, chosenCredits: 6, creditsEarned: 0, exitPoints: [], offerings: [course("a", { kind: "CORE", openFrom: "ZZ BSc Physics", semester: 7 }), course("b")], tracks: [{ id: MINOR, kind: "MINOR", name: "ZZ Data Science" }], ...over });
const open = (v: object) => mountStaff(<RegistrationScreen />, "STUDENT", { "GET /api/v1/academics/registration": () => json(v), "POST /api/v1/academics/registration": () => json(v) }, signed);

describe("the registration on the phone, after the mends", () => {
  it("degree1: a minor is offered on the elective alone, not on the core course opened from another semester", async () => {
    await open(view());
    expect(await screen.findByText(/6 credits chosen/)).toBeTruthy();
    expect(screen.getAllByText("Minor in ZZ Data Science")).toHaveLength(1);
  });

  it("degree1: the research year is offered on the core course too, and the save says so", async () => {
    const { calls } = await open(view({ tracks: [{ id: MINOR, kind: "MINOR", name: "ZZ Data Science" }, { id: RESEARCH, kind: "HONOURS_RESEARCH", name: "ZZ Physics" }] }));
    expect(await screen.findAllByText("Honours with research in ZZ Physics")).toHaveLength(2);
    expect(screen.getAllByText("Minor in ZZ Data Science")).toHaveLength(1);
    const user = userEvent.setup();
    // The course opened from another semester is listed after the student's own.
    await user.press(screen.getAllByText("Honours with research in ZZ Physics")[1]!);
    await user.press(screen.getByRole("button", { name: "Save my registration" }));
    const sent = () => calls().find((x) => x.line.startsWith("POST /api/v1/academics/registration"));
    await waitFor(() => expect(sent()).toBeTruthy());
    expect((sent()!.body as { forTracks: unknown }).forTracks).toEqual([{ offeringId: view().offerings[0]!.offeringId, trackId: RESEARCH }]);
  });

  it("degree2: the courses passed already are named, and one still registered on says that it may be left off", async () => {
    await open(view({ tracks: undefined, offerings: [course("a", { kind: "CORE", passed: true }), course("b")], passedAlready: [{ courseCode: "PHY101", courseName: "ZZ Mechanics" }] }));
    expect(await screen.findByText("Passed already, so not asked again: PHY101 ZZ Mechanics. Their credits are taken off the least you must choose.")).toBeTruthy();
    expect(screen.getByText(/You have passed this course already\. You may leave it off\./)).toBeTruthy();
    await userEvent.setup().press(screen.getByRole("switch", { name: /ZZ Course a/ }));
    expect(await screen.findByText(/3 credits chosen/)).toBeTruthy();
  });

  it("degree2: once registration has closed nobody is told that a passed course may be left off, unless it may be given up", async () => {
    await open(view({ open: false, tracks: undefined, offerings: [course("a", { kind: "CORE", passed: true }), course("b", { passed: true, mayWithdraw: true })] }));
    expect(await screen.findAllByText(/You may leave it off\./)).toHaveLength(1);
  });
});
