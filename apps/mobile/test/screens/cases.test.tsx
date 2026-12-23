/**
 * The cases on the phone (the piece "casephone", December 2026): a member of a committee and the principal read a case,
 * add a step with a photograph, take somebody off and decide; the parties read their page, answer and appeal; staff and
 * students complain with the new questions; students sign the code of conduct. The doors are answered here as
 * apps/web/tests/gap-casephone.test.ts holds the real ones to answer. Nothing of a case stays on the phone.
 */
import type * as React from "react";
import { useEffect } from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { onlineManager, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { COLLEGE_KINDS, type RoleCode } from "@edulink/contracts";
import CasesRoute from "@/app/(app)/cases";
import CaseRoute from "@/app/(app)/case";
import { StaffVoiceScreen } from "@/screens/cases/complain";
import { ConductAsk, ConductScreen } from "@/screens/cases/conduct";
import { writeCase } from "@/screens/cases/shared";
import { VoiceScreen } from "@/screens/iqac/voice";
import { openFile } from "@/lib/open-file";
import { screenFor, webPageFor } from "@/lib/links";
import { HIDDEN_SCREENS, MENU, menuFor } from "@/lib/nav";
import { listQueued, memoryOutbox, __setOutboxStore } from "@/lib/outbox";
import { useSession } from "@/lib/session";
import { json, me, mountStaff, offline, refused } from "./staff-harness";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, params: {} as Record<string, string> };
/** The tabs: a screen that was left stays mounted and is told so. */
const mockFocus = { on: true, tell: new Set<() => void>() };
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  usePathname: () => "/",
  useLocalSearchParams: () => mockRouter.params,
  useIsFocused: () => jest.requireActual<typeof React>("react").useSyncExternalStore((f) => (mockFocus.tell.add(f), () => void mockFocus.tell.delete(f)), () => mockFocus.on),
}));
const look = (on: boolean) => act(async () => ((mockFocus.on = on), mockFocus.tell.forEach((f) => f())));
const mockPick = jest.fn();
const mockShot = jest.fn();
jest.mock("@/lib/pick-file", () => ({ PickError: class extends Error {}, pickAndUpload: (...args: unknown[]) => mockPick(...args) }));
jest.mock("@/lib/camera", () => ({ CAMERA_AVAILABLE: true, openAppSettings: jest.fn(), takePhotoAndUpload: (...args: unknown[]) => mockShot(...args) }));
jest.mock("@/lib/open-file", () => ({ openFile: jest.fn(async () => null) }));
const mockSecret = jest.fn();
jest.mock("@/lib/private-screen", () => ({ usePrivateScreen: jest.fn(), useSecretScreen: () => mockSecret() }));
const mockOpenWeb = jest.fn();
jest.mock("@/screens/family/shared", () => ({ ...jest.requireActual("@/screens/family/shared"), openWeb: (path: string) => mockOpenWeb(path) }));

const STAFF: RoleCode[] = ["ADMIN", "PRINCIPAL", "FACULTY", "HOD", "EXAM_CONTROLLER", "IQAC", "TPO", "ACCOUNTS", "DRIVER", "LIBRARIAN", "WARDEN"];
const atCollege = (role: RoleCode, over: Record<string, unknown> = {}) => ({ ...me(role), contexts: [{ schoolId: "s1", schoolName: "ZZ Vidya College", role }], modules: ["ACADEMICS", "IQAC"], institutionKind: COLLEGE_KINDS[0], ...over });
const seated = (role: RoleCode, ...seats: string[]) => ({ me: atCollege(role, { committeeSeats: seats }) });

const day = (code: string, over: Record<string, unknown> = {}) => ({ code, dueOn: "2026-10-09", dueAt: null, whose: "COLLEGE", doneOn: null, late: true, ...over });
const row = (id: string, over: Record<string, unknown> = {}) => ({ id, reference: "ICC/2026/4", kind: "HARASSMENT", state: "OPEN", receivedOn: "2026-10-02", closedOn: null, next: day("COPY"), waitsForAbout: false, ...over });
const person = (id: string, part: string, name: string, over: Record<string, unknown> = {}) => ({ id, part, name, hasAccount: true, student: false, ...over });
const step = (id: string, code: string, over: Record<string, unknown> = {}) => ({ id, code, at: "2026-10-03T05:30:00.000Z", partyId: null, note: "", fileId: null, sat: [], by: "ZZ Presiding", struck: null, ...over });
const order = (id: string, over: Record<string, unknown> = {}) => ({ id, partyId: "p2", actionCode: "RELIEF_KEEP_DISTANCE", relief: true, fromOn: null, toOn: null, reasons: "ZZ until the report", state: "PROPOSED", proposedBy: "ZZ Presiding", proposedAt: "2026-10-04T05:30:00.000Z", decidedBy: null, decidedAt: null, inNameOf: null, note: "", ...over });
const PHOTO = "11111111-1111-4111-8111-111111111111.jpg";
const PDF = "22222222-2222-4222-8222-222222222222.pdf";
const detail = (over: Record<string, unknown> = {}) => ({
  ...row("c1"), seat: "ICC", receivedAt: "2026-10-02T05:30:00.000Z", receivedHow: "APP", incidentOn: "2026-09-28", lateReason: "", charge: "", text: "ZZ the words of the complaint", attachmentFileId: null, finding: null, hold: null,
  people: [person("p1", "COMPLAINANT", "ZZ Asha", { student: true }), person("p2", "COMPLAINED_OF", "ZZ Bhanu"), person("p3", "WITNESS", "ZZ Wrong", { mayGo: true })],
  steps: [step("s1", "COPY_SENT", { note: "ZZ by hand", fileId: PHOTO, partyId: "p2" }), step("s2", "NOTE", { fileId: PDF, struck: { at: "2026-10-04T05:30:00.000Z", by: "ZZ Presiding", reason: "ZZ typed twice" } })],
  orders: [], days: [day("COPY"), day("REPLY", { whose: "PARTY", dueOn: "2099-01-01", late: false })],
  may: ["COPY_RECEIVED", "NOTE", "HEARING", "STEPPED_ASIDE"],
  members: [{ id: "k1", name: "ZZ Presiding", seat: "PRESIDING", waits: false }, { id: "k2", name: "ZZ Outsider", seat: "EXTERNAL", waits: false }, { id: "k3", name: "ZZ Later", seat: "MEMBER", waits: true }],
  ...over,
});
const orders = (over: Record<string, unknown> = {}) => ({ id: "c1", reference: "ICC/2026/4", reliefOnly: false, people: detail().people, asked: [], items: [order("o1")], hold: null, may: [], mayDecide: ["o1"], inNameOf: ["PRINCIPAL", "GOVERNING_BODY"], mayTakeBack: [], ...over });
const LIST = "GET /api/v1/cases";
const ONE = "GET /api/v1/cases/c1";
const ORDERS = "GET /api/v1/cases/c1/orders";
const STEPS = "POST /api/v1/cases/c1/steps";
const OWN = "GET /api/v1/voice/cases";
const FILE = "POST /api/v1/voice/grievances";
const written = (warnings: string[] = []) => () => json({ ok: true, id: "x1", warnings });

/** The app's one cache, so a test can read what is left in it. */
const kept: { cache?: QueryClient; refresh?: () => Promise<void> } = {};
function Cache() {
  const client = useQueryClient();
  const { refresh } = useSession();
  useEffect(() => void Object.assign(kept, { cache: client, refresh }), [client, refresh]);
  return null;
}
const held = () => JSON.stringify(kept.cache!.getQueryCache().getAll().map((q) => q.state.data ?? null));

beforeEach(async () => {
  mockRouter.params = {};
  mockFocus.on = true;
  for (const f of [mockRouter.push, mockRouter.replace, mockPick, mockShot, mockOpenWeb]) f.mockReset();
  (openFile as jest.Mock).mockClear();
  __setOutboxStore(memoryOutbox());
});
afterEach(() => onlineManager.setOnline(true));
const open = async (answers: Parameters<typeof mountStaff>[2], role: RoleCode = "FACULTY", ...seats: string[]) => {
  mockRouter.params = { caseId: "c1" };
  return mountStaff(<><Cache /><CaseRoute /></>, role, answers, seated(role, ...(seats.length ? seats : ["ICC"])));
};
const type = (label: string, words: string) => fireEvent.changeText(screen.getAllByLabelText(label).find((x) => x.props.onChangeText !== undefined || x.props.value !== undefined)!, words);
const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole("button", { name }));

describe("the list of cases", () => {
  it("names a case by its reference, never by a person, says what waits and what is late in words, and opens it", async () => {
    await mountStaff(<CasesRoute />, "PRINCIPAL", { [LIST]: () => json({ items: [row("c1", { waitsForYou: true }), row("c2", { reference: "ARC/2026/1", kind: "RAGGING", state: "RESOLVED", closedOn: "2026-10-20", next: null }), row("c3", { reference: "ICC/2026/5", relief: true, next: null })], seats: [], canEnter: [], more: true }) }, seated("PRINCIPAL"));
    expect(await screen.findByText("ICC/2026/4 · Harassment")).toBeTruthy();
    expect(screen.getByText("Waits for you")).toBeTruthy();
    expect(screen.getByText(/Copy to the person complained of.*(late|Late|due|Due)/)).toBeTruthy();
    expect(screen.getByText("Received on 02/10/2026 · Closed on 20/10/2026")).toBeTruthy();
    expect(screen.getByText("Interim relief is asked for")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Enter a complaint on paper" })).toBeNull();
    await press(/ICC\/2026\/4/);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/(app)/case", params: { caseId: "c1" } });
  });

  it("goes on to the older ones, says when there is none, and enters a paper complaint on the web", async () => {
    const { calls } = await mountStaff(<CasesRoute />, "FACULTY", { [LIST]: ({ url }) => json(url.searchParams.get("page") === "2" ? { items: [row("c9", { reference: "ICC/2025/1" })], seats: ["ICC"], canEnter: [] } : { items: [row("c1")], seats: ["ICC"], canEnter: ["HARASSMENT"], more: true }) }, seated("FACULTY", "ICC"));
    await press("Enter a complaint on paper");
    expect(mockOpenWeb).toHaveBeenCalledWith("/cases/new");
    await press("Older cases");
    expect(await screen.findByText(/ICC\/2025\/1/)).toBeTruthy();
    expect(calls().map((c) => c.line)).toContain("GET /api/v1/cases?page=2");
  });

  it("says so when no case is open to the reader, or the door refuses", async () => {
    const first = await mountStaff(<CasesRoute />, "FACULTY", { [LIST]: () => json({ items: [], seats: ["ICC"], canEnter: [] }) }, seated("FACULTY", "ICC"));
    expect(await screen.findByText("No case")).toBeTruthy();
    await first.unmount();
    await mountStaff(<CasesRoute />, "FACULTY", { [LIST]: refused("ZZ not now") }, seated("FACULTY", "ICC"));
    expect(await screen.findByText("ZZ not now")).toBeTruthy();
  });
});

describe("one case", () => {
  it("is read whole: that the opening is recorded, where it stands, its people, its steps and a struck one with its reason", async () => {
    const { calls } = await open({ [ONE]: () => json(detail()) });
    expect(await screen.findByText("ZZ the words of the complaint")).toBeTruthy();
    expect(screen.getByText(/Your opening is recorded.*You read it as: internal complaints committee\./)).toBeTruthy();
    expect(screen.getAllByText("ZZ Bhanu").length).toBeGreaterThan(0);
    expect(screen.getByText(/Copy sent to the person complained of · 03\/10\/2026/)).toBeTruthy();
    expect(screen.getByText(/ZZ typed twice/)).toBeTruthy();
    // No proposal waits, so the second door, whose answer is an opening of its own, is not asked.
    expect(calls().filter((c) => c.line.includes("/cases/c1")).map((c) => c.line)).toEqual([ONE]);
  });

  it("draws a photograph from the door each time and in no cache, opens another paper on the web page, and neither by a link", async () => {
    await open({ [ONE]: () => json(detail()) });
    const papers = await screen.findAllByRole("button", { name: "Open the paper" });
    await fireEvent.press(papers[0]!);
    const pictures = () => screen.queryAllByLabelText("Open the paper").filter((x) => x.props.accessibilityRole !== "button").map((x) => x.props as { cachePolicy: string; source: unknown });
    expect(pictures()).toHaveLength(1);
    expect(pictures()[0]!.cachePolicy).toBe("none");
    expect(JSON.stringify(pictures()[0]!.source)).toMatch(new RegExp(`/api/files/${PHOTO}".*Bearer t`));
    await press("Close the photograph");
    expect(pictures()).toHaveLength(0);
    await fireEvent.press(papers[1]!);
    expect(mockOpenWeb).toHaveBeenCalledWith("/cases/c1");
    expect(openFile).not.toHaveBeenCalled();
  });

  it("enters a step with a photograph, says a warning, and reads the case again", async () => {
    mockShot.mockResolvedValue({ picked: { fileId: PHOTO, name: "ZZ receipt.jpg", mime: "image/jpeg", size: 9 } });
    const { calls } = await open({ [ONE]: () => json(detail()), [STEPS]: written(["NO_PRESIDING"]) });
    await press("Enter a step");
    await fireEvent.press(screen.getByRole("radio", { name: "Copy received by them" }));
    await fireEvent.press(screen.getByRole("radio", { name: "ZZ Bhanu, Complained of" }));
    await type("When it happened", "3/10/2026");
    await type("Note", " ZZ signed for it ");
    await press("Take a photograph");
    expect(await screen.findByText("Ready to send: ZZ receipt.jpg")).toBeTruthy();
    // The phone's own copy of the photograph is asked to go with the upload.
    expect(mockShot).toHaveBeenCalledWith(expect.any(String), { keepNoCopy: true });
    await press("Enter the step");
    expect(await screen.findByText("Give the day and the time as dd/mm/yyyy HH:MM.")).toBeTruthy();
    await type("When it happened", "03/10/2026 16:05");
    await press("Enter the step");
    expect(await screen.findByText("The step is entered.")).toBeTruthy();
    expect(screen.getByText(/A hearing without one does not count/)).toBeTruthy();
    expect(calls().find((c) => c.line === STEPS)?.body).toEqual({ code: "COPY_RECEIVED", at: "2026-10-03T10:35:00.000Z", partyId: "p2", note: "ZZ signed for it", fileId: PHOTO, memberIds: [] });
    expect(calls().filter((c) => c.line === ONE)).toHaveLength(2);
    expect(screen.queryByText("ZZ signed for it")).toBeNull();
  });

  it("enters a hearing with who of the committee was there, a member who still waits not among them", async () => {
    const { calls } = await open({ [ONE]: () => json(detail()), [STEPS]: written() });
    await press("Enter a hearing");
    expect(screen.queryByRole("checkbox", { name: "ZZ Later" })).toBeNull();
    await fireEvent.press(screen.getByRole("checkbox", { name: /ZZ Presiding/ }));
    await type("When it happened", "05/10/2026 11:00");
    await press("Enter the hearing");
    await waitFor(() => expect(calls().find((c) => c.line === STEPS)?.body).toMatchObject({ code: "HEARING", memberIds: ["k1"], partyId: null }));
  });

  it("asks once more before somebody steps aside, and leads to the list, which says that the case is closed to them", async () => {
    const { calls } = await open({ [ONE]: () => json(detail()), [STEPS]: written() });
    await press("Step aside from this case");
    await press("Step aside");
    expect(calls().some((c) => c.line === STEPS)).toBe(false);
    await press("Step aside");
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: "/(app)/cases", params: { aside: "1" } }));
    expect(calls().find((c) => c.line === STEPS)?.body).toMatchObject({ code: "STEPPED_ASIDE" });
  });

  it("takes somebody off who was entered by mistake, with the reason, and offers it for nobody else", async () => {
    const { calls } = await open({ [ONE]: () => json(detail()), "POST /api/v1/cases/c1/people/p3/remove": written() });
    expect(await screen.findAllByRole("button", { name: /^Take off the case/ })).toHaveLength(1);
    await press("Take off the case: ZZ Wrong");
    await type("Why they do not belong here", "ZZ another person of that name");
    await press("Confirm");
    await press("Take off the case");
    expect(await screen.findByText("They are off the case. A note keeps their name and your reason.")).toBeTruthy();
    expect(calls().find((c) => c.line.endsWith("/people/p3/remove"))?.body).toEqual({ reason: "ZZ another person of that name" });
  });

  it("the principal decides a proposal; a refusal waits for its reasons", async () => {
    const { calls } = await open({ [ONE]: () => json(detail({ seat: "HEAD", orders: [order("o1")], may: [] })), [ORDERS]: () => json(orders()), "POST /api/v1/cases/c1/orders/o1/decide": () => json({ ok: true }) }, "PRINCIPAL");
    await press("Decide on this");
    expect(screen.getByText("Choose the decision first.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Refuse, with the reasons" }));
    expect(screen.getByRole("button", { name: "Enter the decision" }).props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByRole("radio", { name: "Approve" }));
    await press("Enter the decision");
    expect(await screen.findByText("The decision is entered.")).toBeTruthy();
    expect(calls().find((c) => c.line.endsWith("/decide"))?.body).toEqual({ approve: true, inNameOf: "PRINCIPAL", reasons: "", fileId: null });
  });

  it("shows a principal who reads no more yet the request to keep two people apart, and lets them decide it", async () => {
    await open({ [ORDERS]: () => json(orders({ reliefOnly: true, asked: [{ at: "2026-10-03T05:30:00.000Z", partyId: "p1", note: "ZZ another class, please" }] })) }, "PRINCIPAL");
    expect(await screen.findByText("ZZ another class, please")).toBeTruthy();
    expect(screen.getByText(/You see this request and nothing else of the case/)).toBeTruthy();
    expect(screen.queryByText("The complaint")).toBeNull();
    expect(screen.getByRole("button", { name: "Decide on this" })).toBeTruthy();
  });

  it("shows the office of a police matter no words and no people, and asks for no orders", async () => {
    const { calls } = await open({ [ONE]: () => json(detail({ seat: "OFFICE", policeAlone: true, text: "", people: [], steps: [], members: undefined, may: ["POLICE_REPORT"], days: [day("POLICE")] })) }, "ADMIN");
    expect(await screen.findByText(/You enter here that the police have the report/)).toBeTruthy();
    expect(screen.queryByText("People in the case")).toBeNull();
    expect(screen.queryByText(/Nobody is named yet as the person complained of/)).toBeNull();
    expect(screen.getByRole("button", { name: "Enter a step" })).toBeTruthy();
    expect(calls().map((c) => c.line)).not.toContain(ORDERS);
  });

  it("closed to the reader, it shows nothing of itself; closed by their own step, it leads to the list", async () => {
    const shut = await open({});
    expect(await screen.findByText("No case is open to you now. You are told when one needs you.")).toBeTruthy();
    await shut.unmount();
    let gone = false;
    await open({ [ONE]: () => (gone ? json({ error: "Not found", code: "NOT_FOUND" }, 404) : json(detail())), [STEPS]: () => ((gone = true), json({ ok: true, id: "x", warnings: [] })) });
    await press("Enter a step");
    await fireEvent.press(screen.getByRole("radio", { name: "Note" }));
    await type("When it happened", "03/10/2026 16:05");
    await press("Enter the step");
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/cases"));
    expect(screen.queryByText("ZZ the words of the complaint")).toBeNull();
  });
});

describe("nothing of a case stays on the phone", () => {
  it("without a connection a step is refused, says so and is not queued", async () => {
    const { calls } = await open({ [ONE]: () => json(detail()), [STEPS]: offline });
    await press("Enter a step");
    await fireEvent.press(screen.getByRole("radio", { name: "Note" }));
    await type("When it happened", "03/10/2026 16:05");
    // The signal is lost under way: the answer never comes.
    await press("Enter the step");
    expect(await screen.findByText(/No answer came back, so it may have arrived or not/)).toBeTruthy();
    const sent = calls().filter((c) => c.line === STEPS).length;
    await act(async () => onlineManager.setOnline(false));
    expect(screen.getByText(/You are offline\. What you write here is not kept on the phone/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enter the step" }).props.accessibilityState.disabled).toBe(true);
    expect(calls().filter((c) => c.line === STEPS)).toHaveLength(sent);
    expect(await listQueued()).toEqual([]);
  });

  it("a press on a question that was open when the signal went is refused too, and asks the server nothing", async () => {
    const { calls } = await open({ [ONE]: () => json(detail()), [STEPS]: written() });
    expect(await screen.findByText("ZZ the words of the complaint")).toBeTruthy();
    await act(async () => onlineManager.setOnline(false));
    await expect(writeCase((key) => key, "/api/v1/cases/c1/steps", { code: "STEPPED_ASIDE" })).rejects.toThrow("casePhone.offline");
    expect(calls().filter((c) => c.line === STEPS)).toEqual([]);
  });

  it("every screen with a case on it is a private one while it is looked at, and not once it is left", async () => {
    const own = { [OWN]: () => json({ items: [party()], form: FORM }), "GET /api/v1/voice": () => json(voice()), "GET /api/v1/conduct": () => json({ current: null, versions: [], mine: null, mustSign: false }), "GET /api/v1/cases/discipline/mine": () => json({ items: [], form: null }) };
    const of: [string, React.ReactElement, RoleCode][] = [["cases", <CasesRoute key="1" />, "FACULTY"], ["case", <CaseRoute key="2" />, "FACULTY"], ["complaint", <StaffVoiceScreen key="3" />, "FACULTY"], ["voice", <VoiceScreen key="4" />, "STUDENT"], ["conduct", <ConductScreen key="5" />, "STUDENT"]];
    mockRouter.params = { caseId: "c1" };
    for (const [name, page, role] of of) {
      mockSecret.mockClear();
      mockFocus.on = true;
      const { unmount } = await mountStaff(page, role, { [ONE]: () => json(detail()), [LIST]: () => json({ items: [], more: false, canEnter: [] }), ...own }, role === "STUDENT" ? { me: atCollege("STUDENT") } : seated(role, "ICC"));
      await waitFor(() => expect([name, mockSecret.mock.calls.length > 0]).toEqual([name, true]));
      await unmount();
      mockSecret.mockClear();
      mockFocus.on = false;
      const left = await mountStaff(page, role, own, role === "STUDENT" ? { me: atCollege("STUDENT") } : seated(role, "ICC"));
      await act(async () => undefined);
      expect([name, mockSecret.mock.calls.length]).toEqual([name, 0]);
      await left.unmount();
    }
  });

  it("a screen that is left shows nothing and leaves nothing in the cache, and is asked for again on the way back", async () => {
    const { calls } = await open({ [ONE]: () => json(detail()) });
    expect(await screen.findByText("ZZ the words of the complaint")).toBeTruthy();
    expect(held()).toContain("ZZ the words of the complaint");
    await look(false);
    expect(screen.queryByText("ZZ the words of the complaint")).toBeNull();
    await waitFor(() => expect(held()).not.toContain("ZZ the words"));
    expect(calls().filter((c) => c.line === ONE)).toHaveLength(1);
    await look(true);
    expect(await screen.findByText("ZZ the words of the complaint")).toBeTruthy();
    expect(calls().filter((c) => c.line === ONE)).toHaveLength(2);
  });

  it("a complaint of harassment that was begun is gone when the page is left; another grievance waits as it did", async () => {
    await mountStaff(<><Cache /><VoiceScreen /></>, "STUDENT", { "GET /api/v1/voice": () => json(voice()), [OWN]: () => json({ items: [party()], form: FORM }) }, { me: atCollege("STUDENT") });
    const words = "What happened, and what you would like done";
    expect(await screen.findByText("ZZ what was written")).toBeTruthy();
    await type(words, "ZZ my fees");
    await look(false);
    expect(screen.queryByText("ZZ what was written")).toBeNull();
    await waitFor(() => expect(held()).not.toContain("ZZ what was written"));
    await look(true);
    expect(screen.getByLabelText(words).props.value).toBe("ZZ my fees");
    await fireEvent.press(screen.getByRole("radio", { name: "Harassment" }));
    await look(false);
    await look(true);
    expect(screen.getByLabelText(words).props.value).toBe("");
  });

  it("a seat that ended takes the case off the screen as soon as the phone learns of it", async () => {
    mockRouter.params = { caseId: "c1" };
    let seats = ["ICC"];
    await mountStaff(<><Cache /><CaseRoute /></>, "FACULTY", {
      "GET /api/v1/me": () => json(atCollege("FACULTY", { committeeSeats: seats })),
      [ONE]: () => (seats.length ? json(detail()) : json({ error: "Not found", code: "NOT_FOUND" }, 404)),
    });
    expect(await screen.findByText("ZZ the words of the complaint")).toBeTruthy();
    seats = [];
    await act(async () => kept.refresh!());
    expect(await screen.findByText("No case is open to you now. You are told when one needs you.")).toBeTruthy();
    expect(screen.queryByText("ZZ the words of the complaint")).toBeNull();
    await waitFor(() => expect(held()).not.toContain("ZZ the words"));
  });

  it("the phone's own twin refuses screenshots and empties the picture of the app switcher, and gives both back", async () => {
    const capture = jest.requireMock<Record<string, jest.Mock>>("expo-screen-capture");
    const { useSecretScreen } = jest.requireActual<{ useSecretScreen: () => void }>("../../src/lib/private-screen.native");
    const Twin = () => (useSecretScreen(), null);
    const { unmount } = await mountStaff(<Twin />, "FACULTY", {});
    expect(capture.usePreventScreenCapture).toHaveBeenCalledWith("case");
    expect(capture.enableAppSwitcherProtectionAsync).toHaveBeenCalled();
    await unmount();
    expect(capture.disableAppSwitcherProtectionAsync).toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------ the parties */

const party = (over: Record<string, unknown> = {}) => ({ id: "c1", reference: "ICC/2026/4", kind: "HARASSMENT", part: "COMPLAINED_OF", state: "OPEN", text: "ZZ what was written", attachmentFileId: null, receivedOn: "2026-10-02", steps: [{ code: "COPY_SENT", on: "2026-10-03", note: "", fileId: null }], finding: null, orders: [], days: [day("REPLY", { whose: "PARTY", late: false })], askAbout: null, mayReply: false, mayAppeal: false, appealTo: null, ...over });
const PEOPLE = [
  { membershipId: "m5", name: "ZZ Principal", post: "PRINCIPAL", reads: true },
  { membershipId: "m6", name: "ZZ Presiding", post: "COMMITTEE", reads: true },
  { membershipId: "m7", name: "ZZ Clerk", post: "OFFICE", reads: false },
];
const FORM = [{ kind: "HARASSMENT", people: PEOPLE }, { kind: "RAGGING", people: PEOPLE.slice(0, 1) }];
const voice = (over: Record<string, unknown> = {}) => ({ surveys: [], grievances: [], canFileGrievance: true, ...over });

describe("a party's own case", () => {
  it("a member of staff reads what is said of them and answers it once, with a paper", async () => {
    mockPick.mockResolvedValue({ fileId: PDF, name: "ZZ answer.pdf", mime: "application/pdf", size: 9 });
    let sent = false;
    const { calls } = await mountStaff(<StaffVoiceScreen />, "DRIVER", {
      [OWN]: () => json({ items: [party(sent ? {} : { mayReply: true })], form: FORM }),
      "POST /api/v1/voice/cases/c1/reply": () => ((sent = true), json({ items: [party()], form: FORM })),
    }, seated("DRIVER"));
    expect(await screen.findByText("ZZ what was written")).toBeTruthy();
    expect(screen.getByText(/The complaint is about you · Received 02\/10\/2026 · Reference ICC\/2026\/4/)).toBeTruthy();
    await type("Your answer", "ZZ I was not there");
    await fireEvent.press(screen.getAllByRole("button", { name: "Choose a file" }).at(-1)!);
    expect(await screen.findByText("Ready to send: ZZ answer.pdf")).toBeTruthy();
    expect(mockPick).toHaveBeenCalledWith("document", expect.any(String), { keepNoCopy: true });
    await press("Send my answer to the committee");
    expect(await screen.findByText("Your answer is in the case.")).toBeTruthy();
    expect(calls().find((c) => c.line.endsWith("/reply"))?.body).toEqual({ text: "ZZ I was not there", fileId: PDF });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Send my answer to the committee" })).toBeNull());
  });

  it("a student reads the finding and what was decided, and appeals", async () => {
    const { calls } = await mountStaff(<VoiceScreen />, "STUDENT", {
      "GET /api/v1/voice": () => json(voice({ grievances: [{ id: "g1", kind: "HARASSMENT", text: "ZZ what was written", status: "RESOLVED", filedAt: "2026-10-02T05:00:00.000Z", dueOn: "2026-12-31", overdue: false, response: "", escalatedAt: null }] })),
      [OWN]: () => json({ items: [party({ part: "COMPLAINANT", state: "RESOLVED", finding: "NOT_PROVED", mayAppeal: true, appealTo: "EXECUTIVE_AUTHORITY", orders: [{ actionCode: "RELIEF_KEEP_DISTANCE", relief: true, fromOn: null, toOn: null, reasons: "ZZ so decided", state: "APPROVED", inNameOf: "PRINCIPAL" }] })], form: FORM }),
      "POST /api/v1/voice/cases/c1/appeal": () => json({ items: [], form: FORM }),
    }, { me: atCollege("STUDENT") });
    expect(await screen.findByText("Not proved")).toBeTruthy();
    // Its words stand once, in the case, and not among the ordinary grievances as well.
    expect(screen.getAllByText("ZZ what was written")).toHaveLength(1);
    expect(screen.getByText("ZZ so decided")).toBeTruthy();
    await type("Why you appeal", "ZZ a witness was not heard");
    await press("Record my appeal");
    await waitFor(() => expect(calls().find((c) => c.line.endsWith("/appeal"))?.body).toEqual({ note: "ZZ a witness was not heard", fileId: null }));
  });

  it("a complaint typed on an old phone asks whom it is about before the committee reads it", async () => {
    const { calls } = await mountStaff(<VoiceScreen />, "STUDENT", {
      "GET /api/v1/voice": () => json(voice()),
      [OWN]: () => json({ items: [party({ part: "COMPLAINANT", askAbout: { people: PEOPLE } })], form: FORM }),
      "POST /api/v1/voice/cases/c1/about": () => json({ items: [], form: FORM }),
    }, { me: atCollege("STUDENT") });
    expect(await screen.findByText("Until you answer this, the principal and the office read your complaint, and the committee does not see it.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send my answer" }).props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByRole("checkbox", { name: "None of these" }));
    await type("Names of anybody else it is about", "ZZ Bhanu\n ZZ Chetan \n\nZZ Bhanu");
    await press("Send my answer");
    await waitFor(() => expect(calls().find((c) => c.line.endsWith("/about"))?.body).toEqual({ membershipIds: [], typedNames: ["ZZ Bhanu", "ZZ Chetan"], noneOfThese: true }));
  });

  it("goes on being read by a student while the module is off, and by an alumnus only where there is one", async () => {
    const off = await mountStaff(<VoiceScreen />, "STUDENT", { [OWN]: () => json({ items: [party()] }) }, { me: atCollege("STUDENT", { modules: ["ACADEMICS"] }) });
    expect(await screen.findByText("ZZ what was written")).toBeTruthy();
    expect(off.calls().map((c) => c.line)).not.toContain("GET /api/v1/voice");
    await off.unmount();
    await mountStaff(<VoiceScreen />, "ALUMNUS", { "GET /api/v1/voice": () => json(voice({ canFileGrievance: false })), [OWN]: () => json({ items: [] }) }, { me: atCollege("ALUMNUS") });
    expect(await screen.findByText("No survey is open for you now.")).toBeTruthy();
    expect(screen.queryByText("My cases")).toBeNull();
  });
});

describe("a complaint of harassment or ragging", () => {
  it("asks when it was and whom it is about, says that a copy goes to the other side, and hides no name", async () => {
    const { calls } = await mountStaff(<VoiceScreen />, "STUDENT", { "GET /api/v1/voice": () => json(voice()), [OWN]: () => json({ items: [], form: FORM }), [FILE]: () => json(voice()) }, { me: atCollege("STUDENT") });
    // Another grievance keeps its switch.
    const hide = "Keep my name from everyone but the office and the principal";
    expect(await screen.findByRole("switch", { name: hide })).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Harassment" }));
    expect(screen.queryByRole("switch", { name: hide })).toBeNull();
    expect(screen.getByText(/is given a copy of these words and learns who wrote them/)).toBeTruthy();
    await type("What happened, and what you would like done", "ZZ it happened in the laboratory");
    const send = () => screen.getByRole("button", { name: "Send to the committee" });
    expect(send().props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByRole("checkbox", { name: "None of these" }));
    await fireEvent.press(screen.getByRole("checkbox", { name: "ZZ Principal, Principal" }));
    expect(screen.getByRole("checkbox", { name: "None of these" }).props.accessibilityState.checked).toBe(false);
    expect(screen.getByText(/The principal will not see this/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("checkbox", { name: "ZZ Presiding, Member of the committee" }));
    expect(screen.getByText(/nobody here will\. Take it to the Local Committee/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("checkbox", { name: "ZZ Presiding, Member of the committee" }));
    await type("When did it happen?", "31/02/2026");
    expect(send().props.accessibilityState.disabled).toBe(true);
    await type("When did it happen?", "3/9/2026");
    await fireEvent.press(send());
    expect(await screen.findByText("Your complaint is with the college. Follow it on this page.")).toBeTruthy();
    expect(calls().find((c) => c.line === FILE)?.body).toEqual({ kind: "HARASSMENT", text: "ZZ it happened in the laboratory", fileId: null, anonymousToStaff: false, incidentOn: "2026-09-03", about: [{ membershipId: "m5", name: "" }], noneOfThese: false });
    expect(await listQueued()).toEqual([]);
  });

  it("says where to go as well while nobody at the college could open it yet, before anything is ticked", async () => {
    const unread = FORM.map((f) => ({ ...f, people: f.people.map((p) => ({ ...p, reads: false })) }));
    await mountStaff(<StaffVoiceScreen />, "FACULTY", { [OWN]: () => json({ items: [], form: unread }) });
    expect(await screen.findByText(/Nobody else at the college can open this now.*Local Committee of the district/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Ragging" }));
    expect(screen.getByText(/Nobody else at the college can open this now.*1800-180-5522/)).toBeTruthy();
  });

  it("a member of staff complains of these two kinds alone, and is told where to go while the college has it off", async () => {
    const on = await mountStaff(<StaffVoiceScreen />, "WARDEN", { [OWN]: () => json({ items: [], form: FORM }) }, seated("WARDEN"));
    expect(await screen.findAllByRole("radio")).toHaveLength(2);
    expect(screen.getByText("You have no case")).toBeTruthy();
    await on.unmount();
    await mountStaff(<StaffVoiceScreen />, "WARDEN", { [OWN]: () => json({ items: [] }) }, seated("WARDEN"));
    expect(await screen.findByText(/no new complaint can be made here/)).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("sends an older server the complaint as it takes it, still with the name shown", async () => {
    const { calls } = await mountStaff(<VoiceScreen />, "STUDENT", { "GET /api/v1/voice": () => json(voice()), [FILE]: () => json(voice()) }, { me: atCollege("STUDENT") });
    await fireEvent.press(await screen.findByRole("radio", { name: "Ragging" }));
    await type("What happened, and what you would like done", "ZZ in the hostel at night");
    await waitFor(() => expect(screen.getByRole("button", { name: "Send to the committee" }).props.accessibilityState.disabled).toBe(false));
    await press("Send to the committee");
    await waitFor(() => expect(calls().find((c) => c.line === FILE)?.body).toEqual({ kind: "RAGGING", text: "ZZ in the hostel at night", fileId: null, anonymousToStaff: false }));
  });
});

/** What the reader who walked the case desk found on the phone (CAS-1, 4, 6, 9, 10, 15 and 16, December 2026). */
describe("the words of the case desk", () => {
  const inOrder = (...texts: string[]) => {
    const said: string[] = [];
    const walk = (x: unknown): void => (typeof x === "string" ? void said.push(x) : Array.isArray(x) ? x.forEach(walk) : void (x && walk((x as { children?: unknown }).children)));
    walk(screen.toJSON());
    return texts.map((x) => said.join("|").indexOf(x));
  };

  it("the question whom it is about has its hint under its title, and says what is missing once something is written", async () => {
    await mountStaff(<VoiceScreen />, "STUDENT", { "GET /api/v1/voice": () => json(voice()), [OWN]: () => json({ items: [], form: FORM }) }, { me: atCollege("STUDENT") });
    await fireEvent.press(await screen.findByRole("radio", { name: "Harassment" }));
    const [title, hint, first] = inOrder("Is it about one of these people?", "They are the people who could be asked to look into it.", "ZZ Principal, Principal");
    expect(title).toBeGreaterThan(0);
    expect(hint).toBeGreaterThan(title!);
    expect(first).toBeGreaterThan(hint!);
    const missing = "Tick the people it is about, or \"None of these\".";
    expect(screen.queryByText(missing)).toBeNull();
    await type("What happened, and what you would like done", "ZZ it happened in the laboratory");
    expect(screen.getByText(missing)).toBeTruthy();
    await fireEvent.press(screen.getByRole("checkbox", { name: "None of these" }));
    expect(screen.queryByText(missing)).toBeNull();
  });

  it("the form for ragging says that whoever reports it is protected, and not that their name cannot be hidden", async () => {
    await mountStaff(<StaffVoiceScreen />, "FACULTY", { [OWN]: () => json({ items: [], form: FORM }) }, seated("FACULTY"));
    await fireEvent.press(await screen.findByRole("radio", { name: "Ragging" }));
    expect(screen.getByText(/must protect the identity of whoever reports ragging/)).toBeTruthy();
    expect(screen.queryByText(/your name cannot be hidden/)).toBeNull();
  });

  it("whoever is complained of for ragging reads the committee's words, or that a complaint came; for harassment, who complained", async () => {
    const ragging = { kind: "RAGGING", text: "ZZ you made new students stand in the rain", steps: [{ code: "COPY_SENT", on: "2026-10-03", note: "", fileId: null }] };
    const first = await mountStaff(<StaffVoiceScreen />, "FACULTY", { [OWN]: () => json({ items: [party(ragging)], form: FORM }) }, seated("FACULTY"));
    expect(await screen.findByText("What you are said to have done")).toBeTruthy();
    expect(screen.getByText("ZZ you made new students stand in the rain")).toBeTruthy();
    expect(screen.getByText("The person complained of was told what is complained of")).toBeTruthy();
    expect(screen.queryByText(/A copy of the complaint was sent/)).toBeNull();
    await first.unmount();
    const second = await mountStaff(<StaffVoiceScreen />, "FACULTY", { [OWN]: () => json({ items: [party({ ...ragging, text: "", mayReply: true })], form: FORM }) }, seated("FACULTY"));
    expect(await screen.findByText("The college received a complaint of ragging about you. You may answer the committee.")).toBeTruthy();
    await second.unmount();
    await mountStaff(<StaffVoiceScreen />, "FACULTY", { [OWN]: () => json({ items: [party({ complainant: "ZZ Asha" })], form: FORM }) }, seated("FACULTY"));
    expect(await screen.findByText("The complaint was made by ZZ Asha.")).toBeTruthy();
  });

  it("a party reads what an order means, what became of the appeal, and that the college decides and is answered", async () => {
    await mountStaff(<StaffVoiceScreen />, "FACULTY", {
      [OWN]: () => json({ items: [party({ state: "ACKNOWLEDGED", waitsForDecision: true, mayReply: true, orders: [{ actionCode: "RELIEF_OTHER", relief: true, fromOn: null, toOn: null, reasons: "", state: "APPROVED", inNameOf: "PRINCIPAL", note: "ZZ another teacher takes the laboratory" }], steps: [{ code: "SHOW_CAUSE", on: "2026-10-03", note: "", fileId: null }, { code: "APPEAL_RESULT", on: "2026-10-05", note: "ZZ the authority agrees", fileId: null, result: "STANDS" }] })], form: FORM }),
    }, seated("FACULTY"));
    expect(await screen.findByText("ZZ another teacher takes the laboratory")).toBeTruthy();
    expect(screen.getByText("What was decided stands.")).toBeTruthy();
    expect(screen.getByText("ZZ the authority agrees")).toBeTruthy();
    expect(screen.getByText("Waits for the college's decision")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send my answer to the college" })).toBeTruthy();
  });

  it("the committee ticks a member entered by name, and writes in ragging what the person complained of is told", async () => {
    const { calls } = await open({ [ONE]: () => json(detail({ kind: "RAGGING", state: "ACKNOWLEDGED", waitsForDecision: true, may: ["COPY_SENT", "HEARING"], members: [{ id: "k2", name: "ZZ Parent", seat: "PARENT", waits: false, byName: true }] })), [STEPS]: written() }, "FACULTY", "ANTI_RAGGING");
    expect(await screen.findByText("Waits for the college's decision")).toBeTruthy();
    expect(screen.queryByText(/Copy sent to the person complained of/)).toBeNull();
    await press("Enter a hearing");
    expect(screen.getByRole("checkbox", { name: /^ZZ Parent, .*, Entered by name$/ })).toBeTruthy();
    await press("Enter a hearing");
    await press("Enter a step");
    await type("When it happened", "05/10/2026 11:00");
    expect(screen.getByText(/They read this and not the complaint/)).toBeTruthy();
    const send = () => screen.getAllByRole("button", { name: "Enter the step" }).at(-1)!;
    expect(send().props.accessibilityState.disabled).toBe(true);
    await type("Note", "ZZ you made new students stand in the rain");
    await fireEvent.press(send());
    await waitFor(() => expect(calls().find((c) => c.line === STEPS)?.body).toMatchObject({ code: "COPY_SENT", note: "ZZ you made new students stand in the rain" }));
  });
});

/* -------------------------------------------------- the code of conduct */

const code = (over: Record<string, unknown> = {}) => ({ current: { id: "v1", version: 2, firstDay: "2026-07-01", text: "ZZ rule one.\nZZ the last rule.", fileId: null }, versions: [], mine: null, mustSign: true, canWrite: false, ...over });
const CODE = "GET /api/v1/conduct";
const MATTERS = "GET /api/v1/cases/discipline/mine";

describe("the student's code of conduct", () => {
  it("is read to its end, where it is signed; the button is gone once it is", async () => {
    let signed = false;
    const { calls } = await mountStaff(<ConductScreen />, "STUDENT", {
      [CODE]: () => json(signed ? code({ mine: { signedOn: "2026-12-23", how: "APP" }, mustSign: false }) : code()),
      [MATTERS]: () => json({ items: [] }),
      "POST /api/v1/conduct/sign": () => ((signed = true), json({ ok: true })),
    }, { me: atCollege("STUDENT") });
    const text = await screen.findByText(/ZZ the last rule\./);
    expect(text).toBeTruthy();
    const words = screen.getAllByText(/./).map((x) => [x.props.children].flat().join(""));
    expect(words.indexOf("I have read it and will follow it")).toBeGreaterThan(words.findIndex((w) => w.endsWith("ZZ the last rule.")));
    await press("I have read it and will follow it");
    expect(await screen.findByText("You signed this on 23/12/2026.")).toBeTruthy();
    expect(calls().find((c) => c.line === "POST /api/v1/conduct/sign")?.body).toEqual({ codeId: "v1" });
    expect(screen.queryByRole("button", { name: "I have read it and will follow it" })).toBeNull();
  });

  it("shows a notice about the student first, with a reply, and an appeal once it is decided", async () => {
    const matter = party({ reference: "D/2026/2", kind: "DISCIPLINE", text: "ZZ the charge", steps: [{ code: "SHOW_CAUSE", on: "2026-12-01", note: "ZZ answer this", fileId: PDF }], days: [], mayReply: true });
    const { calls } = await mountStaff(<ConductScreen />, "STUDENT", {
      [CODE]: () => json(code({ current: null, mustSign: false })),
      [MATTERS]: () => json({ items: [matter, { ...matter, id: "c2", reference: "D/2026/1", mayReply: false, mayAppeal: true, state: "RESOLVED", finding: "PROVED", orders: [{ actionCode: "WARNING", relief: false, fromOn: null, toOn: null, reasons: "ZZ a warning", state: "APPROVED", inNameOf: "PRINCIPAL" }] }] }),
      "POST /api/v1/cases/discipline/c1/reply": () => json({ ok: true }),
      "POST /api/v1/cases/discipline/c2/appeal": () => json({ ok: true }),
    }, { me: atCollege("STUDENT") });
    expect(await screen.findByText("Matter D/2026/2")).toBeTruthy();
    expect(screen.getByText("ZZ a warning")).toBeTruthy();
    await fireEvent.press(screen.getAllByRole("button", { name: "Open the paper" })[0]!);
    expect(mockOpenWeb).toHaveBeenCalledWith("/student/conduct");
    await type("Your reply", "ZZ it was not me");
    await press("Send the reply");
    expect(await screen.findByText("Your reply was sent.")).toBeTruthy();
    expect(calls().find((c) => c.line.endsWith("/c1/reply"))?.body).toEqual({ text: "ZZ it was not me", fileId: null });
    await type("Appeal against the order", "ZZ too hard");
    await press("Send the appeal");
    await waitFor(() => expect(calls().find((c) => c.line.endsWith("/c2/appeal"))?.body).toEqual({ note: "ZZ too hard", fileId: null }));
  });

  it("is asked for on a college student's home until it is signed, and never at a school", async () => {
    const asked = await mountStaff(<ConductAsk college />, "STUDENT", { [CODE]: () => json(code()) }, { me: atCollege("STUDENT") });
    await press("Read and sign");
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/conduct");
    await asked.unmount();
    const school = await mountStaff(<ConductAsk college={false} />, "STUDENT", { [CODE]: () => json(code()) });
    await waitFor(() => expect(school.calls().map((c) => c.line)).toContain("GET /api/v1/me"));
    expect(school.calls().map((c) => c.line)).not.toContain(CODE);
  });
});

/* ------------------------------------------------- the menu and the links */

describe("where the cases stand", () => {
  const lines = (role: RoleCode, seats?: string[], modules = ["ACADEMICS", "IQAC"]) => menuFor(role, modules, [], [], undefined, true, [], seats).flatMap((g) => g.items.map((i) => i.labelKey));

  it("Cases stands for whoever holds a seat, and for the principal; an older server, which sends no seats, leaves it out", () => {
    for (const role of STAFF) {
      expect([role, lines(role, ["ICC"]).includes("casePages.nav")]).toEqual([role, true]);
      expect([role, lines(role, []).includes("casePages.nav")]).toEqual([role, role === "PRINCIPAL"]);
      expect([role, lines(role).includes("casePages.nav")]).toEqual([role, false]);
      // A case goes on for its committee with the quality module off; no new one is taken, so the principal's line goes.
      expect([role, lines(role, ["ICC"], ["ACADEMICS"]).includes("casePages.nav")]).toEqual([role, true]);
    }
    expect(lines("PRINCIPAL", [], ["ACADEMICS"])).not.toContain("casePages.nav");
  });

  it("everybody employed at a college may complain, a student has the code of conduct, and a school has none of it", () => {
    for (const role of STAFF) expect([role, lines(role, []).includes("voiceCase.navTitle")]).toEqual([role, true]);
    expect(lines("STUDENT")).toContain("casePages.navConduct");
    for (const role of Object.keys(MENU) as RoleCode[]) for (const key of ["casePages.nav", "voiceCase.navTitle", "casePages.navConduct"]) expect(menuFor(role, ["LIBRARY", "HOSTEL"], [], [], undefined, false, [], ["ICC"]).flatMap((g) => g.items.map((i) => i.labelKey))).not.toContain(key);
    for (const name of ["cases", "case", "complaint", "conduct"]) expect(HIDDEN_SCREENS).toContain(name);
  });

  it("a notice opens the case by its reference, and what the phone has no screen for goes to the web", () => {
    expect(screenFor("/cases")).toEqual({ pathname: "/(app)/cases" });
    expect(screenFor("/cases/c1")).toEqual({ pathname: "/(app)/case", params: { caseId: "c1" } });
    expect(screenFor("/staff/voice")).toEqual({ pathname: "/(app)/complaint" });
    expect(screenFor("/student/conduct")).toEqual({ pathname: "/(app)/conduct" });
    for (const web of ["/cases/new", "/cases/discipline", "/cases/conduct", "/cases/report", "/cases/discipline/c1"]) expect([web, screenFor(web)]).toEqual([web, null]);
    expect(webPageFor("/(app)/conduct", "/student")).toBe("/student/conduct");
  });
});
