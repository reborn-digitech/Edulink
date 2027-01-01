"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushQueue, onQueueEvent, setOutboxOwner } from "@/lib/offline-queue";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { RouterNudge } from "@/lib/navigation";
import { relinkPush } from "@/lib/push-client";
import { appPath, openAppPath, reloadApp, takeNewVersion } from "@/lib/sw-helpers";
import { notTaken, sendUnsent } from "@/lib/unsent";
import { closeStreams, openStreams } from "@/lib/use-events";

/**
 * Cross-cutting client runtime, mounted once in the root layout:
 *   * registers the service worker
 *   * shows the offline banner and flushes the outbox on reconnect
 *   * says so while a new version waits, and brings it in when Refresh is pressed
 *   * captures the Android install prompt for our own Install button
 *
 * Renders nothing except the connectivity banner.
 */

/* ---- connectivity as a subscription, not a mirror --------------------------
 *
 * `navigator.onLine` is external state that the browser already publishes
 * events for, so it is read through `useSyncExternalStore` rather than copied
 * into a useState by a mount effect. The server snapshot is `true` — an
 * offline banner is not a thing to render into HTML nobody could have fetched
 * while offline — and React swaps in the real value on hydration.
 */
function subscribeToConnectivity(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}
const readConnectivity = () => navigator.onLine;
const assumeOnline = () => true;

/** What `promise` answers; undefined once `ms` have passed without an answer. */
const within = (ms: number, promise: Promise<boolean>) => Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(resolve, ms))]);

/**
 * `owner` is the signed-in person's id, null when nobody is signed in, and
 * undefined when the document cannot know: the worker's precached /offline
 * fallback, built once at install for whoever was signed in then (TA-215).
 */
export function AppRuntime({ owner }: { owner: string | null | undefined }) {
  const t = useT();
  const { toast, dismiss } = useToast();
  const online = useSyncExternalStore(subscribeToConnectivity, readConnectivity, assumeOnline);
  /** Where a new version waits, once a new worker is installed beside the one in charge: its registration. Null again once its notice is closed. */
  const [update, setUpdate] = useState<ServiceWorkerRegistration | null>(null);
  const wasOffline = useRef(false);

  /* ---- whose device this is right now ----
   *
   * The outbox and the worker's caches are per browser, not per person. The
   * layout says who is signed in on every page; when that changes, the rows
   * another person queued are dropped and the private caches cleared, and
   * the worker is told the same, so the next person on a staff-room machine
   * starts with nothing of the last.
   *
   * The offline fallback names no owner (TA-215): its copy was built for
   * whoever was signed in when the worker installed, and taking that as a
   * change would delete the queued register of the person in front of it,
   * under a page saying the register was kept.
   *
   * A session that merely ended (owner null) keeps the rows for their
   * owner's next sign-in (TA-219, TA-519); what is dropped, when somebody
   * else signs in, is said in a toast that stays until it is dismissed.
   */
  useEffect(() => {
    if (owner === undefined) return;
    void setOutboxOwner(owner).then(({ changed, dropped }) => {
      if (!changed) return;
      navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_PRIVATE" });
      if (dropped > 0) {
        toast({
          tone: "warn",
          duration: null,
          title: dropped === 1 ? t("ui.outboxDroppedOne") : t("ui.outboxDroppedMany", { count: dropped }),
          description: t("ui.outboxDroppedHint"),
        });
      }
    });
  }, [owner, toast, t]);

  /* ---- whose notices this browser shows ----
   *
   * A browser's notices belong to the sign-in that turned them on (TA-041):
   * when that sign-in was ended from another device or ran out, the server
   * stops sending and the browser keeps its subscription. On the person's next
   * signed-in page, any page, the subscription is linked to the sign-in the
   * browser now carries, and nobody presses anything. Only for the same
   * person: the server links nobody else's registration, and the browser
   * registers afresh only for whoever turned notices on in it (push-client.ts).
   * Nobody signed in, or the offline fallback: nothing is asked.
   */
  useEffect(() => {
    if (!owner) return;
    void relinkPush(owner);
  }, [owner]);

  /* ---- what the worker tells the page ----
   *
   * A pressed notification focuses a window and asks it to open the notice's
   * page (TA-222): nothing listened before, so the window came forward on
   * whatever it was showing. A plain navigation, not the router: the runtime
   * sits in the root layout, outside any one page's state, and a window the
   * app was in the background for is better drawn afresh. And a row the worker's Background Sync drain
   * found refused for good is said with the same pinned toast as the page's
   * own flush says it (TA-218).
   */
  useEffect(() => {
    const container = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    // A container that cannot carry messages (a stand-in, an old embedded browser) has nothing to listen to.
    if (!container || typeof container.addEventListener !== "function") return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: unknown } | null;
      if (data?.type === "navigate") {
        const path = appPath(data.url);
        if (path) openAppPath(path);
      } else if (data?.type === "outbox:rejected") {
        toast({ tone: "danger", duration: null, title: t("ui.changeRejected"), description: t("ui.changeDiscarded") });
      }
    };
    container.addEventListener("message", onMessage);
    container.startMessages?.();
    return () => container.removeEventListener("message", onMessage);
  }, [toast, t]);

  /* ---- service worker ---- */
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // next.config disables SW generation in dev, so there is nothing to
    // register there and attempting it just logs a 404.
    if (process.env.NODE_ENV === "development") return;

    let cancelled = false;

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => {
        if (cancelled) return;
        const watch = (worker: ServiceWorker | null) => {
          if (!worker) return;
          const look = () => {
            // "installed" with an existing controller means this is an update,
            // not a first install.
            if (worker.state === "installed" && navigator.serviceWorker.controller) setUpdate(registration);
          };
          look();
          worker.addEventListener("statechange", look);
        };
        // One found before this page was opened, by another tab or by the page before: "updatefound" is not fired again
        // for it, and it waits for as long as any page of the app is open.
        const before = registration.waiting ?? registration.installing;
        watch(before);
        // This page came after that version did, so once its worker has taken over nothing is left to say; one that a later
        // version has replaced meanwhile is "redundant", and then this page is not the newest.
        navigator.serviceWorker.addEventListener("controllerchange", () => before && before.state !== "redundant" && setUpdate(null), { once: true });
        registration.addEventListener("updatefound", () => watch(registration.installing));
      })
      .catch((error) => console.error("[sw] registration failed", error));

    return () => {
      cancelled = true;
    };
  }, []);

  /* ---- a new version waits: said until it is brought in, or closed ----
   *
   * By a pinned toast, since every page opened while it waits says it: a toast stands clear of the tab bar, lies over no
   * other toast, and can be closed. Not said without a network, where the page could only be loaded again from the pages
   * kept for offline, which are the old version's.
   */
  useEffect(() => {
    if (!update || !online) return;
    /** Whether anything answers: a device may say it is online where nothing does. */
    const answers = () =>
      fetch("/api/health", { cache: "no-store" }).then(
        (response) => response.status < 500,
        () => false,
      );
    const refresh = async () => {
      const underWay = toast({ title: t("ui.loading"), duration: null, beside: true });
      const stay = (unanswered: boolean) => {
        dismiss(underWay);
        setUpdate(update);
        if (unanswered) toast({ tone: "warn", title: t("teacher.checkConnection"), beside: true });
      };
      const before = notTaken();
      // The page can be worked on meanwhile, so it is asked until it holds nothing.
      for (;;) {
        // Where nothing answers, the page would be loaded again from those kept pages.
        if (!(await within(5_000, answers()))) return stay(true);
        const sent = sendUnsent();
        const taken = sent ? await within(15_000, sent).catch(() => undefined) : true;
        // A refusal is said by the part of the page that held it, and the page stays for that to be read: one heard while the
        // server was asked, too.
        if (!taken || notTaken() > before) return stay(taken === undefined);
        if (!sent) break;
      }
      closeStreams();
      takeNewVersion(update, navigator.serviceWorker, () => {
        reloadApp();
        // Still here after that: the load was stopped, or the person went back meanwhile.
        setTimeout(() => {
          openStreams();
          stay(false);
        }, 15_000);
      });
    };
    let withdrawn = false;
    const id = toast({
      title: t("ui.newVersion"),
      duration: null,
      beside: true,
      action: { label: t("ui.refresh"), onClick: () => void refresh() },
      onCommit: () => {
        if (!withdrawn) setUpdate(null);
      },
    });
    return () => {
      withdrawn = true;
      dismiss(id);
    };
  }, [update, online, toast, dismiss, t]);

  /* ---- what a reconnection COSTS: flushing the outbox, and saying so -------
   *
   * The banner itself is handled by the subscription above. This effect exists
   * for the side of reconnecting that is not a render: emptying the offline
   * queue and telling the user what went out, or what still has not.
   */
  useEffect(() => {
    wasOffline.current = !navigator.onLine;

    const goOnline = async () => {
      if (!wasOffline.current) return;
      wasOffline.current = false;

      const { sent, failed } = await flushQueue();
      if (sent > 0) {
        toast({
          tone: "ok",
          title: sent === 1 ? t("ui.syncedOne") : t("ui.syncedMany", { count: sent }),
          description: t("ui.offlineSaved"),
        });
      }
      if (failed > 0) {
        toast({
          tone: "warn",
          title: t("ui.stillWaiting"),
          description: t("ui.couldNotSendYet", { count: failed }),
        });
      }
    };

    const goOffline = () => {
      wasOffline.current = true;
    };

    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);

    // Also flush on load in case the browser came back while we were closed and
    // Background Sync is unsupported (Safari).
    if (navigator.onLine) void flushQueue();

    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, [toast, t]);

  /* ---- outbox rejections need to be seen, not swallowed ---- */
  useEffect(
    () =>
      onQueueEvent((event) => {
        if (event.type === "rejected") {
          toast({
            tone: "danger",
            duration: null,
            title: t("ui.changeRejected"),
            description:
              t("ui.changeDiscarded"),
          });
        }
      }),
    [toast, t],
  );

  /* ---- install prompt capture ---- */
  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      // Stashed globally so the Install button anywhere in the app can call it.
      (window as unknown as { __edulinkInstallPrompt?: Event }).__edulinkInstallPrompt = event;
      window.dispatchEvent(new CustomEvent("edulink:installable"));
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  return (
    <>
      <RouterNudge />
      {/*
        Two elements for one banner, and the split is the accessibility fix.
        The visual bar has to STAY MOUNTED while online — the slide-out is a
        transform on an existing element — but a mounted `role="status"` with
        "Offline" in it is announced by screen readers on every page, online or
        not; a walkthrough found it on the accessibility tree of every screen.
        So the live region is its own visually-hidden element, permanently
        mounted (a live region only announces content INSERTED after it
        exists) and holding text only while actually offline, and the animated
        bar below is presentation only.
      */}
      <div role="status" aria-live="polite" className="sr-only">
        {online ? null : t("shell.offline")}
      </div>
      <div
        aria-hidden="true"
        className={cn(
          "fixed inset-x-0 top-0 z-[90] flex items-center justify-center gap-2",
          "bg-warn px-4 py-2 pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] text-sm font-semibold text-status-fg",
          // Off the top of a screen is the foot of the sheet before on paper: a page printed online said "Offline" over its own lines.
          "transition-transform duration-[var(--dur)] ease-[var(--ease-out)] print:hidden",
          online ? "-translate-y-full" : "translate-y-0",
        )}
      >
        <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
          <path
            d="M1 5.5a10 10 0 0 1 14 0M3.5 9a6.5 6.5 0 0 1 9 0M8 12.5v.1"
            stroke="currentColor"
            strokeWidth="1.6"
            fill="none"
            strokeLinecap="round"
          />
          <path d="M2 2l12 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        {t("shell.offline")}
      </div>
    </>
  );
}
