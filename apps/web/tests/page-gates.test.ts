import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

/**
 * A PAGE GATES WITH THE PAGE GATE (load campaign LOAD-7, 4 October 2026).
 *
 * `requireUser` and `requireRole` redirect; `requireApi*` throw an AccessError
 * for a route handler or server action to answer as JSON. /experts/bookings/{id}
 * called `requireApiUser`, so a signed-out visit — every expired link —
 * answered the expected 307 from the layout while the page's render threw,
 * and the production log carried an error-level AccessError each time; a
 * monitor alerting on error lines would have fired on every one. Nothing else
 * in 862 fetches did it. The rule reads every page and layout's source; the
 * render proves the page now redirects to /login rather than throwing.
 */

const APP = join(process.cwd(), "src", "app");

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (/^(page|layout|template|default|not-found)\.tsx$/.test(name)) out.push(path);
  }
  return out;
}

describe("pages and layouts", () => {
  it("never call an API gate (requireApi*), which throws where a page must redirect", () => {
    const offenders = files(APP)
      .filter((f) => /\brequireApi[A-Za-z]*\s*\(/.test(readFileSync(f, "utf8")))
      .map((f) => relative(process.cwd(), f));
    expect(offenders).toEqual([]);
  });

  it("a signed-out /experts/bookings/{id} redirects to /login rather than throwing an AccessError", async () => {
    __resetCookies();
    __setHeaders({});
    const { default: BookingPage } = await import("@/app/(app)/experts/bookings/[bookingId]/page");
    const thrown = await BookingPage({ params: Promise.resolve({ bookingId: "zz-no-such-booking" }) }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(thrown).not.toBeNull();
    expect((thrown as { name?: string }).name).not.toBe("AccessError");
    expect(String((thrown as { digest?: string }).digest)).toMatch(/^NEXT_REDIRECT;[a-z]+;\/login;307;/);
  });
});

/**
 * THE GATE READS THE SESSION, NEVER THE OTHER WAY (23 December 2026). lib/session.ts asks lib/role-gate.ts about the
 * address on every request, and role-gate.ts asks who sits on a case committee; that file took one class from
 * rule-refusal.ts, which reaches lib/tenancy.ts through api-v1.ts, and tenancy.ts reads the session. Files that load each
 * other this way see one another half-made, and a suite that stands in for the session is passed by. So no import of a
 * value leads from the session back to the page's gate; types and imports made inside a function do not count.
 */
describe("lib/session.ts", () => {
  it("imports nothing that leads back to the page's gate, lib/tenancy.ts", () => {
    const SRC = join(process.cwd(), "src");
    const fileOf = (from: string, spec: string) => {
      const base = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : spec.startsWith(".") ? join(dirname(from), spec) : null;
      return base && ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((end) => base + end).find((f) => existsSync(f) && statSync(f).isFile());
    };
    const imported = (file: string) =>
      [...readFileSync(file, "utf8").matchAll(/^(?:import|export)\s+(?!type\b)([^;'"]*?)(?:\bfrom\s*)?["']([^"']+)["']/gm)]
        .filter(([, names]) => !/^\{(\s*type\s[^,}]+,?)+\s*\}\s*$/.test(names!))
        .flatMap(([, , spec]) => fileOf(file, spec!) ?? []);
    const start = join(SRC, "lib", "session.ts");
    const target = join(SRC, "lib", "tenancy.ts");
    const cameFrom = new Map<string, string | null>([[start, null]]);
    for (const file of cameFrom.keys()) for (const next of imported(file)) if (!cameFrom.has(next)) cameFrom.set(next, file);
    const way: string[] = [];
    for (let f = cameFrom.has(target) ? target : null; f; f = cameFrom.get(f) ?? null) way.unshift(relative(SRC, f));
    expect(way).toEqual([]);
    // The walk is a real one: it reaches the gate of the address and the committees behind it.
    expect([...cameFrom.keys()].map((f) => relative(SRC, f))).toEqual(expect.arrayContaining(["lib/role-gate.ts", "lib/committee-members.ts", "lib/modules.ts"]));
  });
});
