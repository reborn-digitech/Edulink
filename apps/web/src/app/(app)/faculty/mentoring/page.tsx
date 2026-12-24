import type { Metadata } from "next";
import { ChatsCircleIcon, UsersThreeIcon } from "@phosphor-icons/react/ssr";
import { MENTOR_FLAGS } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { ActionForm } from "@/components/ui/action-form";
import { SelectField, TextField } from "@/components/ui/field";
import { ModuleOff } from "@/components/module-off";
import { ModuleFlash } from "@/components/module-flash";
import { FLAG_KEY } from "@/components/academics/parts";
import { MenteePicker } from "@/components/academics/mentee-picker";
import { seatFilterOf, StudentFinder } from "@/components/academics/student-finder";
import { requireRole } from "@/lib/tenancy";
import { isModuleOn } from "@/lib/modules";
import { mentoringView } from "@/lib/academics-mentoring";
import { academicsStructure, listSeats } from "@/lib/academics";
import { dateKeyInZone, isoToDisplayDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { getT } from "@/lib/i18n/server";
import { mentoringGroupAction, mentoringNoteAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.mentoringTitle") };
}

/** A mentor's groups with notes and flags; the HOD forms the department's groups. */
export default async function MentoringPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("FACULTY", "HOD");
  const t = await getT();
  if (!(await isModuleOn(ctx.schoolId, "ACADEMICS"))) return <ModuleOff page module="ACADEMICS" t={t} college />;
  const m = await mentoringView(ctx);
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId ?? "" }, select: { timezone: true } });
  const params = await searchParams;
  const s = m.canOrganise ? await academicsStructure(ctx) : null;
  const filter = seatFilterOf(params, s?.divisions ?? []);
  const seats = s ? await listSeats(ctx, filter) : null;
  const forms = s !== null && seats !== null && s.terms.length > 0;
  return (
    <div className="space-y-6">
      <PageHeader title={t("academics.mentoringTitle")} description={t("academics.mentoringIntro")} />
      <ModuleFlash t={t} params={params} />
      {m.groups.length === 0 ? <EmptyState title={t("academics.mentoringNone")} description={t(forms ? "academics.mentoringFirstBelow" : m.canOrganise ? "academics.mentoringNoTerm" : "academics.mentoringNoneBody")} /> : null}
      {m.groups.map((g) => (
        <Card key={g.id}>
          <CardHeader icon={<ChatsCircleIcon weight="duotone" className="size-5" />} title={g.name} description={t(g.members.length === 1 ? "academics.mentorLineOne" : "academics.mentorLine", { name: g.facultyName, n: g.members.length })} />
          <CardBody className="space-y-4">
            <ul className="flex flex-wrap gap-2 text-sm">
              {g.members.map((x) => (
                <li key={x.studentMembershipId} className="rounded-full border border-border px-3 py-1">
                  {x.name} {x.flag !== "NONE" ? <Badge tone="warn">{t(FLAG_KEY[x.flag]!)}</Badge> : null}
                </li>
              ))}
            </ul>
            <ActionForm action={mentoringNoteAction} className="grid gap-2 sm:grid-cols-4">
              <input type="hidden" name="groupId" value={g.id} />
              <SelectField label={t("academics.colStudent")} name="studentMembershipId" required>
                {g.members.map((x) => <option key={x.studentMembershipId} value={x.studentMembershipId}>{x.name}</option>)}
              </SelectField>
              <SelectField label={t("academics.fieldFlag")} name="flag" defaultValue="NONE">
                {MENTOR_FLAGS.map((f) => <option key={f} value={f}>{t(FLAG_KEY[f]!)}</option>)}
              </SelectField>
              <TextField label={t("academics.fieldNote")} name="note" required minLength={2} maxLength={1000} />
              <div className="self-end">
                <Button type="submit" variant="secondary">{t("academics.addNote")}</Button>
              </div>
            </ActionForm>
            {g.notes.length ? (
              <ul className="divide-y divide-border text-sm">
                {g.notes.slice(0, 20).map((n) => (
                  <li key={n.id} className="py-2">
                    <span className="font-medium text-fg">{n.studentName}</span> <span className="text-fg-muted">{isoToDisplayDate(dateKeyInZone(new Date(n.at), timezone))}</span> {n.flag !== "NONE" ? <Badge tone="warn">{t(FLAG_KEY[n.flag]!)}</Badge> : null}
                    <p className="text-fg">{n.note}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </CardBody>
        </Card>
      ))}
      {forms ? (
        <Card>
          <CardHeader icon={<UsersThreeIcon weight="duotone" className="size-5" />} title={t("academics.newGroupTitle")} description={t("academics.newGroupBody", { max: s.settings.menteesPerMentor })} />
          <CardBody className="space-y-4">
            <StudentFinder t={t} path="/faculty/mentoring" filter={filter} seats={seats} programmes={s.programmes.filter((p) => s.departments.find((d) => d.id === p.departmentId)?.hodMembershipId === ctx.membershipId)} divisions={s.divisions} />
            <ActionForm action={mentoringGroupAction} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <TextField label={t("academics.fieldName")} name="name" required maxLength={80} />
                <SelectField label={t("academics.fieldTerm")} name="termId" required>
                  {s.terms.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}
                </SelectField>
                <SelectField label={t("academics.fieldMentor")} name="facultyMembershipId" required>
                  {s.faculty.map((f) => <option key={f.membershipId} value={f.membershipId}>{f.name}</option>)}
                </SelectField>
              </div>
              <MenteePicker rows={seats.seats.map((x) => ({ id: x.studentMembershipId, label: `${x.name} · ${x.programmeCode}` }))} max={s.settings.menteesPerMentor} />
              <Button type="submit">{t("academics.formGroup")}</Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
