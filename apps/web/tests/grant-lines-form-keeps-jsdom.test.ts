// @vitest-environment jsdom
/**
 * The console's grant form (GrantLinesForm, src/app/root/features/plans.tsx) after a grant: the box keeps only the
 * lines not given, in their order (a line given drops out, and so does a line that names an account given on another
 * line), and the grant sends back the account each line's preview found and the preview's time. A place waiting is
 * drawn with the sentence of a place waiting.
 *
 * The form is drawn by this app's own react-dom into vitest's DOM. Its server action is stood in for by answers this
 * file writes, its router and its toast by functions that do nothing, and its words are their keys.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

type Root = { render(node: unknown): void; unmount(): void };

const action = vi.hoisted(() => ({ calls: [] as Record<string, unknown>[], answers: [] as unknown[] }));
vi.mock("@/app/root/features/actions", () => ({
  grantLinesAction: async (input: Record<string, unknown>) => {
    action.calls.push(input);
    return action.answers.shift();
  },
  lookupPersonAction: async () => ({ ok: false, error: "" }),
  previewPlanAction: async () => ({ ok: false, error: "" }),
  revokeEntitlementAction: async () => ({ ok: false, error: "" }),
  setPlanAction: async () => ({ ok: false, error: "" }),
}));
vi.mock("@/lib/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }) }));
vi.mock("@/components/ui/toast", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/components/ui/toast")>()), useToast: () => ({ toast() {} }) }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => (key: string) => key }));

let React: typeof import("react");
let createRoot: (container: Element) => Root;
let GrantLinesForm: (typeof import("@/app/root/features/plans"))["GrantLinesForm"];

beforeAll(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  // This suite's esbuild compiles JSX to React.createElement, as tests/ta-date-field.test.ts says.
  vi.stubGlobal("React", React);
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  GrantLinesForm = (await import("@/app/root/features/plans")).GrantLinesForm;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

const person = (userId: string) => ({ userId, name: userId, places: [] });
const PREVIEWED = "2026-12-18T10:00:00.000Z";

describe("the console's grant form", () => {
  it("after a grant the box keeps the lines not given, in their order, less those that find an account given on another line, and the grant sends back its preview's accounts and time", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await React.act(async () => root.render(React.createElement(GrantLinesForm)));
    const box = host.querySelector("textarea")!;
    const write = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    await React.act(async () => {
      write.call(box, ["given@example.test", "failed@example.test", "nobody@example.test", "GIVEN@example.test", "moved@example.test", "gone@example.test"].join("\n"));
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    action.answers.push(
      {
        ok: true,
        preview: true,
        message: "",
        previewedAt: PREVIEWED,
        lines: [
          { n: 1, found: person("given"), refused: null, granted: null },
          { n: 2, found: { ...person("failed"), places: [{ role: "PARENT", school: "S", left: false, state: "WAITING" }] }, refused: null, granted: null },
          { n: 3, found: null, refused: "nobody", granted: null },
          { n: 4, found: person("given"), refused: "the same person", granted: null },
          { n: 5, found: person("moved"), refused: null, granted: null },
          { n: 6, found: person("gone"), refused: null, granted: null },
        ],
      },
      {
        ok: true,
        preview: false,
        message: "",
        lines: [
          { n: 1, found: person("given"), refused: null, granted: { from: "from", to: "to" } },
          { n: 2, found: person("failed"), refused: "not given", granted: null },
          { n: 3, found: null, refused: "nobody", granted: null },
          { n: 4, found: person("given"), refused: "the same person", granted: null },
          // Changed since the preview: the fifth now finds the account given on the first line, the sixth nobody.
          { n: 5, found: person("given"), refused: "changed since", granted: null },
          { n: 6, found: null, refused: "changed since", granted: null },
        ],
      },
    );
    const press = (id: string) => React.act(async () => (host.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement).click());
    await press("grant-preview");
    expect(host.textContent, "the place").toContain("plans.grantPlaceWaiting");
    await press("grant-give");
    const kept = box.value.split("\n").filter(Boolean);
    expect(`${kept.length} lines`, "the box").toBe("3 lines");
    expect(kept).toEqual(["failed@example.test", "nobody@example.test", "gone@example.test"]);
    expect(action.calls.map((call) => call.preview)).toEqual([true, false]);
    expect(action.calls[1]).toMatchObject({ accounts: ["given", "failed", null, "given", "moved", "gone"], previewedAt: PREVIEWED });
    await React.act(async () => root.unmount());
    host.remove();
  });
});
