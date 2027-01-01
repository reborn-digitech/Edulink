import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DownloadSimpleIcon, PlusIcon } from "@phosphor-icons/react/ssr";
import { APPROVAL_BODIES, APPROVAL_KINDS, APPROVALS_SHOWN, approvalsQuerySchema, type Approval, type ApprovalStandingView, type Approvals } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DataToolbar } from "@/components/ui/data-toolbar";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { TableScroll } from "@/components/ui/table-scroll";
import { approvals, sessionLabel } from "@/lib/approvals";
import { formatDateKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";
import { daysWords, pointsWords, seatsWords, sessionsWords, STATE_TONE, word } from "./words";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("approvals.title"), robots: { index: false, follow: false } };
}

const PAGE = "/admin/approvals";
const LINK = "text-accent-strong underline underline-offset-4";
/** Fewer than this many days to a last day is said in the colour of a warning too: the first reminder of most papers but the longest. */
const SOON = 60;
type Day = (key: string) => string;

/**
 * THE APPROVALS OF A COLLEGE (24 Dec 2026): what runs out, what a session still needs with the seats its letters give,
 * and every letter. The office and the quality coordinator write, the principal reads; it hangs on no module.
 */
export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("ADMIN", "IQAC", "PRINCIPAL");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const raw = await searchParams;
  // An address somebody typed by hand is read box by box: one that does not hold is left out, the others stand.
  const asked = Object.fromEntries((["session", "kind", "body", "q"] as const).flatMap((k) => {
    const one = approvalsQuerySchema.safeParse({ [k]: raw[k] || undefined });
    return one.success && one.data[k] !== undefined ? [[k, one.data[k]]] : [];
  })) as ReturnType<typeof approvalsQuerySchema.parse>;
  const [t, locale, a] = await Promise.all([getT(), getLocale(), approvals(ctx, asked)]);
  const day: Day = (key) => formatDateKey(key, { dateStyle: "medium" }, locale);
  const labels = { clearAll: t("common.clearAll"), clearSearch: t("common.clearSearch"), activeFilters: t("common.activeFilters") };
  const search = Object.fromEntries((["kind", "body", "q"] as const).flatMap((k) => (asked[k] ? [[k, asked[k]!]] : [])));
  const download = (sheet: string, more: Record<string, string> = {}) => `/api/v1/approvals/export?${new URLSearchParams({ sheet, format: "xlsx", ...more })}`;
  return (
    <div className="space-y-5">
      <PageHeader
        title={t("approvals.title")}
        description={t("approvals.intro")}
        actions={
          <>
            <Button asChild variant="ghost">
              <Link href={`${PAGE}/points`}>{t("approvalPoints.title")}</Link>
            </Button>
            {a.expected.some((e) => e.body === "AICTE") ? (
              <Button asChild variant="ghost">
                <Link href={`${PAGE}/aicte${asked.session ? `?session=${asked.session}` : ""}`}>{t("aicteSheet.title")}</Link>
              </Button>
            ) : null}
            {a.canWrite ? (
              <Button asChild>
                <Link href={`${PAGE}/new`}>
                  <PlusIcon weight="bold" className="size-4" aria-hidden />
                  {t("approvals.add")}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <Card data-testid="approvals-running">
        <CardHeader title={t("approvals.runningTitle")} description={t("approvals.runningBody")} />
        <CardBody>
          {a.running.length === 0 ? (
            <p className="text-sm text-fg-muted">{t("approvals.runningNone")}</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {a.running.map((r) => (
                <li key={r.letterId ?? r.kind} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                  <Running t={t} day={day} r={r} />
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {a.apprenticeship ? (
        <Card data-testid="approvals-apprenticeship">
          <CardHeader title={t("aicteSheet.apprenticeTitle")} />
          <CardBody className="space-y-1 text-sm">
            <p className={a.apprenticeship.may ? "" : "text-warn"}>{a.apprenticeship.text}</p>
            {a.canWrite ? <Link className={`${LINK} inline-flex min-h-11 items-center`} href={`${PAGE}/aicte#apprenticeship`}>{t("aicteSheet.rankLink")}</Link> : null}
          </CardBody>
        </Card>
      ) : null}

      <Card data-testid="approvals-session">
        <CardHeader title={t("approvals.sessionTitle", { session: sessionLabel(a.session) })} description={t("approvals.sessionBody")} />
        <CardBody className="space-y-5">
          <DataToolbar label={t("approvals.sessionOther")} facets={[{ key: "session", label: t("approvals.sessionField"), as: "select", value: asked.session ? String(asked.session) : "", options: [{ value: "", label: t("approvals.sessionOther") }, ...a.sessions.map((y) => ({ value: String(y), label: sessionLabel(y) }))] }]} extra={search} labels={labels} />
          <ul className="divide-y divide-border text-sm">
            {a.expected.map((e) => (
              <li key={`${e.kind}-${e.body}-${e.title}`} className="py-2.5">
                <Expected t={t} day={day} e={e} />
              </li>
            ))}
          </ul>
          <Typed t={t} typed={a.typed} />
          <Courses t={t} a={a} />
          <p>
            <a className={`${LINK} inline-flex min-h-11 items-center gap-1.5 text-sm`} href={download("seats")}>
              <DownloadSimpleIcon className="size-4" aria-hidden />
              {t("approvals.exportSeats")}
            </a>
          </p>
        </CardBody>
      </Card>

      <Card data-testid="approvals-letters">
        <CardHeader title={t("approvals.lettersTitle")} description={t("approvals.lettersBody")} />
        <CardBody className="space-y-4">
          <DataToolbar
            label={t("approvals.searchLabel")}
            search={{ value: asked.q ?? "", placeholder: t("approvals.search"), label: t("approvals.searchLabel") }}
            facets={[
              { key: "body", label: t("approvals.fieldBody"), as: "select", value: asked.body ?? "", options: [{ value: "", label: t("approvals.anyBody") }, ...APPROVAL_BODIES.map((b) => ({ value: b, label: word(t, "body", b) }))] },
              { key: "kind", label: t("approvals.fieldKind"), as: "select", value: asked.kind ?? "", options: [{ value: "", label: t("approvals.anyKind") }, ...APPROVAL_KINDS.map((k) => ({ value: k, label: word(t, "kind", k) }))] },
            ]}
            extra={asked.session ? { session: String(asked.session) } : {}}
            labels={labels}
            resultCount={a.lettersFound}
          />
          {a.letters.length === 0 ? (
            Object.keys(search).length > 0 ? <EmptyState title={t("common.noResultsTitle")} description={t("common.noResultsBody")} /> : <EmptyState title={t("approvals.lettersNone")} description={t("approvals.lettersNoneBody")} />
          ) : (
            <Letters t={t} day={day} letters={a.letters} />
          )}
          {(a.lettersFound ?? 0) > a.letters.length ? <p className="text-sm text-fg-muted">{t("approvals.lettersCut", { shown: APPROVALS_SHOWN, total: a.lettersFound! })}</p> : null}
          {a.letters.length > 0 ? (
            <a className={`${LINK} inline-flex min-h-11 items-center gap-1.5 text-sm`} href={download("letters", search)}>
              <DownloadSimpleIcon className="size-4" aria-hidden />
              {t("approvals.exportLetters")}
            </a>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}

function Running({ t, day, r }: { t: Translate; day: Day; r: ApprovalStandingView }) {
  const naac = r.letterId === null;
  const past = r.standing === "ENDED";
  const name = naac ? t("approvals.naacGrade", { grade: r.title }) : [word(t, "kind", r.kind), r.title].filter(Boolean).join(": ");
  const days = r.daysLeft ?? 0;
  return (
    <>
      <span className="min-w-0 break-words">
        {naac ? <span className="font-medium">{name}</span> : <Link className={`${LINK} font-medium`} href={`${PAGE}/${r.letterId}`}>{name}</Link>}
        <span className={past ? "text-danger" : "text-fg-muted"}>{`, ${t(past ? "approvals.ended" : "approvals.ends", { date: day(r.endsOn!) })}`}</span>
        {naac ? <span className="block text-xs text-fg-muted">{t(past ? "approvals.naacEnded" : "approvals.naacFrom")}</span> : null}
      </span>
      <Badge tone={past ? "danger" : days < SOON ? "warn" : "neutral"}>{daysWords(t, days)}</Badge>
    </>
  );
}

function Expected({ t, day, e }: { t: Translate; day: Day; e: ApprovalStandingView }) {
  const name = [word(t, "kind", e.kind), e.body ? word(t, "body", e.body) : e.title].filter(Boolean).join(" · ");
  const tone = e.standing === "IN_FORCE" ? "ok" : e.standing === "ENDED" ? "danger" : e.standing === "APPLIED" || e.standing === "PLANNED" ? "info" : "warn";
  const usual = e.usualDays.map(day);
  const lines = [
    e.endsOn ? `${t(e.standing === "ENDED" ? "approvals.ended" : "approvals.ends", { date: day(e.endsOn) })}, ${daysWords(t, e.daysLeft ?? 0)}` : null,
    e.appliedOn ? t("approvals.appliedOn", { date: day(e.appliedOn) }) : null,
    e.standing !== "IN_FORCE" && usual.length === 1 ? t("approvals.usualDay", { date: usual[0]! }) : null,
    usual.length === 2 ? t("approvals.usualDays", { first: usual[0]!, second: usual[1]! }) : null,
  ].filter(Boolean);
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
      <span className="min-w-0">
        {e.letterId ? <Link className={`${LINK} font-medium`} href={`${PAGE}/${e.letterId}`}>{name}</Link> : <span className="font-medium">{name}</span>}
        {lines.length ? <span className="block text-fg-muted">{lines.join(" · ")}</span> : null}
        {e.yearlyDataOpen ? <span className="block text-warn">{t("approvals.yearlyDataOpen")}</span> : null}
      </span>
      <Badge tone={tone}>{word(t, "standing", e.standing)}</Badge>
    </div>
  );
}

function Typed({ t, typed }: { t: Translate; typed: Approvals["typed"] }) {
  const lines = ([["AICTE", typed.aicte], ["UGC", typed.ugc]] as const).filter(([, reference]) => reference);
  if (lines.length === 0) return null;
  return (
    <ul className="space-y-1 text-sm text-fg-muted">
      {lines.map(([body, reference]) => (
        <li key={body}>{t("approvals.typedReference", { body: word(t, "body", body), reference: reference! })}</li>
      ))}
    </ul>
  );
}

function Courses({ t, a }: { t: Translate; a: Approvals }) {
  const cell = "px-3 py-2 text-right tabular-nums";
  if (a.courses.length === 0) return <p className="text-sm text-fg-muted">{t("approvals.coursesNone")}</p>;
  return (
    <section className="space-y-2" aria-labelledby="approvals-courses">
      <h3 id="approvals-courses" className="font-semibold">{t("approvals.coursesTitle")}</h3>
      <p className="text-sm text-fg-muted">{t("approvals.coursesBody")}</p>
      <TableScroll label={t("approvals.coursesTitle")}>
        <table className="w-full text-sm">
          <thead className="text-left text-fg-muted">
            <tr className="border-b border-border">
              <th scope="col" className="px-3 py-2">{t("approvals.colCourse")}</th>
              {(["colCouncil", "colState", "colUniversity", "colSeatsUsed", "colAdmitted"] as const).map((k) => (
                <th key={k} scope="col" className={cell}>{t(`approvals.${k}`)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {a.courses.map((c) => {
              const beyond = c.admitted - c.seats;
              return (
                <tr key={c.programmeId} data-over={c.over || undefined} className={`border-b border-border align-top ${c.over ? "bg-danger-soft text-danger" : ""}`}>
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    {c.name} <span className={c.over ? "font-normal" : "font-normal text-fg-muted"}>{c.code}</span>
                    {c.over ? <span className="block text-xs">{beyond === 1 ? t("approvals.overOne") : t("approvals.over", { count: beyond })}</span> : null}
                    {c.missing.length ? <span className={`block text-xs font-normal ${c.over ? "" : "text-warn"}`}>{t("approvals.missing", { bodies: c.missing.map((b) => word(t, "body", b)).join(", ") })}</span> : null}
                  </th>
                  {[c.council, c.state, c.university].map((n, i) => (
                    <td key={i} className={cell}>{n ?? "–"}</td>
                  ))}
                  <td className={cell}>
                    {c.seatsFrom === "typed" && c.seats === 0 ? (
                      t("approvals.noLimit")
                    ) : (
                      <>
                        <span className="font-semibold">{c.seats}</span>
                        <span className="block text-xs">{t(c.seatsFrom === "letter" ? "approvals.fromLetter" : "approvals.fromTyped")}</span>
                      </>
                    )}
                  </td>
                  <td className={cell}>{c.admitted}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
    </section>
  );
}

/** The letters under the name of whoever gave them; the list comes in that order. */
function Letters({ t, day, letters }: { t: Translate; day: Day; letters: Approval[] }) {
  const bodies = [...new Set(letters.map((l) => l.body))];
  return bodies.map((body) => (
    <section key={body} aria-labelledby={`letters-${body}`}>
      <h3 id={`letters-${body}`} className="font-semibold">{word(t, "body", body)}</h3>
      <ul className="divide-y divide-border text-sm">
        {letters.filter((l) => l.body === body).map((l) => {
          const ends = l.validUntil ? t(l.daysLeft !== null && l.daysLeft < 0 ? "approvals.ended" : "approvals.ends", { date: day(l.validUntil) }) : null;
          const line = [l.letterNumber ? t("approvals.letterNumberLine", { number: l.letterNumber }) : null, l.letterDate ? day(l.letterDate) : l.appliedOn ? t("approvals.appliedOn", { date: day(l.appliedOn) }) : null, sessionsWords(t, l), ends].filter(Boolean).join(" · ");
          return (
            <li key={l.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5">
              <div className="min-w-0 space-y-0.5 break-words">
                <Link className={`${LINK} font-medium`} href={`${PAGE}/${l.id}`}>{[word(t, "kind", l.kind), l.title].filter(Boolean).join(": ")}</Link>
                {line ? <p className="text-fg-muted">{line}</p> : null}
                {l.seats.length ? <p className="text-fg-muted">{seatsWords(l)}</p> : null}
                {l.withdrawnReason ? <p className="text-fg-muted">{t("approvals.withdrawnBecause", { reason: l.withdrawnReason })}</p> : null}
                <p className="flex flex-wrap gap-x-3">
                  {l.fileId ? <a className={LINK} href={`/api/files/${l.fileId}`} target="_blank" rel="noreferrer">{t("approvals.openPaper")}</a> : <span className="text-fg-muted">{t("approvals.noPaper")}</span>}
                  {l.openPoints ? <span className="font-medium text-warn">{pointsWords(t, l.openPoints)}</span> : null}
                </p>
              </div>
              <Badge tone={STATE_TONE[l.state] ?? "neutral"}>{word(t, "state", l.state)}</Badge>
            </li>
          );
        })}
      </ul>
    </section>
  ));
}
