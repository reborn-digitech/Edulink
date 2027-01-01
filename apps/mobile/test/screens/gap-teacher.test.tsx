import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { FacultyProfileScreen } from "@/screens/iqac/faculty-profile";
import { FacultyRecordsScreen } from "@/screens/iqac/faculty-records";
import { json, me, mountStaff } from "./staff-harness";

/** A teacher's degrees, past posts and ranks on the phone (STAFF-03, 24 December 2026). */
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }), useLocalSearchParams: () => ({}) }));

const PATH = "/api/v1/iqac/faculty-records/history";
const at = (role: Parameters<typeof me>[0]) => ({ me: { ...me(role), institutionKind: "COLLEGE", modules: ["IQAC"] } });
const stands = { version: "v1", state: "WAITING", confirmedByName: null, confirmedOn: null, returnedReason: null };
const phd = { ...stands, id: "d1", level: "PHD", title: "Ph.D.", subject: "Physics", university: "ZZ University", year: 2016, division: null };
const lecturer = { ...stands, id: "p1", kind: "TEACHING", employer: "ZZ Other College", post: "Lecturer", fromKey: "2010-07-01", toKey: "2015-06-30", state: "CONFIRMED", confirmedByName: "ZZ Office", confirmedOn: "2026-12-24" };
const history = (more: object = {}) => ({ items: [{ membershipId: "m1", name: "ZZ Asha", hasRecord: true, mayWrite: true, mayDecide: false, mayWriteTeaches: true, degrees: [phd], posts: [lecturer], waiting: 1, subjects: ["Optics"], eligibility: [{ test: "NET", subject: "Physics", year: 2011 }], teachesVersion: "t1", record: { experienceBeforeYears: 5 }, ...more }] });
const profile = { "GET /api/v1/faculty/profile": () => json({ hasRecord: false, publishedAt: null, preview: null, url: null }) };

it("the teacher reads what is confirmed and what was sent back, and adds a post", async () => {
  const { calls } = await mountStaff(<FacultyProfileScreen />, "FACULTY", {
    ...profile,
    [`GET ${PATH}`]: () => json(history({ degrees: [{ ...phd, state: "RETURNED", returnedReason: "Another year on the paper" }] })),
    [`POST ${PATH}`]: () => json(history()),
  }, at("FACULTY"));
  expect(await screen.findByText("Ph.D., Physics")).toBeTruthy();
  expect(screen.getByText("To put right: Another year on the paper")).toBeTruthy();
  expect(screen.getByText(/^Confirmed by ZZ Office, /)).toBeTruthy();
  expect(screen.getByText("From the confirmed entries the returns read: teaching years before joining: 5.")).toBeTruthy();
  expect(screen.getByText("NET: Physics, 2011")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Add a post held elsewhere" }));
  await fireEvent.press(screen.getByRole("radio", { name: "Industry" }));
  await fireEvent.changeText(screen.getByLabelText("Post held"), "Engineer");
  await fireEvent.changeText(screen.getByLabelText("First day"), "2015-07-01");
  // No employer yet: the button waits.
  expect(screen.getByRole("button", { name: "Save the entry" })).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText("College, institute or company"), "ZZ Works");
  await fireEvent.press(screen.getByRole("button", { name: "Save the entry" }));
  await waitFor(() => expect(calls().find((c) => c.line === `POST ${PATH}`)?.body).toEqual({ post: { kind: "INDUSTRY", post: "Engineer", employer: "ZZ Works", fromKey: "2015-07-01", toKey: null } }));
  expect(await screen.findByText(/^The entry is saved\./)).toBeTruthy();
});

it("a confirmed entry is removed after one ask, and a refusal is read out with the form still filled", async () => {
  const { calls } = await mountStaff(<FacultyProfileScreen />, "FACULTY", {
    ...profile,
    [`GET ${PATH}`]: () => json(history()),
    [`POST ${PATH}`]: ({ init }) => (String(init.body).includes("remove") ? json(history({ posts: [] })) : json({ error: "This is on your list already.", code: "CONFLICT" }, 409)),
  }, at("FACULTY"));
  await fireEvent.press((await screen.findAllByRole("button", { name: "Change" }))[0]!);
  await fireEvent.changeText(screen.getByLabelText("Year it was awarded"), "2017");
  await fireEvent.press(screen.getByRole("button", { name: "Save the entry" }));
  expect(await screen.findByText("This is on your list already.")).toBeTruthy();
  expect(screen.getByLabelText("Year it was awarded").props.value).toBe("2017");
  // Said between the last box and the button pressed, not over the lists, and gone once something is changed.
  const wordsOf = (node: unknown): string[] => (typeof node === "string" ? [node] : Array.isArray(node) ? node.flatMap(wordsOf) : node ? wordsOf((node as { children?: unknown }).children) : []);
  const order = wordsOf(screen.toJSON()).filter((w) => ["Class or division", "This is on your list already.", "Save the entry"].includes(w));
  expect(order).toEqual(["Class or division", "This is on your list already.", "Save the entry"]);
  await fireEvent.changeText(screen.getByLabelText("Year it was awarded"), "2018");
  expect(screen.queryByText("This is on your list already.")).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
  await fireEvent.press(screen.getAllByRole("button", { name: "Remove" })[1]!);
  expect(screen.getByText(/^Remove this confirmed entry\?/)).toBeTruthy();
  await fireEvent.press(screen.getAllByRole("button", { name: "Remove" }).at(-1)!);
  await waitFor(() => expect(calls().filter((c) => c.line === `POST ${PATH}`).at(-1)?.body).toEqual({ remove: { what: "POST", id: "p1", version: "v1" } }));
});

const RECORDS = { "GET /api/v1/iqac/faculty-records": () => json({ items: [], canEdit: false, ratio: { students: 0, fullTime: 0 } }) };
const WAITING = `GET ${PATH}`;
const DECIDE = `POST ${PATH}/decide`;
const paging = { page: 1, pages: 1, from: 1, to: 1, total: 1 };
const toDecide = (more: object = {}) => ({ ...history({ mayWrite: false, mayDecide: true }), paging, waiting: 1, ...more });

it("the office confirms an entry that waits, and reads that the record says less than it did, as long as the screen is open", async () => {
  let left = 1;
  const { calls } = await mountStaff(<FacultyRecordsScreen />, "PRINCIPAL", {
    ...RECORDS,
    [WAITING]: () => json(left ? toDecide() : toDecide({ items: [], waiting: 0 })),
    [DECIDE]: () => {
      left = 0;
      return json({ ...history(), less: { was: { highestQualification: "PHD", experienceBeforeYears: 10 }, now: { highestQualification: "PG", experienceBeforeYears: 10 } } });
    },
  }, at("PRINCIPAL"));
  expect(await screen.findByText("Entries that wait to be confirmed: 1. Look at the certificate or the letter, then confirm the entry or send it back.")).toBeTruthy();
  // What is confirmed already is not asked again.
  expect(screen.queryByText("Lecturer, ZZ Other College")).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "Confirm: I have seen the paper: ZZ Asha, Ph.D., Physics" }));
  expect(await screen.findByText(/^ZZ Asha\. The faculty record said: Ph\.D\. · teaching years before joining: 10\. It now says: .* · teaching years before joining: 10\./)).toBeTruthy();
  expect(calls().find((c) => c.line === DECIDE)?.body).toEqual({ what: "DEGREE", id: "d1", version: "v1", confirm: true, reason: "" });
  await waitFor(() => expect(screen.queryByText("Ph.D., Physics")).toBeNull());
  expect(screen.getByText(/^ZZ Asha\. The faculty record said:/)).toBeTruthy();
  expect(screen.getByText("The entry is confirmed.")).toBeTruthy();
});

it("sent back with a reason; a refusal is read out and the reason stays", async () => {
  const { calls } = await mountStaff(<FacultyRecordsScreen />, "PRINCIPAL", { ...RECORDS, [WAITING]: () => json(toDecide()), [DECIDE]: () => json({ error: "This entry has changed since you opened the page.", code: "CONFLICT" }, 409) }, at("PRINCIPAL"));
  await fireEvent.press(await screen.findByRole("button", { name: "Send back: ZZ Asha, Ph.D., Physics" }));
  expect(screen.getByRole("button", { name: "Send back: ZZ Asha, Ph.D., Physics" })).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText("What has to be put right?"), "Another year on the paper");
  await fireEvent.press(screen.getByRole("button", { name: "Send back: ZZ Asha, Ph.D., Physics" }));
  expect(await screen.findByText("This entry has changed since you opened the page.")).toBeTruthy();
  expect(screen.getByLabelText("What has to be put right?").props.value).toBe("Another year on the paper");
  expect(calls().find((c) => c.line === DECIDE)?.body).toMatchObject({ confirm: false, reason: "Another year on the paper" });
});

it("only the teachers with something that waits are asked for, a page at a time; with nothing waiting there is no card", async () => {
  const { calls } = await mountStaff(<FacultyRecordsScreen />, "PRINCIPAL", { ...RECORDS, [WAITING]: () => json(toDecide({ waiting: 30, paging: { page: 1, pages: 2, from: 1, to: 25, total: 30 } })) }, at("PRINCIPAL"));
  await fireEvent.press(await screen.findByRole("button", { name: "Next" }));
  await waitFor(() => expect(calls().map((c) => c.line).filter((l) => l.startsWith(WAITING))).toEqual([`${WAITING}?waiting=1&page=1`, `${WAITING}?waiting=1&page=2`]));
  await screen.unmount();
  const quiet = await mountStaff(<FacultyRecordsScreen />, "IQAC", { ...RECORDS, [WAITING]: () => json({ items: [], paging: { page: 1, pages: 1, from: 0, to: 0, total: 0 }, waiting: 0 }) }, at("IQAC"));
  await waitFor(() => expect(quiet.calls().some((c) => c.line.startsWith(WAITING))).toBe(true));
  expect(screen.queryByText(/wait to be confirmed/)).toBeNull();
});

/* University approvals, AICTE numbers and council registrations (STAFF-02 and STAFF-10, 24 December 2026). */
const CREDENTIALS = "/api/v1/iqac/faculty-records/credentials";
const paper = { version: "v1", subject: "", approvalType: null, issuedOn: null, validUntil: null, proposalSentOn: null, portalJoinedOn: null, portalLeftOn: null, fileId: null, replaced: false, endedReason: null, endedOn: null };
const papers = (rows: object[]) => json({ canWrite: false, university: null, items: [{ membershipId: "m1", name: "ZZ Asha", leftOn: null, approved: true, rows }], left: [], counts: null });

it("the teacher reads their approvals and until when each holds, opens the letter, and hears why it did not open", async () => {
  const { calls } = await mountStaff(<FacultyProfileScreen />, "FACULTY", {
    ...profile,
    [`GET ${PATH}`]: () => json(history()),
    [`GET ${CREDENTIALS}`]: () => papers([
      { ...paper, id: "c1", kind: "UNIVERSITY_APPROVAL", body: "ZZ Pune University", subject: "Physics", approvalType: "CLOCK_HOUR", number: "CCO/101", validUntil: "2027-02-22", state: "ENDING", fileId: "f1" },
      { ...paper, id: "c2", kind: "AICTE_FACULTY_ID", body: "AICTE", number: "1-9", state: "HOLDS" },
      { ...paper, id: "c3", kind: "COUNCIL_REGISTRATION", body: "ZZ Council", number: "R-1", state: "ENDED", endedReason: "MISTAKE", endedOn: "2026-12-01" },
    ]),
    "POST /api/v1/files/f1/link": () => json({ error: "This file is not yours to open.", code: "FORBIDDEN" }, 403),
  }, at("FACULTY"));
  expect(await screen.findByText("University approval, ZZ Pune University, Physics")).toBeTruthy();
  expect(screen.getByText("Clock-hour approval · No. CCO/101")).toBeTruthy();
  expect(screen.getByText(/^Until .*2027$/)).toBeTruthy();
  expect(screen.getByText("AICTE faculty number")).toBeTruthy();
  expect(screen.getByText("Holds, no last day written")).toBeTruthy();
  expect(screen.queryByText(/ZZ Council/)).toBeNull();
  expect(screen.getByText("Renewed or closed: 1")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Open the letter: ZZ Pune University" }));
  expect(await screen.findByText("This file is not yours to open.")).toBeTruthy();
  expect(calls().some((c) => c.line === "POST /api/v1/files/f1/link")).toBe(true);
});

it("with nothing written yet the card says whose task it is", async () => {
  await mountStaff(<FacultyProfileScreen />, "FACULTY", { ...profile, [`GET ${PATH}`]: () => json(history()), [`GET ${CREDENTIALS}`]: () => papers([]) }, at("FACULTY"));
  expect(await screen.findByText("The office has not written anything here yet.")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Try again" }).length).toBeGreaterThan(0);
});
