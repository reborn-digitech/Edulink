/**
 * The warden's phone at a college (gap pass of 23 December 2026): a boarder who never came back opens the roll call
 * absent, with since when (EXTRA-C02), and a leave list that is cut says how many there are (EXTRA-C03).
 */
import { screen, userEvent } from "@testing-library/react-native";
import type { RoleCode } from "@edulink/contracts";
import { WardenHome } from "@/screens/hostel/warden";
import { __setOutboxStore, memoryOutbox } from "@/lib/outbox";
import { __stopOutboxRunner } from "@/lib/outbox-runner";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

const HOSTEL = "czz000000000000000hostel1";
const A1 = "czz00000000000000000allot1";
const A2 = "czz00000000000000000allot2";
const meHostel = { ...me("WARDEN" as RoleCode), modules: ["HOSTEL"] };
const hostels = { hostels: [{ id: HOSTEL, name: "ZZ Tilak House", kind: "MIXED", capacity: 9, wardenMembershipId: null, wardenName: null, messAttendance: false, beds: 4, occupied: 2, rooms: [] }], wardens: [], canManage: false, canAllot: true };
const sheet = {
  hostelId: HOSTEL,
  hostelName: "ZZ Tilak House",
  dateKey: "2026-09-15",
  slot: "NIGHT",
  taken: null,
  entries: [
    { allotmentId: A1, membershipId: "m-p1", name: "ZZ Meena", roomNumber: "101", bed: 1, status: "ABSENT", onLeave: false, overdueSince: "2026-09-14T16:00:00.000Z" },
    { allotmentId: A2, membershipId: "m-p2", name: "ZZ Bela", roomNumber: "101", bed: 2, status: "ON_LEAVE", onLeave: true },
  ],
};
const ask = { id: "czz00000000000000000leav1", allotmentId: A1, membershipId: "m-p1", name: "ZZ Meena", className: null, hostelName: "ZZ Tilak House", roomNumber: "101", kind: "HOME", fromAt: "2026-10-10T10:30:00.000Z", toAt: "2026-10-12T12:30:00.000Z", destination: "ZZ Pune", reason: "", status: "PENDING", requestedByName: "ZZ Meena", consentAt: null, consentByName: null, decidedAt: null, decidedByName: null, decisionNote: null, outAt: null, inAt: null, late: false, isMinor: false };

beforeEach(() => {
  __stopOutboxRunner();
  __setOutboxStore(memoryOutbox());
});

describe("the warden's phone at a college", () => {
  it("opens the roll call with the missing boarder absent and says since when, for her alone", async () => {
    const { calls } = await mountStaff(<WardenHome />, "WARDEN", { "GET /api/v1/hostel/hostels": () => json(hostels), "GET /api/v1/hostel/rollcall": () => json(sheet), "POST /api/v1/hostel/rollcall": () => json({ rollCallId: "r1", present: 0, onLeave: 1, absent: 1, replay: false }) }, { me: meHostel });
    expect(await screen.findAllByText(/^Was due back .* and has not been signed in\./)).toHaveLength(1);
    await userEvent.setup().press(screen.getByRole("button", { name: "Save the roll call" }));
    expect(await screen.findByText("Roll call saved: 0 present, 1 on leave, 1 absent.")).toBeTruthy();
    expect((calls().find((c) => c.line === "POST /api/v1/hostel/rollcall")?.body as { entries: unknown[] }).entries).toEqual([
      { allotmentId: A1, status: "ABSENT" },
      { allotmentId: A2, status: "ON_LEAVE" },
    ]);
  });

  it("says when the leave list is cut", async () => {
    await mountStaff(<WardenHome />, "WARDEN", { "GET /api/v1/hostel/hostels": () => json(hostels), "GET /api/v1/hostel/rollcall": () => json(sheet), "GET /api/v1/hostel/leave": () => json({ items: [ask], total: 512 }) }, { me: meHostel });
    await userEvent.setup().press(await screen.findByRole("radio", { name: "Leave" }));
    expect(await screen.findByText("Only the 1 latest of 512 are listed.")).toBeTruthy();
  });

  it.each([{ items: [ask], total: 1 }, { items: [ask] }])("prints no count for a whole list (%#)", async (list) => {
    await mountStaff(<WardenHome />, "WARDEN", { "GET /api/v1/hostel/hostels": () => json(hostels), "GET /api/v1/hostel/rollcall": () => json(sheet), "GET /api/v1/hostel/leave": () => json(list) }, { me: meHostel });
    await userEvent.setup().press(await screen.findByRole("radio", { name: "Leave" }));
    expect(await screen.findByText("ZZ Meena · Home")).toBeTruthy();
    expect(screen.queryByText(/latest of/)).toBeNull();
  });
});
