import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { SupervisionScreen } from "@/screens/placement/supervision";
import { json, me, mountStaff } from "./staff-harness";

/** RESEARCH-11 and RESEARCH-12 on the phone: a teacher's visits and days while the internship runs, and one that was cancelled. */
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

const college = { ...me("FACULTY"), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role: "FACULTY" }], modules: ["ACADEMICS", "PLACEMENT"], institutionKind: "COLLEGE" };
const internship = (over: Record<string, unknown> = {}) => ({ id: "i1", studentMembershipId: "m5", studentName: "ZZ Riya", companyName: "ZZ Zeta", kind: "INDUSTRY", from: "2026-07-01", to: "2026-08-15", hours: 240, credits: null, windowSemester: 4, supervisorName: "ZZ Sup", facultyMembershipId: "m1", facultyName: "ZZ Teacher", diary: [{ on: "2026-07-01", hours: 6, text: "ZZ one" }, { on: "2026-07-01", hours: 2, text: "ZZ two" }], hasReport: false, reportFileId: null, industryGrade: null, facultyVisitAt: null, vivaMarks: null, status: "APPROVED", needsDeclaration: false, hasDeclaration: false, declarationFileId: null, creditedAt: null, ...over });
const rule = { creditsMin: 14, creditsMax: 20, hoursMin: 600, hoursMax: 700, windows: [2, 4, 6] };
const doors = (item: unknown) => ({
  "GET /api/v1/placement/internships": () => json({ internships: [item], creditsTotal: null, rule, canDecide: false }),
  "GET /api/v1/placement/projects": () => json({ projects: [], canCreate: false }),
  "POST /api/v1/placement/internships/i1/evaluate": () => json(internship({ daysConfirmed: 30 })),
});

describe("RESEARCH-11 and RESEARCH-12: the supervising teacher's phone", () => {
  it("RESEARCH-11: a visit by phone and thirty days go with one press, before the report is in", async () => {
    const { calls } = await mountStaff(<SupervisionScreen />, "FACULTY", doors(internship({ kindNow: "ON_THE_JOB", city: "Pune", mode: "ON_SITE", stipendPaise: 800_000, host: { name: "ZZ Rao", role: "Works manager", phone: "9000000001", email: "" } })), { me: college });
    expect(await screen.findByText(/On-the-job training.*Pune.*₹8,000.*ZZ Rao, Works manager, 9000000001/)).toBeTruthy();
    // The marks wait for the report; the visit does not.
    expect(screen.queryByRole("button", { name: "Evaluate: ZZ Riya" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Visits and attendance: ZZ Riya" }));
    expect(screen.getByText("Different days in the diary: 1")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Day of the visit"), "2026-07-20");
    await fireEvent.press(screen.getByRole("radio", { name: "phone call" }));
    await fireEvent.changeText(screen.getByLabelText("What was seen"), "ZZ at the lathe");
    await fireEvent.changeText(screen.getByLabelText("Days of attendance confirmed"), "30");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls().find((c) => c.line.endsWith("/evaluate"))?.body).toEqual({ visit: { on: "2026-07-20", mode: "PHONE", note: "ZZ at the lathe" }, daysConfirmed: 30, was: { daysConfirmed: null } }));
    expect(await screen.findByText("The visit is recorded.")).toBeTruthy();
  });

  it("RESEARCH-11: a colleague's days that a refresh brings while others are typed are not taken for what was read", async () => {
    let first = internship({ daysConfirmed: 10 });
    const second = internship({ id: "i2", studentMembershipId: "m6", studentName: "ZZ Asha" });
    const { calls } = await mountStaff(<SupervisionScreen />, "FACULTY", { ...doors(first), "GET /api/v1/placement/internships": () => json({ internships: [first, second], creditsTotal: null, rule, canDecide: false }), "POST /api/v1/placement/internships/i2/evaluate": () => json(second) }, { me: college });
    await fireEvent.press(await screen.findByRole("button", { name: "Visits and attendance: ZZ Riya" }));
    await fireEvent.changeText(screen.getByLabelText("Days of attendance confirmed"), "11");
    // The other student's visit is saved, and the list comes again: the cell has confirmed fourteen days meanwhile.
    first = internship({ daysConfirmed: 14 });
    await fireEvent.press(screen.getByRole("button", { name: "Visits and attendance: ZZ Asha" }));
    await fireEvent.changeText(screen.getAllByLabelText("Day of the visit")[1]!, "2026-07-20");
    await fireEvent.press(screen.getAllByRole("button", { name: "Save" })[1]!);
    await waitFor(() => expect(calls().filter((c) => c.line === "GET /api/v1/placement/internships").length).toBeGreaterThan(1));
    await fireEvent.press(await screen.findByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls().find((c) => c.line.endsWith("/i1/evaluate"))?.body).toEqual({ daysConfirmed: 11, was: { daysConfirmed: 10 } }));
  });

  it("RESEARCH-11: a wrong visit is taken off, named by its place, its day and how it was made", async () => {
    const visits = [{ on: "2026-07-10", mode: "PHONE", note: "ZZ call" }, { on: "2026-07-12", mode: "ON_SITE", note: "" }];
    const { calls } = await mountStaff(<SupervisionScreen />, "FACULTY", doors(internship({ visits })), { me: college });
    await fireEvent.press(await screen.findByRole("button", { name: "Visits and attendance: ZZ Riya" }));
    await fireEvent.press(screen.getAllByRole("button", { name: /^Take off the visit of/ })[1]!);
    await waitFor(() => expect(calls().find((c) => c.line.endsWith("/evaluate"))?.body).toEqual({ removeVisit: { at: 1, on: "2026-07-12", mode: "ON_SITE" } }));
    expect(await screen.findByText("The visit is taken off.")).toBeTruthy();
  });

  it("RESEARCH-12: a cancelled internship says so with its reason, and asks for nothing more", async () => {
    await mountStaff(<SupervisionScreen />, "FACULTY", doors(internship({ status: "REFUSED", cancelledOn: "2026-07-25", cancelledReason: "ZZ The firm closed" })), { me: college });
    expect(await screen.findByText("Cancelled")).toBeTruthy();
    expect(screen.getByText(/ZZ The firm closed/)).toBeTruthy();
    expect(screen.queryByText("Refused")).toBeNull();
    expect(screen.queryByRole("button", { name: /Visits and attendance/ })).toBeNull();
  });
});
