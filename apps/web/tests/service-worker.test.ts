import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { takeNewVersion } from "@/lib/sw-helpers";
import { EVENTS_URL } from "@/lib/use-events";

/**
 * The service worker (src/sw.ts), loaded whole, the browser's parts stood in for: what it does with an API write, and with the
 * update notice's Refresh. What a page sends as it goes (keepalive: an operator's change still held behind its toast's Undo,
 * src/app/root/subscriptions/pending-writes.ts) is dropped with the page when the worker hears it and lets it pass.
 * So the worker asks the browser, as it installs, to send API writes past it, and the live stream, which would keep it at work
 * for as long as it is open; and a keepalive write that it hears all the same it sends on itself (a browser without such rules,
 * a page that was open before this worker took over). e2e/premium-held-writes.spec.ts holds what a browser then does.
 */
const ORIGIN = "https://app.example.test";
const DOOR = `${ORIGIN}/api/v1/operator/schools/a-school/plans-open`;
const WRITES = ["POST", "PUT", "PATCH", "DELETE"] as const;

/** The browser's event classes, by which the worker's library knows what it is handed. */
class ExtendableEvent {
  waitUntil() {}
}
class FetchEvent extends ExtendableEvent {}

type Listener = (event: object) => unknown;
const listeners = new Map<string, Listener[]>();
const skipWaiting = vi.fn(async () => undefined);
const tell = (event: ExtendableEvent, type: string, parts: object) => {
  Object.assign(event, { type }, parts);
  for (const listener of listeners.get(type) ?? []) listener(event);
};

beforeAll(async () => {
  const location = new URL(`${ORIGIN}/sw.js`);
  vi.stubGlobal("location", location);
  vi.stubGlobal("ExtendableEvent", ExtendableEvent);
  vi.stubGlobal("FetchEvent", FetchEvent);
  // The library's own log, off: it asks for the switch in one place and reads it in the other.
  vi.stubGlobal("__WB_DISABLE_DEV_LOGS", true);
  vi.stubGlobal("self", {
    __SW_MANIFEST: [],
    __WB_DISABLE_DEV_LOGS: true,
    location,
    registration: { scope: `${ORIGIN}/` },
    skipWaiting,
    addEventListener: (type: string, listener: Listener) => listeners.set(type, [...(listeners.get(type) ?? []), listener]),
  });
  await import("@/sw");
});
afterAll(() => vi.unstubAllGlobals());

const answers = async () => new Response("the network's answer");
const fails = async () => Promise.reject(new TypeError("Failed to fetch"));

/** What the worker does with a request: the answer it gives the page (null: it leaves the request to the browser), what it sends to the network, and how often it asks a cache. */
async function heard(url: string, init: RequestInit, then: () => Promise<Response> = answers) {
  const network = vi.fn(then as (request: Request) => Promise<Response>);
  vi.stubGlobal("fetch", network);
  const cache = vi.fn(async () => ({ match: async () => undefined, put: async () => undefined, keys: async () => [] }));
  vi.stubGlobal("caches", { open: cache, match: cache });
  const respondWith = vi.fn();
  tell(new FetchEvent(), "fetch", { request: new Request(url, init), respondWith });
  const answer = respondWith.mock.calls[0]?.[0] as Promise<Response> | undefined;
  const said = answer ? await answer.then((response) => response.text(), () => "failed") : null;
  const sent = await Promise.all(network.mock.calls.map(async ([request]) => `${request.method} ${request.url} ${await request.text()}`));
  return { answer: said, sent, cached: cache.mock.calls.length };
}

describe("an API write and the service worker", () => {
  it("as the worker installs, it asks the browser to send every API write, and the live stream, straight to the network", () => {
    const addRoutes = vi.fn(async () => undefined);
    tell(new ExtendableEvent(), "install", { addRoutes });
    const writes = WRITES.map((requestMethod) => ({ condition: { urlPattern: { pathname: "/api/*" }, requestMethod }, source: "network" }));
    expect(addRoutes.mock.calls).toEqual([[[...writes, { condition: { urlPattern: { pathname: EVENTS_URL } }, source: "network" }]]]);
  });

  it.each(WRITES)("a %s that a page sends as it goes, heard by the worker, is sent on by the worker once, and no cache is asked, whether or not the network answers", async (method) => {
    expect(await heard(DOOR, { method, body: "{}", keepalive: true })).toEqual({ answer: "the network's answer", sent: [`${method} ${DOOR} {}`], cached: 0 });
    expect(await heard(DOOR, { method, body: "{}", keepalive: true }, fails)).toEqual({ answer: "failed", sent: [`${method} ${DOOR} {}`], cached: 0 });
  });

  it.each(WRITES)("any other %s is left to the browser", async (method) => {
    expect(await heard(DOOR, { method, body: "{}" }), "an API write the page waits for").toEqual({ answer: null, sent: [], cached: 0 });
    expect(await heard(`${ORIGIN}/root/a-school`, { method, body: "{}", keepalive: true }), "a write to a page's own path").toEqual({ answer: null, sent: [], cached: 0 });
  });
});

describe("the update notice's Refresh and the service worker", () => {
  it("a new version that waits takes over when Refresh is pressed, and not before", () => {
    vi.useFakeTimers();
    expect(skipWaiting).not.toHaveBeenCalled();
    const waiting = { postMessage: (data: unknown) => tell(new ExtendableEvent(), "message", { data }) };
    takeNewVersion({ waiting }, { addEventListener: () => undefined }, () => undefined);
    vi.useRealTimers();
    expect(skipWaiting).toHaveBeenCalled();
  });
});
