import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ModuleFlash } from "@/components/module-flash";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { AccessError } from "@/lib/access-error";
import { ROLE_META, type Role } from "@/lib/constants";
import { formatDateKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { oneStaffPost, postChoices } from "@/lib/staff-posts";
import { requireRole } from "@/lib/tenancy";
import { HolderForms } from "../holder-forms";
import { daysWords, rankWord, standing, STATE_TONE, word } from "../words";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("posts.factsTitle"), robots: { index: false, follow: false } };
}

/** One sanctioned post (26 Dec 2026): its order, who holds it and who held it before. The office writes. */
export default async function PostPage({ params, searchParams }: { params: Promise<{ postId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL", "IQAC");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const { postId } = await params;
  const [t, locale, sp, post] = await Promise.all([
    getT(),
    getLocale(),
    searchParams,
    oneStaffPost(ctx, postId).catch((error: unknown) => {
      if (error instanceof AccessError && error.code === "NOT_FOUND") return null;
      throw error;
    }),
  ]);
  if (!post) notFound();
  const choices = post.canWrite ? await postChoices(ctx) : null;
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  const facts: [string, string | null][] = [
    [t("posts.fieldState"), standing(t, day, post)],
    [t("posts.fieldFillBy"), post.fillBy ? `${day(post.fillBy)} · ${daysWords(t, post.daysLeft!)}` : null],
    [t("posts.fieldKind"), word(t, "kind", post.staffKind)],
    [t("posts.fieldGroup"), post.staffGroup ? word(t, "staffGroup", post.staffGroup) : null],
    [t("posts.fieldDepartment"), post.departmentName],
    [t("posts.fieldSubject"), post.subject || null],
    [t("posts.fieldCategory"), post.categoryKept ? t("posts.categoryKept") : post.category ? word(t, "category", post.category) : t("posts.notOnRecord")],
    [t("posts.fieldFunding"), post.funding ? word(t, "funding", post.funding) : t("posts.notOnRecord")],
    [t("posts.fieldOrderNumber"), post.orderNumber],
    [t("posts.fieldOrderDay"), post.orderDay ? day(post.orderDay) : t("posts.notOnRecord")],
  ];
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={`${rankWord(t, post)}, ${post.code}`} back={{ href: "/admin/posts", label: t("posts.back") }} />
      <ModuleFlash t={t} params={sp} />
      <Card>
        <CardHeader title={t("posts.factsTitle")} action={<Badge tone={STATE_TONE[post.state]}>{word(t, "state", post.state)}</Badge>} />
        <CardBody className="space-y-3 text-sm">
          <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[14rem_1fr]">
            {facts.map(([name, value]) =>
              value ? (
                <div key={name} className="contents">
                  <dt className="text-fg-muted">{name}</dt>
                  <dd className="min-w-0 break-words">{value}</dd>
                </div>
              ) : null,
            )}
          </dl>
          {post.canWrite ? (
            <Link className="inline-flex min-h-11 items-center text-accent-strong underline underline-offset-4" href={`/admin/posts/${post.id}/edit`}>
              {t("posts.editTitle")}
            </Link>
          ) : null}
        </CardBody>
      </Card>
      {post.holdersBefore.length ? (
        <Card>
          <CardHeader title={t("posts.beforeTitle")} />
          <CardBody>
            <ul className="space-y-1 text-sm">
              {[...post.holdersBefore].reverse().map((b) => (
                <li key={`${b.name}-${b.until}`}>{b.from ? t("posts.beforeLine", { name: b.name, from: day(b.from), until: day(b.until) }) : t("posts.beforeNoFrom", { name: b.name, until: day(b.until) })}</li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
      {choices ? <HolderForms t={t} post={post} today={choices.today} people={choices.people.map((p) => ({ ...p, role: t(ROLE_META[p.role as Role].labelKey) }))} /> : null}
    </div>
  );
}
