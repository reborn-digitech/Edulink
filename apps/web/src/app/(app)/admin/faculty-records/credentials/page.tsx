import type { Metadata } from "next";
import Link from "next/link";
import type { CredentialTeacher } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { isModuleOn } from "@/lib/modules";
import { joiningWaits, teacherCredentials } from "@/lib/teacher-credentials";
import { formatDateKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { Pager } from "@/components/ui/pager";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { TeacherCredentialList } from "@/components/iqac/teacher-credentials";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("teacherCredential.title"), robots: { index: false, follow: false } };
}

const PAGE = "/admin/faculty-records/credentials";
/** Each teacher's card carries its own forms, so a large college's come a page at a time. */
const SIZE = 25;
const SHOWS = ["all", "unapproved", "ending", "joining", "left"] as const;
const IN: Record<Exclude<(typeof SHOWS)[number], "left">, (p: CredentialTeacher) => boolean> = {
  all: () => true,
  unapproved: (p) => !p.approved,
  ending: (p) => p.rows.some((r) => !r.replaced && (r.state === "ENDING" || r.state === "LAPSED")),
  joining: (p) => p.rows.some(joiningWaits),
};

/**
 * Teachers' registrations and approvals (24 December 2026): who holds the university's approval today, whose runs out, and
 * which joinings and leavings a council's site still has to be told. The office writes, the principal reads.
 */
export default async function TeacherCredentialsPage({ searchParams }: { searchParams: Promise<{ show?: string; page?: string; teacher?: string }> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL");
  const [t, locale, query] = await Promise.all([getT(), getLocale(), searchParams]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("teacherCredential.title")} />
        <ModuleOff module="IQAC" t={t} college />
      </div>
    );
  }
  const d = await teacherCredentials(ctx);
  const n = d.counts!;
  const show = SHOWS.find((s) => s === query.show) ?? "all";
  const counts = { all: n.teachers, unapproved: n.unapproved, ending: d.items.filter(IN.ending).length, joining: n.joiningNotEntered, left: d.left.length };
  const all = show === "left" ? d.left : d.items.filter(IN[show]);
  const pages = Math.max(1, Math.ceil(all.length / SIZE));
  // ?teacher= is a notice's link to one card: the page that card stands on.
  const named = query.teacher ? all.findIndex((p) => p.membershipId === query.teacher) : -1;
  const page = named >= 0 ? Math.floor(named / SIZE) + 1 : Math.min(Math.max(1, Math.floor(Number(query.page)) || 1), pages);
  const people = all.slice((page - 1) * SIZE, page * SIZE);
  const [from, to] = people.length ? [(page - 1) * SIZE + 1, (page - 1) * SIZE + people.length] : [0, 0];
  const at = (n: number) => `${PAGE}?${new URLSearchParams({ ...(show === "all" ? {} : { show }), page: String(n) })}`;
  return (
    <div className="space-y-5">
      <PageHeader title={t("teacherCredential.title")} description={t(d.canWrite ? "teacherCredential.intro" : "teacherCredential.introRead")} />
      <Card>
        <CardBody className="space-y-2 pt-5 text-sm leading-relaxed text-fg">
          <p>{t("teacherCredential.countApproved", { approved: n.teachers - n.unapproved, teachers: n.teachers })}</p>
          <p>{t("teacherCredential.countEnds", { ending: n.ending, lapsed: n.lapsed })}</p>
          <p>{t("teacherCredential.countSite", { joining: n.joiningNotEntered, leaving: n.leavingNotEntered })}</p>
          <p className="text-fg-muted">{t("teacherCredential.countNote")}</p>
        </CardBody>
      </Card>
      <nav className="flex flex-wrap gap-2" aria-label={t("teacherCredential.showLabel")}>
        {SHOWS.map((s) => (
          <Button key={s} asChild size="sm" variant={s === show ? "soft" : "ghost"}>
            <Link href={s === "all" ? PAGE : `${PAGE}?show=${s}`} aria-current={s === show ? "page" : undefined}>{t(`teacherCredential.show.${s}`, { n: counts[s] })}</Link>
          </Button>
        ))}
      </nav>
      {people.length === 0 ? <EmptyState title={t(show === "all" ? "iqac.noFaculty" : "teacherCredential.nobodyHere")} /> : null}
      {people.map((p) => (
        <Card key={p.membershipId} id={`teacher-${p.membershipId}`} data-testid={`teacher-${p.membershipId}`}>
          <CardHeader title={p.name} description={p.leftOn ? t("teacherCredential.leftCollege", { date: formatDateKey(p.leftOn, { day: "numeric", month: "short", year: "numeric" }, locale) }) : undefined} action={p.leftOn || p.approved ? undefined : <Badge tone="warn">{t("teacherCredential.notApproved")}</Badge>} />
          <CardBody>
            <TeacherCredentialList t={t} locale={locale} p={p} canWrite={d.canWrite} university={d.university} />
          </CardBody>
        </Card>
      ))}
      <Pager page={page} pages={pages} from={from} to={to} total={all.length} hrefFor={at} labels={{ previous: t("people.previous"), next: t("people.next"), range: t("people.showingRange", { from, to, total: all.length }), pageOf: t("people.pageOf", { page, pages }) }} />
    </div>
  );
}
