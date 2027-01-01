import Link from "next/link";
import { getT } from "@/lib/i18n/server";

/** Above every page of a college's people until they have opened the privacy notice (29 December 2026). */
export async function NoticeLine() {
  const t = await getT();
  return (
    <p role="note" data-testid="privacy-notice-line" className="mb-4 flex flex-wrap items-center gap-x-3 rounded-[var(--radius-md)] border border-border bg-surface px-3 py-1 text-sm print:hidden">
      <span>{t("dataPrivacy.banner")}</span>
      <Link href="/account/privacy" prefetch={false} className="inline-flex min-h-11 items-center text-accent-strong underline underline-offset-4">
        {t("dataPrivacy.bannerOpen")}
      </Link>
    </p>
  );
}
