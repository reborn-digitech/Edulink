import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "@/components";
import { PracticalsScreen } from "@/screens/college/duty-desks";
import { MootCourtsScreen } from "@/screens/college/moot-courts";
import { todayKey } from "@/screens/teacher/support";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

/** The desks of single streams on the phone (gap review of 22 December 2026): EXTRA-K01's form and EXTRA-K04's removal. */
const id = (s: string) => `c${s.padEnd(24, "0")}`;
const as = (streams: string[]) => ({ ...me("FACULTY"), modules: ["ACADEMICS"], institutionKind: "COLLEGE", streams });

describe("EXTRA-K01: the form opens with what is saved for the number", () => {
  const row = (n: number, over: Record<string, unknown>) => ({ id: id(`rec${n}`), studentMembershipId: id(`stu${n}`), studentName: `ZZ S${n}`, experimentNo: 3, title: "ZZ Pendulum", performedOn: "2026-09-28", marks: 14, signed: false, signedByName: null, signedAt: null, ...over });
  const sheet = {
    offerings: [{ offeringId: id("off1"), courseCode: "PHY101", courseName: "ZZ Optics", divisionName: null, facultyName: null, practicalHours: 2, mine: true }],
    offeringId: id("off1"),
    students: [1, 2, 3].map((n) => ({ studentMembershipId: id(`stu${n}`), name: `ZZ S${n}`, rollNumber: n, batchName: null })),
    records: [row(1, {}), row(2, { signed: true, signedByName: "ZZ Neha", signedAt: "2026-09-29T10:00:00.000Z" })],
    canWrite: true,
    canSign: false,
  };

  it("keeps batch A's mark and day while batch B is recorded, and leaves a signed student out", async () => {
    const { calls } = await mountStaff(<ToastProvider><PracticalsScreen /></ToastProvider>, "FACULTY", { "GET /api/v1/stream-records/practicals": () => json(sheet), "POST /api/v1/stream-records/practicals": () => json({ count: 2 }) }, { me: as(["SCIENCE"]) });
    await fireEvent.changeText(await screen.findByLabelText("Experiment number"), "3");
    expect(screen.getByLabelText("Experiment").props.value).toBe("ZZ Pendulum");
    expect(screen.getByLabelText("Marks for ZZ S1").props.value).toBe("14");
    expect(screen.queryByLabelText("Marks for ZZ S2")).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Marks for ZZ S3"), "9");
    await fireEvent.press(screen.getByRole("button", { name: "Record the experiment" }));
    await waitFor(() =>
      expect(calls().find((c) => c.line === "POST /api/v1/stream-records/practicals")?.body).toEqual({
        offeringId: id("off1"),
        experimentNo: 3,
        title: "ZZ Pendulum",
        performedOn: todayKey(),
        entries: [
          // What the card was drawn with goes along, so that a colleague's entry made meanwhile is not written over.
          { studentMembershipId: id("stu1"), marks: 14, performedOn: "2026-09-28", was: { marks: 14, performedOn: "2026-09-28", title: "ZZ Pendulum" } },
          { studentMembershipId: id("stu3"), marks: 9, was: null },
        ],
      }),
    );
  });
});

describe("EXTRA-K04: a moot entered twice", () => {
  it("is removed after one more question", async () => {
    const PATH = "/api/v1/stream-records/moot-courts";
    const moot = { id: id("moot1"), name: "ZZ Moot", at: "2026-09-20", kind: "INTER", teams: [], result: "", judgeNotes: "", canEdit: true, frozen: false };
    const { calls } = await mountStaff(<ToastProvider><MootCourtsScreen /></ToastProvider>, "FACULTY", { [`GET ${PATH}`]: () => json({ offered: true, canEdit: true, items: [moot, { ...moot, id: id("moot2"), name: "ZZ Filed", canEdit: false, frozen: true }], students: [] }), [`POST ${PATH}/${id("moot1")}/remove`]: () => json({ id: id("moot1") }) }, { me: as(["LAW"]) });
    await fireEvent.press(await screen.findByRole("button", { name: "Remove ZZ Moot" }));
    expect(screen.queryByRole("button", { name: "Remove ZZ Filed" })).toBeNull();
    expect(calls().some((c) => c.line.endsWith("/remove"))).toBe(false);
    await fireEvent.press(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(calls().some((c) => c.line === `POST ${PATH}/${id("moot1")}/remove`)).toBe(true));
    expect(await screen.findByText("The moot court is removed.")).toBeTruthy();
  });
});
