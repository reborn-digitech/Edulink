import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { Wordmark } from "@/components/brand";
import { facultyPagesZone, publicFaculty } from "@/lib/faculty-profile";
import { dateKeyInZone, formatDateKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { CODE_LOOKUPS, consumeByCaller } from "@/lib/rate-limit";
import { FacultyProfileCard } from "@/components/faculty-profile-card";

/**
 * One read a request, counted once against the address (TA-424): the page and its title share it, and the
 * budget is the API door's own ("public-faculty", a hundred and twenty a quarter-hour), so changing the
 * address from the door to the page buys a scraper nothing. Past it, the page says to try again and reads nothing.
 */
const facultyFor = cache(async (slug: string): Promise<{ limited: boolean; list: Awaited<ReturnType<typeof publicFaculty>> }> => {
  const gate = await consumeByCaller("public-faculty", CODE_LOOKUPS);
  return gate.allowed ? { limited: false, list: await publicFaculty(slug) } : { limited: true, list: { collegeName: null, profiles: [] } };
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const t = await getT("COLLEGE");
  const { slug } = await params;
  const { list } = await facultyFor(slug);
  return { title: list.collegeName ? t("collegeDesks.publicTitle", { college: list.collegeName }) : t("collegeDesks.publicTitleNone") };
}

/**
 * A COLLEGE'S FACULTY PAGES (5 Oct 2026; integration decision 10), OUTSIDE
 * EVERY SHELL and with no session, as the AICTE disclosure beside it: each
 * teacher who chose to publish, as they published it — name, designation,
 * department, qualification, years of teaching, research titles. The rows are
 * readable by anyone (FacultyPublicProfile in scripts/gen-rls.ts); nothing
 * else of the college is read.
 */
export default async function PublicFacultyPage({ params }: { params: Promise<{ slug: string }> }) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const { slug } = await params;
  const { limited, list } = await facultyFor(slug);
  const zone = list.profiles.length ? await facultyPagesZone(slug) : "UTC";
  return (
    <main id="main" className="min-h-safe bg-bg px-4 py-10 sm:px-8">
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <Link href="/" className="inline-block" aria-label={t("common.homeLink")}>
          <Wordmark />
        </Link>
        {limited ? (
          <p role="alert" data-testid="faculty-limited" className="rounded-[var(--radius-md)] border border-warn/30 bg-warn-soft px-3 py-2 text-sm font-medium text-warn">
            {t("common.tryAgainMoment")}
          </p>
        ) : null}
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-fg">{list.collegeName ? t("collegeDesks.publicTitle", { college: list.collegeName }) : t("collegeDesks.publicTitleNone")}</h1>
          <p className="mt-1.5 text-sm text-fg-muted">{list.profiles.length ? t("collegeDesks.publicIntro") : t("collegeDesks.publicNoneBody")}</p>
        </div>
        {list.profiles.length === 0 && !limited ? <h2 className="text-lg font-semibold text-fg">{t("collegeDesks.publicNone")}</h2> : null}
        {list.profiles.map((p) => (
          <FacultyProfileCard key={p.id} p={p} t={t} photoFileId={p.photoFileId ?? null} footer={t("collegeDesks.publicAsOf", { date: formatDateKey(dateKeyInZone(new Date(p.publishedAt), zone), { day: "numeric", month: "short", year: "numeric" }, locale) })} />
        ))}
      </div>
    </main>
  );
}
