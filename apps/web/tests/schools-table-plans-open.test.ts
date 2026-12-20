/**
 * Who may enroll, on the Schools tab (src/app/root/subscriptions/schools-table.tsx; decision 0012, decision 6): a row's
 * two switches, beside premium's in its column group, and the bar's three acts over the chosen schools, are asked and
 * held as premium's are. A row's switch turned on is asked as a preview, then held behind the toast with Undo: an Undo
 * writes nothing, the toast's going writes it, and the page hidden sends it to the enrolment door, each with what the
 * preview was reckoned against and what it showed a person pays there. One turned off asks first, and its Confirm sends
 * the same. The bar's "on" acts are held the same way, and its "off" asks first, for the role chosen in its sheet.
 * While a row's switch is held, that school's controls and the bar wait. A college draws no Teachers switch. A list
 * read without the enrolment draws none of this. The row's off sheet and the bar's take an optional reason, with a hint
 * of their own, which Confirm sends, trimmed, where it is not blank. A row's plan off sheet refused at Confirm because
 * what it was asked against changed meanwhile goes, its refusal said in a toast, and a redraw is asked; the switch
 * pressed once the rows are drawn again asks against its row as then drawn, with the reason as typed: the next plan off
 * sheet a row opens takes a kept reason, or lets it go where it is another school's or switch's. A refusal on other
 * grounds stays in the sheet.
 *
 * WHAT RUNS HERE IS THE REAL COMPONENT in a real DOM, drawn as tests/schools-table-late-undo.test.ts draws it: jsdom borrowed
 * from the phone app's jest, this app's own react-dom. The action module, the router, the toast and next/link are stood in
 * for; the held writes are the real ones, their early send reaching a stubbed fetch. No dictionary is provided: the table's
 * words read as their keys.
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { plansOpenSwitchAction, plansOpenBulkAction, refresh, toast, dismiss } = vi.hoisted(() => ({ plansOpenSwitchAction: vi.fn(), plansOpenBulkAction: vi.fn(), refresh: vi.fn(), toast: vi.fn(), dismiss: vi.fn() }));
vi.mock("@/app/root/subscriptions/actions", () => ({ premiumSwitchAction: vi.fn(), bulkAction: vi.fn(), termsAction: vi.fn(), paymentAction: vi.fn(), offerAction: vi.fn(), plansOpenAction: vi.fn(), plansOpenSwitchAction, plansOpenBulkAction }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast, dismiss }) }));
vi.mock("next/link", async () => {
  const React = await import("react");
  return { default: ({ href, className, children }: { href: string; className?: string; children?: unknown }) => React.createElement("a", { href, className }, children as never) };
});

type DomWindow = Window & typeof globalThis;
type Jsdom = { JSDOM: new (html: string, options?: { url?: string; pretendToBeVisual?: boolean }) => { window: DomWindow } };

function loadJsdom(): Jsdom {
  const here = dirname(fileURLToPath(import.meta.url));
  const mobile = createRequire(resolve(here, "../../mobile/package.json"));
  const jestExpo = createRequire(mobile.resolve("jest-expo/package.json"));
  const environment = createRequire(jestExpo.resolve("jest-environment-jsdom/package.json"));
  return environment("jsdom") as Jsdom;
}

type ReactModule = typeof import("react");
type Root = { render(node: unknown): void; unmount(): void };
type Row = import("@/app/root/subscriptions/schools-table").SchoolRow;
type Held = { title?: string; onUndo?: () => void; onCommit?: () => void };

/** The early send's door: a stubbed fetch answering 200. */
const doorFetch = vi.fn<(url: string, init?: { method?: string; body?: string }) => Promise<Response>>(async () => new Response(null, { status: 200 }));

let dom: { window: DomWindow };
let React: ReactModule;
let createRoot: (container: Element) => Root;
let SchoolsTable: (typeof import("@/app/root/subscriptions/schools-table"))["SchoolsTable"];
const mounted: { root: Root; host: HTMLElement }[] = [];

beforeAll(async () => {
  dom = new (loadJsdom().JSDOM)("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/root/subscriptions", pretendToBeVisual: true });
  const win = dom.window;
  for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "Element", "Node", "Event", "KeyboardEvent", "FocusEvent", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"] as const) {
    vi.stubGlobal(name, name === "window" ? win : (win as unknown as Record<string, unknown>)[name]);
  }
  vi.stubGlobal("self", win);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", doorFetch);
  React = await import("react");
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  SchoolsTable = (await import("@/app/root/subscriptions/schools-table")).SchoolsTable;
});

afterEach(async () => {
  for (const { root, host } of mounted.splice(0)) {
    await React.act(async () => root.unmount());
    host.remove();
  }
  for (const stand of [plansOpenSwitchAction, plansOpenBulkAction, refresh, toast, dismiss]) stand.mockReset();
  doorFetch.mockClear();
});

afterAll(() => {
  dom?.window.close();
  vi.unstubAllGlobals();
});

/** ZZ Premium School as a row draws it: terms not set, premium off; teachers may enroll there, students may not. */
const ROW: Row = {
  id: "s1",
  name: "ZZ Premium School",
  college: false,
  termsSet: false,
  pays: null,
  premium: "ZZ premium",
  students: false,
  teachers: false,
  renews: null,
  state: "Active",
  tone: "ok",
  seen: { termsSetAt: null, premiumStudents: false, premiumTeachers: false, subscription: { mode: "OURS" }, premium: { mode: "OURS" } },
  plans: { students: false, teachers: true },
};
const OURS = { discountBps: null, monthPaise: null, yearPaise: null };
/** What a row's preview answers it was reckoned against: the switches the row showed, with the prices as they stand. */
const PLANS_EXPECT = { students: false, teachers: true, studentPrice: { discountBps: 5_000, monthPaise: null, yearPaise: null }, teacherPrice: OURS };
/** What a preview showed a person pays there, as the stand-in answers it. */
const SHOWN = { student: { monthPaise: 5_000, yearPaise: 50_000 }, teacher: { monthPaise: 19_900, yearPaise: 199_900 } };

async function mount(rows: Row[] = [ROW]): Promise<HTMLElement> {
  const host = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ root, host });
  await React.act(async () => root.render(React.createElement(SchoolsTable, { rows })));
  return host;
}

/** The rows drawn again from the server, as the page's refresh draws them: the same table, given the rows anew. */
async function redraw(rows: Row[]): Promise<void> {
  const { root } = mounted.at(-1)!;
  await React.act(async () => root.render(React.createElement(SchoolsTable, { rows })));
}

/** The row's switch door and the bulk door as the server answers them: every preview and save taken. */
function answering(): void {
  plansOpenSwitchAction.mockImplementation(async (_schoolId: string, body: { preview: boolean }) => ({ ok: true, changed: true, sentence: body.preview ? "ZZ what it would do" : "ZZ what it did", ...(body.preview ? { plansExpect: PLANS_EXPECT, shown: SHOWN } : {}) }));
  plansOpenBulkAction.mockImplementation(async (body: { preview?: boolean }) => ({ ok: true, changed: true, sentence: body.preview ? "ZZ what the act would do" : "ZZ what the act did" }));
}

const byTestId = <T extends HTMLElement = HTMLButtonElement>(host: HTMLElement, id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
const planSwitch = (host: HTMLElement, role: "students" | "teachers", id = "s1") => byTestId(host, `plans-open-${role}-${id}`);
const button = (scope: ParentNode, text: string) => [...scope.querySelectorAll("button")].find((b) => (b.textContent ?? "").includes(text)) ?? null;
const switchBodies = () => plansOpenSwitchAction.mock.calls.map((c) => c[1] as { preview: boolean });
/** A body's keys in order, a key whose value is undefined left out, as JSON leaves it out. */
const keysOf = (body: object) => Object.entries(body).filter(([, value]) => value !== undefined).map(([key]) => key).join(" ");
const bulkBodies = () => plansOpenBulkAction.mock.calls.map((c) => c[0] as { preview?: boolean });
const held = () => toast.mock.calls.map((c) => c[0] as Held).filter((options) => options.onCommit).at(-1);

async function click(target: HTMLElement): Promise<void> {
  await React.act(async () => {
    target.click();
  });
}

/** Every call to the two stand-ins answered, and what their answers moved drawn. */
async function answered(): Promise<void> {
  await React.act(async () => {
    await Promise.all([...plansOpenSwitchAction.mock.results, ...plansOpenBulkAction.mock.results].map((r) => Promise.resolve(r.value).catch(() => undefined)));
  });
}

async function type(input: HTMLInputElement, value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
  await React.act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
}

/** The text field of a sheet whose label begins with the key (no dictionary: a label reads as its key). */
function field(scope: HTMLElement, key: string): HTMLInputElement {
  const label = [...scope.querySelectorAll("label")].find((l) => (l.textContent ?? "").startsWith(key));
  if (!label) throw new Error(`no field labelled ${key}`);
  return dom.window.document.getElementById(label.htmlFor) as HTMLInputElement;
}

/** The hint of each text field of a sheet, read through the field's aria-describedby. */
const hintsOf = (scope: HTMLElement) => [...scope.querySelectorAll("input")].map((input) => dom.window.document.getElementById(input.getAttribute("aria-describedby") ?? "")?.textContent ?? "");
/** A save's reason as its body carries it, "none" where it carries none. */
const reasonOf = (body: { reason?: string }) => body.reason ?? "none";

/** The row's Teachers switch turned off: pressed once enabled, its sheet drawn and its preview answered. */
async function openRowSheet(host: HTMLElement): Promise<HTMLElement> {
  await vi.waitFor(() => expect(planSwitch(host, "teachers")!.disabled).toBe(false));
  await click(planSwitch(host, "teachers")!);
  await vi.waitFor(() => expect(byTestId(host, "plans-open-off-sheet")).not.toBeNull());
  await answered();
  return byTestId<HTMLElement>(host, "plans-open-off-sheet")!;
}

/** The page hidden: every write still held goes to its door. */
async function hidePage(): Promise<void> {
  const document = dom.window.document;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  try {
    await React.act(async () => {
      document.dispatchEvent(new dom.window.Event("visibilitychange"));
    });
  } finally {
    delete (document as unknown as Record<string, unknown>).visibilityState;
  }
  await vi.waitFor(() => expect(doorFetch).toHaveBeenCalled());
  await React.act(async () => {
    await doorFetch.mock.results.at(-1)?.value;
  });
}

const BAR = ["bulk-plans-students-on", "bulk-plans-teachers-on", "bulk-plans-off"] as const;

describe("who may enroll, on the Schools tab (decision 0012, decision 6)", () => {
  it("a row's switch turned on is asked with the switches the row showed, held behind the toast and drawn on; Undo writes nothing; let go, it is written once, with what its preview was reckoned against and what it showed a person pays there", async () => {
    answering();
    const host = await mount();
    expect(planSwitch(host, "students")!.getAttribute("aria-checked")).toBe("false");
    await click(planSwitch(host, "students")!);
    await vi.waitFor(() => expect(held()).toBeTruthy());
    expect(switchBodies()).toEqual([{ role: "students", on: true, seen: { students: false, teachers: true }, preview: true }]);
    expect(held()!.title).toBe("ZZ what it would do");
    expect(planSwitch(host, "students")!.getAttribute("aria-checked")).toBe("true");
    await React.act(async () => held()!.onUndo!());
    expect(planSwitch(host, "students")!.getAttribute("aria-checked")).toBe("false");
    expect(switchBodies().filter((b) => !b.preview)).toEqual([]);

    await click(planSwitch(host, "students")!);
    await vi.waitFor(() => expect(switchBodies().filter((b) => b.preview)).toHaveLength(2));
    await answered();
    await React.act(async () => held()!.onCommit!());
    await vi.waitFor(() => expect(switchBodies().filter((b) => !b.preview).map(keysOf), "the commit's body").toEqual(["role on seen expect shown preview"]));
    expect(switchBodies().filter((b) => !b.preview)).toEqual([{ role: "students", on: true, seen: { students: false, teachers: true }, expect: PLANS_EXPECT, shown: SHOWN, preview: false }]);
    await answered();
    expect(refresh).toHaveBeenCalled();
    expect(doorFetch).not.toHaveBeenCalled();
  });

  it("a row's switch held when the page is hidden goes to the enrolment door with what its preview was reckoned against and what it showed a person pays there", async () => {
    answering();
    const host = await mount();
    await click(planSwitch(host, "students")!);
    await vi.waitFor(() => expect(held()).toBeTruthy());
    await hidePage();
    expect(doorFetch).toHaveBeenCalledTimes(1);
    const [url, init] = doorFetch.mock.calls[0]!;
    expect(url).toBe("/api/v1/operator/schools/s1/plans-open");
    expect(init?.method).toBe("PUT");
    expect(Object.keys(JSON.parse(String(init?.body))).join(" "), "the early send's body").toBe("students expect shown");
    expect(JSON.parse(String(init?.body))).toEqual({ students: true, expect: PLANS_EXPECT, shown: SHOWN });
  });

  it("a row's switch turned off asks first, in a sheet with the server's sentence, and is written only on Confirm, with what its preview was reckoned against and what it showed a person pays there", async () => {
    answering();
    const host = await mount();
    await click(planSwitch(host, "teachers")!);
    await vi.waitFor(() => expect(byTestId(host, "plans-open-off-sheet")).not.toBeNull());
    await answered();
    const sheet = byTestId<HTMLElement>(host, "plans-open-off-sheet")!;
    expect(sheet.textContent).toContain("subs.plansOpenOffTitleTeachers");
    expect(sheet.textContent).toContain("ZZ what it would do");
    expect(held()).toBeUndefined();
    expect(switchBodies()).toEqual([{ role: "teachers", on: false, seen: { students: false, teachers: true }, preview: true }]);
    await click(button(sheet, "common.confirm")!);
    await vi.waitFor(() => expect(switchBodies().filter((b) => !b.preview).map(keysOf), "the Confirm's body").toEqual(["role on seen expect shown preview"]));
    expect(switchBodies().filter((b) => !b.preview)).toEqual([{ role: "teachers", on: false, seen: { students: false, teachers: true }, expect: PLANS_EXPECT, shown: SHOWN, preview: false }]);
  });

  it("while a row's switch is held, that school's switches and the bar wait, and its Undo lets them go", async () => {
    answering();
    const host = await mount();
    await click(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    const school = ["premium-students-s1", "premium-teachers-s1", "plans-open-teachers-s1"];
    for (const id of [...school, ...BAR]) expect(byTestId(host, id)!.disabled, id).toBe(false);
    await click(planSwitch(host, "students")!);
    await vi.waitFor(() => expect(held()).toBeTruthy());
    for (const id of [...school, ...BAR]) expect(byTestId(host, id)!.disabled, id).toBe(true);
    await React.act(async () => held()!.onUndo!());
    for (const id of [...school, ...BAR]) expect(byTestId(host, id)!.disabled, id).toBe(false);
  });

  it("the bar's \"on\" is held behind the toast over the chosen schools, its Undo writing nothing; let go, it is written once by the bulk act", async () => {
    answering();
    const host = await mount();
    await click(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    await click(byTestId(host, "bulk-plans-students-on")!);
    await vi.waitFor(() => expect(held()).toBeTruthy());
    expect(bulkBodies()).toEqual([{ schoolIds: ["s1"], action: "STUDENTS_ON", preview: true }]);
    expect(planSwitch(host, "students")!.getAttribute("aria-checked")).toBe("true");
    await React.act(async () => held()!.onUndo!());
    expect(planSwitch(host, "students")!.getAttribute("aria-checked")).toBe("false");
    expect(bulkBodies().filter((b) => !b.preview)).toEqual([]);

    await click(byTestId(host, "bulk-plans-teachers-on")!);
    await vi.waitFor(() => expect(bulkBodies().filter((b) => b.preview)).toHaveLength(2));
    await answered();
    await hidePage();
    const [url, init] = doorFetch.mock.calls.at(-1)!;
    expect(url).toBe("/api/v1/operator/plans-open/bulk");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ schoolIds: ["s1"], action: "TEACHERS_ON" });
  });

  it("the bar's \"off\" asks first, for the role chosen in its sheet, and its Confirm writes the schools its preview named", async () => {
    answering();
    const host = await mount();
    await click(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    await click(byTestId(host, "bulk-plans-off")!);
    await vi.waitFor(() => expect(byTestId(host, "bulk-plans-sheet")).not.toBeNull());
    await answered();
    const sheet = byTestId<HTMLElement>(host, "bulk-plans-sheet")!;
    expect(bulkBodies()).toEqual([{ schoolIds: ["s1"], action: "STUDENTS_OFF", preview: true }]);
    await click(button(sheet, "subs.colPlansOpenTeachers")!);
    await vi.waitFor(() => expect(bulkBodies().at(-1)).toEqual({ schoolIds: ["s1"], action: "TEACHERS_OFF", preview: true }));
    await answered();
    expect(sheet.textContent).toContain("ZZ what the act would do");
    expect(held()).toBeUndefined();
    await click(button(sheet, "common.confirm")!);
    await vi.waitFor(() => expect(bulkBodies().filter((b) => !b.preview)).toEqual([{ schoolIds: ["s1"], action: "TEACHERS_OFF" }]));
  });

  it("a college draws no Teachers switch; a list read without the enrolment draws no enrolment switch and no enrolment act", async () => {
    answering();
    const host = await mount([ROW, { ...ROW, id: "c1", name: "ZZ College", college: true, plans: { students: true, teachers: false } }]);
    expect(planSwitch(host, "students", "c1")).not.toBeNull();
    expect(planSwitch(host, "teachers", "c1")).toBeNull();
    expect(planSwitch(host, "teachers", "s1")).not.toBeNull();

    const bare = await mount([{ ...ROW, id: "s2", plans: undefined }]);
    expect(planSwitch(bare, "students", "s2")).toBeNull();
    await click(bare.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    for (const id of BAR) expect(byTestId(bare, id), id).toBeNull();
  });

  it("a row's switch turned off takes an optional reason in its sheet, with a hint of its own: Confirm sends it trimmed, and a reason of spaces alone is not sent", async () => {
    answering();
    const host = await mount();
    const saves = () => plansOpenSwitchAction.mock.calls.map((c) => c[1] as { preview: boolean; reason?: string }).filter((b) => !b.preview);
    let sheet = await openRowSheet(host);
    expect(hintsOf(sheet), "the row's hint").toEqual(["subs.plansOpenReasonHint"]);
    await type(field(sheet, "subs.reasonOptional"), "   ");
    await click(button(sheet, "common.confirm")!);
    await vi.waitFor(() => expect(saves()).toHaveLength(1));
    await answered();
    expect(byTestId(host, "plans-open-off-sheet"), "the row's sheet").toBeNull();
    sheet = await openRowSheet(host);
    await type(field(sheet, "subs.reasonOptional"), "  ZZ the pilot ended  ");
    await click(button(sheet, "common.confirm")!);
    await vi.waitFor(() => expect(saves()).toHaveLength(2));
    expect(saves().map(reasonOf), "the row's reasons").toEqual(["none", "ZZ the pilot ended"]);
  });

  it("the bar's sheet that switches enrolling off takes an optional reason with the same hint, kept while the role is changed in it: Confirm sends it trimmed, and a reason of spaces alone is not sent", async () => {
    answering();
    const host = await mount();
    const saves = () => plansOpenBulkAction.mock.calls.map((c) => c[0] as { preview?: boolean; reason?: string; action?: string }).filter((b) => !b.preview);
    await click(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    await vi.waitFor(() => expect(byTestId(host, "bulk-plans-off")!.disabled).toBe(false));
    await click(byTestId(host, "bulk-plans-off")!);
    await vi.waitFor(() => expect(byTestId(host, "bulk-plans-sheet")).not.toBeNull());
    await answered();
    let sheet = byTestId<HTMLElement>(host, "bulk-plans-sheet")!;
    expect(hintsOf(sheet), "the bar's hint").toEqual(["subs.plansOpenReasonHint"]);
    await type(field(sheet, "subs.reasonOptional"), "   ");
    await click(button(sheet, "common.confirm")!);
    await vi.waitFor(() => expect(saves()).toHaveLength(1));
    await answered();
    expect(byTestId(host, "bulk-plans-sheet"), "the bar's sheet").toBeNull();
    await click(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    await vi.waitFor(() => expect(byTestId(host, "bulk-plans-off")!.disabled).toBe(false));
    await click(byTestId(host, "bulk-plans-off")!);
    await vi.waitFor(() => expect(byTestId(host, "bulk-plans-sheet")).not.toBeNull());
    await answered();
    sheet = byTestId<HTMLElement>(host, "bulk-plans-sheet")!;
    await type(field(sheet, "subs.reasonOptional"), "  ZZ the term is over  ");
    await click(button(sheet, "subs.colPlansOpenTeachers")!);
    await vi.waitFor(() => expect(bulkBodies().at(-1)).toEqual({ schoolIds: ["s1"], action: "TEACHERS_OFF", preview: true }));
    await answered();
    expect(field(sheet, "subs.reasonOptional").value, "kept").toBe("  ZZ the term is over  ");
    await click(button(sheet, "common.confirm")!);
    await vi.waitFor(() => expect(saves()).toHaveLength(2));
    expect(saves().map(reasonOf), "the bar's reasons").toEqual(["none", "ZZ the term is over"]);
    expect(saves().map((b) => b.action), "acts").toEqual(["STUDENTS_OFF", "TEACHERS_OFF"]);
  });

  it("a row's plan off sheet refused at Confirm because what it was asked against changed meanwhile goes, its refusal said in a toast, and a redraw is asked; the switch pressed once the rows are drawn again asks and saves against its row as then drawn, with the reason as typed", async () => {
    const shownNow = { ...SHOWN, teacher: { monthPaise: 24_900, yearPaise: 249_900 } };
    plansOpenSwitchAction
      .mockResolvedValueOnce({ ok: true, changed: true, sentence: "ZZ what it would do", plansExpect: PLANS_EXPECT, shown: SHOWN })
      .mockResolvedValueOnce({ ok: false, error: "ZZ changed meanwhile", stale: true })
      .mockResolvedValueOnce({ ok: true, changed: true, sentence: "ZZ what it would do now", plansExpect: { ...PLANS_EXPECT, students: true }, shown: shownNow })
      .mockResolvedValueOnce({ ok: true, changed: true, sentence: "ZZ what it did" });
    const host = await mount();
    const sheet = () => byTestId<HTMLElement>(host, "plans-open-off-sheet");
    await type(field(await openRowSheet(host), "subs.reasonOptional"), "  ZZ contract ended  ");
    await click(button(sheet()!, "common.confirm")!);
    await vi.waitFor(() => expect(switchBodies()).toHaveLength(2));
    await answered();
    expect(sheet() ? "open" : "closed", "the sheet after the refusal").toBe("closed");
    expect(toast.mock.calls.map((c) => c[0] as { tone: string; description?: string }).map((o) => `${o.tone}: ${o.description}`), "the toasts after the refusal").toEqual(["danger: ZZ changed meanwhile"]);
    expect(refresh.mock.calls.length, "the redraws after the refusal").toBe(1);
    await redraw([{ ...ROW, plans: { students: true, teachers: true } }]);
    const next = await openRowSheet(host);
    expect(next.textContent).toContain("ZZ what it would do now");
    expect(field(next, "subs.reasonOptional").value, "the reason in the next sheet").toBe("  ZZ contract ended  ");
    await click(button(next, "common.confirm")!);
    await vi.waitFor(() => expect(switchBodies()).toHaveLength(4));
    await answered();
    expect(switchBodies(), "the four bodies").toEqual([
      { role: "teachers", on: false, seen: { students: false, teachers: true }, preview: true },
      { role: "teachers", on: false, seen: { students: false, teachers: true }, expect: PLANS_EXPECT, shown: SHOWN, preview: false, reason: "ZZ contract ended" },
      { role: "teachers", on: false, seen: { students: true, teachers: true }, preview: true },
      { role: "teachers", on: false, seen: { students: true, teachers: true }, expect: { ...PLANS_EXPECT, students: true }, shown: shownNow, preview: false, reason: "ZZ contract ended" },
    ]);
    expect(sheet(), "the sheet after the second save").toBeNull();
  });

  it("a row's plan off sheet refused at Confirm on other grounds stays open with the refusal under the server's sentence, and its Confirm is sent again", async () => {
    plansOpenSwitchAction
      .mockResolvedValueOnce({ ok: true, changed: true, sentence: "ZZ what it would do", plansExpect: PLANS_EXPECT, shown: SHOWN })
      .mockResolvedValueOnce({ ok: false, error: "ZZ not now" })
      .mockResolvedValueOnce({ ok: true, changed: true, sentence: "ZZ what it did" });
    const host = await mount();
    const sheet = () => byTestId<HTMLElement>(host, "plans-open-off-sheet");
    await click(button(await openRowSheet(host), "common.confirm")!);
    await vi.waitFor(() => expect(switchBodies()).toHaveLength(2));
    await answered();
    expect(sheet() ? "open" : "closed", "the sheet after a refusal on other grounds").toBe("open");
    expect(sheet()!.querySelector('[role="alert"]')?.textContent, "the sheet's refusal").toBe("ZZ not now");
    expect(toast, "the toasts after a refusal on other grounds").not.toHaveBeenCalled();
    expect(refresh, "the redraws after a refusal on other grounds").not.toHaveBeenCalled();
    await click(button(sheet()!, "common.confirm")!);
    await vi.waitFor(() => expect(switchBodies()).toHaveLength(3));
    await answered();
    expect(switchBodies()[2], "the Confirm sent again").toEqual(switchBodies()[1]);
    expect(sheet(), "the sheet after its answer").toBeNull();
  });

  it("a reason kept from a row's plan off sheet closed by a refusal because what it was asked against changed meanwhile is let go when the next plan off sheet a row opens, whichever school's: the first school's, opened after another's, starts with none", async () => {
    const preview = { ok: true, changed: true, sentence: "ZZ what it would do", plansExpect: PLANS_EXPECT, shown: SHOWN };
    plansOpenSwitchAction.mockResolvedValue(preview).mockResolvedValueOnce(preview).mockResolvedValueOnce({ ok: false, error: "ZZ changed meanwhile", stale: true });
    const host = await mount([ROW, { ...ROW, id: "s2", name: "ZZ Off Sheet Other" }]);
    const sheet = () => byTestId<HTMLElement>(host, "plans-open-off-sheet");
    await type(field(await openRowSheet(host), "subs.reasonOptional"), "ZZ contract ended");
    await click(button(sheet()!, "common.confirm")!);
    await vi.waitFor(() => expect(switchBodies()).toHaveLength(2));
    await answered();
    await click(planSwitch(host, "teachers", "s2")!);
    await vi.waitFor(() => expect(switchBodies()).toHaveLength(3));
    await answered();
    expect(field(sheet()!, "subs.reasonOptional").value, "the reason in the other school's sheet").toBe("");
    await click(button(sheet()!, "common.cancel")!);
    await click(planSwitch(host, "teachers")!);
    await vi.waitFor(() => expect(switchBodies()).toHaveLength(4));
    await answered();
    expect(field(sheet()!, "subs.reasonOptional").value, "the reason in the first school's sheet").toBe("");
  });

  it("a reason kept from a row's plan off sheet closed by a refusal because what it was asked against changed meanwhile is let go when the same school's other switch's plan off sheet opens", async () => {
    const preview = { ok: true, changed: true, sentence: "ZZ what it would do", plansExpect: PLANS_EXPECT, shown: SHOWN };
    plansOpenSwitchAction.mockResolvedValue(preview).mockResolvedValueOnce(preview).mockResolvedValueOnce({ ok: false, error: "ZZ changed meanwhile", stale: true });
    const host = await mount([{ ...ROW, plans: { students: true, teachers: true } }]);
    const sheet = () => byTestId<HTMLElement>(host, "plans-open-off-sheet");
    await type(field(await openRowSheet(host), "subs.reasonOptional"), "ZZ contract ended");
    await click(button(sheet()!, "common.confirm")!);
    await vi.waitFor(() => expect(switchBodies()).toHaveLength(2));
    await answered();
    await click(planSwitch(host, "students")!);
    await vi.waitFor(() => expect(switchBodies()).toHaveLength(3));
    await answered();
    expect(field(sheet()!, "subs.reasonOptional").value, "the reason in its other switch's sheet").toBe("");
  });
});
