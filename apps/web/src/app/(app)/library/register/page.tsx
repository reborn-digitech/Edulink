import type { Metadata } from "next";
import Link from "next/link";
import { BooksIcon } from "@phosphor-icons/react/ssr";
import { LIBRARY_REGISTER_STATES, libraryRegisterQuerySchema, type LibraryRegisterRow } from "@edulink/contracts";
import { getT } from "@/lib/i18n/server";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { libraryRegister, REGISTER_PDF_COPIES } from "@/lib/library-register";
import { copyStateWords, SOURCE_KEY } from "@/lib/library-words";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DateField, SelectField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { TableScroll } from "@/components/ui/table-scroll";
import { Pager } from "@/components/ui/pager";
import { ActionForm } from "@/components/ui/action-form";
import { LINK, NUM, TD, TH } from "@/components/module-flash";
import { NotCollege } from "@/components/college-office/parts";
import { DeskFrame, deskContext } from "@/components/library/desk";
import { departmentsOf } from "@/components/library/register-fields";
import { day, money } from "@/components/library/parts";
import { copyFoundAction, copyStatusAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("library.registerTitle"), robots: { index: false, follow: false } };
}

const STATE_KEY: Record<(typeof LIBRARY_REGISTER_STATES)[number], TranslationKey> = { ALL: "library.stateALL", HELD: "library.stateHELD", MISSING: "library.copyMissing", LOST: "library.copyLOST", WITHDRAWN: "library.copyWITHDRAWN" };

/** A college's accession register (29 Dec 2026; CAMPUS-04): every copy by its number, filtered and downloaded; a missing copy is marked found or lost here. */
export default async function LibraryRegisterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ctx, t, locale, on, canWrite, viewer } = await deskContext(true);
  if (!viewer.college) return <NotCollege t={t} />;
  if (!on) return <DeskFrame viewer={viewer} t={t} on={false} current="register" title={t("library.registerTitle")}>{null}</DeskFrame>;
  const asked = Object.fromEntries(Object.entries(await searchParams).filter(([, v]) => typeof v === "string" && v !== ""));
  const parsed = libraryRegisterQuerySchema.safeParse(asked);
  const query = parsed.success ? parsed.data : libraryRegisterQuerySchema.parse({});
  const [r, departments] = await Promise.all([libraryRegister(ctx, query), departmentsOf(ctx.schoolId!)]);
  const params = (more: Record<string, string>) => new URLSearchParams({ ...Object.fromEntries(Object.entries(query).filter(([k, v]) => k !== "page" && v !== undefined) as [string, string][]), ...more }).toString();
  const file = (format: string, part?: number) => `/api/v1/library/register/export?${params({ format, ...(part ? { part: String(part) } : {}) })}`;
  const parts = Array.from({ length: Math.ceil(r.totals.copies / REGISTER_PDF_COPIES) }, (_, i) => ({ part: i + 1, from: i * REGISTER_PDF_COPIES + 1, to: Math.min(r.totals.copies, (i + 1) * REGISTER_PDF_COPIES) }));
  const filtered = Object.keys(asked).some((k) => k !== "page");
  const back = `/library/register?${params({ page: String(r.page) })}`;
  const from = (r.page - 1) * 100 + 1;
  return (
    <DeskFrame viewer={viewer} t={t} on current="register" title={t("library.registerTitle")} description={t(canWrite ? "library.registerIntro" : "library.registerReadIntro")}>
      <form className="flex flex-wrap items-end gap-3">
        <SelectField name="state" label={t("library.colStatus")} defaultValue={query.state}>
          {LIBRARY_REGISTER_STATES.map((s) => <option key={s} value={s}>{t(STATE_KEY[s])}</option>)}
        </SelectField>
        <SelectField name="departmentId" label={t("library.fieldDepartment")} defaultValue={query.departmentId ?? ""}>
          <option value="">{t("library.everyDepartment")}</option>
          <option value="NONE">{t("library.noDepartment")}</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </SelectField>
        <DateField name="from" label={t("library.receivedFrom")} defaultValue={query.from ?? ""} />
        <DateField name="to" label={t("library.receivedTo")} defaultValue={query.to ?? ""} />
        <Button type="submit" variant="secondary">{t("library.show")}</Button>
      </form>
      {parsed.success ? null : <p role="alert" className="text-sm text-danger">{t("library.filterNotRead")}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile label={t("library.stateHELD")} value={r.totals.held} />
        <StatTile label={t("library.copyMissing")} value={r.totals.missing} tone={r.totals.missing ? "warn" : "neutral"} />
        <StatTile label={t("library.copyLOST")} value={r.totals.lost} />
        <StatTile label={t("library.copyWITHDRAWN")} value={r.totals.withdrawn} />
        <StatTile label={t("library.statWorth")} value={r.totals.heldPaise === null ? "—" : money(r.totals.heldPaise, locale)} hint={r.totals.noPrice ? t(r.totals.noPrice === 1 ? "library.noPriceCountOne" : "library.noPriceCount", { count: r.totals.noPrice }) : undefined} />
      </div>
      <Card>
        <CardHeader
          icon={<BooksIcon weight="duotone" className="size-5" />}
          title={t(r.totals.copies === 1 ? "library.registerCountOne" : "library.registerCount", { count: r.totals.copies })}
          description={r.totals.noDate ? t(r.totals.noDate === 1 ? "library.noDateCountOne" : "library.noDateCount", { count: r.totals.noDate }) : undefined}
          action={r.totals.copies ? <span className="flex flex-wrap gap-3 text-sm"><a className={LINK} href={file("xlsx")}>{t("library.asSheet")}</a><a className={LINK} href={file("csv")}>{t("library.asCsv")}</a>{parts.length === 1 ? <a className={LINK} href={file("pdf")}>{t("library.asPdf")}</a> : null}</span> : undefined}
        />
        <CardBody className="space-y-3">
          {parts.length > 1 ? (
            <p className="text-sm text-fg-muted">
              {t("library.pdfParts", { size: REGISTER_PDF_COPIES })}{" "}
              {parts.map((p) => <a key={p.part} className={`${LINK} mr-3 inline-block`} href={file("pdf", p.part)}>{t("library.pdfPart", { from: p.from, to: p.to })}</a>)}
            </p>
          ) : null}
          {r.rows.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("library.registerNone")} description={t(filtered ? "library.registerNoneFilter" : "library.registerNoneBody")} action={<Link className={LINK} href={filtered ? "/library/register" : canWrite ? "/library/catalogue#add-title" : "/library/reports"}>{t(filtered ? "library.showAllCopies" : canWrite ? "library.addTitle" : "library.tabReports")}</Link>} />
          ) : (
            <TableScroll>
              <table className="w-full text-sm" data-testid="accession-register">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className={TH}>{t("library.colAccession")}</th>
                    <th scope="col" className={TH}>{t("library.colReceivedOn")}</th>
                    <th scope="col" className={TH}>{t("library.colBook")}</th>
                    <th scope="col" className={TH}>{t("library.colSourceSupplier")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("library.colPrice")}</th>
                    <th scope="col" className={TH}>{t("library.colStatus")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {r.rows.map((c) => (
                    <tr key={c.id}>
                      <th scope="row" className={`${TD} text-left font-medium text-fg`}>{c.accession}</th>
                      <td className={`${TD} whitespace-nowrap`}>{c.receivedOn ? day(c.receivedOn, locale) : "—"}</td>
                      <td className={TD}>
                        {viewer.figures ? <span className="font-medium text-fg">{c.title}</span> : <Link className={LINK} href={`/library/titles/${c.titleId}`}>{c.title}</Link>}
                        <span className="block text-xs text-fg-muted">{[c.author, c.edition, c.publisher, c.year, c.departmentName].filter(Boolean).join(" · ")}</span>
                      </td>
                      <td className={TD}>{[c.source ? t(SOURCE_KEY[c.source]) : null, c.supplier, c.billRef ? t("library.billShort", { bill: c.billRef }) : null].filter(Boolean).join(" · ") || "—"}</td>
                      <td className={NUM}>{c.pricePaise === null ? "—" : money(c.pricePaise, locale)}</td>
                      <td className={TD}>
                        {copyStateWords(t, c)}
                        <span className="block text-xs text-fg-muted">{[c.missingSince ? t("library.missingSince", { date: day(c.missingSince, locale) }) : null, c.withdrawnOn ? day(c.withdrawnOn, locale) : null, c.withdrawnReason].filter(Boolean).join(" · ")}</span>
                        {canWrite && isMissing(c) ? <MissingAnswer copy={c} back={back} t={t} /> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
          <Pager page={r.page} pages={r.pages} from={from} to={from + r.rows.length - 1} total={r.totals.copies} hrefFor={(p) => `/library/register?${params({ page: String(p) })}`} labels={{ previous: t("library.previous"), next: t("library.next"), range: t("library.rangeOf", { from, to: from + r.rows.length - 1, total: r.totals.copies }), pageOf: t("library.pageOf", { page: r.page, pages: r.pages }) }} />
        </CardBody>
      </Card>
    </DeskFrame>
  );
}

const isMissing = (c: LibraryRegisterRow) => c.missingSince !== null && (c.status === "AVAILABLE" || c.status === "REPAIR");

function MissingAnswer({ copy, back, t }: { copy: LibraryRegisterRow; back: string; t: Awaited<ReturnType<typeof getT>> }) {
  return (
    <span className="mt-2 flex flex-wrap gap-2">
      <ActionForm action={copyFoundAction}>
        <input type="hidden" name="copyId" value={copy.id} />
        <input type="hidden" name="back" value={back} />
        <Button type="submit" size="sm" variant="secondary" aria-label={`${t("library.foundButton")}: ${copy.accession}`}>{t("library.foundButton")}</Button>
      </ActionForm>
      <ActionForm action={copyStatusAction}>
        <input type="hidden" name="copyId" value={copy.id} />
        <input type="hidden" name="status" value="LOST" />
        <input type="hidden" name="back" value={back} />
        <Button type="submit" size="sm" variant="secondary" aria-label={`${t("library.markLost")}: ${copy.accession}`}>{t("library.markLost")}</Button>
      </ActionForm>
    </span>
  );
}
