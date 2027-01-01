"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n";

/** The students a teacher who has left or is about to still guides, and who names another guide for each kind of work. */
export function GuidingLine({ guiding }: { guiding: { internships: number; projects: number } }) {
  const t = useT();
  return (
    <p className="mt-1 text-xs leading-relaxed text-warn" data-testid="guiding">
      {t("people.guidingLine", guiding)}
      {guiding.internships > 0 ? (
        <>
          {" "}
          {t("people.guidingNextInternships")}{" "}
          <Link href="/placement/internships" className="font-medium text-accent-strong hover:underline">
            {t("people.guidingOpen")}
          </Link>
        </>
      ) : null}
      {guiding.projects > 0 ? <> {t("people.guidingNextProjects")}</> : null}
    </p>
  );
}
