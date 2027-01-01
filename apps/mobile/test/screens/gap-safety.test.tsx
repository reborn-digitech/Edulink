import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { antiRaggingRegisterSchema, voiceSchema, type RoleCode } from "@edulink/contracts";
import { AntiRaggingScreen } from "@/screens/college/duties";
import { VoiceScreen } from "@/screens/iqac/voice";
import { FamilyHostelScreen } from "@/screens/hostel/family";
import { doctorLine } from "@/screens/hostel/doctor";
import { StudentAcademicsScreen } from "@/screens/academics/student";
import { dictionaryFor, translatorFor } from "@edulink/i18n";
import { json, me, mountStaff } from "./staff-harness";

jest.mock("expo-router", () => ({ useIsFocused: () => true, useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }), usePathname: () => "/", useLocalSearchParams: () => ({}) }));

/** The squad's rounds of every place, a fresher's senior and the doctor a hostel calls, on the phone (29 Dec 2026). */
const meAs = (role: RoleCode, extra: Record<string, unknown> = {}) => ({ ...me(role), modules: ["ACADEMICS", "IQAC"], institutionKind: "COLLEGE", timeZone: "Asia/Kolkata", ...extra });
const round = { id: "r1", hostelName: "", place: "CANTEEN", placeName: "", at: "2026-12-28T21:30:00.000Z", members: "ZZ Dr Medha", flagged: true, note: "ZZ two groups" };
const register = { today: "2026-12-29", hostelOn: false, committee: null, rounds: [round], roundsTotal: 1, complaints: [], summary: { rounds30: 1, flagged30: 1, open: 0, overdue: 0 }, log: { hostels: [], places: ["CAMPUS", "CANTEEN", "BUS_STOP", "PRIVATE_HOSTEL", "OTHER"], me: "ZZ Medha" } };

describe("the anti-ragging squad on the phone", () => {
  it("logs a round of a private hostel by its name, at a college with no hostel in the app", async () => {
    antiRaggingRegisterSchema.parse(register);
    const { calls } = await mountStaff(<AntiRaggingScreen />, "FACULTY", { "GET /api/v1/duties/anti-ragging": () => json(register), "POST /api/v1/duties/anti-ragging/rounds": () => json({ ...round, id: "r2" }) }, { me: meAs("FACULTY", { duties: ["ANTI_RAGGING_SQUAD"] }) });
    // Half past nine at night in London is the next day at the college.
    expect(await screen.findByText("The canteen · 29/12/2026")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Log a round" }));
    await fireEvent.press(screen.getByText("A private hostel"));
    const send = () => screen.getByRole("button", { name: "Log a round" });
    expect(send().props.accessibilityState?.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText("Name of the place"), "ZZ Lodge");
    await fireEvent.press(send());
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/duties/anti-ragging/rounds")?.body).toMatchObject({ place: "PRIVATE_HOSTEL", placeName: "ZZ Lodge", members: "ZZ Medha", flagged: false }));
    expect(await screen.findByText("The round is logged.")).toBeTruthy();
  });

  it("shows a member of the committee without the duty the rounds alone, and no way to log one", async () => {
    const { calls } = await mountStaff(<AntiRaggingScreen />, "LIBRARIAN", { "GET /api/v1/duties/anti-ragging/rounds": () => json({ items: [round], total: 1 }) }, { me: meAs("LIBRARIAN", { committeeSeats: ["ANTI_RAGGING"] }) });
    expect(await screen.findByText("ZZ Dr Medha · Something found · ZZ two groups")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Log a round" })).toBeNull();
    expect(calls().some((c) => c.line === "GET /api/v1/duties/anti-ragging")).toBe(false);
  });
});

describe("what a student reads", () => {
  it("names a fresher's senior, and nothing where nobody was given", async () => {
    const mine = { registration: { studentMembershipId: "czz000000000000000000pup1", name: "ZZ Asha", programme: { code: "BSCPHY", name: "ZZ BSc Physics", schemeName: "ZZ scheme", semester: 1, yearOfStudy: 1, divisionName: null, rollNumber: null, prn: null }, term: null, open: false, lateUntil: null, minCredits: 0, maxCredits: 0, chosenCredits: 0, offerings: [], exitPoints: [], creditsEarned: 0 }, today: [], week: { termId: null, termName: null, weekdays: [], periods: [], cells: [] }, attendance: [], condonations: [], marks: [], mentor: null };
    await mountStaff(<StudentAcademicsScreen />, "STUDENT", { "GET /api/v1/academics/mine": () => json({ ...mine, firstYear: { senior: "ZZ Tara", freshers: [] } }) }, { me: meAs("STUDENT") });
    expect(await screen.findByText("Your senior for the first year: ZZ Tara")).toBeTruthy();
    expect(screen.queryByText(/Freshers you guide/)).toBeNull();
  });

  it("shows a boarder the doctor the hostel calls", async () => {
    const doctor = { provider: "ZZ Clinic", distanceKm: 0, hours: "ZZ day and night", phone: "ZZ 020" };
    const id = "czz000000000000000000pup1";
    await mountStaff(<FamilyHostelScreen />, "STUDENT", { "GET /api/v1/family/hostel": () => json({ child: { membershipId: id, name: "ZZ Asha" }, allotment: { hostelName: "ZZ House", hostelKind: "MIXED", roomNumber: "101", floor: "1", bed: 1, fromDate: "2026-06-15", wardenName: null, doctor }, tonight: { dateKey: "2026-12-29", slot: "NIGHT", status: "NOT_TAKEN" }, leave: [], menuToday: [], canRequestLeave: true, canConsent: false }) }, { me: meAs("STUDENT", { modules: ["ACADEMICS", "HOSTEL"] }) });
    expect(await screen.findByText("When a boarder is ill: ZZ Clinic · on the campus · ZZ day and night · ZZ 020")).toBeTruthy();
    expect(doctorLine({ ...doctor, distanceKm: null, hours: "", phone: "" }, translatorFor(dictionaryFor("mr")))).toBe("वसतिगृहवासी आजारी पडल्यास: ZZ Clinic");
  });
});

describe("the first-years' survey on ragging", () => {
  it("stands on a first-year's page beside the others, says that nobody can act on one answer, and sends the answers", async () => {
    const survey = (id: string, kind: string, code: string, label: string) => ({ id, kind, title: `ZZ ${id}`, closesOn: "2027-01-08", answered: false, questions: [{ code, label }] });
    const body = { surveys: [survey("sss", "SSS", "Q1", "ZZ syllabus")], moreSurveys: [survey("two-weeks", "RAGGING", "RAG_FREE", "Nobody has ragged me.")], grievances: [], canFileGrievance: true };
    voiceSchema.parse(body);
    const { calls } = await mountStaff(<VoiceScreen />, "STUDENT", { "GET /api/v1/voice": () => json(body), "GET /api/v1/voice/cases": () => json({ items: [] }), "POST /api/v1/voice/surveys/two-weeks": () => json({ ok: true }) }, { me: meAs("STUDENT") });
    expect(await screen.findByText("Nobody has ragged me.")).toBeTruthy();
    expect(screen.getByText("ZZ sss")).toBeTruthy();
    expect(screen.getAllByText(/^Nobody can act on one answer/)).toHaveLength(1);
    await fireEvent.press(screen.getAllByText("Fully")[0]!);
    await fireEvent.press(screen.getAllByRole("button", { name: "Send my answers" })[0]!);
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/voice/surveys/two-weeks")?.body).toEqual({ answers: { RAG_FREE: 4 } }));
  });
});
