import { screen } from "@testing-library/react-native";
import { FacultyRecordsScreen } from "@/screens/iqac/faculty-records";
import { json, me, mountStaff } from "./staff-harness";

/** The two facts of the engineering report on the phone's list of teachers (23 December 2026): the kind of master's degree and other duties. */
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), params: {} as Record<string, string> };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockRouter.params }));

const teacher = (name: string, more: object) => ({ membershipId: name, name, designation: "PROFESSOR", appointment: "REGULAR", highestQualification: "PG", netSetQualified: false, joinedOn: null, experienceYears: 2, experienceBeforeYears: 0, apiScoreInputs: { teaching: 0, research: 0, service: 0 }, panLast4: null, apaarFacultyId: null, departmentId: null, apiScore: 0, role: "FACULTY", fdps: 0, publications: 0, complete: true, ...more });

it("reads out yes, no and not said, and other duties only where there are any; a server that sends neither is read as before", async () => {
  const items = [teacher("ZZ Yes", { masterInEngineering: true, loadRelief: true }), teacher("ZZ No", { masterInEngineering: false, loadRelief: false }), teacher("ZZ Unsaid", { masterInEngineering: null, loadRelief: null }), teacher("ZZ Before", {})];
  await mountStaff(<FacultyRecordsScreen />, "IQAC", { "GET /api/v1/iqac/faculty-records": () => json({ canEdit: false, items, ratio: { students: 0, fullTime: 0 } }) }, { me: { ...me("IQAC"), institutionKind: "COLLEGE", modules: ["IQAC"] } });
  expect(await screen.findByText(/M\.E\. or M\.Tech: Yes · Other duties/)).toBeTruthy();
  expect(screen.getByText(/M\.E\. or M\.Tech: No · /)).toBeTruthy();
  expect(screen.getByText(/M\.E\. or M\.Tech: Not said · /)).toBeTruthy();
  expect(screen.getAllByText(/Other duties/)).toHaveLength(1);
  expect(screen.getAllByText(/Postgraduate/)).toHaveLength(4);
  expect(screen.getAllByText(/M\.E\. or M\.Tech/)).toHaveLength(3);
});
