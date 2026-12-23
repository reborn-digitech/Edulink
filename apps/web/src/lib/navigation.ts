"use client";

import { useRouter as useNextRouter } from "next/navigation";
import { useEffect, useMemo, useReducer } from "react";

/**
 * THE ROUTER, AND A NUDGE AFTER EVERY PAGE ANSWER (13 November 2026; widened on 23 December 2026).
 *
 * Next 15.5.28's vendored React (19.2.0-canary-0bdb9206) loses the wake-up of a page it waits for when the answer
 * comes while it is still drawing. Its root then sleeps with the answer in hand (every pending lane suspended, none
 * pinged, nothing scheduled) until ANY other state update lands, a keystroke in a box or the toast closing: every
 * commit tries everything again. Measured on production builds:
 * - `router.refresh()` after a server action: the answer in within a tenth of a second, drawn five seconds later;
 *   six expert offers in a row, five drawn at 5.1 s.
 * - a form whose action redirects (lib/module-actions.ts): the redirect empties the page first, so what is held is
 *   an EMPTY page, for as long as anybody watched (49 s); /admin/academics, Save, 4 of 4 with no network delay and
 *   0 of 4 from 20 ms of delay on, so it is a very fast answer that loses, as on a college's own network.
 * - a link to the same page with another query, and a form that answers in place: 7 presses of 10 did nothing, and
 *   the button stayed at "Saving…".
 * So <RouterNudge />, mounted once by the app runtime, listens for the browser's own report that a page answer has
 * arrived in full, whoever asked for it (a link, a form, a refresh), and makes a few state updates that draw nothing:
 * the first at once, the others for what the page itself still loads. A page that never slept loses nothing.
 *
 * Use this hook, not next/navigation's, wherever a component refreshes the page after a server action: it nudges by
 * the clock too, for a browser that makes no such reports (tests/router-nudge.test.ts holds the rule).
 */
const listeners = new Set<() => void>();
/** Milliseconds after a page answer, or after a refresh was asked for, at which the nudges land. */
export const NUDGE_AT = [30, 150, 600, 1500, 3500] as const;

/** One timer a delay, however many answers come in a burst; a delay that ran while a newer answer came runs once more. */
const armed = new Set<number>();
let asked = 0;
function arm(ms: number): void {
  const at = asked;
  armed.add(ms);
  setTimeout(() => {
    armed.delete(ms);
    for (const listener of listeners) listener();
    if (asked !== at) arm(ms);
  }, ms);
}

export function nudgeRouter(): void {
  asked++;
  for (const ms of NUDGE_AT) if (!armed.has(ms)) arm(ms);
}

/** Who is told of a nudge; answers with the way to stop. */
export function onNudge(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether a finished request was a page the router asked for or a form's answer: fetched by script, ours, not the API and not a file. */
export function isPageAnswer(entry: { initiatorType: string; name: string }, origin: string): boolean {
  if (entry.initiatorType !== "fetch" || !entry.name.startsWith(`${origin}/`)) return false;
  const path = new URL(entry.name).pathname;
  return !/^\/(api|_next|i18n)\//.test(path) && !/\.[A-Za-z0-9]{2,12}$/.test(path);
}

/** Mounted once; a state update here is what un-sticks a held redraw. */
export function RouterNudge(): null {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const off = onNudge(bump);
    if (typeof PerformanceObserver === "undefined") return off;
    const observer = new PerformanceObserver((list) => {
      if (list.getEntries().some((e) => isPageAnswer(e as PerformanceResourceTiming, location.origin))) nudgeRouter();
    });
    try {
      observer.observe({ type: "resource" });
    } catch {
      // A browser that does not report requests keeps the nudge by the clock, after a refresh.
    }
    return () => {
      observer.disconnect();
      off();
    };
  }, []);
  return null;
}

export function useRouter(): ReturnType<typeof useNextRouter> {
  const router = useNextRouter();
  return useMemo(
    () => ({
      ...router,
      refresh: () => {
        router.refresh();
        nudgeRouter();
      },
    }),
    [router],
  );
}
