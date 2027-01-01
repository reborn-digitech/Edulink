import type { Metadata } from "next";
import Link from "next/link";
import { StackIcon } from "@phosphor-icons/react/ssr";
import { COLLEGE_CATEGORIES, isCollegeKind } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf } from "@/lib/modules";
import { listCollegeStructures, officeSettings, yearsToConfirm } from "@/lib/college-fees";
import { studentsNotPlaced } from "@/lib/college-placing";
import { listHeads } from "@/lib/fees";
import { getLocale, getT } from "@/lib/i18n/server";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { CATEGORY_KEY, Flash, Hidden, NotCollege, Table, day, money } from "@/components/college-office/parts";
import { aboveOrderAction, feeOrderAction, officeSettingsAction, raiseDemandsAction, structureAction } from "../actions";
import { ActionForm } from "@/components/ui/action-form";
import { yearKeyOf } from "@/lib/college-office";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("collegeOffice.navStructures") };
}

/**
 * FEE STRUCTURES BY PROGRAMME, YEAR AND CATEGORY (4 Oct 2026): each as the fee
 * regulating authority approved it, with its approval reference, one or two
 * terms with amounts by head and the late-fee slabs; then every active
 * student put on theirs with a demand for each term (raising again changes
 * nothing). The office's concession limit sits here too.
 *
 * Each beside the amount the authority's order allows (MONEY-16): one above it
 * waits here for the principal's reason, and the desk types or corrects the
 * order of one that stands (?order=).
 */
export default async function StructuresPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; order?: string }> }) {
  const ctx = await requireRole("ACCOUNTS", "ADMIN", "PRINCIPAL");
  const [t, locale, kind] = await Promise.all([getT(), getLocale(), institutionKindOf(ctx.schoolId)]);
  const { ok, error, order } = await searchParams;
  if (!isCollegeKind(kind ?? "SCHOOL")) return <NotCollege t={t} />;
  const [list, heads, everyProgramme, settings] = await Promise.all([listCollegeStructures(ctx), listHeads(ctx.schoolId), db.programme.findMany({ where: { schoolId: ctx.schoolId }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, archivedAt: true } }), officeSettings(ctx.schoolId)]);
  // A closed programme keeps its name on what is on record; a new structure is offered for the open ones alone.
  const programmes = everyProgramme.filter((p) => !p.archivedAt);
  const name = new Map(everyProgramme.map((p) => [p.id, `${p.code} · ${p.name}`]));
  const canWrite = ctx.role !== "PRINCIPAL";
  const toConfirm = canWrite ? await yearsToConfirm(ctx) : [];
  const notPlaced = canWrite ? await studentsNotPlaced(ctx.schoolId) : [];
  const back = "/accounts/structures";
  const elsewhere = new Set(list.waitingInOtherYears.map((s) => s.id));
  const waits = [...list.structures.filter((s) => s.approval.waits), ...list.waitingInOtherYears];
  const correcting = canWrite ? ([...list.structures, ...list.waitingInOtherYears].find((s) => s.id === order) ?? null) : null;
  const title = (s: (typeof list.structures)[number]) => `${name.get(s.programmeId) ?? "—"} · ${t("collegeOffice.colYear")} ${s.yearOfStudy} · ${t(CATEGORY_KEY(s.category))}${elsewhere.has(s.id) ? ` · ${s.yearName}` : ""}`;
  const thisYear = list.year ? Number((await db.academicYear.findUniqueOrThrow({ where: { id: list.year.id }, select: { startDate: true } })).startDate.getUTCFullYear()) : null;
  const sessionName = (start: number) => yearKeyOf(new Date(Date.UTC(start, 6, 1)));
  /** The order's amount, day and last session: the same three boxes on a new structure and on one that stands. */
  const orderFields = (a?: (typeof list.structures)[number]["approval"]) => {
    const sessions = thisYear === null ? [] : Array.from({ length: 9 }, (_, i) => thisYear - 3 + i);
    if (a?.toSession && !sessions.includes(a.toSession)) sessions.unshift(a.toSession);
    return (
      <>
        <TextField name="approvedPaise" inputMode="decimal" required={a?.approvedPaise != null} label={t("collegeOffice.approvedAmount")} hint={t(a?.approvedPaise != null ? "collegeOffice.approvedAmountHintMust" : "collegeOffice.approvedAmountHint")} defaultValue={a?.approvedPaise != null ? (a.approvedPaise / 100).toFixed(2) : undefined} />
        <DateField name="approvedOn" label={t("collegeOffice.approvedOn")} defaultValue={a?.approvedOn ?? undefined} />
        <SelectField name="approvedToSession" label={t("collegeOffice.approvedToSession")} hint={t("collegeOffice.approvedToSessionHint")} defaultValue={a?.toSession ? String(a.toSession) : ""}>
          <option value="">{t("collegeOffice.approvedSessionNotSaid")}</option>
          {sessions.map((y) => (
            <option key={y} value={y}>{sessionName(y)}</option>
          ))}
        </SelectField>
      </>
    );
  };
  return (
    <div className="space-y-6">
      <PageHeader title={t("collegeOffice.navStructures")} description={t("collegeOffice.structuresIntro", { year: list.year?.name ?? "—" })} />
      <Flash ok={ok} error={error} />
      <Card>
        <CardHeader icon={<StackIcon weight="duotone" className="size-5" />} title={t("collegeOffice.structuresTitle")} />
        <CardBody>
          {list.structures.length === 0 ? (
            <EmptyState title={t("collegeOffice.structuresEmpty")} description={t(canWrite ? "collegeOffice.structuresEmptyBody" : "collegeOffice.structuresEmptyRead")} action={canWrite ? <Button asChild size="sm"><a href="#new-structure">{t("collegeOffice.structureNew")}</a></Button> : undefined} />
          ) : (
            <Table head={[t("collegeOffice.colProgramme"), t("collegeOffice.colYear"), t("collegeOffice.feeGroup"), t("collegeOffice.colApproval"), t("collegeOffice.colTerms"), t("collegeOffice.colTotal"), t("collegeOffice.colStudents")]} testId="college-structures">
              {list.structures.map((s) => (
                <tr key={s.id}>
                  <td className="py-2 pr-3">{name.get(s.programmeId) ?? "—"}</td>
                  <td className="py-2 pr-3">{s.yearOfStudy}</td>
                  <td className="py-2 pr-3">{t(CATEGORY_KEY(s.category))}</td>
                  <td className="py-2 pr-3">
                    {s.approvalRef ?? "—"}
                    <span className="block text-xs text-fg-muted">
                      {s.approval.approvedPaise === null ? t("collegeOffice.approvedNotTyped") : t("collegeOffice.approvedLine", { approved: money(s.approval.approvedPaise, locale), charged: money(s.approval.comparedPaise, locale) })}
                      {s.approval.approvedOn ? ` ${t("collegeOffice.approvedDayLine", { date: day(s.approval.approvedOn, locale) })}` : null}
                    </span>
                    {s.approval.ended ? <span className="block text-xs text-warn">{t("collegeOffice.approvedEnded", { session: sessionName(s.approval.toSession!) })}</span> : null}
                    {s.approval.waits ? <span className="block text-xs font-medium text-danger">{t(s.published ? "collegeOffice.aboveStands" : "collegeOffice.aboveWaits", { amount: money(s.approval.abovePaise, locale) })}</span> : null}
                    {s.approval.abovePaise > 0 && s.approval.reason ? <span className="block text-xs">{t("collegeOffice.aboveReason", { amount: money(s.approval.abovePaise, locale), reason: s.approval.reason })}</span> : null}
                    {!s.published && !s.approval.waits ? (
                      <span className="block text-xs font-medium text-danger">
                        {t("collegeOffice.structureNotPublished")}{" "}
                        {canWrite ? <Link className="inline-flex min-h-11 items-center text-accent-strong underline" href={`/admin/fees/structures/${s.id}`}>{t("collegeOffice.structureOpenToPublish")}</Link> : null}
                      </span>
                    ) : null}
                    {canWrite ? (
                      <Link className="inline-flex min-h-11 items-center text-accent-strong hover:underline" href={`${back}?order=${s.id}#fee-order`}>
                        {t(s.approval.approvedPaise === null ? "collegeOffice.orderType" : "collegeOffice.orderCorrect")}
                      </Link>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3">{s.terms.map((x) => `${x.label} (${day(x.dueDateKey, locale)}): ${money(x.totalPaise, locale)}`).join("; ")}</td>
                  <td className="py-2 pr-3 tabular-nums">{money(s.totalPaise, locale)}</td>
                  <td className="py-2 pr-3 tabular-nums">{s.students}</td>
                </tr>
              ))}
            </Table>
          )}
          <p className="mt-3 text-xs text-fg-muted">{t("collegeOffice.approvedCompares")}</p>
          {notPlaced.length > 0 ? (
            <div className="mt-4 rounded-[var(--radius-md)] border border-border p-3 text-sm" data-testid="not-placed">
              <h3 className="font-medium">{t("collegeOffice.notPlacedTitle", { n: notPlaced.length })}</h3>
              <p className="mt-1 text-fg-muted">{t("collegeOffice.notPlacedBody")}</p>
              <ul className="mt-2 max-h-48 overflow-y-auto">
                {notPlaced.slice(0, 50).map((s) => <li key={s.studentMembershipId}>{s.name}</li>)}
              </ul>
              {notPlaced.length > 50 ? <p className="mt-1">{t("collegeOffice.placingAndMore", { n: notPlaced.length - 50 })}</p> : null}
              {ctx.role === "ADMIN" ? <Button asChild size="sm" variant="secondary" className="mt-3"><Link href="/admin/academics/placing">{t("collegeOffice.notPlacedOpen")}</Link></Button> : null}
            </div>
          ) : null}
          {canWrite ? (
            <ActionForm action={raiseDemandsAction} className="mt-4">
              <Hidden fields={{ back }} />
              {toConfirm.length > 0 ? (
                <fieldset className="mb-4 rounded-[var(--radius-md)] border border-border p-3" data-testid="years-to-confirm">
                  <legend className="px-1 text-sm font-medium">{t("collegeOffice.yearConfirmTitle")}</legend>
                  <p className="text-sm text-fg-muted">{t("collegeOffice.yearConfirmBody")}</p>
                  {toConfirm.map((s) => (
                    <label key={s.studentMembershipId} className="flex min-h-11 items-center gap-2 text-sm">
                      <input type="checkbox" name="yearConfirmedFor" value={s.studentMembershipId} />
                      {t("collegeOffice.yearConfirmLine", { name: s.name, saved: s.savedYear, entry: s.yearByEntry })}
                    </label>
                  ))}
                </fieldset>
              ) : null}
              <Button type="submit" variant="primary">{t("collegeOffice.raiseDemands")}</Button>
              <p className="mt-2 text-xs text-fg-muted">{t("collegeOffice.raiseDemandsHint")}</p>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>
      {waits.length > 0 ? (
        <Card id="above-approved" data-testid="above-approved">
          <CardHeader title={t("collegeOffice.aboveTitle")} description={t(ctx.role === "PRINCIPAL" ? "collegeOffice.aboveIntroPrincipal" : "collegeOffice.aboveIntroOffice")} />
          <CardBody>
            <ul className="divide-y divide-border">
              {waits.map((s) => (
                <li key={s.id} className="space-y-2 py-3 text-sm">
                  <p className="font-medium">{title(s)}</p>
                  <p>{t("collegeOffice.aboveLine", { charged: money(s.approval.comparedPaise, locale), approved: money(s.approval.approvedPaise!, locale), amount: money(s.approval.abovePaise, locale), ref: s.approvalRef ?? "—" })}</p>
                  <p className="text-fg-muted">{t(s.published ? "collegeOffice.abovePublished" : "collegeOffice.aboveNotPublished")}</p>
                  {ctx.role === "PRINCIPAL" ? (
                    <ActionForm key={s.id} action={aboveOrderAction} className="grid gap-3">
                      <Hidden fields={{ back, structureId: s.id, version: s.approval.version }} />
                      <TextAreaField name="reason" required minLength={10} maxLength={600} rows={2} label={t("collegeOffice.aboveReasonLabel")} />
                      <div>
                        <Button type="submit">{t(s.published ? "collegeOffice.aboveSaveReason" : "collegeOffice.abovePublish")}</Button>
                      </div>
                    </ActionForm>
                  ) : (
                    <div className="flex flex-wrap gap-3">
                      <Button asChild size="sm" variant="secondary"><Link href={`/admin/fees/structures/${s.id}`}>{t(s.published ? "collegeOffice.aboveOpen" : "collegeOffice.aboveLower")}</Link></Button>
                      {elsewhere.has(s.id) ? <Button asChild size="sm" variant="secondary"><Link href={`${back}?order=${s.id}#fee-order`}>{t("collegeOffice.orderCorrect")}</Link></Button> : null}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
      {correcting ? (
        <Card id="fee-order">
          <CardHeader title={t("collegeOffice.orderTitle", { name: title(correcting) })} description={t("collegeOffice.orderIntro")} />
          <CardBody>
            <ActionForm key={correcting.id} action={feeOrderAction} className="grid gap-4 sm:grid-cols-2">
              <Hidden fields={{ back, structureId: correcting.id, version: correcting.approval.version }} />
              <TextField name="approvalRef" required minLength={3} label={t("collegeOffice.colApproval")} hint={t("collegeOffice.approvalHint")} defaultValue={correcting.approvalRef ?? undefined} />
              {orderFields(correcting.approval)}
              <div className="flex flex-wrap gap-3 sm:col-span-2">
                <Button type="submit">{t("collegeOffice.orderSave")}</Button>
                <Button asChild variant="ghost"><Link href={back}>{t("common.cancel")}</Link></Button>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
      {canWrite ? (
        <Card id="new-structure">
          <CardHeader title={t("collegeOffice.structureNew")} description={t("collegeOffice.structureNewIntro")} />
          <CardBody>
            {heads.length === 0 || programmes.length === 0 ? (
              <p className="text-sm text-fg-muted">{t("collegeOffice.structureNeeds")}</p>
            ) : (
              <ActionForm action={structureAction} className="grid gap-4 sm:grid-cols-2">
                <Hidden fields={{ back }} />
                <SelectField name="programmeId" required label={t("collegeOffice.colProgramme")}>
                  {programmes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {p.name}
                    </option>
                  ))}
                </SelectField>
                <TextField name="yearOfStudy" type="number" min={1} max={6} required defaultValue={1} label={t("collegeOffice.colYear")} />
                <SelectField name="category" required label={t("collegeOffice.feeGroup")}>
                  {COLLEGE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {t(CATEGORY_KEY(c))}
                    </option>
                  ))}
                </SelectField>
                <TextField name="approvalRef" required minLength={3} label={t("collegeOffice.colApproval")} hint={t("collegeOffice.approvalHint")} />
                {orderFields()}
                <TextField name="name" required minLength={2} className="sm:col-span-2" label={t("collegeOffice.structureName")} />
                {[1, 2].map((n) => (
                  <fieldset key={n} className="grid gap-3 rounded-[var(--radius-md)] border border-border p-3 sm:col-span-2 sm:grid-cols-3">
                    <legend className="px-1 text-sm font-medium">{t("collegeOffice.termN", { n })}</legend>
                    <TextField name={`term${n}Label`} required={n === 1} label={t("collegeOffice.termLabel")} defaultValue={n === 1 ? t("collegeOffice.termOdd") : t("collegeOffice.termEven")} />
                    <DateField name={`term${n}Due`} required={n === 1} label={t("collegeOffice.termDue")} />
                    <div className="sm:col-span-3 grid gap-3 sm:grid-cols-3">
                      {heads.filter((h) => !h.retiredAt).map((h) => (
                        <TextField key={h.id} name={`term${n}_${h.id}`} inputMode="decimal" label={[h.name, h.code].join(" · ")} />
                      ))}
                    </div>
                  </fieldset>
                ))}
                {heads.filter((h) => !h.retiredAt).map((h) => (
                  <input key={h.id} type="hidden" name="headId" value={h.id} />
                ))}
                {[1, 2].map((n) => (
                  <div key={n} className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
                    <TextField name={`slab${n}Days`} type="number" min={1} max={365} label={t("collegeOffice.slabDays", { n })} />
                    <TextField name={`slab${n}Amount`} inputMode="decimal" label={t("collegeOffice.slabAmount", { n })} />
                  </div>
                ))}
                <div className="sm:col-span-2">
                  <Button type="submit">{t("collegeOffice.structureSave")}</Button>
                </div>
              </ActionForm>
            )}
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <CardHeader title={t("collegeOffice.limitTitle")} description={t("collegeOffice.limitIntro", { amount: money(settings.concessionLimitPaise, locale) })} />
        {ctx.role === "ADMIN" ? (
          <CardBody>
            <ActionForm action={officeSettingsAction} className="flex flex-wrap items-end gap-3">
              <Hidden fields={{ back }} />
              <TextField name="limit" inputMode="decimal" required label={t("collegeOffice.limitLabel")} defaultValue={(settings.concessionLimitPaise / 100).toFixed(2)} />
              <Button type="submit" variant="secondary">{t("collegeOffice.save")}</Button>
            </ActionForm>
          </CardBody>
        ) : null}
      </Card>
    </div>
  );
}
