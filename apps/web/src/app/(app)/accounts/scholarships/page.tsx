import type { Metadata } from "next";
import { HandCoinsIcon } from "@phosphor-icons/react/ssr";
import { isCollegeKind, SCHOLARSHIP_SCHEMES, SCHOLARSHIP_SOURCE, SCHOLARSHIP_STATUSES, type ScholarshipScheme, type ScholarshipStatus } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { claimYears, listClaims, schemesForStudent } from "@/lib/scholarships";
import { getLocale, getT } from "@/lib/i18n/server";
import { currentAcademicYear } from "@/lib/academic-year";
import { yearKeyOf } from "@/lib/college-office";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { ActionForm } from "@/components/ui/action-form";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { CLAIM_STATUS_KEY, coversWords, Flash, Hidden, missingWords, NotCollege, SCHEME_KEY, Table, day, money } from "@/components/college-office/parts";
import { StudentFinder } from "@/components/college-office/student-finder";
import { studentFinder } from "@/lib/student-finder";
import { createClaimAction, updateClaimAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("collegeOffice.navScholarships") };
}

/**
 * SCHOLARSHIPS (module SCHOLARSHIPS; 4 Oct 2026): one claim per student,
 * scheme and year, with the portal's application id; sanctioned, disbursed
 * (written on the ledger as the bank credit it is), lapsed or rejected (the
 * student is told and the demand is theirs again); the reconciliation sheet
 * per scheme and year.
 */
export default async function ScholarshipsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; status?: string; scheme?: string; year?: string; find?: string; student?: string }> }) {
  const ctx = await requireRole("ACCOUNTS", "ADMIN", "PRINCIPAL");
  const [t, locale, kind] = await Promise.all([getT(), getLocale(), institutionKindOf(ctx.schoolId)]);
  const sp = await searchParams;
  if (!isCollegeKind(kind ?? "SCHOOL")) return <NotCollege t={t} />;
  if (!(await isModuleOn(ctx.schoolId, "SCHOLARSHIPS"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("collegeOffice.navScholarships")} />
        <ModuleOff module="SCHOLARSHIPS" t={t} college />
      </div>
    );
  }
  const status = (SCHOLARSHIP_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as ScholarshipStatus) : undefined;
  const scheme = (SCHOLARSHIP_SCHEMES as readonly string[]).includes(sp.scheme ?? "") ? (sp.scheme as ScholarshipScheme) : undefined;
  const year = await currentAcademicYear(ctx.schoolId);
  const yearKey = year ? yearKeyOf(year.startDate) : null;
  const years = await claimYears(ctx);
  const claimYear = years.includes(sp.year ?? "") ? sp.year : undefined;
  const [claims, find] = await Promise.all([
    listClaims(ctx, { ...(status ? { status } : {}), ...(scheme ? { scheme } : {}), ...(claimYear ? { academicYear: claimYear } : {}) }),
    studentFinder(ctx, sp),
  ]);
  const canWrite = ctx.role !== "PRINCIPAL";
  const forStudent = canWrite && find.chosen ? await schemesForStudent(ctx, find.chosen.id) : [];
  const open = forStudent.filter((x) => x.eligible && x.scheme !== "OTHER");
  const filters = { ...(status ? { status } : {}), ...(scheme ? { scheme } : {}), ...(claimYear ? { year: claimYear } : {}) };
  const back = `/accounts/scholarships${status || scheme || claimYear ? `?${new URLSearchParams(filters)}` : ""}`;
  return (
    <div className="space-y-6">
      <PageHeader title={t("collegeOffice.navScholarships")} description={t("collegeOffice.scholarshipsIntro", { source: SCHOLARSHIP_SOURCE.title, dated: day(SCHOLARSHIP_SOURCE.dated, locale) })} />
      <Flash ok={sp.ok} error={sp.error} />
      <Card>
        <CardBody className="flex flex-wrap items-end gap-3 pt-5">
          <form className="flex flex-wrap items-end gap-3">
            <SelectField name="status" label={t("collegeOffice.colStatus")} defaultValue={status ?? ""}>
              <option value="">{t("collegeOffice.all")}</option>
              {SCHOLARSHIP_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(CLAIM_STATUS_KEY(s))}
                </option>
              ))}
            </SelectField>
            <SelectField name="scheme" label={t("collegeOffice.colScheme")} defaultValue={scheme ?? ""}>
              <option value="">{t("collegeOffice.all")}</option>
              {SCHOLARSHIP_SCHEMES.map((s) => (
                <option key={s} value={s}>
                  {t(SCHEME_KEY(s))}
                </option>
              ))}
            </SelectField>
            <SelectField name="year" label={t("academics.fieldAcademicYear")} defaultValue={claimYear ?? ""}>
              <option value="">{t("collegeOffice.all")}</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </SelectField>
            <Button type="submit" variant="secondary">{t("collegeOffice.filter")}</Button>
          </form>
          {scheme && yearKey ? (
            <Button asChild variant="secondary">
              <a href={`/accounts/export/reconciliation?scheme=${scheme}&year=${claimYear ?? yearKey}`} download>
                {t("collegeOffice.reconciliationDownload")}
              </a>
            </Button>
          ) : (
            <p className="text-xs text-fg-muted">{t("collegeOffice.reconciliationHint")}</p>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<HandCoinsIcon weight="duotone" className="size-5" />} title={t("collegeOffice.claimsTitle")} />
        <CardBody>
          {claims.total ? <p className="mb-3 text-sm text-fg">{t("collegeOffice.claimsListed", { shown: claims.items.length, total: claims.total })}</p> : null}
          {claims.items.length === 0 ? (
            <EmptyState title={t("collegeOffice.claimsEmpty")} description={t("collegeOffice.claimsEmptyBody")} action={<Button asChild size="sm"><a href="#new-claim">{t("collegeOffice.claimNew")}</a></Button>} />
          ) : (
            <Table head={[t("collegeOffice.colName"), t("collegeOffice.colScheme"), t("collegeOffice.colPortalId"), t("collegeOffice.colExpected"), t("collegeOffice.colSanctioned"), t("collegeOffice.colDisbursed"), t("collegeOffice.colStatus"), { srOnly: t("qaInterface.colActions") }]} testId="scholarship-claims">
              {claims.items.map((c) => (
                <tr key={c.id} className="align-top">
                  <td className="py-2 pr-3">{c.studentName}</td>
                  <td className="py-2 pr-3">{t(SCHEME_KEY(c.scheme))} · {c.academicYear}</td>
                  <td className="py-2 pr-3">{c.portalApplicationId ?? "—"}</td>
                  <td className="py-2 pr-3 tabular-nums">{money(c.expectedPaise, locale)}</td>
                  <td className="py-2 pr-3 tabular-nums">{c.sanctionedPaise === null ? "—" : money(c.sanctionedPaise, locale)}</td>
                  <td className="py-2 pr-3 tabular-nums">{c.disbursedPaise === null ? "—" : money(c.disbursedPaise, locale)}</td>
                  <td className="py-2 pr-3">
                    <Badge tone={c.status === "DISBURSED" ? "ok" : c.status === "LAPSED" || c.status === "REJECTED" ? "danger" : "warn"}>{t(CLAIM_STATUS_KEY(c.status))}</Badge>
                    {c.ageDays !== null ? <span className="ml-2 text-xs text-fg-muted">{t("collegeOffice.ageDays", { n: c.ageDays })}</span> : null}
                  </td>
                  <td className="py-2">
                    {canWrite && (c.status === "APPLIED" || c.status === "SANCTIONED") ? (
                      <details>
                        <summary className="cursor-pointer text-sm text-accent-strong">{t("collegeOffice.claimUpdate")}</summary>
                        <div className="mt-2 grid gap-2">
                          {c.status === "APPLIED" ? (
                            <ActionForm action={updateClaimAction} className="flex flex-wrap items-end gap-2">
                              <Hidden fields={{ back, claimId: c.id, action: "EXPECTED" }} />
                              <TextField name="expected" inputMode="decimal" label={t("collegeOffice.colExpected")} hint={t("collegeOffice.expectedHint")} />
                              <Button type="submit" size="sm" variant="secondary">{t("collegeOffice.expectedSave")}</Button>
                            </ActionForm>
                          ) : null}
                          <ActionForm action={updateClaimAction} className="flex flex-wrap items-end gap-2">
                            <Hidden fields={{ back, claimId: c.id, action: c.status === "APPLIED" ? "SANCTION" : "DISBURSE" }} />
                            <TextField name="amount" inputMode="decimal" required label={t("collegeOffice.amount")} />
                            <DateField name="on" required label={t("collegeOffice.on")} />
                            {c.status === "SANCTIONED" ? <TextField name="reference" required minLength={3} label={t("collegeOffice.bankReference")} /> : null}
                            <Button type="submit" size="sm">{c.status === "APPLIED" ? t("collegeOffice.sanction") : t("collegeOffice.disburse")}</Button>
                          </ActionForm>
                          <ActionForm action={updateClaimAction} className="flex flex-wrap items-end gap-2">
                            <Hidden fields={{ back, claimId: c.id }} />
                            <SelectField name="action" label={t("collegeOffice.colStatus")}>
                              <option value="LAPSE">{t("collegeOffice.claimLAPSED")}</option>
                              <option value="REJECT">{t("collegeOffice.claimREJECTED")}</option>
                            </SelectField>
                            <TextField name="reason" required minLength={3} label={t("collegeOffice.colReason")} />
                            <Button type="submit" size="sm" variant="danger">{t("collegeOffice.close")}</Button>
                          </ActionForm>
                        </div>
                      </details>
                    ) : null}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </CardBody>
      </Card>
      {canWrite ? (
        <Card id="new-claim">
          <CardHeader title={t("collegeOffice.claimNew")} description={t("collegeOffice.claimNewIntro")} />
          <CardBody className="space-y-4">
            <StudentFinder t={t} find={find} path="/accounts/scholarships" keep={filters} anchor="#new-claim" />
            {find.chosen ? (
              <div className="space-y-2">
                <h3 className="text-sm font-medium">{t("collegeOffice.schemesForTitle", { name: find.chosen.name })}</h3>
                {forStudent.every((x) => !x.eligible || x.categories === null) && forStudent.some((x) => x.missing?.includes("category")) ? <p className="text-sm text-warn">{t("collegeOffice.schemesNoCategory")}</p> : open.length === 0 ? <p className="text-sm text-fg-muted">{t("collegeOffice.schemesNoneOpen")}</p> : null}
                {open.length > 0 ? <Table head={[t("collegeOffice.colScheme"), t("collegeOffice.colCovers"), t("collegeOffice.colExpected")]} testId="schemes-for-student">
                  {open.map((x) => (
                    <tr key={x.scheme} className="align-top">
                      <td className="py-2 pr-3">
                        {t(SCHEME_KEY(x.scheme))}
                        {x.missing?.length ? <span className="block text-xs text-warn">{missingWords(t, x.missing)}</span> : null}
                      </td>
                      <td className="py-2 pr-3">{coversWords(t, x)}</td>
                      <td className="py-2 tabular-nums">{x.coversPercent > 0 ? money(x.expectedPaise, locale) : "—"}</td>
                    </tr>
                  ))}
                </Table> : null}
                <p className="text-xs text-fg-muted">{t("collegeOffice.stateConcessionNote")}</p>
              </div>
            ) : null}
            {/* The claim forms answer in place (A3-journeys-27): a refusal keeps what was typed, under the box it is about. */}
            {find.chosen ? (
            <ActionForm action={createClaimAction} key={find.chosen.id} className="grid gap-4 sm:grid-cols-2">
              <Hidden fields={{ back, studentMembershipId: find.chosen.id }} />
              <SelectField name="scheme" required label={t("collegeOffice.colScheme")}>
                {SCHOLARSHIP_SCHEMES.map((s) => (
                  <option key={s} value={s}>
                    {t(SCHEME_KEY(s))}
                  </option>
                ))}
              </SelectField>
              <TextField name="portalApplicationId" minLength={4} label={t("collegeOffice.colPortalId")} />
              <DateField name="appliedOn" label={t("collegeOffice.appliedOn")} />
              <TextField name="expected" inputMode="decimal" label={t("collegeOffice.colExpected")} hint={t("collegeOffice.expectedHint")} />
              <div className="sm:col-span-2">
                <Button type="submit">{t("collegeOffice.claimSave")}</Button>
              </div>
            </ActionForm>
            ) : null}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
