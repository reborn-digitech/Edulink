/**
 * A DECISION REFUSED BECAUSE ITS CORRECTION WAS CLOSED IS SAID WHERE IT STAYS IN VIEW, AND THE PAGE IS DRAWN AGAIN
 * (src/components/pupil-record-pen-change.tsx). The card of a pending correction goes from the record once the correction
 * is closed, so the refusal is said in a notice of the page's, not under the card's buttons, and the page is drawn again
 * without the decision it offered. Any other refusal is said under the buttons and the card stays, as before.
 *
 * In jsdom, loaded through the phone's jest-expo, as tests/intake-form-notes.test.ts loads it, where a sentence is drawn
 * as its key; the decision's action, the router and the notices are stood in for.
 */
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { decidePenChangeAction, refresh, toast } = vi.hoisted(() => ({ decidePenChangeAction: vi.fn(), refresh: vi.fn(), toast: vi.fn() }));
vi.mock("@/app/(app)/admin/records/actions", () => ({ decidePenChangeAction, proposePenChangeAction: vi.fn(), withdrawPenChangeAction: vi.fn() }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast, dismiss: vi.fn() }) }));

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

let dom: { window: DomWindow };
let React: ReactModule;
let createRoot: (container: Element) => Root;
let PupilRecordPenChange: (typeof import("@/components/pupil-record-pen-change"))["PupilRecordPenChange"];
const mounted: { root: Root; host: HTMLElement }[] = [];

const ASK = {
  id: "zz-ask", studentMembershipId: "zz-pupil", studentName: "ZZ Riya", className: "ZZ 5A", fromPen: "50100000001", toPen: "50100000002", reason: "ZZ digits swapped", status: "PENDING",
  requestedByName: "ZZ Admin", principal: { decided: false, approved: null, by: null }, guardian: { decided: false, approved: null, by: null, waived: false },
  decisionReason: null, can: { decide: true, withdraw: false }, createdAt: "2026-12-05T05:00:00.000Z", appliedAt: null,
};

beforeAll(async () => {
  dom = new (loadJsdom().JSDOM)("<!doctype html><html><body></body></html>", { url: "http://localhost:3000/admin/records/zz-pupil", pretendToBeVisual: true });
  const win = dom.window;
  for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLButtonElement", "Element", "Node", "Event", "KeyboardEvent", "FocusEvent", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"]) {
    vi.stubGlobal(name, name === "window" ? win : (win as unknown as Record<string, unknown>)[name]);
  }
  vi.stubGlobal("self", win);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  PupilRecordPenChange = (await import("@/components/pupil-record-pen-change")).PupilRecordPenChange;
});

afterEach(async () => {
  for (const { root, host } of mounted.splice(0)) {
    await React.act(async () => root.unmount());
    host.remove();
  }
  decidePenChangeAction.mockReset();
  refresh.mockReset();
  toast.mockReset();
});

afterAll(() => {
  dom?.window.close();
  vi.unstubAllGlobals();
});

/** The head's card of a pending correction, Approve pressed, the action answering `answer`. */
async function approve(answer: unknown): Promise<HTMLElement> {
  decidePenChangeAction.mockResolvedValue(answer);
  const host = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push({ root, host });
  const view = { studentMembershipId: "zz-pupil", penEditable: false, record: { penNumber: "50100000001" }, penChange: ASK };
  await React.act(async () => root.render(React.createElement(PupilRecordPenChange, { view: view as never, role: "PRINCIPAL" })));
  const button = [...host.querySelectorAll("button")].find((b) => (b.textContent ?? "").includes("pupilRecord.penChangeApprove"))!;
  await React.act(async () => button.click());
  await React.act(async () => {
    await Promise.all(decidePenChangeAction.mock.results.map((r) => Promise.resolve(r.value)));
  });
  return host;
}

describe("a decision refused because its correction was closed is said where it stays in view, and the page is drawn again", () => {
  it("the refusal is said in a notice of the page's, and the page is drawn again", async () => {
    await approve({ ok: false, errorKey: "pupilRecord.penChangeStale" });
    expect(decidePenChangeAction).toHaveBeenCalledWith("zz-ask", { approve: true });
    expect(toast).toHaveBeenCalledWith({ tone: "danger", title: "pupilRecord.penChangeStale" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("any other refusal is said under the buttons and the card stays as it is (a guard)", async () => {
    const host = await approve({ ok: false, errorKey: "pupilRecord.penTaken" });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("pupilRecord.penTaken");
    expect(toast).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
