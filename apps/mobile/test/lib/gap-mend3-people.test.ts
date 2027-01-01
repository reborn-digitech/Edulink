/**
 * Mends of the joined second wave, "people": the addresses the server sends in a notice, against the phone's screens
 * (mornings2). ta-mobile-core-links.test.tsx reads the addresses written beside `url:` and asks for a screen or a reason
 * to open the web; here no page of the web may be taken for somebody's id, and the addresses chosen by a condition or
 * kept in a constant are read as well.
 */
import fs from "node:fs";
import path from "node:path";
import { screenFor } from "@/lib/links";

const WEB = path.resolve(__dirname, "../../../web/src");
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));

/** The web's pages whose address holds no id, as addresses. */
const FIXED_PAGES = files(path.join(WEB, "app"))
  .filter((f) => f.endsWith("/page.tsx") && !f.includes("["))
  .map((f) => path.dirname(path.relative(path.join(WEB, "app"), f)).split("/").filter((s) => !s.startsWith("(")).join("/"))
  .map((p) => `/${p === "." ? "" : p}`);

/** What each file of the server's gives as `url:` beside a notice: the addresses in the expression, and those of the constants it names. */
function chosenAddresses(): Map<string, string> {
  const sources = files(path.join(WEB, "lib")).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map((f) => [f, fs.readFileSync(f, "utf8")] as const);
  const constants = new Map<string, string[]>();
  for (const [, text] of sources) for (const m of text.matchAll(/\bconst ([A-Z][A-Z_]+)\b[^=\n]*= ([^\n]*"\/[^\n]*)/g)) constants.set(m[1]!, [...(constants.get(m[1]!) ?? []), m[2]!]);
  const out = new Map<string, string>();
  const addresses = (expression: string) => [...expression.matchAll(/"(\/[a-z][^"\s]*)"|`(\/[a-z][^`\s]*)`/g)].map((m) => (m[1] ?? m[2])!.replace(/\$\{[^}]*\}/g, "x1").split("?")[0]!);
  for (const [file, text] of sources) {
    if (!/\bnotify/.test(text)) continue;
    for (const m of text.matchAll(/\b(?:url|page): ([^\n]*?)(?:, [a-zA-Z]+:|\}\)|\n)/g)) {
      const named = [...m[1]!.matchAll(/\b[A-Z][A-Z_]+\b/g)].flatMap((c) => constants.get(c[0]) ?? []);
      for (const a of [m[1]!, ...named].flatMap(addresses)) if (!a.startsWith("/api/") && !a.startsWith("/public/")) out.set(a, path.basename(file));
    }
  }
  return out;
}

/** The addresses with no screen that ta-mobile-core-links.test.tsx gives a reason for (its WEB_ONLY), and those that only a condition or a constant holds. */
const NAMED_THERE = new Set([...fs.readFileSync(path.join(__dirname, "ta-mobile-core-links.test.tsx"), "utf8").matchAll(/^ {2}"(\/[^"]+)": "/gm)].map((m) => m[1]!.replace(/zzid/g, "x1")));
const WEB_ONLY: Record<string, string> = {
  "/admin/faculty-records/credentials": "the menu opens the staff's certificates on the web",
  "/admin/posts": "the register of posts is on the web",
  "/admin/settings/college": "the college's settings are on the web",
  "/iqac/dates": "the calendar of bodies' last days is on the web",
  "/iqac/plan": "the quality cell's plan is on the web",
  "/iqac/plan/annual": "the college's annual report is put together on the web",
  "/people/x1": "a person's page is the web's",
  "/website-questions": "questions sent through the public site are answered on the web",
};

it("takes no page of the web for somebody's id: only a mode of a screen may stand where an id does", () => {
  expect(FIXED_PAGES.length).toBeGreaterThan(300);
  // Two pages are one mode of a phone screen each, and are passed as that mode.
  const modes = ["/admin/approvals/points", "/student/practice/revision"];
  const taken = FIXED_PAGES.filter((page) => {
    const to = screenFor(page);
    const last = page.split("/").at(-1)!;
    return !!to && typeof to === "object" && Object.values((to as { params?: Record<string, unknown> }).params ?? {}).includes(last);
  });
  expect(taken.filter((p) => !modes.includes(p))).toEqual([]);
  expect(screenFor("/bulletin/council")).toBeNull();
  // An id still opens its post.
  expect(screenFor("/bulletin/cmzzpost1")).toEqual({ pathname: "/(app)/post", params: { postId: "cmzzpost1" } });
});

it("every address a notice may carry, one chosen by a condition too, has a screen or a written reason to open the web", () => {
  const chosen = chosenAddresses();
  expect(chosen.size).toBeGreaterThan(100);
  expect(chosen.has("/bulletin/council")).toBe(true);
  const unnamed = [...chosen].filter(([a]) => screenFor(a) === null && !NAMED_THERE.has(a) && !(a in WEB_ONLY)).map(([a, file]) => `${a} (${file})`);
  expect(unnamed).toEqual([]);
  expect(Object.keys(WEB_ONLY).filter((a) => !chosen.has(a) || screenFor(a) !== null)).toEqual([]);
});
