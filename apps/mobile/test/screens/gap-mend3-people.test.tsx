/**
 * Mends of the joined second wave, "people", on the phone: a round of the anti-ragging squad whose note is not the
 * reader's (private1), and a class of one of the newer kinds, which comes in its own field (upgrade1).
 */
import { screen, userEvent } from "@testing-library/react-native";
import { FacultyHomeScreen } from "@/screens/academics/faculty";
import { LectureScreen } from "@/screens/academics/lecture";
import { SquadRoundsScreen } from "@/screens/hostel/squad";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

const id = (tag: string) => `c${tag.padEnd(24, "0")}`;
const college = (role: "WARDEN" | "ADMIN" | "FACULTY", modules: string[]) => ({ me: { ...me(role), modules, institutionKind: "COLLEGE" } });

describe("a round whose note is for others", () => {
  const READERS = "The note on a round is read by the office, the principal, the anti-ragging committee and whoever wrote it.";
  const round = { id: id("zzround"), hostelId: id("zzhostel"), hostelName: "ZZ Hill house", at: "2026-12-23T16:00:00.000Z", members: "ZZ Squad", flagged: true };

  it.each([["without a note", {}], ["with an empty one", { note: "" }]])("is drawn for the warden %s, with the line that says who reads it", async (_, note) => {
    await mountStaff(<SquadRoundsScreen />, "WARDEN", { "GET /api/v1/hostel/squad-rounds": () => json({ items: [{ ...round, ...note }], total: 1 }) }, college("WARDEN", ["HOSTEL"]));
    expect(await screen.findByText(/ZZ Hill house/)).toBeTruthy();
    expect(screen.getByText(/ZZ Squad/)).toBeTruthy();
    expect(screen.getByText(READERS)).toBeTruthy();
  });

  it("shows the office the note, and no such line", async () => {
    await mountStaff(<SquadRoundsScreen />, "ADMIN", { "GET /api/v1/hostel/squad-rounds": () => json({ items: [{ ...round, note: "ZZ seniors at the door" }], total: 1 }) }, college("ADMIN", ["HOSTEL"]));
    expect(await screen.findByText(/ZZ seniors at the door/)).toBeTruthy();
    expect(screen.queryByText(READERS)).toBeNull();
  });
});

describe("a class of a newer kind", () => {
  const LECTURE = id("zzlecture1");
  const row = { lectureId: LECTURE, offeringId: id("zzoffering1"), dateKey: "2026-10-05", startMinute: 540, endMinute: 590, kind: "TUTORIAL", exactKind: "SEMINAR", courseCode: "PHY101", courseName: "ZZ Mechanics", divisionName: null, roomName: null, registered: 1, marked: 0, substitute: false };

  it("is shown by its own name, and by the kind beside it when a later server names one this phone does not know", async () => {
    const term = { id: id("zzterm1"), name: "ZZ Odd term", academicYear: "2026–27", startsOn: "2026-07-15", endsOn: "2026-11-30", registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-10-31", registrationOpen: true };
    const lectures = [row, { ...row, lectureId: id("zzlecture2"), exactKind: "ZZ_LATER" }];
    const home = { name: "ZZ Neha", departmentName: "ZZ Physics", term, today: { dateKey: "2026-10-05", closed: false, lectures }, offerings: [], hours: 10, settings: { loadMinHours: 4, loadMaxHours: 18, studentsPerFaculty: 20, menteesPerMentor: 20 }, mentoringGroups: 0, toModerate: [] };
    await mountStaff(<FacultyHomeScreen />, "FACULTY", { "GET /api/v1/academics/faculty-home": () => json(home) }, college("FACULTY", ["ACADEMICS"]));
    expect(await screen.findByText(/Seminar/)).toBeTruthy();
    expect(screen.getAllByText(/Tutorial/).length).toBe(1);
  });

  it("is what the topic of the class is saved with", async () => {
    const sheet = { lecture: row, threshold: 75, entries: [{ studentMembershipId: id("zzs1"), name: "ZZ Asha", rollNumber: 1, status: null, percent: 90 }], canMark: true, cancelled: false, canCancel: true, canWriteTopic: true };
    const { calls } = await mountStaff(<LectureScreen lectureId={LECTURE} />, "FACULTY", { [`GET /api/v1/academics/lectures/${LECTURE}`]: () => json(sheet), [`POST /api/v1/academics/lectures/${LECTURE}/attendance`]: () => json({ lectureId: LECTURE, present: 1, absent: 0, late: 0, replay: false, noticesSent: 0 }) }, college("FACULTY", ["ACADEMICS"]));
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Topic taught"), "Friction");
    await user.press(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("The lecture is marked.");
    expect((calls().find((c) => c.line.startsWith("POST"))?.body as { taught: unknown }).taught).toEqual({ topic: "Friction", classKind: "SEMINAR", was: { topic: null, classKind: "SEMINAR" } });
  });
});
