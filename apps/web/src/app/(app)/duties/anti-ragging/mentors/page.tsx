import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { SelectField, TextField } from "@/components/ui/field";
import { ModuleOff } from "@/components/module-off";
import { requireUser } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { onAntiRaggingCommittee } from "@/lib/anti-ragging";
import { fresherMentors } from "@/lib/fresher-mentors";
import { getT } from "@/lib/i18n/server";
import { sessionLabel } from "@/lib/approvals";
import { fresherMentorsAction } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("duties.freshers.title") };
}

type Person = { membershipId: string; name: string; detail: string };

/** One tick for each fresher, with the senior the page shows, so that a list somebody else has changed meanwhile is not written over. */
function Ticks({ people, was, legend }: { people: Person[]; was: string; legend: string }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <ul className="grid gap-x-4 sm:grid-cols-2">
        {people.map((p) => (
          <li key={p.membershipId}>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" name="freshers" value={`${p.membershipId}|${was}`} className="size-5 shrink-0 accent-[var(--accent)]" />
              <span className="min-w-0 break-words">
                {p.name} <span className="text-fg-muted">{p.detail}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

/** SENIORS FOR FRESHERS (29 December 2026): the office, the principal and whoever sits on the anti-ragging committee give each fresher a senior. lib/fresher-mentors.ts decides. */
export default async function FresherMentorsPage({ searchParams }: { searchParams: Promise<{ find?: string; programme?: string }> }) {
  const ctx = await requireUser();
  const t = await getT();
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  if (ctx.role !== "ADMIN" && ctx.role !== "PRINCIPAL" && !(await onAntiRaggingCommittee(ctx))) notFound();
  if (!(await isModuleOn(ctx.schoolId!, "IQAC"))) return <ModuleOff page module="IQAC" t={t} college />;
  const sp = await searchParams;
  const find = (sp.find ?? "").trim().slice(0, 80);
  const m = await fresherMentors(ctx, { find: find || undefined, programmeId: sp.programme || undefined });
  const seniorField = (
    <SelectField name="seniorMembershipId" label={t("duties.freshers.chooseSenior")} className="sm:max-w-md">
      {m.seniors.map((s) => (
        <option key={s.membershipId} value={s.membershipId}>
          {[s.name, s.detail].filter(Boolean).join(" · ")}
        </option>
      ))}
    </SelectField>
  );
  return (
    <div className="space-y-6">
      <PageHeader title={t("duties.freshers.title")} description={t("duties.freshers.intro")} />
      <p className="text-sm text-fg-muted">{t("duties.freshers.year", { year: sessionLabel(m.year) })}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatTile label={t("duties.freshers.statFreshers")} value={m.freshers} />
        <StatTile label={t("duties.freshers.statWithout")} value={m.withoutTotal} tone={m.withoutTotal ? "warn" : "ok"} />
        <StatTile label={t("duties.freshers.statGroups")} value={m.groups.length} />
      </div>

      <Card>
        <CardHeader title={t("duties.freshers.findTitle")} />
        <CardBody className="space-y-3">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <TextField name="find" maxLength={80} defaultValue={find} label={t("duties.freshers.findLabel")} className="min-w-0 flex-1 basis-56" />
            <SelectField name="programme" label={t("duties.freshers.programme")} defaultValue={sp.programme ?? ""} className="min-w-0 flex-1 basis-56">
              <option value="">{t("duties.freshers.allProgrammes")}</option>
              {m.programmes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SelectField>
            <Button type="submit" variant="secondary">
              {t("duties.freshers.find")}
            </Button>
          </form>
          {find && m.seniors.length === 0 ? <p role="status" className="text-sm text-fg-muted">{t("duties.freshers.nobodyFound")}</p> : null}
          {m.seniorsTotal > m.seniors.length ? <p className="text-sm text-fg-muted">{t("duties.freshers.moreSeniors", { shown: m.seniors.length, total: m.seniorsTotal })}</p> : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("duties.freshers.giveTitle")} description={m.without.length ? t("duties.freshers.giveBody") : undefined} />
        <CardBody>
          {m.without.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={m.freshers ? t("duties.freshers.allGiven") : t("duties.freshers.noFreshers")} />
          ) : (
            <ActionForm action={fresherMentorsAction} className="space-y-3">
              {m.withoutTotal > m.without.length ? <p className="text-sm text-fg-muted">{t("duties.freshers.moreFreshers", { shown: m.without.length, total: m.withoutTotal })}</p> : null}
              {m.seniors.length ? seniorField : null}
              <Ticks people={m.without} was="" legend={t("duties.freshers.chooseFreshers")} />
              {m.seniors.length ? <Button type="submit">{t("duties.freshers.give")}</Button> : null}
            </ActionForm>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("duties.freshers.groupsTitle")} />
        <CardBody>
          {m.groups.length === 0 ? (
            <p className="text-sm text-fg-muted">{t("duties.freshers.groupsNone")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {m.groups.map((g) => (
                <li key={g.senior.membershipId} className="py-3">
                  <details open={g.senior.left}>
                    <summary className="min-h-11 cursor-pointer text-sm">
                      <span className="font-medium">{g.senior.name}</span> <span className="text-fg-muted">{[g.senior.detail, t("duties.freshers.groupSize", { count: g.freshers.length })].filter(Boolean).join(" · ")}</span>
                      {g.senior.left ? <span className="block text-warn">{t("duties.freshers.seniorLeft")}</span> : null}
                    </summary>
                    <ActionForm action={fresherMentorsAction} className="mt-2 space-y-3">
                      <Ticks people={g.freshers} was={g.senior.membershipId} legend={t("duties.freshers.chooseFreshers")} />
                      {m.seniors.length ? seniorField : null}
                      <div className="flex flex-wrap gap-3">
                        {m.seniors.length ? (
                          <Button type="submit" name="do" value="move" variant="secondary">
                            {t("duties.freshers.move")}
                          </Button>
                        ) : null}
                        <Button type="submit" name="do" value="take" variant="ghost">
                          {t("duties.freshers.take")}
                        </Button>
                      </div>
                    </ActionForm>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
