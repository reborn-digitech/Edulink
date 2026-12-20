/**
 * The Prices tab's form (src/app/root/subscriptions/prices/prices-form.tsx) when our prices were changed meanwhile: a
 * save or a Review refused for that takes the sentence away at once, so that Save waits for a new Review; and when the
 * page is drawn again with our prices as they then stand, after such a refusal, after the form's own save or with no
 * act of the form's, the sentence goes, a field left alone shows the new value and a field changed keeps what it holds,
 * the next Review asks with both against those prices, and the note of a Put back goes.
 *
 * WHAT RUNS HERE IS THE REAL COMPONENT in a real DOM, drawn as tests/schools-table-late-undo.test.ts draws the Schools
 * tab: jsdom borrowed from the phone app's jest, this app's own react-dom. The action, the router and the toast are
 * stood in for, and the page drawn again is the same root given the new prices, as the page's refresh gives them to the
 * form. No dictionary is provided: the form's words read as their keys. Nothing in this file reads or writes the
 * database.
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { offerAction, refresh, toast, dismiss } = vi.hoisted(() => ({ offerAction: vi.fn(), refresh: vi.fn(), toast: vi.fn(), dismiss: vi.fn() }));
vi.mock("@/app/root/subscriptions/actions", () => ({ offerAction }));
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
type Props = Parameters<(typeof import("@/app/root/subscriptions/prices/prices-form"))["PricesForm"]>[0];
type Offer = Props["offer"];
type Body = Offer & { reason: string; expect: { updatedAt: string | null }; preview: boolean };

let dom: { window: DomWindow };
let React: ReactModule;
let createRoot: (container: Element) => Root;
let PricesForm: (typeof import("@/app/root/subscriptions/prices/prices-form"))["PricesForm"];
const mounted: { root: Root; host: HTMLElement }[] = [];

beforeAll(async () => {
  dom = new (loadJsdom().JSDOM)("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/root/subscriptions/prices", pretendToBeVisual: true });
  const win = dom.window;
  for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "Element", "Node", "Event", "KeyboardEvent", "FocusEvent", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"] as const) {
    vi.stubGlobal(name, name === "window" ? win : (win as unknown as Record<string, unknown>)[name]);
  }
  vi.stubGlobal("self", win);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  PricesForm = (await import("@/app/root/subscriptions/prices/prices-form")).PricesForm;
});

afterEach(async () => {
  for (const { root, host } of mounted.splice(0)) {
    await React.act(async () => root.unmount());
    host.remove();
  }
  for (const stand of [offerAction, refresh, toast, dismiss]) stand.mockReset();
});

afterAll(() => {
  dom?.window.close();
  vi.unstubAllGlobals();
});

const FIRST_AT = "2026-12-01T04:30:00.000Z";
const SINCE_AT = "2026-12-02T04:30:00.000Z";
const SAVED_AT = "2026-12-03T04:30:00.000Z";
const LATER_AT = "2026-12-04T04:30:00.000Z";

/** Our prices as the form is first drawn. */
const FIRST: Offer = { subscription: { pricePaise: 10_000, discountBps: 0 }, premium: { pricePaise: 5_000, discountBps: 0 }, freeMonths: 6, studentsByDefault: false, teachersByDefault: false };
/** Our prices as saved since. */
const SAVED_SINCE: Offer = { subscription: { pricePaise: 11_000, discountBps: 500 }, premium: { pricePaise: 6_000, discountBps: 1_000 }, freeMonths: 3, studentsByDefault: true, teachersByDefault: false };
/** Our prices before an earlier change, as Put back offers them. */
const EARLIER: Offer = { subscription: { pricePaise: 10_000, discountBps: 0 }, premium: { pricePaise: 7_500, discountBps: 0 }, freeMonths: 12, studentsByDefault: false, teachersByDefault: false };
const RECENT: Props["recent"] = [{ key: "2026-11-30T04:30:00.000Z", date: "30 Nov 2026", reason: "ZZ an earlier change", before: EARLIER }];
/** Our prices as this form's own save left them: the subscription's price it typed, the rest as first drawn. */
const OWN: Offer = { ...FIRST, subscription: { pricePaise: 12_000, discountBps: 0 } };
/** Our prices as saved after that. */
const LATER: Offer = { ...SAVED_SINCE, subscription: { pricePaise: 13_000, discountBps: 500 } };

const props = (offer: Offer, updatedAt: string, recent: Props["recent"] = []): Props => ({
  offer,
  updatedAt,
  starting: false,
  recent,
  lines: { students: "ZZ students get", teachers: "ZZ teachers get", colleges: "ZZ colleges" },
  asked: { students: true, teachers: true },
});

const WOULD = { ok: true, changed: true, sentence: "ZZ what it would do" };
const SAVED = { ok: true, changed: true, sentence: "ZZ saved" };
const CHANGED = { ok: false, error: "ZZ changed meanwhile", stale: true };

/** The action as answered here: a Review's sentence, and a save refused because our prices were changed meanwhile. */
function answering(): void {
  offerAction.mockImplementation(async (body: Body) => (body.preview ? WOULD : CHANGED));
}

async function mount(given: Props): Promise<HTMLElement> {
  const host = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ root, host });
  await React.act(async () => root.render(React.createElement(PricesForm, given)));
  return host;
}

/** The page drawn again: the same form given our prices as they then stand, as the page's refresh gives them to it. */
async function redraw(given: Props): Promise<void> {
  const { root } = mounted.at(-1)!;
  await React.act(async () => root.render(React.createElement(PricesForm, given)));
}

const byTestId = <T extends HTMLElement = HTMLButtonElement>(host: HTMLElement, id: string) => host.querySelector<T>(`[data-testid="${id}"]`)!;
const putBackButton = (host: HTMLElement) => [...host.querySelectorAll("button")].find((b) => b.textContent === "subs.putBack")!;
const bodies = () => offerAction.mock.calls.map((c) => c[0] as Body);
const previews = () => bodies().filter((b) => b.preview);
const saves = () => bodies().filter((b) => !b.preview);

async function type(input: HTMLInputElement, value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
  await React.act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
}

/** Pressed, every answer of the action awaited and drawn, then until Review is not busy, so that Save shows its own. */
async function press(host: HTMLElement, target: string | HTMLElement): Promise<void> {
  const element = typeof target === "string" ? byTestId(host, target) : target;
  await React.act(async () => {
    element.click();
  });
  await React.act(async () => {
    await Promise.all(offerAction.mock.results.map((r) => Promise.resolve(r.value).catch(() => undefined)));
  });
  await vi.waitFor(() => expect(byTestId(host, "offer-review").getAttribute("aria-busy")).toBeNull());
}

/** Save's state, and whether a Review's sentence is drawn, in one string: "Save on, old sentence" and the like. */
const saveState = (host: HTMLElement) => `${byTestId(host, "offer-save").disabled ? "Save off" : "Save on"}, ${(host.textContent ?? "").includes(WOULD.sentence) ? "old sentence" : "no sentence"}`;
/** The four figures as the fields hold them, then the free months as the pressed chip of digits alone draws them. */
const shown = (host: HTMLElement) => {
  const figures = ["offer-sub-price", "offer-sub-discount", "offer-premium-price", "offer-premium-discount"].map((id) => byTestId<HTMLInputElement>(host, id).value);
  const months = [...host.querySelectorAll('button[aria-pressed="true"]')].map((b) => b.textContent ?? "").filter((text) => /^\d+$/.test(text));
  return [...figures, ...months].join(" ");
};
/** Whether the note of a Put back is drawn. */
const noteState = (host: HTMLElement) => ((host.textContent ?? "").includes("subs.putBackDone") ? "shown" : "gone");
/** The refusal's sentence as the form's alert draws it, or "no alert". */
const alertText = (host: HTMLElement) => host.querySelector('[role="alert"]')?.textContent ?? "no alert";
/** The save sent after the first, as its free months and the updatedAt it was sent against, or "nothing". */
const laterSave = () => {
  const later = saves()[1];
  return later ? `${later.freeMonths} at ${later.expect.updatedAt}` : "nothing";
};

describe("the Prices tab's form when our prices were changed meanwhile", () => {
  it("a save refused because our prices were changed meanwhile: its sentence goes at once and, with the page drawn again, Save sends nothing until a new Review", async () => {
    answering();
    const host = await mount(props(FIRST, FIRST_AT));
    await type(byTestId<HTMLInputElement>(host, "offer-sub-price"), "120");
    await press(host, "offer-review");
    expect(byTestId(host, "offer-save").disabled).toBe(false);
    await type(byTestId<HTMLInputElement>(host, "offer-reason"), "ZZ a reason");
    await press(host, "offer-save");
    const atRefusal = saveState(host);
    const refreshes = refresh.mock.calls.length;
    await redraw(props(SAVED_SINCE, SINCE_AT));
    const drawnAlert = alertText(host);
    await press(host, "offer-save");
    expect(laterSave(), "what Save then sent").toBe("nothing");
    expect(atRefusal, "at the refusal").toBe("Save off, no sentence");
    expect(refreshes, "refreshes at the refusal").toBe(1);
    expect(drawnAlert, "the alert before the press").toBe(CHANGED.error);
    expect(saveState(host), "after the refused save").toBe("Save off, no sentence");
  });

  it("a save refused because our prices were changed meanwhile: with the page drawn again, the fields left alone show our prices as they now stand, the one changed keeps what was typed, and the next Review asks with both", async () => {
    answering();
    const host = await mount(props(FIRST, FIRST_AT));
    expect(shown(host), "as first drawn").toBe("100 0 50 0 6");
    await type(byTestId<HTMLInputElement>(host, "offer-sub-price"), "120");
    await press(host, "offer-review");
    expect(byTestId(host, "offer-save").disabled).toBe(false);
    await type(byTestId<HTMLInputElement>(host, "offer-reason"), "ZZ a reason");
    await press(host, "offer-save");
    await redraw(props(SAVED_SINCE, SINCE_AT));
    expect(shown(host), "the fields").toBe("120 5 60 10 3");
    await press(host, "offer-review");
    expect(previews().at(-1), "the next Review").toEqual({ subscription: { pricePaise: 12_000, discountBps: 500 }, premium: { pricePaise: 6_000, discountBps: 1_000 }, freeMonths: 3, studentsByDefault: true, teachersByDefault: false, reason: "ZZ a reason", expect: { updatedAt: SINCE_AT }, preview: true });
    expect(byTestId(host, "offer-save").disabled, "Save after the next Review").toBe(false);
  });

  it("a Review refused because our prices were changed meanwhile, after an earlier Review: the earlier sentence goes at once and Save waits for a new one", async () => {
    offerAction.mockResolvedValueOnce(WOULD).mockResolvedValueOnce(CHANGED);
    const host = await mount(props(FIRST, FIRST_AT));
    await type(byTestId<HTMLInputElement>(host, "offer-sub-price"), "120");
    await press(host, "offer-review");
    expect(byTestId(host, "offer-save").disabled).toBe(false);
    await press(host, "offer-review");
    expect(saveState(host), "after the refused review").toBe("Save off, no sentence");
    expect(refresh.mock.calls.length, "refreshes after the review").toBe(1);
    await redraw(props(SAVED_SINCE, SINCE_AT));
    expect(alertText(host), "the alert after the drawing").toBe(CHANGED.error);
    expect(saves().length, "saves sent").toBe(0);
  });

  it("Put back, then a save refused because our prices were changed meanwhile: with the page drawn again, the note that the form holds the prices from before that change is gone, and the values Put back changed stay", async () => {
    answering();
    const host = await mount(props(FIRST, FIRST_AT, RECENT));
    await press(host, putBackButton(host));
    expect(noteState(host)).toBe("shown");
    expect(shown(host)).toBe("100 0 75 0 12");
    await press(host, "offer-review");
    await type(byTestId<HTMLInputElement>(host, "offer-reason"), "ZZ a reason");
    await press(host, "offer-save");
    await redraw(props(SAVED_SINCE, SINCE_AT, RECENT));
    expect(noteState(host), "the note").toBe("gone");
    expect(shown(host), "the fields put back").toBe("110 5 75 10 12");
  });

  it("this form's save, then a Review refused because our prices were changed meanwhile: with the page drawn each time, every field left alone since the save shows our prices as they now stand", async () => {
    offerAction.mockResolvedValueOnce(WOULD).mockResolvedValueOnce(SAVED).mockResolvedValueOnce(CHANGED);
    const host = await mount(props(FIRST, FIRST_AT));
    await type(byTestId<HTMLInputElement>(host, "offer-sub-price"), "120");
    await press(host, "offer-review");
    await type(byTestId<HTMLInputElement>(host, "offer-reason"), "ZZ a reason");
    await press(host, "offer-save");
    await redraw(props(OWN, SAVED_AT));
    await press(host, "offer-review");
    await redraw(props(LATER, LATER_AT));
    expect(shown(host), "after the second drawing").toBe("130 5 60 10 3");
  });

  it("a Review's sentence, then the page drawn again with our prices as saved since: the sentence goes and Save waits for a new Review", async () => {
    answering();
    const host = await mount(props(FIRST, FIRST_AT));
    await type(byTestId<HTMLInputElement>(host, "offer-sub-price"), "120");
    await press(host, "offer-review");
    expect(byTestId(host, "offer-save").disabled).toBe(false);
    await redraw(props(SAVED_SINCE, SINCE_AT));
    expect(saveState(host), "after the page is drawn again").toBe("Save off, no sentence");
  });
});
