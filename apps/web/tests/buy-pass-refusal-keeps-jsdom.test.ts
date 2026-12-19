// @vitest-environment jsdom
/**
 * The Plans page's buying form (BuyPass, src/app/account/plan/buy.tsx) after a refused checkout: the page is read again,
 * and the form drawn again at new prices keeps the refusal's sentence and the period picked while the offer still has
 * that period; where it no longer has it, the form shows and sends the year where the year is offered.
 *
 * The form is drawn by this app's own react-dom into vitest's DOM. The checkout's door is stood in for by an answer this
 * file writes, which keeps the period each press sends; the router by functions that do nothing, and the words are
 * their keys.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PassOffer, PassPrice } from "@edulink/contracts";

type Root = { render(node: unknown): void; unmount(): void };

vi.mock("@/lib/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }) }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => (key: string) => key, useLocale: () => "en" }));

const REFUSED = "The price of this plan has just changed.";
const sent: string[] = [];

let React: typeof import("react");
let createRoot: (container: Element) => Root;
let BuyPass: (typeof import("@/app/account/plan/buy"))["BuyPass"];

beforeAll(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  React = await import("react");
  // This suite's esbuild compiles JSX to React.createElement, as tests/ta-date-field.test.ts says.
  vi.stubGlobal("React", React);
  vi.stubGlobal("fetch", async (...args: unknown[]) => {
    const init = args[1] as { body?: string } | undefined;
    sent.push(String((JSON.parse(init?.body ?? "{}") as { period?: unknown }).period ?? "none"));
    return { ok: false, status: 422, json: async () => ({ error: REFUSED }) };
  });
  createRoot = (await import("react-dom/client")).createRoot as unknown as (container: Element) => Root;
  BuyPass = (await import("@/app/account/plan/buy")).BuyPass;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

const price = (period: "MONTH" | "YEAR", amount: number): PassPrice => ({ period, amountPaise: amount, gstPaise: 0, totalPaise: amount });
const offer = (...prices: PassPrice[]): PassOffer => ({
  plan: "STUDENT",
  holder: { userId: "zz-holder", name: "ZZ Holder", studentMembershipId: null, self: true },
  holdsUntil: null,
  prices,
  buy: "PAY",
});

describe("the Plans page's buying form", () => {
  it("a buying form drawn again after a refused checkout keeps the refusal's sentence and the period picked while the offer has it, and shows and sends the year once it has not", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const said = () => `${host.querySelector('[role="alert"]')?.textContent ?? "none"} | ${host.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value ?? "none"}`;
    const draw = (o: PassOffer) => React.act(async () => root.render(React.createElement(BuyPass, { offer: o })));
    const pay = () =>
      React.act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="pass-pay"]')!.click();
        await new Promise((r) => setTimeout(r, 0));
      });
    try {
      await draw(offer(price("MONTH", 9_900), price("YEAR", 99_900)));
      await React.act(async () => host.querySelector<HTMLInputElement>('input[type="radio"][value="MONTH"]')!.click());
      await pay();
      expect(said(), "refused").toBe(`${REFUSED} | MONTH`);
      await draw(offer(price("MONTH", 5_000), price("YEAR", 50_000)));
      expect(said(), "drawn again").toBe(`${REFUSED} | MONTH`);
      await draw(offer(price("YEAR", 50_000)));
      expect(said(), "the month withdrawn").toBe(`${REFUSED} | YEAR`);
      await pay();
      expect(sent.join(" "), "the periods sent").toBe("MONTH YEAR");
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  });
});
