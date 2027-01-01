import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { config } from "dotenv";
import { contextFor, sessions, VIEWPORTS } from "./actors";

config({ path: ".env" });
const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL });
test.afterAll(async () => {
  await db.$disconnect();
});
const all = sessions();

type PlansOpen = { students: boolean; teachers: boolean; studentPrice: { setting: unknown }; teacherPrice: { setting: unknown } | null };
const OUR_PLAN_PRICE = { discountBps: null, monthPaise: null, yearPaise: null };
const STAMP = Date.now();

/** A school's enrolment door (decision 0012, decision 6), read and switched through the operator's own requests. */
function plansDoor(context: BrowserContext, schoolId: string) {
  const door = `/api/v1/operator/schools/${schoolId}/plans-open`;
  const read = async (): Promise<PlansOpen> => (await (await context.request.get(door)).json()) as PlansOpen;
  /** The switches named, set as given, against the enrolment as read now; nothing sent where they already stand so. */
  const set = async (want: { students?: boolean; teachers?: boolean }) => {
    const now = await settled(read);
    const moves = Object.fromEntries(Object.entries(want).filter(([role, on]) => now[role as "students" | "teachers"] !== on));
    if (Object.keys(moves).length === 0) return;
    const expectRead = { students: now.students, teachers: now.teachers, studentPrice: now.studentPrice.setting, teacherPrice: now.teacherPrice?.setting ?? OUR_PLAN_PRICE };
    const res = await context.request.put(door, { data: { ...moves, expect: expectRead } });
    expect(res.ok(), await res.text()).toBe(true);
  };
  return { read, set };
}

/** The toast still offering Undo, if any is on the page: pressed, so a write still held is never sent. It never throws, so a restore after it always runs. */
async function undoIfShown(page: Page | null) {
  if (!page || page.isClosed()) return;
  const undo = page.getByTestId("toast").getByRole("button", { name: "Undo" });
  for (const button of await undo.all().catch(() => [])) if (await button.isVisible().catch(() => false)) await button.click({ timeout: 1_000 }).catch(() => undefined);
}

/** Polls `read` every half second, up to five seconds, until two reads in a row agree: a write still on its way has landed. */
async function settled<T>(read: () => Promise<T>): Promise<T> {
  let last = JSON.stringify(await read());
  for (const until = Date.now() + 5_000; Date.now() < until; ) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const now = JSON.stringify(await read());
    if (now === last) break;
    last = now;
  }
  return JSON.parse(last) as T;
}

/** How long a write the page sent as it went is given to land: this file's polls and quiet() wait this long. */
const LANDS_WITHIN = 8_000;

/** Reads every half second for the whole window and answers the last read: a write the page sent as it went, landing within the window, has landed by then. */
async function quiet<T>(read: () => Promise<T>, ms = LANDS_WITHIN): Promise<T> {
  let last = await read();
  for (const until = Date.now() + ms; Date.now() < until; ) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    last = await read();
  }
  return last;
}

/**
 * Leaves the page the way a reload, the address bar or a closed tab leaves it. The context's routes are lifted first: while one
 * is set (contextFor refuses the event stream by one), the browser holds every request until this process lets it go, and what
 * the page sends as it goes is dropped where the page is gone before that (CI run 51214029499, the switch still off).
 */
async function leave(page: Page): Promise<void> {
  await page.context().unrouteAll({ behavior: "wait" });
  await page.goto("about:blank");
}

/** Before a restore: Undo whatever is still held, leave the page, so that a write the Undo missed goes now as it would with the page, and wait out its landing. */
async function leaveAndWait(page: Page | null, read: () => Promise<unknown>): Promise<void> {
  await undoIfShown(page);
  if (page) await leave(page).catch(() => undefined);
  await quiet(read);
}

/** ZZ Premium School as the fixture holds it, or the reason a case cannot run on it. */
async function premiumSchool() {
  const school = await db.school.findUnique({ where: { slug: "zz-premium-school" }, select: { id: true, name: true, isTestFixture: true, termsSetAt: true, subscriptionStatus: true, subscriptionDueAt: true, subscriptionPaidAt: true, subscriptionPaidRef: true } });
  if (!school?.isTestFixture) return { skip: "no ZZ Premium School (run zz:fixtures)" } as const;
  if (school.termsSetAt) return { skip: "ZZ Premium School's terms are set, which the fixture does not hold (run zz:fixtures)" } as const;
  return { school } as const;
}

/**
 * A write held behind a toast's Undo outlives the page (the coordinating session's C5 point 1, and its walk of 22 November
 * 2026, which found the switch still off nine seconds after the page was left by the address bar). The console sends what is
 * held to the operator's own door as a keepalive request when the page is hidden or left, since a server action is an
 * ordinary request the browser drops with the page; vitest cannot see a page go (tests/pending-writes.test.ts holds the rest).
 * On ZZ Premium School only (zz:fixtures; nobody may enroll there): Teachers may enroll, off as the fixture holds it, is
 * pressed on in the card and the page left within the toast's ten seconds; the door then reads it on, and it is put back off.
 * Three times: on a first visit; with the page opened under the app's service worker, past which the write must go (src/sw.ts);
 * and with the page loaded again by Refresh on the notice of a new version, which sends the write first and waits for its answer,
 * and must also bring that version in (src/components/app-runtime.tsx).
 */
test.describe("OPERATOR · a held write outlives the page", () => {
  const pressedThenLeft = async (browser: Browser, baseURL: string | undefined, ready: (page: Page) => Promise<void>, go: (page: Page) => Promise<void> = leave) => {
    const actor = all.OPERATOR;
    test.skip(!actor, "no operator actor");
    const school = await db.school.findUnique({ where: { slug: "zz-premium-school" }, select: { id: true, isTestFixture: true } });
    test.skip(!school?.isTestFixture, "no ZZ Premium School (run zz:fixtures)");
    const context = await contextFor(browser, actor!.cookie, { viewport: VIEWPORTS.tablet, theme: "light", locale: "en" }, baseURL!);
    const plans = plansDoor(context, school!.id);
    let page: Page | null = null;
    try {
      await plans.set({ teachers: false });

      page = await context.newPage();
      await page.goto(`/root/${school!.id}`, { waitUntil: "networkidle" });
      await ready(page);
      const teachers = page.getByTestId("card-plans-open-teachers");
      await expect(teachers).toHaveAttribute("aria-checked", "false");
      await teachers.click();
      // The toast with its Undo: the switch is held, not yet written.
      await expect(page.getByTestId("toast").getByRole("button", { name: "Undo" })).toBeVisible();
      // Well within the toast's ten seconds.
      await go(page);
      await expect.poll(async () => (await plans.read()).teachers, { timeout: LANDS_WITHIN, intervals: [250, 500, 1_000] }).toBe(true);
    } finally {
      // As the fixture holds it, nobody enrolling there, once anything still held has gone and landed.
      try {
        await leaveAndWait(page, plans.read);
        await plans.set({ students: false, teachers: false });
      } finally {
        await context.close();
      }
    }
  };

  test("the card's Teachers switch pressed on, then the page left within the toast: the switch is on", async ({ browser, baseURL }) => {
    await pressedThenLeft(browser, baseURL, async () => undefined);
  });

  /**
   * The page opened under the app's service worker. The worker stores the app's files before it takes a page: more than the
   * file's minute on a slow runner. The page is then loaded again, as one that was open before the worker keeps none of the
   * ways past it that the worker asks the browser for (src/sw.ts, requestRules).
   */
  const underTheWorker = async (page: Page) => {
    const registered = await page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration()));
    test.skip(!process.env.CI && !registered, "no service worker: a development server has none (next.config.ts)");
    const inCharge = () => page.evaluate(() => Boolean(navigator.serviceWorker.controller));
    await expect.poll(inCharge, { timeout: 90_000 }).toBe(true);
    await page.reload({ waitUntil: "networkidle" });
    expect(await inCharge()).toBe(true);
  };

  test("the same with the page under the app's service worker: the switch is on", async ({ browser, baseURL }) => {
    test.setTimeout(150_000);
    await pressedThenLeft(browser, baseURL, underTheWorker);
  });

  test("the same with the page left by Refresh on the notice of a new version: the switch is on, and that version has the page", async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const refresh = (page: Page) => page.getByTestId("toast").getByRole("button", { name: "Refresh", exact: true });
    const comesIn = async (page: Page) => {
      await underTheWorker(page);
      // To the browser, the same worker under another address is a new version.
      await page.evaluate(async () => void (await navigator.serviceWorker.register("/sw.js?a-new-version")));
      await expect(refresh(page)).toBeVisible({ timeout: 90_000 });
      await page.evaluate(() => void Object.assign(window, { beforeRefresh: true }));
    };
    await pressedThenLeft(browser, baseURL, comesIn, async (page) => {
      await page.context().unrouteAll({ behavior: "wait" });
      const order: string[] = [];
      page.on("response", (response) => response.request().method() === "PUT" && response.url().endsWith("/plans-open") && order.push("the door answered"));
      page.on("request", (request) => request.isNavigationRequest() && order.push("the page loaded again"));
      await refresh(page).click();
      const inCharge = () => page.evaluate(() => ("beforeRefresh" in window ? "the page not loaded again" : (navigator.serviceWorker.controller?.scriptURL ?? "no worker")));
      await expect.poll(() => inCharge().catch(() => "the page being loaded"), { timeout: 30_000 }).toContain("?a-new-version");
      // Refresh waited for the door: a write sent only as the page went would have had no answer by then.
      expect(order).toEqual(["the door answered", "the page loaded again"]);
    });
  });
});

/**
 * A held write sent because the console unmounted within the app (a link followed) is sent by its action at once, and its
 * toast goes with its Undo, as after an early send: an Undo there could not take it back.
 */
test.describe("OPERATOR · a held write sent as the console is left within the app", () => {
  test("the card's Teachers switch pressed on, then the Dashboard link followed: the toast and its Undo go at once, and the switch is on", async ({ browser, baseURL }) => {
    const actor = all.OPERATOR;
    test.skip(!actor, "no operator actor");
    const found = await premiumSchool();
    test.skip("skip" in found, "skip" in found ? found.skip : "");
    const school = found.school!;
    const context = await contextFor(browser, actor!.cookie, { viewport: VIEWPORTS.tablet, theme: "light", locale: "en" }, baseURL!);
    const plans = plansDoor(context, school.id);
    let page: Page | null = null;
    try {
      await plans.set({ teachers: false });
      page = await context.newPage();
      await page.goto(`/root/${school.id}`, { waitUntil: "networkidle" });
      const teachers = page.getByTestId("card-plans-open-teachers");
      await expect(teachers).toHaveAttribute("aria-checked", "false");
      const pressedAt = Date.now();
      await teachers.click();
      const held = page.getByTestId("toast").filter({ has: page.getByRole("button", { name: "Undo" }) });
      await expect(held).toBeVisible();
      const sentence = (await held.locator("p").first().textContent())!.trim();
      await page.getByRole("main").getByRole("link", { name: "Dashboard" }).click();
      // The pointer off the toast: a pointer resting on it stops its clock.
      await page.mouse.move(1, 1);
      await page.waitForURL((url) => url.pathname === "/root");
      await expect(page.getByTestId("toast").filter({ hasText: sentence })).toHaveCount(0, { timeout: 1_000 });
      // Gone because the write was sent, not because its ten seconds ran out.
      expect(Date.now() - pressedAt).toBeLessThan(8_000);
      await expect.poll(async () => (await plans.read()).teachers, { timeout: LANDS_WITHIN, intervals: [250, 500, 1_000] }).toBe(true);
    } finally {
      // As the fixture holds it, nobody enrolling there, once anything still held has gone and landed.
      try {
        await leaveAndWait(page, plans.read);
        await plans.set({ students: false, teachers: false });
      } finally {
        await context.close();
      }
    }
  });
});

/**
 * A held write whose commit gets no clear answer (the action rejects: the request was lost, or its answer could not be read)
 * is said in a pinned toast naming the school, and what it held is let go. A payment's sheet opens again with what was typed
 * and the standing it was sent with, so where it did land, its preview is refused as already recorded and Save waits.
 */
test.describe("OPERATOR · a held write with no clear answer", () => {
  test("Record payment whose answer is lost after it landed: said, its sheet open again refused as already recorded with Save disabled, still so for a preview asked after the card is drawn again, one payment recorded", async ({ browser, baseURL }) => {
    const actor = all.OPERATOR;
    test.skip(!actor, "no operator actor");
    const found = await premiumSchool();
    test.skip("skip" in found, "skip" in found ? found.skip : "");
    const school = found.school!;
    // The fixture holds no renewal, no paid day and no reference (npm run zz:fixtures puts them back): each is put back to none afterwards.
    expect(
      { status: school.subscriptionStatus, due: school.subscriptionDueAt, paid: school.subscriptionPaidAt, ref: school.subscriptionPaidRef },
      "ZZ Premium School's subscription is not as the fixture holds it (Active, no renewal, no paid day, no reference): run npm run zz:fixtures",
    ).toEqual({ status: "ACTIVE", due: null, paid: null, ref: null });
    const context = await contextFor(browser, actor!.cookie, { viewport: VIEWPORTS.tablet, theme: "light", locale: "en", serviceWorkers: "block" }, baseURL!);
    const row = () => db.school.findUniqueOrThrow({ where: { id: school.id }, select: { subscriptionStatus: true, subscriptionStartsAt: true, subscriptionDueAt: true, subscriptionPaidAt: true, subscriptionPaidRef: true } });
    let page: Page | null = null;
    try {
      page = await context.newPage();
      await page.goto(`/root/${school.id}`, { waitUntil: "networkidle" });
      await page.getByTestId("record-payment").click();
      const sheet = page.getByTestId("payment-sheet");
      await sheet.getByLabel("Amount, before GST (₹)").fill("1000");
      await sheet.getByLabel("Reference (optional)").fill(`ZZ e2e ${STAMP}`);
      const save = sheet.getByRole("button", { name: "Record payment" });
      await expect(save).toBeEnabled({ timeout: 8_000 });
      await save.click();
      const held = page.getByTestId("toast").filter({ has: page.getByRole("button", { name: "Undo" }) });
      await expect(held).toBeVisible();
      // From here the first server action's request is sent on and its answer lost; every later one goes through.
      let lost = false;
      await context.route("**/*", async (route) => {
        const request = route.request();
        if (!lost && request.method() === "POST" && request.headers()["next-action"]) {
          lost = true;
          await route.fetch();
          return route.abort();
        }
        return route.fallback();
      });
      const since = new Date();
      await held.getByRole("button", { name: "Dismiss notification" }).click();
      await expect(sheet).toBeVisible({ timeout: 8_000 });
      await expect(sheet.getByText("That payment is already recorded: the renewal has moved on.")).toBeVisible({ timeout: 8_000 });
      // The sheet stays on the standing it was opened on, and says so in a line of its own under the server's sentence.
      await expect(sheet.getByTestId("payment-pinned")).toHaveText(
        "This sheet keeps the subscription as it stood when the sheet was opened, so it cannot be saved against what stands now. Look at the school's subscription first: if this payment is already there, nothing more is needed. If it is not, close this sheet and open Record payment again; what was typed is not kept.",
      );
      await expect(save).toBeDisabled();
      // The card drawn again from the server, the payment having landed: the corrections card, keyed on the record, shows the
      // moved renewal. A preview asked after that, on an edit, is still on the standing the sheet was opened on (the fixture
      // has no renewal), refused as already recorded, and Save stays disabled. This step asks a preview only: no save, no write.
      const landed = await row();
      // The card's date fields are drawn as the operator types them, dd/mm/yyyy.
      const [year, month, day] = landed.subscriptionDueAt!.toISOString().slice(0, 10).split("-");
      await expect(page.getByLabel("Due on", { exact: true })).toHaveValue(`${day}/${month}/${year}`, { timeout: LANDS_WITHIN });
      const edited = `ZZ e2e ${STAMP} after the redraw`;
      const asked = page.waitForRequest((request) => request.method() === "POST" && Boolean(request.headers()["next-action"]) && (request.postData() ?? "").includes(edited));
      await sheet.getByLabel("Reference (optional)").fill(edited);
      const preview = await asked;
      expect(preview.postData() ?? "", "the preview asked after the redraw carries the standing the sheet was opened on").toContain('"fromDueAt":null');
      await preview.response();
      await expect(sheet.getByText("That payment is already recorded: the renewal has moved on.")).toBeVisible();
      await expect(save).toBeDisabled();
      const logged = await db.auditLog.findMany({ where: { action: "superuser.school.subscription", schoolId: null, targetId: school.id, createdAt: { gt: since } }, select: { meta: true } });
      expect(logged.filter((r) => (JSON.parse(String(r.meta)) as { kind?: string }).kind === "payment")).toHaveLength(1);
    } finally {
      try {
        await leaveAndWait(page, row);
        const now = await row();
        if (now.subscriptionDueAt || now.subscriptionPaidAt || now.subscriptionPaidRef) {
          // Through the corrections door, with the standing as read at this point (a stale one is refused).
          const day = (value: string | Date | null) => (value ? new Date(value).toISOString().slice(0, 10) : null);
          const standing = { status: now.subscriptionStatus, startsAt: day(now.subscriptionStartsAt), dueAt: day(now.subscriptionDueAt), paidAt: day(now.subscriptionPaidAt) };
          const res = await context.request.post(`/api/v1/operator/schools/${school.id}/subscription`, { data: { dueAt: null, paidAt: null, paidRef: null, reason: `ZZ e2e: the fixture put back ${STAMP}`, expect: standing } });
          expect(res.ok(), await res.text()).toBe(true);
        }
      } finally {
        await context.close();
      }
    }
  });

  test("the card's Teachers switch whose commit gets no answer: said in a pinned toast naming the school, and the switch let go", async ({ browser, baseURL }) => {
    const actor = all.OPERATOR;
    test.skip(!actor, "no operator actor");
    const found = await premiumSchool();
    test.skip("skip" in found, "skip" in found ? found.skip : "");
    const school = found.school!;
    const context = await contextFor(browser, actor!.cookie, { viewport: VIEWPORTS.tablet, theme: "light", locale: "en", serviceWorkers: "block" }, baseURL!);
    const plans = plansDoor(context, school.id);
    let page: Page | null = null;
    try {
      await plans.set({ teachers: false });
      page = await context.newPage();
      await page.goto(`/root/${school.id}`, { waitUntil: "networkidle" });
      const teachers = page.getByTestId("card-plans-open-teachers");
      await teachers.click();
      const held = page.getByTestId("toast").filter({ has: page.getByRole("button", { name: "Undo" }) });
      await expect(held).toBeVisible();
      // From here every server action's request is lost on the way.
      await context.route("**/*", (route) => (route.request().method() === "POST" && route.request().headers()["next-action"] ? route.abort() : route.fallback()));
      await held.getByRole("button", { name: "Dismiss notification" }).click();
      await expect(page.getByTestId("toast").filter({ hasText: "No clear answer came back from the server for ZZ Premium School" })).toBeVisible({ timeout: 8_000 });
      await expect(teachers).toBeEnabled();
      // Drawn from what the card holds: the write never reached the server.
      await expect(teachers).toHaveAttribute("aria-checked", "false");
    } finally {
      try {
        await leaveAndWait(page, plans.read);
        await plans.set({ students: false, teachers: false });
      } finally {
        await context.close();
      }
    }
  });
});

/** While a write is held behind its toast, the console's own controls for that school wait, and a waiting switch stays drawn. */
test.describe("OPERATOR · the controls wait while a write is held", () => {
  test("the card: a sheet's save held behind its toast holds the switches; its Undo writes nothing", async ({ browser, baseURL }) => {
    const actor = all.OPERATOR;
    test.skip(!actor, "no operator actor");
    const found = await premiumSchool();
    test.skip("skip" in found, "skip" in found ? found.skip : "");
    const school = found.school!;
    const columns = { termsSetAt: true, subscriptionPricePaise: true, subscriptionDiscountBps: true, termsNote: true } as const;
    const asFound = await db.school.findUniqueOrThrow({ where: { id: school.id }, select: columns });
    const context = await contextFor(browser, actor!.cookie, { viewport: VIEWPORTS.tablet, theme: "light", locale: "en" }, baseURL!);
    const terms = { read: async () => (await (await context.request.get(`/api/v1/operator/schools/${school.id}/terms`)).json()) as { termsSetAt: string | null } };
    let page: Page | null = null;
    try {
      expect((await terms.read()).termsSetAt).toBeNull();
      page = await context.newPage();
      await page.goto(`/root/${school.id}`, { waitUntil: "networkidle" });
      await page.getByTestId("change-subscription").click();
      const sheet = page.getByTestId("subscription-sheet");
      await sheet.getByLabel("Reason", { exact: true }).fill(`ZZ e2e ${STAMP}`);
      const save = sheet.getByRole("button", { name: "Save", exact: true });
      await expect(save).toBeEnabled({ timeout: 8_000 });
      await save.click();
      const held = page.getByTestId("toast").filter({ has: page.getByRole("button", { name: "Undo" }) });
      await expect(held).toBeVisible();
      await expect(page.getByTestId("card-plans-open-teachers")).toBeDisabled({ timeout: 2_000 });
      await held.getByRole("button", { name: "Undo" }).click();
      expect((await terms.read()).termsSetAt).toBeNull();
    } finally {
      // Undo whatever is still held; then leave the page, as this file makes a held write go, so that a write the Undo
      // missed goes out now rather than as the context closes; then read once the whole window for its landing has passed.
      try {
        await leaveAndWait(page, terms.read);
        const now = await terms.read();
        // No door unsets terms: the row's own columns go back as read before.
        if (now.termsSetAt !== null) await db.school.update({ where: { id: school.id }, data: asFound });
      } finally {
        await context.close();
      }
    }
  });

  test("the Schools tab: a row's switch held behind its toast, the row ticked: the bar's four acts wait; its Undo writes nothing", async ({ browser, baseURL }) => {
    const actor = all.OPERATOR;
    test.skip(!actor, "no operator actor");
    const found = await premiumSchool();
    test.skip("skip" in found, "skip" in found ? found.skip : "");
    const school = found.school!;
    const context = await contextFor(browser, actor!.cookie, { viewport: VIEWPORTS.tablet, theme: "light", locale: "en" }, baseURL!);
    const plans = plansDoor(context, school.id);
    let page: Page | null = null;
    try {
      await plans.set({ students: false });
      page = await context.newPage();
      await page.goto("/root/subscriptions", { waitUntil: "networkidle" });
      const students = page.getByTestId(`plans-open-students-${school.id}`);
      await expect(students).toHaveAttribute("aria-checked", "false");
      await students.click();
      const held = page.getByTestId("toast").filter({ has: page.getByRole("button", { name: "Undo" }) });
      await expect(held).toBeVisible();
      await page.getByRole("checkbox", { name: `Choose ${school.name}` }).check();
      const bar = page.getByTestId("subscriptions-bulk");
      for (const name of ["Students may enroll", "Teachers may enroll", "Enrolling off…", "Put on our prices…"]) await expect(bar.getByRole("button", { name }), name).toBeDisabled({ timeout: 2_000 });
      await held.getByRole("button", { name: "Undo" }).click();
    } finally {
      try {
        await leaveAndWait(page, plans.read);
        await plans.set({ students: false, teachers: false });
      } finally {
        await context.close();
      }
    }
  });

  test("the Schools tab: a row's switch held behind its toast stays drawn as set while another row's sheet writes and the list is drawn again", async ({ browser, baseURL }) => {
    const actor = all.OPERATOR;
    test.skip(!actor, "no operator actor");
    const found = await premiumSchool();
    test.skip("skip" in found, "skip" in found ? found.skip : "");
    const school = found.school!;
    // The other row: ZZ Southbank School, nobody enrolling there in the fixture; its Students switched on through its door for
    // the case, off through its own row's sheet during it, and put back as found.
    const other = await db.school.findUnique({ where: { slug: "zz-southbank-school" }, select: { id: true, isTestFixture: true, studentPlanOpen: true, teacherPlanOpen: true } });
    test.skip(!other?.isTestFixture, "no ZZ Southbank School (run zz:fixtures)");
    test.skip(Boolean(other?.studentPlanOpen || other?.teacherPlanOpen), "ZZ Southbank School lets someone enroll, which the fixture does not hold (run zz:fixtures)");
    const context = await contextFor(browser, actor!.cookie, { viewport: VIEWPORTS.tablet, theme: "light", locale: "en" }, baseURL!);
    const plans = plansDoor(context, school.id);
    const otherPlans = plansDoor(context, other!.id);
    let page: Page | null = null;
    try {
      await plans.set({ teachers: false });
      await otherPlans.set({ students: true });
      page = await context.newPage();
      await page.goto("/root/subscriptions", { waitUntil: "networkidle" });
      const first = page.getByTestId(`plans-open-teachers-${school.id}`);
      const pressedAt = Date.now();
      await first.click();
      const held = page.getByTestId("toast").filter({ has: page.getByRole("button", { name: "Undo" }) });
      await expect(held).toBeVisible();
      await expect(first).toHaveAttribute("aria-checked", "true");
      // The other row's Students off through its sheet: written at once, and the list drawn again from the server.
      const second = page.getByTestId(`plans-open-students-${other!.id}`);
      // By keyboard: on a list as short as CI's, at the tablet viewport, the page ends with this row under the held toast,
      // where a pointer cannot reach its switch until the toast has gone; focus and Space reach it while the write is held.
      await second.focus();
      await page.keyboard.press("Space");
      const offSheet = page.getByTestId("plans-open-off-sheet");
      // The guard: its sheet opens within the held toast's ten seconds.
      await expect(offSheet, "the off sheet, within the held toast's ten seconds").toBeVisible({ timeout: Math.max(1, 10_000 - (Date.now() - pressedAt)) });
      await offSheet.getByRole("button", { name: "Confirm" }).click();
      await expect(offSheet).toBeHidden();
      // The redraw has landed when the other row reads off: nothing held draws it.
      await expect(second).toHaveAttribute("aria-checked", "false", { timeout: 8_000 });
      await expect(first).toHaveAttribute("aria-checked", "true", { timeout: 1_000 });
      // Still held: the toast still offers Undo, well within its ten seconds.
      await expect(held).toBeVisible();
      expect(Date.now() - pressedAt).toBeLessThan(8_000);
      await held.getByRole("button", { name: "Undo" }).click();
    } finally {
      try {
        await leaveAndWait(page, plans.read);
        // Each school put back as the fixture holds it, the second whether or not the first's restore went through.
        try {
          await otherPlans.set({ students: false, teachers: false });
        } finally {
          await plans.set({ students: false, teachers: false });
        }
      } finally {
        await context.close();
      }
    }
  });
});

/**
 * Who may enroll at a school (decision 0012, decision 6): its switch turned on is held behind the toast's Undo. On ZZ Premium School (zz:fixtures: nobody may enroll there, both plans at our price): Students may enroll pressed on at
 * the card and undone writes nothing; pressed on again and let go with its toast, the enrolment door reads it on; put back
 * off through the door in a finally.
 */
test.describe("OPERATOR · who may enroll, held behind the toast", () => {
  test("the card's Students may enroll switch pressed on and undone writes nothing; pressed on again and let go, the door reads it on", async ({ browser, baseURL }) => {
    // The toast's ten seconds run out twice here, and the restore waits out a landing: more than the file's minute.
    test.setTimeout(120_000);
    const actor = all.OPERATOR;
    test.skip(!actor, "no operator actor");
    const found = await premiumSchool();
    test.skip("skip" in found, "skip" in found ? found.skip : "");
    const school = found.school!;
    const context = await contextFor(browser, actor!.cookie, { viewport: VIEWPORTS.tablet, theme: "light", locale: "en" }, baseURL!);
    const door = `/api/v1/operator/schools/${school.id}/plans-open`;
    const read = async (): Promise<PlansOpen> => (await (await context.request.get(door)).json()) as PlansOpen;
    /** Students may enroll set as given, against the enrolment as read now; nothing sent where it already stands so. */
    const setStudents = async (on: boolean) => {
      const now = await settled(read);
      if (now.students === on) return;
      const expectRead = { students: now.students, teachers: now.teachers, studentPrice: now.studentPrice.setting, teacherPrice: now.teacherPrice?.setting ?? OUR_PLAN_PRICE };
      const res = await context.request.put(door, { data: { students: on, expect: expectRead } });
      expect(res.ok(), await res.text()).toBe(true);
    };
    let page: Page | null = null;
    try {
      await setStudents(false);
      page = await context.newPage();
      await page.goto(`/root/${school.id}`, { waitUntil: "networkidle" });
      const students = page.getByTestId("card-plans-open-students");
      await expect(students).toHaveAttribute("aria-checked", "false");
      await students.click();
      const held = page.getByTestId("toast").filter({ has: page.getByRole("button", { name: "Undo" }) });
      await expect(held).toBeVisible();
      await expect(students).toHaveAttribute("aria-checked", "true");
      await held.getByRole("button", { name: "Undo" }).click();
      await expect(students).toHaveAttribute("aria-checked", "false");
      // Undone: nothing written, then or once the toast's ten seconds would have run out.
      expect((await quiet(read, 11_000)).students).toBe(false);

      await students.click();
      await expect(page.getByTestId("toast").filter({ has: page.getByRole("button", { name: "Undo" }) })).toBeVisible();
      // The pointer off the toast, since a pointer resting on it stops its clock: written when its ten seconds run out.
      await page.mouse.move(1, 1);
      await expect.poll(async () => (await read()).students, { timeout: 10_000 + LANDS_WITHIN, intervals: [500, 1_000] }).toBe(true);
      await expect(students).toHaveAttribute("aria-checked", "true");
    } finally {
      // As the fixture holds it, nobody enrolling there, once anything still held has gone and landed.
      try {
        await leaveAndWait(page, read);
        await setStudents(false);
      } finally {
        await context.close();
      }
    }
  });
});
