/**
 * Who may enroll at a school, on its card (src/app/root/[schoolId]/terms-controls.tsx; decision 0012, decision 6): the
 * two switches "Students may enroll" and "Teachers may enroll" sit beside premium's and are asked and held as premium's
 * are. One turned on is asked as a preview, then held behind the toast with Undo, drawn on while held: an Undo writes
 * nothing, and the toast's going writes it once, with the switch, the enrolment as the card read it and what the
 * preview showed a person pays there. One turned off asks first in a sheet of its own, with the server's sentence, and
 * writes only on Confirm, with the same; refused as changed meanwhile, the sheet closes. While a switch is held the
 * card's other controls wait. A held switch the page sends as it is hidden goes to the enrolment door with the same
 * body. A college has no Teachers switch. The plan prices sheet asks the server's sentence for the setting chosen and
 * saves that setting against the enrolment as read.
 * The plan prices sheet asks the server nothing for a figure it cannot read, and its alert says why its Save waits, in
 * the writer's own sentence for that figure's rule, letting go of a refusal of earlier figures; a figure it can read is
 * the server's to judge, its refusal drawn there.
 * Where a save or a preview of the plan prices sheet is refused because the enrolment changed meanwhile, its sentence
 * goes and Save waits; the card drawn again, a plan not changed in the sheet shows its price as it now stands, and a
 * plan changed in it keeps what was typed.
 * The off sheet takes an optional reason, with a hint of its own, which Confirm sends, trimmed, where it is not blank;
 * a reason typed there that a refusal as changed meanwhile closes is drawn again in that switch's next off sheet, once.
 *
 * WHAT RUNS HERE IS THE REAL COMPONENT in a real DOM, drawn as tests/terms-controls-held-payment.test.ts draws it: jsdom
 * borrowed from the phone app's jest, this app's own react-dom. The two action modules the card imports, the router and the
 * toast are stood in for; the held writes (usePendingWrites) are the real ones, their early send reaching a stubbed fetch. No
 * dictionary is provided: the card's sentences read as their keys.
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { plansOpenAction, refresh, toast, dismiss } = vi.hoisted(() => ({ plansOpenAction: vi.fn(), refresh: vi.fn(), toast: vi.fn(), dismiss: vi.fn() }));
vi.mock("@/app/root/subscriptions/actions", () => ({ paymentAction: vi.fn(), termsAction: vi.fn(), premiumSwitchAction: vi.fn(), bulkAction: vi.fn(), offerAction: vi.fn(), plansOpenAction, plansOpenSwitchAction: vi.fn(), plansOpenBulkAction: vi.fn() }));
vi.mock("@/app/root/colleges/actions", () => ({ setSchoolModuleAction: vi.fn() }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast, dismiss }) }));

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
type Props = import("@/app/root/[schoolId]/terms-controls").TermsControlsProps;
type Body = Record<string, unknown> & { preview?: boolean };
type Held = { title?: string; onUndo?: () => void; onCommit?: () => void };

/** The early send's door: a stubbed fetch answering 200. */
const doorFetch = vi.fn<(url: string, init?: { method?: string; body?: string }) => Promise<Response>>(async () => new Response(null, { status: 200 }));

let dom: { window: DomWindow };
let React: ReactModule;
let createRoot: (container: Element) => Root;
let TermsControls: (typeof import("@/app/root/[schoolId]/terms-controls"))["TermsControls"];
const mounted: { root: Root; host: HTMLElement }[] = [];

beforeAll(async () => {
  dom = new (loadJsdom().JSDOM)("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/root/s1", pretendToBeVisual: true });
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
  TermsControls = (await import("@/app/root/[schoolId]/terms-controls")).TermsControls;
});

afterEach(async () => {
  for (const { root, host } of mounted.splice(0)) {
    await React.act(async () => root.unmount());
    host.remove();
  }
  for (const stand of [plansOpenAction, refresh, toast, dismiss]) stand.mockReset();
  doorFetch.mockClear();
});

afterAll(() => {
  dom?.window.close();
  vi.unstubAllGlobals();
});

const OURS = { discountBps: null, monthPaise: null, yearPaise: null };
/** The enrolment as the card reads it: teachers may enroll, students may not, both plans at our price. */
const PLANS = { students: false, teachers: true, studentPrice: OURS, teacherPrice: OURS };
/** What a preview showed a person pays there, as the stand-in answers it. */
const SHOWN = { student: { monthPaise: 5_000, yearPaise: 50_000 }, teacher: { monthPaise: 19_900, yearPaise: 199_900 } };
type Opened = { college?: boolean };
const props = (opened: Opened = {}): Props => ({
  schoolId: "s1",
  school: "ZZ Premium School",
  college: opened.college ?? false,
  expect: { termsSetAt: null, premiumStudents: true, premiumTeachers: true, subscription: { mode: "OURS" }, premium: { mode: "OURS" }, note: null },
  ours: { subscriptionPaise: 10_000, subscriptionDiscountBps: 0, premiumPaise: 5_000, premiumDiscountBps: 0 },
  premiumLines: [],
  payment: { fromStatus: "ACTIVE", fromDueAt: "2027-01-10", today: "2026-11-26", billPaise: 412_000 },
  viduraOff: false,
  initialSheet: null,
  plansOpen: opened.college ? { ...PLANS, teachers: false } : PLANS,
  ourPlans: { STUDENT: { monthPaise: 9_900, yearPaise: 99_900 }, TEACHER: { monthPaise: 19_900, yearPaise: 199_900 } },
});

async function mount(opened: Opened = {}): Promise<HTMLElement> {
  const host = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ root, host });
  await React.act(async () => root.render(React.createElement(TermsControls, props(opened))));
  return host;
}

/** The enrolment door as the server answers it: a preview's sentence and a save's, both taken. */
function answering(): void {
  plansOpenAction.mockImplementation(async (_schoolId: string, body: Body) => ({ ok: true, changed: true, sentence: body.preview ? "ZZ what it would do" : "ZZ what it did", ...(body.preview ? { shown: SHOWN } : {}) }));
}

const byTestId = <T extends HTMLElement = HTMLButtonElement>(host: HTMLElement, id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
const planSwitch = (host: HTMLElement, role: "students" | "teachers") => byTestId(host, `card-plans-open-${role}`)!;
const button = (scope: ParentNode, text: string) => [...scope.querySelectorAll("button")].find((b) => (b.textContent ?? "").includes(text)) ?? null;
const bodies = () => plansOpenAction.mock.calls.map((c) => c[1] as Body);
const previews = () => bodies().filter((b) => b.preview);
const saves = () => bodies().filter((b) => !b.preview);
/** The hint of each text field of a sheet, read through the field's aria-describedby. */
const hintsOf = (scope: HTMLElement) => [...scope.querySelectorAll("input")].map((input) => dom.window.document.getElementById(input.getAttribute("aria-describedby") ?? "")?.textContent ?? "");
/** A save's reason as its body carries it, "none" where it carries none. */
const reasonOf = (body: Body) => (typeof body.reason === "string" ? body.reason : "none");
/** A body's keys in order, a key whose value is undefined left out, as JSON leaves it out. */
const keysOf = (body: object) => Object.entries(body).filter(([, value]) => value !== undefined).map(([key]) => key).join(" ");
/** The last toast that holds a write: its sentence, its Undo and its commit. */
const held = () => toast.mock.calls.map((c) => c[0] as Held).filter((options) => options.onCommit).at(-1);

async function click(target: HTMLElement): Promise<void> {
  await React.act(async () => {
    target.click();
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

function field(scope: HTMLElement, key: string): HTMLInputElement {
  const label = [...scope.querySelectorAll("label")].find((l) => (l.textContent ?? "").startsWith(key));
  if (!label) throw new Error(`no field labelled ${key}`);
  return dom.window.document.getElementById(label.htmlFor) as HTMLInputElement;
}

/** Every call to the action stand-in answered, and what their answers moved drawn. */
async function answered(): Promise<void> {
  await React.act(async () => {
    await Promise.all(plansOpenAction.mock.results.map((r) => Promise.resolve(r.value).catch(() => undefined)));
  });
}

/** Pressed, and its preview answered: for a switch turned on, held behind its toast. */
async function press(target: HTMLElement): Promise<void> {
  const before = previews().length;
  await click(target);
  await vi.waitFor(() => expect(previews().length).toBeGreaterThan(before));
  await answered();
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

/** The card's own controls for this school, which wait while one of its writes is held. */
const CONTROLS = ["card-premium-students", "card-premium-teachers", "card-plans-open-teachers", "change-subscription", "change-premium", "change-plan-prices", "record-payment"] as const;

describe("who may enroll, on the school's card (decision 0012, decision 6)", () => {
  it("a switch turned on is asked as a preview, then held behind the toast with Undo and drawn on; Undo writes nothing and draws it off", async () => {
    answering();
    const host = await mount();
    expect(planSwitch(host, "students").getAttribute("aria-checked")).toBe("false");
    await press(planSwitch(host, "students"));
    expect(previews()).toEqual([{ students: true, expect: PLANS, preview: true }]);
    const options = held();
    expect(options?.title).toBe("ZZ what it would do");
    expect(planSwitch(host, "students").getAttribute("aria-checked")).toBe("true");
    await React.act(async () => options!.onUndo!());
    expect(planSwitch(host, "students").getAttribute("aria-checked")).toBe("false");
    expect(saves()).toEqual([]);
    expect(doorFetch).not.toHaveBeenCalled();
  });

  it("a switch turned on and let go with its toast is written once, with the switch, the enrolment as the card read it and what its preview showed a person pays there, and stays drawn on", async () => {
    answering();
    const host = await mount();
    await press(planSwitch(host, "students"));
    await React.act(async () => held()!.onCommit!());
    await vi.waitFor(() => expect(saves().map(keysOf), "the commit's body").toEqual(["students expect shown"]));
    expect(saves()).toEqual([{ students: true, expect: PLANS, shown: SHOWN }]);
    await answered();
    expect(refresh).toHaveBeenCalled();
    expect(planSwitch(host, "students").getAttribute("aria-checked")).toBe("true");
    expect(saves()).toHaveLength(1);
  });

  it("a switch turned off asks first, in its own sheet with the server's sentence, and is written only on Confirm, with what its preview was asked with and showed; Cancel writes nothing", async () => {
    answering();
    const host = await mount();
    await press(planSwitch(host, "teachers"));
    expect(previews()).toEqual([{ teachers: false, expect: PLANS, preview: true }]);
    const sheet = byTestId<HTMLElement>(host, "card-plans-open-off-sheet")!;
    expect(sheet.textContent).toContain("subs.plansOpenOffTitleTeachers");
    expect(sheet.textContent).toContain("ZZ what it would do");
    // Asked, not held: no toast with an Undo.
    expect(held()).toBeUndefined();
    await click(button(sheet, "common.cancel")!);
    expect(byTestId(host, "card-plans-open-off-sheet")).toBeNull();
    expect(saves()).toEqual([]);

    await press(planSwitch(host, "teachers"));
    await click(button(byTestId<HTMLElement>(host, "card-plans-open-off-sheet")!, "common.confirm")!);
    await vi.waitFor(() => expect(saves().map(keysOf), "the Confirm's body").toEqual(["teachers expect shown"]));
    expect(saves()).toEqual([{ teachers: false, expect: PLANS, shown: SHOWN }]);
    await answered();
    expect(byTestId(host, "card-plans-open-off-sheet")).toBeNull();
  });

  it("a switch turned off whose Confirm is refused as changed meanwhile closes its sheet, says why and draws the card again, so that a press asks anew", async () => {
    plansOpenAction.mockImplementation(async (_schoolId: string, body: Body) =>
      body.preview ? { ok: true, changed: true, sentence: "ZZ what it would do", shown: SHOWN } : { ok: false, error: "ZZ changed meanwhile", stale: true },
    );
    const host = await mount();
    await press(planSwitch(host, "teachers"));
    await click(button(byTestId<HTMLElement>(host, "card-plans-open-off-sheet")!, "common.confirm")!);
    await vi.waitFor(() => expect(saves()).toHaveLength(1));
    await answered();
    expect(byTestId(host, "card-plans-open-off-sheet") ? "open" : "closed", "the off sheet after a refusal as changed meanwhile").toBe("closed");
    const said = toast.mock.calls.map((c) => (c[0] as { description?: string }).description);
    expect(said, "what the toast says").toContain("ZZ changed meanwhile");
    expect(refresh).toHaveBeenCalled();
    await press(planSwitch(host, "teachers"));
    await vi.waitFor(() => expect(previews(), "the press after the refusal").toHaveLength(2));
  });

  it("while a switch is held the card's other controls wait, premium's switches and the other enrolment switch among them, and its Undo lets them go", async () => {
    answering();
    const host = await mount();
    for (const id of CONTROLS) expect(byTestId(host, id)!.disabled, id).toBe(false);
    await press(planSwitch(host, "students"));
    for (const id of CONTROLS) expect(byTestId(host, id)!.disabled, id).toBe(true);
    await React.act(async () => held()!.onUndo!());
    for (const id of CONTROLS) expect(byTestId(host, id)!.disabled, id).toBe(false);
  });

  it("a held switch the page sends as it is hidden goes to the enrolment door with the body its commit would send", async () => {
    answering();
    const host = await mount();
    await press(planSwitch(host, "students"));
    await hidePage();
    expect(doorFetch).toHaveBeenCalledTimes(1);
    const [url, init] = doorFetch.mock.calls[0]!;
    expect(url).toBe("/api/v1/operator/schools/s1/plans-open");
    expect(init?.method).toBe("PUT");
    expect(Object.keys(JSON.parse(String(init?.body))).join(" "), "the early send's body").toBe("students expect shown");
    expect(JSON.parse(String(init?.body))).toEqual({ students: true, expect: PLANS, shown: SHOWN });
    // Sent as the page went, not again by the action.
    expect(saves()).toEqual([]);
  });

  it("a college has no Teachers switch, and its plan prices sheet no Teacher plan", async () => {
    answering();
    const host = await mount({ college: true });
    expect(byTestId(host, "card-plans-open-students")).not.toBeNull();
    expect(byTestId(host, "card-plans-open-teachers")).toBeNull();
    await click(byTestId(host, "change-plan-prices")!);
    const sheet = byTestId<HTMLElement>(host, "plan-prices-sheet")!;
    expect(sheet.querySelector('[data-testid="plan-price-STUDENT"]')).not.toBeNull();
    expect(sheet.querySelector('[data-testid="plan-price-TEACHER"]')).toBeNull();
  });

  it("the plan prices sheet asks the server's sentence for the setting chosen, and Save writes that setting against the enrolment as read", async () => {
    answering();
    const host = await mount();
    await click(byTestId(host, "change-plan-prices")!);
    const sheet = byTestId<HTMLElement>(host, "plan-prices-sheet")!;
    await click(button(sheet.querySelector<HTMLElement>('[data-testid="plan-price-STUDENT"]')!, "subs.planChipDiscount")!);
    await type(field(sheet, "subs.planDiscountField"), "50");
    const fifty = { studentPrice: { discountBps: 5_000, monthPaise: null, yearPaise: null }, teacherPrice: OURS, expect: PLANS };
    await vi.waitFor(() => expect(previews().at(-1)).toEqual({ ...fifty, preview: true }), { timeout: 3_000 });
    await answered();
    const save = byTestId(host, "save-plan-prices")!;
    await vi.waitFor(() => expect(save.disabled).toBe(false));
    expect(sheet.textContent).toContain("ZZ what it would do");
    await click(save);
    await vi.waitFor(() => expect(saves()).toEqual([fifty]));
    await answered();
    expect(byTestId(host, "plan-prices-sheet")).toBeNull();
    expect(toast.mock.calls.map((c) => (c[0] as Held).title)).toContain("ZZ what it did");
  });

  it("the card's switch turned off takes an optional reason in its sheet, with a hint of its own: Confirm sends it trimmed, and a reason of spaces alone is not sent", async () => {
    answering();
    const host = await mount();
    await vi.waitFor(() => expect(planSwitch(host, "teachers").disabled).toBe(false));
    await press(planSwitch(host, "teachers"));
    let sheet = byTestId<HTMLElement>(host, "card-plans-open-off-sheet")!;
    expect(hintsOf(sheet), "the card's hint").toEqual(["subs.plansOpenReasonHint"]);
    await type(field(sheet, "subs.reasonOptional"), "   ");
    await click(button(sheet, "common.confirm")!);
    await vi.waitFor(() => expect(saves()).toHaveLength(1));
    await answered();
    expect(byTestId(host, "card-plans-open-off-sheet"), "the card's sheet").toBeNull();
    await press(planSwitch(host, "teachers"));
    sheet = byTestId<HTMLElement>(host, "card-plans-open-off-sheet")!;
    await type(field(sheet, "subs.reasonOptional"), "  ZZ the pilot ended  ");
    await click(button(sheet, "common.confirm")!);
    await vi.waitFor(() => expect(saves()).toHaveLength(2));
    expect(saves().map(reasonOf), "the card's reasons").toEqual(["none", "ZZ the pilot ended"]);
  });

  it("a reason typed in the card's off sheet that a refusal as changed meanwhile closes is drawn again in that switch's next off sheet, once", async () => {
    plansOpenAction.mockImplementation(async (_schoolId: string, body: Body) =>
      body.preview ? { ok: true, changed: true, sentence: "ZZ what it would do", shown: SHOWN } : { ok: false, error: "ZZ changed meanwhile", stale: true },
    );
    const host = await mount();
    await press(planSwitch(host, "teachers"));
    let sheet = byTestId<HTMLElement>(host, "card-plans-open-off-sheet")!;
    expect(sheet.querySelectorAll("input").length, "the card's fields").toBe(1);
    await type(field(sheet, "subs.reasonOptional"), "  ZZ kept for the next sheet  ");
    await click(button(sheet, "common.confirm")!);
    await vi.waitFor(() => expect(saves()).toHaveLength(1));
    await answered();
    expect(byTestId(host, "card-plans-open-off-sheet"), "closed by the refusal").toBeNull();
    await press(planSwitch(host, "teachers"));
    sheet = byTestId<HTMLElement>(host, "card-plans-open-off-sheet")!;
    expect(field(sheet, "subs.reasonOptional").value, "the card's kept reason").toBe("  ZZ kept for the next sheet  ");
    await click(button(sheet, "common.cancel")!);
    await press(planSwitch(host, "teachers"));
    expect(field(byTestId<HTMLElement>(host, "card-plans-open-off-sheet")!, "subs.reasonOptional").value, "drawn once").toBe("");
  });
});

describe("the plan prices sheet, where a figure cannot be read", () => {
  // The sheet, a plan's fieldset in it, and the words of the sheet's alert, or no alert where it draws none.
  const pricesSheet = (host: HTMLElement) => byTestId<HTMLElement>(host, "plan-prices-sheet")!;
  const fieldsetOf = (sheet: HTMLElement, plan: "STUDENT" | "TEACHER") => sheet.querySelector<HTMLElement>(`[data-testid="plan-price-${plan}"]`)!;
  const alertIn = (sheet: HTMLElement) => sheet.querySelector('[role="alert"]')?.textContent ?? "no alert";
  const bpsAsked = (body: Body) => (body.studentPrice as { discountBps?: number | null } | undefined)?.discountBps;

  it("a figure the plan prices sheet cannot read asks the server nothing, and the sheet's alert says why Save waits, in the writer's own sentence for that figure's rule", async () => {
    answering();
    const host = await mount();
    await click(byTestId(host, "change-plan-prices")!);
    const sheet = pricesSheet(host);
    const student = fieldsetOf(sheet, "STUDENT");
    await click(button(student, "subs.planChipOwn")!);
    const asked = previews().length;
    expect(alertIn(sheet), "own prices, none typed").toBe("root.planPriceOwnNeedsBoth");
    await type(field(student, "subs.planMonthField"), "50");
    expect(alertIn(sheet), "a month alone").toBe("root.planPriceOwnNeedsBoth");
    await type(field(student, "subs.planYearField"), "abc");
    expect(alertIn(sheet), "a year not a figure").toBe("root.planPriceOwnWholeRupees");
    await click(button(student, "subs.planChipDiscount")!);
    await type(field(student, "subs.planDiscountField"), "12,5");
    expect(alertIn(sheet), "a discount not a figure").toBe("root.planPriceDiscountWholePercent");
    // Longer than the preview's wait of 300 ms: nothing was asked for figures the sheet cannot read.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(previews().length === asked, "nothing asked").toBe(true);
    expect(byTestId(host, "save-plan-prices")!.disabled, "Save is off").toBe(true);
  });

  it("at a school the Teacher plan's figure the sheet cannot read is said too, and where both plans hold one, the Student plan's first", async () => {
    answering();
    const host = await mount();
    await click(byTestId(host, "change-plan-prices")!);
    const sheet = pricesSheet(host);
    const teacher = fieldsetOf(sheet, "TEACHER");
    await click(button(teacher, "subs.planChipDiscount")!);
    await type(field(teacher, "subs.planDiscountField"), "12,5");
    expect(alertIn(sheet), "the Teacher plan's").toBe("root.planPriceDiscountWholePercent");
    await click(button(fieldsetOf(sheet, "STUDENT"), "subs.planChipOwn")!);
    expect(alertIn(sheet), "the Student plan's first").toBe("root.planPriceOwnNeedsBoth");
  });

  it("a figure the sheet can read is the server's to judge: its refusal is drawn in the sheet's alert, and no sentence of the sheet's own", async () => {
    plansOpenAction.mockImplementation(async (_schoolId: string, body: Body) => ({ ok: false, error: bpsAsked(body) === 1_250 ? "ZZ refused 1250" : "ZZ refused another" }));
    const host = await mount();
    await click(byTestId(host, "change-plan-prices")!);
    const sheet = pricesSheet(host);
    const student = fieldsetOf(sheet, "STUDENT");
    await click(button(student, "subs.planChipDiscount")!);
    await type(field(student, "subs.planDiscountField"), "12.5");
    const twelveAndAHalf = { studentPrice: { discountBps: 1_250, monthPaise: null, yearPaise: null }, teacherPrice: OURS, expect: PLANS, preview: true };
    await vi.waitFor(() => expect(previews().at(-1)).toEqual(twelveAndAHalf), { timeout: 3_000 });
    await answered();
    expect(alertIn(sheet), "the server's refusal").toBe("ZZ refused 1250");
    expect(byTestId(host, "save-plan-prices")!.disabled, "Save waits for the server").toBe(true);
  });

  it("a figure the sheet cannot read lets go of a refusal of earlier figures, which is not drawn again once a figure can be read", async () => {
    plansOpenAction.mockImplementation(async (_schoolId: string, body: Body) => (bpsAsked(body) === 1_250 ? { ok: false, error: "ZZ refused 1250" } : new Promise(() => {})));
    const host = await mount();
    await click(byTestId(host, "change-plan-prices")!);
    const sheet = pricesSheet(host);
    const student = fieldsetOf(sheet, "STUDENT");
    await click(button(student, "subs.planChipDiscount")!);
    await type(field(student, "subs.planDiscountField"), "12.5");
    await vi.waitFor(() => expect(alertIn(sheet), "the refusal drawn").toBe("ZZ refused 1250"), { timeout: 3_000 });
    await type(field(student, "subs.planDiscountField"), "");
    await type(field(student, "subs.planDiscountField"), "10");
    expect(alertIn(sheet), "a refusal of earlier figures").toBe("no alert");
  });
});

/**
 * A SCHOOL'S PLAN PRICES CHANGED WHILE THE SHEET WAS OPEN. The door below answers as the server does on one point: a
 * body sent against an enrolment other than the one it holds is refused as changed meanwhile (setSchoolPlansOpen,
 * src/lib/school-terms.ts) and marked stale (plansOpenAction, src/app/root/subscriptions/actions.ts); any other body
 * passes, a preview's answer naming the prices it asks for and a save's naming none. The router's refresh is stood
 * in for, so a case draws the card again itself, with the enrolment as the server then holds it.
 */
describe("a school's plan prices on its card, when they changed while the sheet was open (decision 0012, decision 2)", () => {
  type Plans = NonNullable<Props["plansOpen"]>;
  type Price = import("@edulink/contracts").PlanPrice;
  /** Half off the Student plan, as a case types it. */
  const STUDENT_HALF: Price = { discountBps: 5_000, monthPaise: null, yearPaise: null };
  /** Ten off the Teacher plan, as a case types it. */
  const TEACHER_TEN: Price = { discountBps: 1_000, monthPaise: null, yearPaise: null };
  /** The enrolment once another save gave the Teacher plan its own prices, ₹150 a month and ₹1,500 a year. */
  const TEACHER_MOVED: Plans = { ...PLANS, teacherPrice: { discountBps: null, monthPaise: 15_000, yearPaise: 150_000 } };
  /** The enrolment once another save gave the Student plan its own prices, ₹50 a month and ₹500 a year. */
  const STUDENT_MOVED: Plans = { ...PLANS, studentPrice: { discountBps: null, monthPaise: 5_000, yearPaise: 50_000 } };
  /** The enrolment as the server holds it; a case moves it as another save would. */
  const onServer: { plans: Plans } = { plans: PLANS };
  /**
   * A plan's price in a short word: "ours", "50 off" (a discount, in percent) or "15000/150000" (its own, in paise).
   */
  function priceWord(price: unknown): string {
    const p = price as Price;
    return p.discountBps !== null ? `${p.discountBps / 100} off` : p.monthPaise === null ? "ours" : `${p.monthPaise}/${p.yearPaise}`;
  }
  /** The prices a body asks for, the Student plan's first. */
  const askedIn = (body: Body) => [priceWord(body.studentPrice), priceWord(body.teacherPrice)];

  /** The enrolment door judging each body against the enrolment the server holds. */
  function judgedAsTheServerJudges(): void {
    onServer.plans = PLANS;
    plansOpenAction.mockImplementation(async (_schoolId: string, body: Body) => {
      if (JSON.stringify(body.expect) !== JSON.stringify(onServer.plans)) return { ok: false, error: "ZZ changed meanwhile", stale: true };
      return { ok: true, changed: true, sentence: body.preview ? `ZZ would leave ${askedIn(body).join(" and ")}` : "ZZ what it did" };
    });
  }

  /** The card drawn again by its page, with the enrolment as the server now holds it. */
  async function drawnAgain(plans: Plans): Promise<void> {
    const { root } = mounted.at(-1)!;
    await React.act(async () => root.render(React.createElement(TermsControls, { ...props(), plansOpen: plans })));
  }

  /** The card drawn again with `plans`, and the body of the next sentence its sheet asks. */
  async function nextAskedAfter(plans: Plans): Promise<Body> {
    const before = previews().length;
    await drawnAgain(plans);
    await vi.waitFor(() => expect(previews().length).toBeGreaterThan(before), { timeout: 3_000 });
    return previews().at(-1)!;
  }

  /** The sheet opened and half off the Student plan typed, its sentence asked and answered: the sheet, and its Save. */
  async function halfOffTyped(): Promise<{ sheet: HTMLElement; save: HTMLButtonElement }> {
    const host = await mount();
    await click(byTestId(host, "change-plan-prices")!);
    const sheet = byTestId<HTMLElement>(host, "plan-prices-sheet")!;
    await click(button(sheet.querySelector<HTMLElement>('[data-testid="plan-price-STUDENT"]')!, "subs.planChipDiscount")!);
    await type(field(sheet, "subs.planDiscountField"), "50");
    await vi.waitFor(() => expect(previews().at(-1)).toEqual({ studentPrice: STUDENT_HALF, teacherPrice: OURS, expect: PLANS, preview: true }), { timeout: 3_000 });
    await answered();
    return { sheet, save: byTestId(host, "save-plan-prices")! };
  }

  /** The sheet opened and ten off the Teacher plan typed, its sentence asked and answered: the sheet, and its Save. */
  async function tenOffTeacherTyped(): Promise<{ sheet: HTMLElement; save: HTMLButtonElement }> {
    const host = await mount();
    await click(byTestId(host, "change-plan-prices")!);
    const sheet = byTestId<HTMLElement>(host, "plan-prices-sheet")!;
    const teacher = sheet.querySelector<HTMLElement>('[data-testid="plan-price-TEACHER"]')!;
    await click(button(teacher, "subs.planChipDiscount")!);
    await type(field(teacher, "subs.planDiscountField"), "10");
    await vi.waitFor(() => expect(previews().at(-1)).toEqual({ studentPrice: OURS, teacherPrice: TEACHER_TEN, expect: PLANS, preview: true }), { timeout: 3_000 });
    await answered();
    return { sheet, save: byTestId(host, "save-plan-prices")! };
  }

  /**
   * Half off the Student plan typed; then the Teacher plan's discount chip, 10 in its field, and its ours chip again.
   */
  async function movedAndBackTyped(): Promise<{ sheet: HTMLElement; save: HTMLButtonElement }> {
    const typed = await halfOffTyped();
    const teacher = typed.sheet.querySelector<HTMLElement>('[data-testid="plan-price-TEACHER"]')!;
    await click(button(teacher, "subs.planChipDiscount")!);
    await type(field(teacher, "subs.planDiscountField"), "10");
    await press(button(teacher, "subs.planChipOurs")!);
    expect(previews().at(-1)).toEqual({ studentPrice: STUDENT_HALF, teacherPrice: OURS, expect: PLANS, preview: true });
    return typed;
  }

  /**
   * The prices `typed` types (half off the Student plan where a case names none), their sentence shown; another save
   * moves the enrolment to `moved`; Save refused.
   */
  async function refusedAfter(moved: Plans, typed = halfOffTyped): Promise<{ sheet: HTMLElement; save: HTMLButtonElement }> {
    judgedAsTheServerJudges();
    const { sheet, save } = await typed();
    await vi.waitFor(() => expect(save.disabled).toBe(false));
    onServer.plans = moved;
    await click(save);
    await vi.waitFor(() => expect(saves()).toHaveLength(1));
    await answered();
    await vi.waitFor(() => expect([save.getAttribute("aria-busy"), sheet.textContent?.includes("ZZ changed meanwhile")]).toEqual([null, true]));
    return { sheet, save };
  }

  it("a save refused because the plan prices changed meanwhile takes away the sentence worded before, and Save waits", async () => {
    const { sheet, save } = await refusedAfter(TEACHER_MOVED);
    expect([save.disabled, sheet.textContent?.includes("ZZ would leave 50 off and ours")], "after the refusal").toEqual([true, false]);
    // What was typed stays, and the card asked to be drawn again from the server.
    expect(field(sheet, "subs.planDiscountField").value).toBe("50");
    expect(refresh).toHaveBeenCalled();
  });

  it("drawn again after a save refused as changed meanwhile, Save carries a plan not changed in the sheet at its price as it now stands", async () => {
    const { save } = await refusedAfter(TEACHER_MOVED);
    const next = await nextAskedAfter(TEACHER_MOVED);
    await answered();
    await vi.waitFor(() => expect(save.disabled).toBe(false));
    await click(save);
    await vi.waitFor(() => expect(saves()).toHaveLength(2));
    expect(askedIn(saves().at(-1)!), "what Save sent").toEqual(["50 off", "15000/150000"]);
    expect(saves().at(-1)).toEqual({ studentPrice: STUDENT_HALF, teacherPrice: TEACHER_MOVED.teacherPrice, expect: TEACHER_MOVED });
    expect(next).toEqual({ studentPrice: STUDENT_HALF, teacherPrice: TEACHER_MOVED.teacherPrice, expect: TEACHER_MOVED, preview: true });
  });

  it("drawn again after a preview refused as changed meanwhile, a plan not changed in the sheet shows its price as it now stands", async () => {
    judgedAsTheServerJudges();
    // Another save moves the Teacher plan's price before the sheet is opened, and the card is not drawn again.
    onServer.plans = TEACHER_MOVED;
    const { sheet, save } = await halfOffTyped();
    await vi.waitFor(() => expect(sheet.textContent).toContain("ZZ changed meanwhile"));
    const next = await nextAskedAfter(TEACHER_MOVED);
    expect(askedIn(next), "the prices asked next").toEqual(["50 off", "15000/150000"]);
    await answered();
    await vi.waitFor(() => expect(save.disabled).toBe(false));
    expect(sheet.textContent).toContain("ZZ would leave 50 off and 15000/150000");
    const teacher = sheet.querySelector<HTMLElement>('[data-testid="plan-price-TEACHER"]')!;
    expect([field(teacher, "subs.planMonthField").value, field(teacher, "subs.planYearField").value]).toEqual(["150", "1500"]);
    expect(next.expect).toEqual(TEACHER_MOVED);
    expect(saves()).toEqual([]);
  });

  it("drawn again with a typed plan's price moved meanwhile, that plan keeps what was typed, and Save carries it", async () => {
    const { sheet, save } = await refusedAfter(STUDENT_MOVED);
    const next = await nextAskedAfter(STUDENT_MOVED);
    expect(askedIn(next), "the prices asked next").toEqual(["50 off", "ours"]);
    expect(next.expect).toEqual(STUDENT_MOVED);
    expect(field(sheet, "subs.planDiscountField").value).toBe("50");
    await answered();
    await vi.waitFor(() => expect(save.disabled).toBe(false));
    await click(save);
    await vi.waitFor(() => expect(saves()).toHaveLength(2));
    expect(saves().at(-1)).toEqual({ studentPrice: STUDENT_HALF, teacherPrice: OURS, expect: STUDENT_MOVED });
  });

  it("drawn again after a save refused as changed meanwhile, a Student plan not changed in the sheet is asked at its price as it now stands beside a Teacher plan typed in it, and Save carries both", async () => {
    const { save } = await refusedAfter(STUDENT_MOVED, tenOffTeacherTyped);
    const next = await nextAskedAfter(STUDENT_MOVED);
    expect(askedIn(next), "the prices asked next").toEqual(["5000/50000", "10 off"]);
    expect(next.expect).toEqual(STUDENT_MOVED);
    await answered();
    await vi.waitFor(() => expect(save.disabled).toBe(false));
    await click(save);
    await vi.waitFor(() => expect(saves()).toHaveLength(2));
    expect(saves().at(-1)).toEqual({ studentPrice: STUDENT_MOVED.studentPrice, teacherPrice: TEACHER_TEN, expect: STUDENT_MOVED });
  });

  it("drawn again after a save refused as changed meanwhile, a plan moved to another chip, given a figure there and moved back is not changed, and is asked at its price as it now stands", async () => {
    await refusedAfter(TEACHER_MOVED, movedAndBackTyped);
    const next = await nextAskedAfter(TEACHER_MOVED);
    expect(askedIn(next), "the prices asked next").toEqual(["50 off", "15000/150000"]);
    expect(next).toEqual({ studentPrice: STUDENT_HALF, teacherPrice: TEACHER_MOVED.teacherPrice, expect: TEACHER_MOVED, preview: true });
  });
});
