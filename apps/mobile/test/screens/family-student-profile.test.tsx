import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import * as Sharing from "expo-sharing";
import { bodyOf, calls, ME_STUDENT, mockRouter, pending, refused, renderFamily, press } from "./family-helpers";
import { WordsPlace } from "@/lib/i18n";
import { StudentProfile } from "@/screens/family/student-profile";

const PROFILE = {
  name: "ZZ Pupil Full",
  preferredName: null,
  bio: null,
  avatarKey: null,
  birthdate: "2015-03-04",
  birthdateEditable: false,
  birthdateLock: { reason: "STUDENT", college: false, afterCheck: false },
  handle: "zz.pupil",
  studentCode: "ZZ-007",
  schoolName: "ZZ School",
  className: "ZZ 5A",
  previousSchools: [{ id: "r1", schoolName: "ZZ Old School", gradeLevel: "4", joinedAt: "2023-06-01T00:00:00.000Z", leftAt: "2025-03-31T00:00:00.000Z", reason: "Moved house", attendancePercent: 92, reportCardCount: 2 }],
  practice: { topicsPractised: 4, topicsCompleted: 1 },
  competitions: [{ id: "ce1", title: "ZZ Maths Olympiad", status: "RESULTS", rank: 3 }],
  badges: [
    { id: "b1", labelKey: "practice.badgeWeek", descriptionKey: "practice.badgeWeekHint", earned: true, icon: "star" },
    { id: "b2", labelKey: "practice.badgeSolid", descriptionKey: "practice.badgeSolidHint", earned: false, progress: { current: 1, target: 3 }, icon: "medal" },
  ],
};
const PATH = "/api/v1/family/student/profile";

describe("the pupil's profile", () => {
  it("is loading while the profile is on its way", async () => {
    await renderFamily(<StudentProfile />, ME_STUDENT, { [PATH]: pending });
    expect(await screen.findByRole("progressbar")).toBeTruthy();
  });

  it("shows how the pupil looks and what they have done, and saves a preferred name", async () => {
    const { fetch } = await renderFamily(<StudentProfile />, ME_STUDENT, { [PATH]: (init) => (init?.method === "POST" ? { ok: true } : PROFILE) });
    expect(await screen.findByText("ZZ Old School")).toBeTruthy();
    expect(screen.getByText("ZZ School · ZZ 5A")).toBeTruthy();
    expect(screen.getByText("zz.pupil")).toBeTruthy();
    expect(screen.getByText("ZZ-007")).toBeTruthy();
    expect(screen.getByText(/2015 · Only your school's office can change your date of birth\.$/)).toBeTruthy();
    expect(screen.getByText("ZZ Maths Olympiad")).toBeTruthy();
    expect(screen.getByText("Placed 3")).toBeTruthy();
    expect(screen.getByLabelText("Topics tried: 4")).toBeTruthy();
    expect(screen.getByText("Here all week")).toBeTruthy();
    expect(screen.getByText("Badge earned")).toBeTruthy();
    expect(screen.getByText("1 / 3")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("What should we call you?"), "Pip");
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    await press(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(fetch, PATH).filter((c) => c.init?.method === "POST")).toHaveLength(1));
    expect(bodyOf(calls(fetch, PATH).find((c) => c.init?.method === "POST")!)).toEqual({ preferredName: "Pip", bio: "", avatarKey: "preset:fox-sunset" });
    expect(await screen.findByText("Saved")).toBeTruthy();
  });

  it("the date of birth is drawn with its sentences in place of a field, a dash where none is on record, and a save sends no date", async () => {
    const { fetch } = await renderFamily(<StudentProfile />, ME_STUDENT, { [PATH]: (init) => (init?.method === "POST" ? { ok: true } : { ...PROFILE, birthdate: null, birthdateLock: { reason: "STUDENT", college: false, afterCheck: true }, avatarKey: "preset:cat-mint" }) });
    expect(await screen.findByText("— · Your date of birth is not on your school's record. Ask your school's office to add it. Your school's office can do this once Shalaghar has checked your school.")).toBeTruthy();
    expect(screen.queryByLabelText("Date of birth")).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("What should we call you?"), "Pip");
    await press(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(fetch, PATH).filter((c) => c.init?.method === "POST")).toHaveLength(1));
    expect(bodyOf(calls(fetch, PATH).find((c) => c.init?.method === "POST")!)).toEqual({ preferredName: "Pip", bio: "", avatarKey: "preset:cat-mint" });
  });

  it("the grade left in at an earlier place is a school's, for a reader at a college too (a guard: a college calls a year of study a year)", async () => {
    await renderFamily(<WordsPlace college><StudentProfile /></WordsPlace>, ME_STUDENT, { [PATH]: () => PROFILE });
    expect(await screen.findByText(/^Grade 4 · /)).toBeTruthy();
  });

  it("an answer that gives no reason draws no sentence and no field (a guard)", async () => {
    await renderFamily(<StudentProfile />, ME_STUDENT, { [PATH]: () => ({ ...PROFILE, birthdateLock: undefined }) });
    expect(await screen.findByText("ZZ Old School")).toBeTruthy();
    expect(screen.queryByText(/Only your school's office/)).toBeNull();
    expect(screen.queryByLabelText("Date of birth")).toBeNull();
  });

  it("the avatar is drawn; the picker and practising are the app's own screens", async () => {
    await renderFamily(<StudentProfile />, ME_STUDENT, { [PATH]: () => ({ ...PROFILE, avatarKey: "preset:cat-mint" }) });
    expect(await screen.findByRole("image", { name: "ZZ Pupil Full" })).toBeTruthy();
    await press(screen.getByRole("button", { name: "Change my look" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/avatar");
    await press(screen.getByRole("button", { name: "Keep practising →" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/practice");
  });

  it("a refused save is an alert", async () => {
    await renderFamily(<StudentProfile />, ME_STUDENT, { [PATH]: (init) => (init?.method === "POST" ? refused(422, "ZZ too long")(init, new URL("http://api.test/")) : PROFILE) });
    await fireEvent.changeText(await screen.findByLabelText("A bit about you"), "ZZ drums");
    await press(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ZZ too long");
  });

  it("a refusal is an alert with a retry", async () => {
    await renderFamily(<StudentProfile />, ME_STUDENT, { [PATH]: refused(500, "ZZ broke") });
    expect(await screen.findByRole("alert")).toHaveTextContent("ZZ broke");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("downloads the pupil's own data as a JSON file to the share sheet", async () => {
    (Sharing.shareAsync as jest.Mock).mockClear();
    const doc = new TextEncoder().encode(JSON.stringify({ format: "relay-person-export" }));
    const { fetch } = await renderFamily(<StudentProfile />, ME_STUDENT, {
      [PATH]: () => PROFILE,
      "/api/v1/family/export": () => new Response(doc, { status: 200, headers: { "content-type": "application/json; charset=utf-8" } }),
    });
    expect(await screen.findByText("Download my data")).toBeTruthy();
    await press(screen.getByRole("button", { name: "Download" }));
    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalled());
    expect(calls(fetch, "/api/v1/family/export")).toHaveLength(1);
    expect(Sharing.shareAsync).toHaveBeenCalledWith(expect.stringMatching(/relay-export-ZZ Pupil Full-\d{4}-\d{2}-\d{2}\.json$/), expect.objectContaining({ mimeType: "application/json" }));
  });
});
