import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

/**
 * The router with the nudge (src/lib/navigation.ts, 13 November 2026): every
 * component that refreshes the page after a server action takes useRouter
 * from there, not from next/navigation, so the held redraw the probe measured
 * is nudged out. Since 23 December 2026 the nudge follows every page answer the
 * browser reports, a link's and a redirecting form's too, not a refresh alone. The roster is the whole of src, read here, so the next
 * component written against next/navigation fails this suite.
 */
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

describe("the router with the nudge", () => {
  it("is the only place useRouter is taken from next/navigation", () => {
    const offenders = walk("src").filter((file) => {
      if (file === join("src", "lib", "navigation.ts")) return false;
      const text = readFileSync(file, "utf8");
      return /import\s*\{[^}]*\buseRouter\b[^}]*\}\s*from\s*"next\/navigation"/.test(text);
    });
    expect(offenders).toEqual([]);
  });

  it("nudges at its times after a page answer, once a time however many answers come together, and again for one that came later", async () => {
    vi.useFakeTimers();
    const mod = await import("../src/lib/navigation");
    expect(mod.NUDGE_AT).toEqual([30, 150, 600, 1500, 3500]);
    mod.nudgeRouter(); // nobody listens: a nudge with no RouterNudge mounted is a no-op
    expect(vi.getTimerCount()).toBe(5);
    vi.runAllTimers();

    const at: number[] = [];
    const from = Date.now();
    const off = mod.onNudge(() => at.push(Date.now() - from));
    mod.nudgeRouter();
    mod.nudgeRouter(); // the second answer of a burst takes no timer of its own ...
    expect(vi.getTimerCount()).toBe(5);
    vi.advanceTimersByTime(20);
    mod.nudgeRouter(); // ... and the last answer, at 20 ms, is still followed by every delay in full
    vi.runAllTimers();
    for (const ms of mod.NUDGE_AT) expect(at.some((t) => t >= 20 + ms && t <= 20 + 2 * ms), `${ms} ms after the last answer`).toBe(true);
    expect(at.length).toBe(10);
    expect(vi.getTimerCount()).toBe(0); // and then it is quiet

    off();
    mod.nudgeRouter();
    vi.runAllTimers();
    expect(at.length).toBe(10);
    vi.useRealTimers();
  });

  it("takes a link's page and a form's answer for a page answer, and nothing else", async () => {
    const { isPageAnswer } = await import("../src/lib/navigation");
    const o = "https://college.example";
    const is = (name: string, initiatorType = "fetch") => isPageAnswer({ name, initiatorType }, o);
    expect(is(`${o}/admin/academics?done=academics.saved&_rsc=Yn0L`)).toBe(true); // a link, or the page after a redirect
    expect(is(`${o}/admin/academics`)).toBe(true); // a form's own answer, posted to the page
    expect(is(`${o}/`)).toBe(true);
    expect(is(`${o}/api/v1/account/me`)).toBe(false);
    expect(is(`${o}/_next/static/chunks/1.js`)).toBe(false);
    expect(is(`${o}/i18n/en.4f1c.js`)).toBe(false);
    expect(is(`${o}/icons/icon-192.png`)).toBe(false);
    expect(is(`${o}/admin/academics`, "img")).toBe(false);
    expect(is("https://college.example.other/admin")).toBe(false);
    expect(is("https://api.razorpay.com/v1/checkout")).toBe(false);
  });

  it("is mounted for every page, and listens to the browser's own reports", () => {
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("<AppRuntime ");
    expect(readFileSync("src/components/app-runtime.tsx", "utf8")).toContain("<RouterNudge />");
    expect(readFileSync("src/lib/navigation.ts", "utf8")).toContain('observer.observe({ type: "resource" })');
  });
});
