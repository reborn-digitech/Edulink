/**
 * A case that was left is not shown again from the browser's own copy (24 December 2026, components/cases/curtain.tsx).
 *
 * What runs here is the real component in a real DOM: jsdom borrowed from the phone app's jest, as
 * schools-table-late-undo.test.ts does, and this app's own react-dom. The router is stood in for. No dictionary is
 * provided: the one sentence reads as its key.
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => router }));
const router = { refresh };

type DomWindow = Window & typeof globalThis;
type Root = { render(node: unknown): void; unmount(): void };
let dom: { window: DomWindow };
let React: typeof import("react");
let createRoot: (container: Element) => Root;
let CaseCurtain: (typeof import("@/components/cases/curtain"))["CaseCurtain"];
const mounted: { root: Root; host: HTMLElement }[] = [];

beforeAll(async () => {
  const mobile = createRequire(resolve(dirname(fileURLToPath(import.meta.url)), "../../mobile/package.json"));
  const { JSDOM } = createRequire(createRequire(mobile.resolve("jest-expo/package.json")).resolve("jest-environment-jsdom/package.json"))("jsdom") as { JSDOM: new (html: string, options: object) => { window: DomWindow } };
  dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/cases/zzid", pretendToBeVisual: true });
  for (const name of ["document", "navigator", "HTMLElement", "Element", "Node", "Event", "MutationObserver"] as const) vi.stubGlobal(name, (dom.window as unknown as Record<string, unknown>)[name]);
  vi.stubGlobal("window", dom.window);
  vi.stubGlobal("self", dom.window);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  CaseCurtain = (await import("@/components/cases/curtain")).CaseCurtain;
});
afterEach(async () => {
  for (const m of mounted.splice(0)) await leave(m);
  refresh.mockReset();
});
afterAll(() => {
  dom?.window.close();
  vi.unstubAllGlobals();
});

const page = (drawn: string, strict: boolean) => {
  const el = React.createElement(CaseCurtain, { drawn } as Parameters<typeof CaseCurtain>[0], "ZZ words of the complaint");
  return strict ? React.createElement(React.StrictMode, null, el) : el;
};
async function visit(drawn: string, strict = false) {
  const host = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ root, host });
  await React.act(async () => root.render(page(drawn, strict)));
  return { root, host };
}
const moment = () => new Promise((done) => setTimeout(done, 5));
async function leave({ root, host }: { root: Root; host: HTMLElement }) {
  await React.act(async () => root.unmount());
  host.remove();
  await moment();
}

describe("a case that was left", () => {
  it("shows nothing when the browser brings its copy back, asks for it afresh, and shows what the server then draws", async () => {
    const first = await visit("one");
    expect(first.host.textContent).toBe("ZZ words of the complaint");
    await leave(mounted.pop()!);
    const back = await visit("one");
    expect(back.host.textContent).toBe("casePages.curtain");
    expect(refresh).toHaveBeenCalledTimes(1);
    await React.act(async () => back.root.render(page("two", false)));
    expect(back.host.textContent).toBe("ZZ words of the complaint");
  });

  it("is shown on its first visit where React puts every page up twice", async () => {
    const { host } = await visit("three", true);
    await moment();
    expect(host.textContent).toBe("ZZ words of the complaint");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("is covered as the whole page is put aside, so that the browser keeps nothing of it to show", async () => {
    const { host } = await visit("four");
    await React.act(async () => void dom.window.dispatchEvent(new dom.window.Event("pagehide")));
    expect(host.textContent).toBe("casePages.curtain");
  });
});
