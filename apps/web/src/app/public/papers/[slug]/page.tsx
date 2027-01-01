import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { PUBLIC_PAPER_HEADINGS } from "@edulink/contracts";
import { Wordmark } from "@/components/brand";
import { sessionLabel } from "@/lib/approvals";
import { getT } from "@/lib/i18n/server";
import { paperPath, publicShelf } from "@/lib/public-papers";
import { CODE_LOOKUPS, consumeByCaller } from "@/lib/rate-limit";

/** One read a request, the page and its title together, counted against the address as the faculty pages beside it are. */
const shelfFor = cache(async (slug: string): Promise<{ limited: boolean; shelf: Awaited<ReturnType<typeof publicShelf>> }> => {
  const gate = await consumeByCaller("public-papers", CODE_LOOKUPS);
  return gate.allowed ? { limited: false, shelf: await publicShelf(slug) } : { limited: true, shelf: null };
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const t = await getT("COLLEGE");
  const { shelf } = await shelfFor((await params).slug);
  return { title: shelf ? t("publicPapers.publicTitle", { college: shelf.college }) : t("publicPapers.publicNoneTitle") };
}

/**
 * A COLLEGE'S PUBLIC PAPERS (29 December 2026), outside every shell and with no session, as its disclosure and its faculty
 * pages: the PDFs its office put up, by heading and year. Nothing else of the college is read but its name.
 */
export default async function PublicPapersPage({ params }: { params: Promise<{ slug: string }> }) {
  const t = await getT("COLLEGE");
  const { slug } = await params;
  const { limited, shelf } = await shelfFor(slug);
  return (
    <main id="main" className="min-h-safe bg-bg px-4 py-10 sm:px-8">
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <Link href="/" className="inline-block" aria-label={t("common.homeLink")}>
          <Wordmark />
        </Link>
        {limited ? (
          <p role="alert" className="rounded-[var(--radius-md)] border border-warn/30 bg-warn-soft px-3 py-2 text-sm font-medium text-warn">
            {t("common.tryAgainMoment")}
          </p>
        ) : !shelf ? (
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-fg">{t("publicPapers.publicNoneTitle")}</h1>
            <p className="mt-1.5 text-sm text-fg-muted">{t("publicPapers.publicNoneBody")}</p>
          </div>
        ) : (
          <>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-fg">{t("publicPapers.publicTitle", { college: shelf.college })}</h1>
              <p className="mt-1 text-sm text-fg-muted">{t("publicPapers.publicIntro")}</p>
            </div>
            {PUBLIC_PAPER_HEADINGS.filter((h) => shelf.papers.some((p) => p.heading === h)).map((h) => (
              <section key={h} className="space-y-2">
                <h2 className="text-lg font-semibold text-fg">{t(`publicPapers.heading.${h}`)}</h2>
                <ul className="divide-y divide-border">
                  {shelf.papers
                    .filter((p) => p.heading === h)
                    .map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center gap-x-3 text-sm">
                        <a className="inline-flex min-h-11 items-center text-accent-strong underline underline-offset-4" href={paperPath(p.id, slug)}>
                          {p.title}
                        </a>
                        <span className="text-fg-muted">{sessionLabel(p.year)}, PDF</span>
                      </li>
                    ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>
    </main>
  );
}
