import { screen, userEvent } from "@testing-library/react-native";
import type { RoleCode } from "@edulink/contracts";
import { LibraryDesk } from "@/screens/library/desk";
import { EResourcesScreen } from "@/screens/library/e-resources";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

/** A college's library on the phone (29 December 2026; CAMPUS-04, CAMPUS-29): what the web's desk says, at the shelf. */
const atCollege = (role: RoleCode) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules: ["LIBRARY"], institutionKind: "COLLEGE" });
const stock = (more: object) => ({ startedAt: null, total: 300, seen: 0, unseen: [], last: null, missing: 0, ...more });
const mount = (body: object) => mountStaff(<LibraryDesk />, "LIBRARIAN", { "GET /api/v1/library/stocktake": () => json(body) }, { me: atCollege("LIBRARIAN") });

it("says how many copies are missing now", async () => {
  await mount(stock({ missing: 43 }));
  await userEvent.setup().press(await screen.findByRole("radio", { name: "Stock-take" }));
  expect(await screen.findByText("43 copies are missing now.")).toBeTruthy();
});

it("says before a stock-take ends that it marks the rest missing, and that the list is cut", async () => {
  await mount(stock({ startedAt: "2026-12-29T04:30:00.000Z", unseen: [{ accession: "ZZ-1", title: "ZZ Rivers", rack: "", status: "AVAILABLE" }] }));
  await userEvent.setup().press(await screen.findByRole("radio", { name: "Stock-take" }));
  expect(await screen.findByText(/^Finishing marks every copy not seen/)).toBeTruthy();
  expect(screen.getByText("The first 1 of 300 are listed. Finish the stock-take to get every one of them.")).toBeTruthy();
});

it("says to the desk that a membership has ended, and nothing of it where none is sent", async () => {
  const membership = { memberNumber: "ZZ-1", validFrom: "2025-01-01", validUntil: "2025-12-31", costPaise: null, standing: "ENDED", before: [], version: "v" };
  const e = (id: string, name: string, more = {}) => ({ id: `czz00000000000000000ere${id}`, name, url: "https://example.org/", kind: "DELNET", clicks: 2, active: true, ...more });
  await mountStaff(<EResourcesScreen />, "LIBRARIAN", { "GET /api/v1/library/eresources": () => json({ items: [e("a", "ZZ One", { membership }), e("b", "ZZ Two")] }), "GET /api/v1/library/college-settings": () => json({ facultyLimit: 1, facultyLoanDays: 1, collegeStudentLimit: 1, collegeStudentLoanDays: 1, bookBankExtra: 0 }) }, { me: atCollege("LIBRARIAN") });
  expect(await screen.findByText(/ended on 31/)).toBeTruthy();
  expect(screen.getAllByText(/ended on/)).toHaveLength(1);
});
