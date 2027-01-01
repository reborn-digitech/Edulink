import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DownloadSimpleIcon, PlusIcon } from "@phosphor-icons/react/ssr";
import { POST_KINDS, POST_STATES, POSTS_PAGE, postsQuerySchema, type PostsQuery, type StaffPosts, type StaffPostView } from "@edulink/contracts";
import { ModuleFlash } from "@/components/module-flash";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DataToolbar } from "@/components/ui/data-toolbar";
import { PageHeader } from "@/components/ui/page-header";
import { Pager } from "@/components/ui/pager";
import { EmptyState } from "@/components/ui/states";
import { TableScroll } from "@/components/ui/table-scroll";
import { formatDateKey, todayKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { schoolZone } from "@/lib/school-zone";
import { staffPosts } from "@/lib/staff-posts";
import { requireRole } from "@/lib/tenancy";
import { DayForm, dayOf, HEAD, NUMBER } from "./figures";
import { daysWords, rankWord, standing, STATE_TONE, word, type Day } from "./words";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("posts.title"), robots: { index: false, follow: false } };
}

const PAGE = "/admin/posts";
const LINK = "text-accent-strong underline underline-offset-4";

/**
 * THE SANCTIONED POSTS OF A COLLEGE (26 Dec 2026): what must be filled within a month, the strength on a day, and every
 * post. The office writes; the principal and the quality coordinator read. It hangs on no module.
 */
export default async function PostsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL", "IQAC");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const raw = await searchParams;
  const today = todayKey(await schoolZone(ctx.schoolId!));
  // An address somebody typed by hand is read box by box: one that does not hold is left out, the others stand.
  const asked: PostsQuery = Object.assign({}, ...(["kind", "state", "departmentId", "q", "page"] as const).map((k) => {
    const one = postsQuerySchema.safeParse({ [k]: raw[k] || undefined });
    return one.success && one.data[k] !== undefined ? { [k]: one.data[k] } : {};
  }), dayOf(raw.day, today) ? { day: raw.day } : {});
  const [t, locale, a] = await Promise.all([getT(), getLocale(), staffPosts(ctx, asked)]);
  const day: Day = (key) => formatDateKey(key, { dateStyle: "medium" }, locale);
  // What the other forms and links of the page carry along: the day and what was searched for, never the page number.
  const keep = (...left: string[]) => Object.fromEntries(Object.entries(asked).flatMap(([k, v]) => (left.includes(k) ? [] : [[k, String(v)]])));
  const kept = keep("page");
  const from = a.found ? (a.page - 1) * POSTS_PAGE + 1 : 0;
  const to = (a.page - 1) * POSTS_PAGE + a.posts.length;
  const pages = Math.max(1, Math.ceil(a.found / POSTS_PAGE));
  const labels = { clearAll: t("common.clearAll"), clearSearch: t("common.clearSearch"), activeFilters: t("common.activeFilters") };
  const any = (label: string) => ({ value: "", label });
  return (
    <div className="space-y-5">
      <PageHeader
        title={t("posts.title")}
        description={t("posts.intro")}
        actions={
          <>
            {a.readsCategories && a.any ? (
              <Button asChild variant="ghost">
                <Link href={`${PAGE}/by-category`}>{t("posts.byCategoryTitle")}</Link>
              </Button>
            ) : null}
            {a.canWrite ? (
              <Button asChild>
                <Link href={`${PAGE}/new`}>
                  <PlusIcon weight="bold" className="size-4" aria-hidden />
                  {t("posts.add")}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <ModuleFlash t={t} params={raw} />
      {a.any ? (
        <>
          {a.keyVacant.length ? <KeyPosts t={t} day={day} posts={a.keyVacant} /> : null}
          <Card data-testid="posts-figures">
            <CardHeader title={t("posts.figuresTitle", { date: day(a.day) })} description={t("posts.figuresBody")} />
            <CardBody className="space-y-4">
              <DayForm t={t} day={a.day} today={a.today} keep={keep("page", "day")} />
              {a.ranks.length ? <Strength t={t} a={a} /> : <p className="text-sm text-fg-muted">{t("posts.noneOnDay")}</p>}
              <Contract t={t} c={a.contract} />
              {a.readsCategories ? null : <p className="text-sm text-fg-muted">{t("posts.categoriesHidden")}</p>}
            </CardBody>
          </Card>
          <Card id="list" className="scroll-mt-24" data-testid="posts-list">
            <CardHeader title={t("posts.listTitle")} description={t("posts.listBody")} />
            <CardBody className="space-y-4">
              <DataToolbar
                label={t("posts.searchLabel")}
                search={{ value: asked.q ?? "", placeholder: t("posts.searchLabel"), label: t("posts.search") }}
                facets={[
                  { key: "state", label: t("posts.fieldState"), as: "select", value: asked.state ?? "", options: [any(t("posts.anyState")), ...POST_STATES.map((s) => ({ value: s, label: word(t, "state", s) }))] },
                  { key: "kind", label: t("posts.fieldKind"), as: "select", value: asked.kind ?? "", options: [any(t("posts.anyKind")), ...POST_KINDS.map((k) => ({ value: k, label: word(t, "kind", k) }))] },
                  ...(a.departments.length ? [{ key: "departmentId", label: t("posts.fieldDepartment"), as: "select" as const, value: asked.departmentId ?? "", options: [any(t("posts.anyDepartment")), ...a.departments.map((d) => ({ value: d.id, label: d.name }))] }] : []),
                ]}
                extra={kept.day ? { day: kept.day } : {}}
                labels={labels}
                resultCount={a.found}
              />
              {a.posts.length ? (
                <ul className="divide-y divide-border text-sm">
                  {a.posts.map((p) => <PostLine key={p.id} t={t} day={day} p={p} />)}
                </ul>
              ) : (
                <EmptyState title={t("common.noResultsTitle")} description={t("common.noResultsBody")} />
              )}
              <Pager page={a.page} pages={pages} from={from} to={to} total={a.found} hrefFor={(page) => `${PAGE}?${new URLSearchParams({ ...kept, page: String(page) })}#list`} labels={{ previous: t("people.previous"), next: t("people.next"), range: t("people.showingRange", { from, to, total: a.found }), pageOf: t("people.pageOf", { page: a.page, pages }) }} />
              <a className={`${LINK} inline-flex min-h-11 items-center gap-1.5 text-sm`} href={`/api/v1/staff/posts/export?${new URLSearchParams({ sheet: "posts", format: "xlsx" })}`}>
                <DownloadSimpleIcon className="size-4" aria-hidden />
                {t("posts.exportPosts")}
              </a>
            </CardBody>
          </Card>
        </>
      ) : (
        <Card>
          <CardBody className="space-y-4 pt-5">
            <EmptyState title={t("posts.noneTitle")} description={t("posts.noneBody")} />
            <Contract t={t} c={a.contract} />
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function KeyPosts({ t, day, posts }: { t: Translate; day: Day; posts: StaffPostView[] }) {
  return (
    <Card data-testid="posts-key">
      <CardHeader title={t("posts.keyTitle")} description={t("posts.keyBody")} />
      <CardBody>
        <ul className="divide-y divide-border text-sm">
          {posts.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
              <span className="min-w-0 break-words">
                <Link className={`${LINK} font-medium`} href={`${PAGE}/${p.id}`}>{`${rankWord(t, p)}, ${p.code}`}</Link>
                <span className="block text-fg-muted">{p.fillBy ? `${standing(t, day, p)} · ${t("posts.keyBy", { date: day(p.fillBy) })}` : t("posts.keyUnknown")}</span>
              </span>
              {p.daysLeft === null ? null : <Badge tone={p.daysLeft < 0 ? "danger" : "warn"}>{daysWords(t, p.daysLeft)}</Badge>}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

function Strength({ t, a }: { t: Translate; a: StaffPosts }) {
  const totals = ([["TEACHING", "totalTeaching", a.teaching], ["OTHER", "totalOther", a.other]] as const).filter(([, , s]) => s.sanctioned > 0);
  const cells = (s: { sanctioned: number; filled: number; vacant: number }) => [s.sanctioned, s.filled, s.vacant].map((n, i) => <td key={i} className={NUMBER}>{n}</td>);
  return (
    <TableScroll label={t("posts.figuresTitle", { date: a.day })}>
      <table className="w-full text-sm">
        <thead className="text-left text-fg-muted">
          <tr className="border-b border-border">
            <th scope="col" className={HEAD}>{t("posts.fieldDesignation")}</th>
            {(["colSanctioned", "colFilled", "colVacant"] as const).map((k) => <th key={k} scope="col" className={NUMBER}>{t(`posts.${k}`)}</th>)}
          </tr>
        </thead>
        <tbody>
          {totals.flatMap(([kind, label, total]) => [
            ...a.ranks.filter((r) => r.staffKind === kind).map((r) => (
              <tr key={`${kind}-${r.designation}`} className="border-b border-border">
                <th scope="row" className={`${HEAD} text-left font-medium`}>{rankWord(t, r)}</th>
                {cells(r)}
              </tr>
            )),
            <tr key={kind} className="border-b border-border font-semibold">
              <th scope="row" className={`${HEAD} text-left`}>{t(`posts.${label}`)}</th>
              {cells(total)}
            </tr>,
          ])}
        </tbody>
      </table>
    </TableScroll>
  );
}

function Contract({ t, c }: { t: Translate; c: StaffPosts["contract"] }) {
  return (
    <div className="space-y-1 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        {c.percent === null ? t("posts.contractNoPosts", { contract: c.contract }) : t("posts.contractLine", { contract: c.contract, posts: c.posts, percent: c.percent, limit: c.limit })}
        {c.over ? <Badge tone="danger">{t("posts.contractOver")}</Badge> : null}
      </p>
      {c.adhoc ? <p className="text-fg-muted">{t("posts.contractAdhoc", { count: c.adhoc })}</p> : null}
    </div>
  );
}

function PostLine({ t, day, p }: { t: Translate; day: Day; p: StaffPostView }) {
  const facts = [p.departmentName, p.subject, p.orderNumber ? t("posts.orderLine", { number: p.orderNumber }) : null].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5">
      <div className="min-w-0 space-y-0.5 break-words">
        <Link className={`${LINK} font-medium`} href={`${PAGE}/${p.id}`}>{`${rankWord(t, p)}, ${p.code}`}</Link>
        <p>{standing(t, day, p)}</p>
        {facts ? <p className="text-fg-muted">{facts}</p> : null}
      </div>
      <Badge tone={STATE_TONE[p.state]}>{word(t, "state", p.state)}</Badge>
    </li>
  );
}
