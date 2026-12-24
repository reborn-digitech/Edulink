import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { TpoDriveScreen } from "@/screens/placement/tpo-drive";
import { PlacementTableScreen } from "@/screens/placement/analytics";
import { json, me, mountStaff } from "./staff-harness";

/** RESEARCH-01 on the placement officer's phone: an offer says what it is for, also after the drive is closed. */
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, usePathname: () => "/", useLocalSearchParams: () => mockRouter.params }));

const iso = "2026-10-04T05:00:00.000Z";
const college = { ...me("TPO"), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role: "TPO" }], modules: ["ACADEMICS", "PLACEMENT"], institutionKind: "COLLEGE" };
const offer = { id: "o1", driveId: "d1", driveTitle: "ZZ Summer", companyName: "ZZ Zeta", studentMembershipId: "m1", studentName: "ZZ Riya", packageRupees: 120_000, hasLetter: false, letterFileId: null, acceptedAt: iso, declinedAt: null, joinedAt: null, dreamException: false, createdAt: iso, kind: null as string | null };
const applicant = (over: Record<string, unknown> = {}) => ({ id: "a1", driveId: "d1", studentMembershipId: "m1", studentName: "ZZ Riya", schoolName: "ZZ Vidya College", appliedAt: iso, consentAt: iso, status: "SHORTLISTED", round: null, record: { cgpa: 7.5, liveBacklogs: 0, attendancePct: 80, programmeId: "p1", programmeName: "ZZ BE", batchYear: 2027 }, skills: [], results: [], offer: null, ...over });
const drive = (over: Record<string, unknown> = {}) => ({ id: "d1", title: "ZZ Summer", companyId: "c1", companyName: "ZZ Zeta", companyVerified: true, kind: "ON_CAMPUS", status: "OFFERS", packageMinRupees: 0, packageMaxRupees: 600_000, hostName: "ZZ Vidya College", hosted: true, nextAt: null, applicants: 1, offers: 0, createdAt: iso, jd: "", bond: "", rounds: [], schedule: [], venues: "", rule: { cgpaMin: null, noLiveBacklogs: false, programmeIds: [], batchYear: null, genders: [] }, requirementId: null, poolSchools: [], eligibleCount: 1, invitedAt: null, closedAt: null, applications: [applicant()], recruiterRating: null, recruiterFeedback: null, canEdit: true, ...over });

describe("RESEARCH-01: what an offer is for, on the phone", () => {
  it("RESEARCH-01: an offer is recorded only once it says what it is for, and sends it", async () => {
    mockRouter.params = { driveId: "d1" };
    const { calls } = await mountStaff(<TpoDriveScreen />, "TPO", { "GET /api/v1/placement/drives/d1": () => json(drive()), "POST /api/v1/placement/drives/d1/offers": () => json({ ...offer, kind: "INTERNSHIP" }) }, { me: college });
    await fireEvent.press(await screen.findByRole("button", { name: "Record an offer: ZZ Riya" }));
    await fireEvent.changeText(screen.getByLabelText("Package (lakh a year)"), "1.2");
    await fireEvent.press(screen.getByRole("button", { name: "Record the offer" }));
    expect(calls().some((c) => c.line.endsWith("/offers"))).toBe(false);
    await fireEvent.press(screen.getByRole("radio", { name: "Internship" }));
    await fireEvent.press(screen.getByRole("button", { name: "Record the offer" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/placement/drives/d1/offers")?.body).toEqual({ studentMembershipId: "m1", packageRupees: 120_000, letterFileId: null, kind: "INTERNSHIP" }));
  });

  it("RESEARCH-01: an unmarked offer on a closed drive is marked with one press", async () => {
    mockRouter.params = { driveId: "d1" };
    const { calls } = await mountStaff(<TpoDriveScreen />, "TPO", { "GET /api/v1/placement/drives/d1": () => json(drive({ status: "CLOSED", canEdit: false, applications: [applicant({ status: "SELECTED", offer })] })), "POST /api/v1/placement/offers/o1/kind": () => json({ ...offer, kind: "INTERNSHIP" }) }, { me: college });
    expect(await screen.findByText("What the offer is for: not marked")).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Internship" }));
    await waitFor(() => expect(calls().find((c) => c.line === "POST /api/v1/placement/offers/o1/kind")?.body).toEqual({ kind: "INTERNSHIP" }));
    expect(await screen.findByText(/^Saved for ZZ Riya/)).toBeTruthy();
  });

  it("RESEARCH-01: where the server asks for the job's pay, the field opens with its question and the pay goes with the mark", async () => {
    mockRouter.params = { driveId: "d1" };
    const ask = "Give the job's yearly pay in lakh rupees, or 0 if it is not known yet.";
    const { calls } = await mountStaff(
      <TpoDriveScreen />,
      "TPO",
      {
        "GET /api/v1/placement/drives/d1": () => json(drive({ status: "CLOSED", canEdit: false, applications: [applicant({ status: "SELECTED", offer: { ...offer, kind: "INTERNSHIP" } })] })),
        "POST /api/v1/placement/offers/o1/kind": () => (calls().filter((c) => c.line.endsWith("/kind")).length < 2 ? json({ error: ask, code: "BAD_REQUEST", issues: { packageRupees: ask } }, 422) : json({ ...offer, kind: "JOB", packageRupees: 600_000 })),
      },
      { me: college },
    );
    await fireEvent.press(await screen.findByRole("radio", { name: "Job" }));
    expect(await screen.findByText(ask)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Package (lakh a year)"), "6");
    await fireEvent.press(screen.getByRole("button", { name: "Save what it is for" }));
    await waitFor(() => expect(calls().filter((c) => c.line.endsWith("/kind")).map((c) => c.body)).toEqual([{ kind: "JOB" }, { kind: "JOB", packageRupees: 600_000 }]));
    expect(await screen.findByText(/^Saved for ZZ Riya/)).toBeTruthy();
    expect(screen.queryByText(ask)).toBeNull();
  });

  it("RESEARCH-01 and RANK-11: the table says the internships, the unmarked offers and a line for each level and length", async () => {
    const level = (name: string, durationYears: number, medianSalaryRupees: number) => ({ level: name, durationYears, finalYear: 60, placed: 20, higherStudies: 0, medianSalaryRupees, internshipOffers: 0, unmarkedOffers: 0 });
    const table = { batchYear: 2026, finalYear: 90, placed: 40, higherStudies: 0, entrepreneurs: 0, placementIndex: 0.44, medianSalaryRupees: 360_000, offers: 40, byCompany: [], byProgramme: [], byCategory: [], bands: [], bySector: [], offersPerStudent: 1, unmarkedOffers: 2, internships: { offers: 4, students: 4 }, byLevel: [level("UG", 3, 240_000), level("PG", 2, 480_000)] };
    await mountStaff(<PlacementTableScreen />, "TPO", { "GET /api/v1/placement/analytics": () => json({ tables: [table], seasons: [] }) }, { me: college });
    expect(await screen.findByText("Internship offers, not counted as placed: 4. Students holding them: 4.")).toBeTruthy();
    expect(screen.getByText(/^Offers not marked as a job or an internship, and counted as placed: 2\./)).toBeTruthy();
    expect(screen.getByText("Undergraduate, length in years: 3")).toBeTruthy();
    expect(screen.getByText("₹4.8 lakh a year")).toBeTruthy();
  });

  it("a course of six months and one of twelve are two lines, each with its own length", async () => {
    const level = (more: object) => ({ level: "CERTIFICATE", durationYears: 1, finalYear: 10, placed: 0, higherStudies: 0, medianSalaryRupees: null, internshipOffers: 0, unmarkedOffers: 0, ...more });
    const table = { batchYear: 2026, finalYear: 20, placed: 0, higherStudies: 0, entrepreneurs: 0, placementIndex: 0, medianSalaryRupees: null, offers: 0, byCompany: [], byProgramme: [], byCategory: [], bands: [], bySector: [], offersPerStudent: null, byLevel: [level({ months: 6 }), level({})] };
    await mountStaff(<PlacementTableScreen />, "TPO", { "GET /api/v1/placement/analytics": () => json({ tables: [table], seasons: [] }) }, { me: college });
    expect(await screen.findByText("Certificate, length in months: 6")).toBeTruthy();
    expect(screen.getByText("Certificate, length in years: 1")).toBeTruthy();
  });
});
