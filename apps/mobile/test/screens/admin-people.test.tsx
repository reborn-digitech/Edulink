import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { People } from "@/screens/staff/people";
import { gated, json, mountStaff, refused } from "./staff-harness";

/** The screen's empty state has a door into the app's own tabs; the router is the harness's, so a test can read where it went. */
// The route's parameters stand in for expo-router's: setParams merges into them, as expo-router does, an undefined value
// staying under its key; a link sets them; and a screen that reads them is drawn again, as, by reading, expo-router gives
// a tab that is already open new parameters on a push.
const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  params: {} as Record<string, string | undefined>,
  listeners: new Set<() => void>(),
  setParams: jest.fn((next: Record<string, string | undefined>): void => {
    mockRouter.params = { ...mockRouter.params, ...next };
    for (const listener of mockRouter.listeners) listener();
  }),
  link(next: Record<string, string>): void {
    mockRouter.params = { ...next };
    for (const listener of mockRouter.listeners) listener();
  },
};
jest.mock("expo-router", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => {
      const [, redraw] = React.useReducer((n: number) => n + 1, 0);
      React.useEffect(() => {
        mockRouter.listeners.add(redraw);
        return () => void mockRouter.listeners.delete(redraw);
      }, []);
      return mockRouter.params;
    },
  };
});

const person = (membershipId: string, role: string, name: string, extra: Record<string, unknown> = {}) => ({
  membershipId, role, status: "ACTIVE", name, preferredName: null, email: `${membershipId}@zz.test`, avatarKey: null, birthdateKey: null, studentCode: null, title: null, subjects: [], joinedAt: "2026-06-01T00:00:00.000Z", leftAt: null, suspendedAt: null, suspendedReason: null, enrolledIn: [], teaches: [], staffRecord: null, schoolRecord: null, scheduledDeparture: null, pendingParentInvites: [], ...extra,
});
const DIRECTORY = {
  members: [person("m2", "TEACHER", "ZZ Teacher", { teaches: ["ZZ Class A"] }), person("m7", "STUDENT", "ZZ Pupil", { studentCode: "ZZ-007", enrolledIn: ["ZZ Class A"], email: null })],
  total: 2, page: 1, pages: 1, pageSize: 50,
  classes: [{ id: "c1", name: "ZZ Class A" }],
  roleCounts: [{ role: "TEACHER", count: 1 }, { role: "STUDENT", count: 1 }],
  suspendedCount: 0, leftCount: 1,
  filters: { q: "", role: null, status: "ACTIVE", classId: null, sort: "name" },
};
const EMPTY = { ...DIRECTORY, members: [], total: 0, roleCounts: [] };

beforeEach(() => mockRouter.push.mockClear());

describe("people for the office", () => {
  it("the directory loads with counts, rows, and a search that asks the API", async () => {
    const gate = gated();
    const { calls } = await mountStaff(<People />, "ADMIN", { "GET /api/v1/admin/people": gate.answer });
    expect(screen.getByRole("progressbar")).toBeTruthy();
    gate.open(() => json(DIRECTORY));
    await screen.findByText("ZZ Teacher");
    expect(screen.getByText("1 Teacher · 1 Student")).toBeTruthy();
    expect(screen.getByText("Teacher · m2@zz.test · ZZ Class A")).toBeTruthy();
    expect(screen.getByText("Student · No email · ZZ Class A")).toBeTruthy();
    expect(screen.getByText("ZZ-007")).toBeTruthy();
    expect(calls().some((c) => c.line === "GET /api/v1/admin/people?status=ACTIVE&page=1")).toBe(true);
    // Every row opens the person: who they are, and whether they have left or are leaving, go with it.
    await fireEvent.press(screen.getByRole("button", { name: "ZZ Pupil, Student · No email · ZZ Class A" }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/person", params: { membershipId: "m7", name: "ZZ Pupil", role: "STUDENT", left: "", leavingOn: "", status: "ACTIVE", birthdate: "", subjects: "" } });
    await fireEvent.press(screen.getByRole("button", { name: /^ZZ Teacher,/ }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/person", params: { membershipId: "m2", name: "ZZ Teacher", role: "TEACHER", left: "", leavingOn: "", status: "ACTIVE", birthdate: "", subjects: "" } });
    await fireEvent.changeText(screen.getByLabelText("Search the directory"), "pupil");
    await fireEvent(screen.getByLabelText("Search the directory"), "submitEditing");
    await fireEvent.press(screen.getByRole("radio", { name: "Students" }));
    await waitFor(() => expect(calls().some((c) => c.line === "GET /api/v1/admin/people?q=pupil&role=STUDENT&status=ACTIVE&page=1")).toBe(true));
  });

  it("opened by a notice's link at one member, asks the door for that member's row and shows it", async () => {
    mockRouter.params = { member: "m7" };
    try {
      const { calls } = await mountStaff(<People />, "ADMIN", { "GET /api/v1/admin/people": () => json({ ...DIRECTORY, members: [DIRECTORY.members[1]], total: 1 }) });
      expect(await screen.findByText("ZZ Pupil")).toBeTruthy();
      expect(screen.queryByText("ZZ Teacher")).toBeNull();
      expect(calls().some((c) => c.line === "GET /api/v1/admin/people?member=m7&status=ACTIVE&page=1")).toBe(true);
    } finally {
      mockRouter.params = {};
    }
  });

  it("opened at one member, a chip pressed asks the door without the member", async () => {
    mockRouter.params = { member: "m7" };
    try {
      const { calls } = await mountStaff(<People />, "ADMIN", { "GET /api/v1/admin/people": () => json({ ...DIRECTORY, members: [DIRECTORY.members[1]], total: 1 }) });
      expect(await screen.findByText("ZZ Pupil")).toBeTruthy();
      await fireEvent.press(screen.getByRole("radio", { name: "Teachers" }));
      await waitFor(() => expect(calls().some((c) => c.line === "GET /api/v1/admin/people?role=TEACHER&status=ACTIVE&page=1")).toBe(true));
    } finally {
      mockRouter.params = {};
    }
  });

  it("opened at a member the list does not hold, it says that nobody matches, and Clear asks the door without the member", async () => {
    mockRouter.params = { member: "m9" };
    try {
      const { calls } = await mountStaff(<People />, "ADMIN", { "GET /api/v1/admin/people": () => json(EMPTY) });
      expect(await screen.findByText("Nobody matches those filters")).toBeTruthy();
      await fireEvent.press(screen.getByRole("button", { name: "Clear filters" }));
      await waitFor(() => expect(calls().some((c) => c.line === "GET /api/v1/admin/people?status=ACTIVE&page=1")).toBe(true));
    } finally {
      mockRouter.params = {};
    }
  });

  it("a link that names a member, taken with a chip pressed and the list on its second page, shows that member, asked alone, on page 1", async () => {
    try {
      // The door's answers: at one member its row on page 1 and no row on another page; otherwise the teacher, on two pages.
      const { calls } = await mountStaff(<People />, "ADMIN", {
        "GET /api/v1/admin/people": ({ url }) => {
          if (url.searchParams.get("member")) return json(url.searchParams.get("page") === "1" ? { ...DIRECTORY, members: [DIRECTORY.members[1]], total: 1, pages: 1 } : EMPTY);
          return json({ ...DIRECTORY, members: [DIRECTORY.members[0]], pages: 2 });
        },
      });
      expect(await screen.findByText("ZZ Teacher")).toBeTruthy();
      await fireEvent.press(screen.getByRole("radio", { name: "Teachers" }));
      await waitFor(() => expect(calls().some((c) => c.line === "GET /api/v1/admin/people?role=TEACHER&status=ACTIVE&page=1")).toBe(true));
      await fireEvent.press(screen.getByRole("button", { name: "Next" }));
      await waitFor(() => expect(calls().some((c) => c.line === "GET /api/v1/admin/people?role=TEACHER&status=ACTIVE&page=2")).toBe(true));
      await act(async () => mockRouter.link({ member: "m7" }));
      expect(await screen.findByText("ZZ Pupil")).toBeTruthy();
      expect(screen.queryByText("Nobody matches those filters")).toBeNull();
      expect(calls().filter((c) => c.line.includes("member=m7")).map((c) => c.line)).toEqual(["GET /api/v1/admin/people?member=m7&status=ACTIVE&page=1"]);
    } finally {
      mockRouter.params = {};
    }
  });

  it("the same link opened again after a chip was pressed opens the list at its member again", async () => {
    mockRouter.params = { member: "m7" };
    try {
      // The door's answers: the pupil's row at the member, the teacher's otherwise.
      const { calls } = await mountStaff(<People />, "ADMIN", {
        "GET /api/v1/admin/people": ({ url }) =>
          json(url.searchParams.get("member") === "m7" ? { ...DIRECTORY, members: [DIRECTORY.members[1]], total: 1 } : { ...DIRECTORY, members: [DIRECTORY.members[0]], total: 1 }),
      });
      expect(await screen.findByText("ZZ Pupil")).toBeTruthy();
      await fireEvent.press(screen.getByRole("radio", { name: "Teachers" }));
      await waitFor(() => expect(calls().some((c) => c.line === "GET /api/v1/admin/people?role=TEACHER&status=ACTIVE&page=1")).toBe(true));
      expect(await screen.findByText("ZZ Teacher")).toBeTruthy();
      expect(screen.queryByText("ZZ Pupil")).toBeNull();
      const before = calls().filter((c) => c.line === "GET /api/v1/admin/people?member=m7&status=ACTIVE&page=1").length;
      await act(async () => mockRouter.link({ member: "m7" }));
      expect(await screen.findByText("ZZ Pupil")).toBeTruthy();
      expect(screen.queryByText("ZZ Teacher")).toBeNull();
      // The harness's client holds nothing fresh, so the member it holds is asked of the door again.
      await waitFor(() => expect(calls().filter((c) => c.line === "GET /api/v1/admin/people?member=m7&status=ACTIVE&page=1").length).toBeGreaterThan(before));
    } finally {
      mockRouter.params = {};
    }
  });

  it("inviting people and admitting pupils are their own screens", async () => {
    await mountStaff(<People />, "ADMIN", { "GET /api/v1/admin/people": () => json(DIRECTORY) });
    await screen.findByText("ZZ Teacher");
    await fireEvent.press(screen.getByRole("button", { name: "Invite people" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/invites");
    await fireEvent.press(screen.getByRole("button", { name: "Admit pupils from a list" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/intake");
  });

  it("nobody yet offers the invitations; nobody matching offers to clear", async () => {
    await mountStaff(<People />, "ADMIN", { "GET /api/v1/admin/people": () => json(EMPTY) });
    expect(await screen.findByText("Nobody here yet")).toBeTruthy();
    const doors = screen.getAllByRole("button", { name: "Invite people" });
    await fireEvent.press(doors[doors.length - 1]!);
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/invites");
    await fireEvent.press(screen.getByRole("radio", { name: "Left (1)" }));
    expect(await screen.findByText("Nobody matches those filters")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("Nobody here yet")).toBeTruthy();
  });

  it("a principal's People is the staff roster", async () => {
    await mountStaff(<People />, "PRINCIPAL", { "GET /api/v1/admin/staff": () => json({ staff: [], total: 0, roleCounts: [], subjectOptions: [] }) });
    expect(await screen.findByText("No staff yet")).toBeTruthy();
    // An empty roster is the office's to fill; the head's door is a message to them.
    await fireEvent.press(screen.getByRole("button", { name: "Messages" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/messages");
  });

  it("a refusal is an alert with a retry", async () => {
    const { calls } = await mountStaff(<People />, "ADMIN", { "GET /api/v1/admin/people": refused("Not now.") });
    expect(await screen.findByRole("alert")).toHaveTextContent("Not now.");
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(calls().filter((c) => c.line.startsWith("GET /api/v1/admin/people")).length).toBe(2));
  });
});
