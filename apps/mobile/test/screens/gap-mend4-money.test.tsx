import { screen, userEvent } from "@testing-library/react-native";
import { EResourcesScreen } from "@/screens/library/e-resources";
import { LibraryDesk } from "@/screens/library/desk";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

const college = { ...me("LIBRARIAN"), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role: "LIBRARIAN" as const }], modules: ["ACADEMICS", "LIBRARY"], institutionKind: "COLLEGE" };

describe("the library's desk on the phone (30 December 2026)", () => {
  it("a membership renewed ahead still runs, and one with a gap says when it starts again", async () => {
    const item = (n: number, runs: object) => ({ id: `czz00000000000000000eres${n}`, name: `ZZ Paper ${n}`, url: "https://example.org/", kind: "DATABASE", clicks: 0, active: true, membership: { memberNumber: null, validFrom: "2027-01-16", validUntil: "2027-12-31", costPaise: null, standing: "RUNNING", runs, before: [], version: "v" } });
    await mountStaff(<EResourcesScreen />, "LIBRARIAN", { "GET /api/v1/library/eresources": () => json({ items: [item(1, { until: "2027-01-15", renewedUntil: "2027-12-31", againFrom: null }), item(2, { until: "2026-12-31", renewedUntil: null, againFrom: "2027-01-16" })] }) }, { me: college });
    expect(await screen.findByText(/runs until 15\/01\/2027, renewed until 31\/12\/2027/)).toBeTruthy();
    expect(screen.getByText(/runs until 31\/12\/2026, starts again on 16\/01\/2027/)).toBeTruthy();
  });

  it("a copy marked seen that is not counted says why", async () => {
    const state = { startedAt: "2026-12-30T04:00:00.000Z", total: 30, seen: 1, unseen: [] };
    await mountStaff(<LibraryDesk />, "LIBRARIAN", {
      "GET /api/v1/library/stocktake": () => json(state),
      "POST /api/v1/library/stocktake/seen": () => json({ ...state, marked: { accession: "ZZ-7", notCounted: "LENT" } }),
    }, { me: college });
    const user = userEvent.setup();
    await user.press(await screen.findByRole("radio", { name: "Stock-take" }));
    await user.type(await screen.findByLabelText("Accession number"), "ZZ-7");
    await user.press(screen.getByRole("button", { name: "Mark seen" }));
    expect(await screen.findByText("ZZ-7 stands as lent, so it is not counted. Take it back at the desk: it then counts as seen.")).toBeTruthy();
    expect(screen.queryByText("ZZ-7 seen: 1 of 30.")).toBeNull();
  });
});
