"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "@/lib/navigation";
import { useT } from "@/lib/i18n";

/** The drawings of a case that this tab has left. */
const LEFT = new Set<string>();
const LEAVING = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * A case is not shown again from the browser's own copy (24 Dec 2026): the Back button brings a page back as it was drawn,
 * without asking the college whether it is still this person's to read, nor writing the opening down. `drawn` is new each
 * time the server draws the case; one that was left before shows nothing until the server has drawn it afresh, and then
 * that is an opening of its own, or no page at all.
 */
export function CaseCurtain({ drawn, children }: { drawn: string; children: ReactNode }) {
  const t = useT();
  const router = useRouter();
  const [shutFor, setShutFor] = useState<string | null>(() => (LEFT.has(drawn) ? drawn : null));
  useEffect(() => {
    clearTimeout(LEAVING.get(drawn));
    LEAVING.delete(drawn);
    if (LEFT.has(drawn)) router.refresh();
    // The whole page put aside by the browser, and brought back.
    const aside = () => setShutFor(drawn);
    const back = (event: PageTransitionEvent) => event.persisted && window.location.reload();
    window.addEventListener("pagehide", aside);
    window.addEventListener("pageshow", back);
    return () => {
      window.removeEventListener("pagehide", aside);
      window.removeEventListener("pageshow", back);
      // A moment later, as React in development puts every page up twice.
      LEAVING.set(drawn, setTimeout(() => (LEAVING.delete(drawn), LEFT.add(drawn)), 0));
    };
  }, [drawn, router]);
  if (shutFor !== drawn) return children;
  return (
    <p role="status" className="py-10 text-center text-sm text-fg-muted">
      {t("casePages.curtain")}
    </p>
  );
}
