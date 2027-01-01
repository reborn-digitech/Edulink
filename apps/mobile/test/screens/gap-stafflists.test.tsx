import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { SupervisionScreen } from "@/screens/placement/supervision";
import { json, me, mountStaff } from "./staff-harness";

/** A08 (29 December 2026): the students of honours with research a teacher guides, below their internships and projects. */
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

const guide = (modules: string[]) => ({ me: { ...me("FACULTY"), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role: "FACULTY" as const }], modules, institutionKind: "COLLEGE" } }) as never;
const student = { trackId: "clxtrack000000000000000001", studentName: "ZZ Asha", studentCode: "ZA1", left: false, programmeCode: "BSC", name: "ZZ Fluid Flow", registeredOn: "2026-07-21", semester: 7, status: "ACTIVE", finishedOn: null };
const GUIDED = "GET /api/v1/academics/tracks/guided";
const placement = {
  "GET /api/v1/placement/internships": () => json({ internships: [], creditsTotal: null, rule: { creditsMin: 14, creditsMax: 20, hoursMin: 600, hoursMax: 700, windows: [2] }, ruleKinds: [], canDecide: false }),
  "GET /api/v1/placement/projects": () => json({ projects: [] }),
};
const LINE = /ZA1 · BSC · ZZ Fluid Flow · On it since .*2026 · Now in semester 7 · Under way/;

describe("A08: the research students a teacher guides", () => {
  it("stand with their day, semester and stage", async () => {
    await mountStaff(<SupervisionScreen />, "FACULTY", { ...placement, [GUIDED]: () => json({ students: [student] }) }, guide(["ACADEMICS", "PLACEMENT"]));
    expect(await screen.findByText("Research students you guide: 1")).toBeTruthy();
    expect(screen.getByText(LINE)).toBeTruthy();
  });

  it("are read with the placement module off too, and a teacher who guides nobody is told the module is off", async () => {
    await mountStaff(<SupervisionScreen />, "FACULTY", { [GUIDED]: () => json({ students: [student] }) }, guide(["ACADEMICS"]));
    expect(await screen.findByText(LINE)).toBeTruthy();
    await screen.unmount();
    const { calls } = await mountStaff(<SupervisionScreen />, "FACULTY", { [GUIDED]: () => json({ students: [] }) }, guide(["ACADEMICS"]));
    await waitFor(() => expect(calls().some((c) => c.line === GUIDED)).toBe(true));
    expect(await screen.findByText(/is not switched on/)).toBeTruthy();
    expect(screen.queryByText(/Research students/)).toBeNull();
  });

  it("a list that did not load says so and is asked again", async () => {
    let ask = 0;
    await mountStaff(<SupervisionScreen />, "FACULTY", { [GUIDED]: () => ((ask += 1) === 1 ? json({ error: "ZZ busy", code: "INTERNAL" }, 500) : json({ students: [student] })) }, guide(["ACADEMICS"]));
    await fireEvent.press(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText(LINE)).toBeTruthy();
  });
});
