import type { ReactNode } from "react";
import { ELIGIBILITY_TESTS, FACULTY_DESIGNATIONS, FACULTY_QUALIFICATIONS, TEACHER_POST_KINDS, type TeacherDegreeView, type TeacherHistory, type TeacherPostView, type TeacherRowKind } from "@edulink/contracts";
import { decideTeacherRowAction, removeTeacherRowAction, saveTeacherDegreeAction, saveTeacherPostAction, saveTeachesAction } from "@/app/(app)/faculty/profile/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { formatDateKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { keyed } from "./parts";

type Said = { t: Translate; locale: string; h: TeacherHistory };
type Row = TeacherDegreeView | TeacherPostView;
const DAY = { day: "numeric", month: "short", year: "numeric" } as const;
const TONE = { WAITING: "warn", CONFIRMED: "ok", RETURNED: "danger" } as const;
/** Empty lines for the tests, beside those there are: nobody has passed more than a few. */
const MORE_TESTS = 2;

/** A teacher's degrees, posts and ranks: theirs to enter, the office's and the principal's to confirm, the quality cell's to read. */
export function TeacherHistoryPanel({ t, locale, h }: Said) {
  const ranks = h.posts.filter((p) => p.kind === "HERE");
  const posts = h.posts.filter((p) => p.kind !== "HERE");
  return (
    <div className="space-y-5 text-sm" data-testid={`history-${h.membershipId}`}>
      <div className="space-y-1 leading-relaxed text-fg-muted">
        <p>{t(h.mayWrite ? "teacherHistory.introOwn" : h.mayDecide ? "teacherHistory.introDesk" : "teacherHistory.introRead")}</p>
        <p>{readLine(t, h)}</p>
        <p>{t("teacherHistory.countNote")}</p>
        {h.waiting && !h.mayWrite ? <p className="font-medium text-warn">{t("teacherHistory.waiting", { n: h.waiting })}</p> : null}
      </div>
      <Part title={t("teacherHistory.degreesTitle")} none={t("teacherHistory.none")} add={h.mayWrite ? { label: t("teacherHistory.addDegree"), form: <DegreeForm t={t} /> } : null}>
        {h.degrees.map((d) => (
          <Entry key={d.id} t={t} locale={locale} h={h} what="DEGREE" row={d} edit={<DegreeForm t={t} d={d} />}>
            <span className="font-medium text-fg">{[d.title, d.subject].filter(Boolean).join(", ")}</span>
            <span className="block text-fg-muted">{[keyed(t)(`iqac.qualification.${d.level}`), d.university, String(d.year), d.division].filter(Boolean).join(" · ")}</span>
          </Entry>
        ))}
      </Part>
      <Part title={t("teacherHistory.postsTitle")} none={t("teacherHistory.none")} add={h.mayWrite ? { label: t("teacherHistory.addPost"), form: <PostForm t={t} /> } : null}>
        {posts.map((p) => (
          <Entry key={p.id} t={t} locale={locale} h={h} what="POST" row={p} edit={<PostForm t={t} p={p} />}>
            <span className="font-medium text-fg">{[p.post, p.employer].join(", ")}</span>
            <span className="block text-fg-muted">{[t(`teacherHistory.kind.${p.kind}`), period(t, locale, p)].join(" · ")}</span>
          </Entry>
        ))}
      </Part>
      <Part title={t("teacherHistory.ranksTitle")} none={t("teacherHistory.none")} add={h.mayWrite ? { label: t("teacherHistory.addRank"), form: <RankForm t={t} /> } : null}>
        {ranks.map((p) => (
          <Entry key={p.id} t={t} locale={locale} h={h} what="POST" row={p} edit={<RankForm t={t} p={p} />}>
            <span className="font-medium text-fg">{keyed(t)(`iqac.designation.${p.post}`)}</span>
            <span className="block text-fg-muted">{period(t, locale, p)}</span>
          </Entry>
        ))}
      </Part>
      <Teaches t={t} h={h} />
    </div>
  );
}

/** What the confirmed entries put on the faculty record, or that the returns still read what the office typed. */
function readLine(t: Translate, h: TeacherHistory): string {
  const { highestQualification: degree, designation, experienceBeforeYears: years } = h.record;
  const what = [degree ? keyed(t)(`iqac.qualification.${degree}`) : null, designation ? keyed(t)(`iqac.designation.${designation}`) : null, years === undefined ? null : t("teacherHistory.years", { n: years })].filter(Boolean);
  if (!what.length) return t(h.hasRecord ? "teacherHistory.readTyped" : "teacherHistory.readNoRecord");
  return t(h.hasRecord ? "teacherHistory.readNow" : "teacherHistory.readLater", { what: what.join(" · ") }).replace("..", "."); // "Ph.D." brings its own full stop.
}
function period(t: Translate, locale: string, p: TeacherPostView): string {
  const from = formatDateKey(p.fromKey, DAY, locale);
  return p.toKey ? t("teacherHistory.period", { from, to: formatDateKey(p.toKey, DAY, locale) }) : t("teacherHistory.since", { from });
}

function Part({ title, none, add, children }: { title: string; none: string; add: { label: string; form: ReactNode } | null; children: ReactNode[] }) {
  return (
    <section className="space-y-2 border-t border-border pt-3">
      <h3 className="font-semibold text-fg">{title}</h3>
      {children.length ? <ul className="divide-y divide-border">{children}</ul> : <p className="text-fg-muted">{none}</p>}
      {add ? <Fold label={add.label}>{add.form}</Fold> : null}
    </section>
  );
}
function Fold({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="open:basis-full">
      <summary className="min-h-11 cursor-pointer py-2.5 text-accent-strong">{label}</summary>
      <div className="clear-both pt-2">{children}</div>
    </details>
  );
}

function Entry({ t, locale, h, what, row, edit, children }: Said & { what: TeacherRowKind; row: Row; edit: ReactNode; children: ReactNode }) {
  const named = { what, id: row.id, version: row.version };
  const confirmed = row.state === "CONFIRMED";
  const state = confirmed ? t(row.confirmedByName ? "teacherHistory.confirmedBy" : "teacherHistory.confirmedOn", { name: row.confirmedByName ?? "", date: row.confirmedOn ? formatDateKey(row.confirmedOn, DAY, locale) : "" }) : t(row.state === "WAITING" ? "teacherHistory.stateWaiting" : "teacherHistory.stateReturned");
  return (
    <li className="space-y-1 py-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 break-words">{children}</div>
        <Badge tone={TONE[row.state]}>{state}</Badge>
      </div>
      {row.returnedReason ? <p className="text-fg">{t("teacherHistory.putRight", { reason: row.returnedReason })}</p> : null}
      {h.mayWrite ? (
        // Floated, so that the button keeps its place on the line of the link while the form opens over the whole width.
        <div className="flow-root">
          <ActionForm action={removeTeacherRowAction} className="float-right">
            <Hidden of={named} />
            <ConfirmSubmit variant="ghost" size="sm" confirm={t(confirmed ? "teacherHistory.removeConfirmedAsk" : "teacherHistory.removeAsk")}>
              {t("teacherHistory.remove")}
            </ConfirmSubmit>
          </ActionForm>
          <Fold label={t("teacherHistory.change")}>
            {confirmed ? <p className="mb-2 text-warn">{t("teacherHistory.changeConfirmed")}</p> : null}
            {edit}
          </Fold>
        </div>
      ) : null}
      {h.mayDecide ? (
        <div className="flex flex-wrap items-start gap-4">
          {confirmed ? null : (
            <ActionForm action={decideTeacherRowAction}>
              <Hidden of={{ ...named, confirm: "1" }} />
              <Button type="submit" size="sm">{t("teacherHistory.confirm")}</Button>
            </ActionForm>
          )}
          <Fold label={t("teacherHistory.sendBack")}>
            <ActionForm action={decideTeacherRowAction} className="space-y-2">
              <Hidden of={{ ...named, confirm: "0" }} />
              <TextField name="reason" required minLength={4} maxLength={400} label={t("teacherHistory.reasonField")} hint={t("teacherHistory.reasonHint")} />
              <Button type="submit" size="sm" variant="secondary">{t("teacherHistory.sendBack")}</Button>
            </ActionForm>
          </Fold>
        </div>
      ) : null}
    </li>
  );
}
const Hidden = ({ of }: { of: Record<string, string | undefined> }) => <>{Object.entries(of).map(([k, v]) => (v === undefined ? null : <input key={k} type="hidden" name={k} value={v} />))}</>;
const GRID = "grid gap-3 sm:grid-cols-3";
const Save = ({ t }: { t: Translate }) => (
  <div className="sm:col-span-3">
    <Button type="submit" size="sm">{t("teacherHistory.save")}</Button>
  </div>
);

function DegreeForm({ t, d }: { t: Translate; d?: TeacherDegreeView }) {
  return (
    <ActionForm action={saveTeacherDegreeAction} className={GRID}>
      <Hidden of={{ id: d?.id, version: d?.version }} />
      <SelectField name="level" required label={t("teacherHistory.levelField")} defaultValue={d?.level ?? ""}>
        {d ? null : <option value="">{t("collegeOffice.choose")}</option>}
        {FACULTY_QUALIFICATIONS.map((k) => (
          <option key={k} value={k}>{keyed(t)(`iqac.qualification.${k}`)}</option>
        ))}
      </SelectField>
      <TextField name="title" required maxLength={160} label={t("teacherHistory.titleField")} defaultValue={d?.title ?? ""} />
      <TextField name="subject" maxLength={120} label={t("teacherHistory.subjectField")} defaultValue={d?.subject ?? ""} />
      <TextField name="university" required maxLength={160} label={t("teacherHistory.universityField")} defaultValue={d?.university ?? ""} />
      <TextField name="year" type="number" required min={1940} max={2100} label={t("teacherHistory.yearField")} defaultValue={d?.year ?? ""} />
      <TextField name="division" maxLength={60} label={t("teacherHistory.divisionField")} defaultValue={d?.division ?? ""} />
      <Save t={t} />
    </ActionForm>
  );
}
function Days({ t, p }: { t: Translate; p?: TeacherPostView }) {
  return (
    <>
      <DateField name="fromKey" required label={t("teacherHistory.fromField")} defaultValue={p?.fromKey ?? ""} />
      <DateField name="toKey" label={t("teacherHistory.toField")} hint={t("teacherHistory.toHint")} defaultValue={p?.toKey ?? ""} />
    </>
  );
}
function PostForm({ t, p }: { t: Translate; p?: TeacherPostView }) {
  return (
    <ActionForm action={saveTeacherPostAction} className={GRID}>
      <Hidden of={{ id: p?.id, version: p?.version }} />
      <SelectField name="kind" required label={t("teacherHistory.kindField")} defaultValue={p?.kind ?? ""}>
        {p ? null : <option value="">{t("collegeOffice.choose")}</option>}
        {TEACHER_POST_KINDS.filter((k) => k !== "HERE").map((k) => (
          <option key={k} value={k}>{t(`teacherHistory.kind.${k}`)}</option>
        ))}
      </SelectField>
      <TextField name="post" required maxLength={120} label={t("teacherHistory.postField")} defaultValue={p?.post ?? ""} />
      <TextField name="employer" required maxLength={160} label={t("teacherHistory.employerField")} defaultValue={p?.employer ?? ""} />
      <Days t={t} p={p} />
      <Save t={t} />
    </ActionForm>
  );
}
function RankForm({ t, p }: { t: Translate; p?: TeacherPostView }) {
  return (
    <ActionForm action={saveTeacherPostAction} className={GRID}>
      <Hidden of={{ id: p?.id, version: p?.version, kind: "HERE" }} />
      <SelectField name="post" required label={t("teacherHistory.rankField")} defaultValue={p?.post ?? ""}>
        {p ? null : <option value="">{t("collegeOffice.choose")}</option>}
        {FACULTY_DESIGNATIONS.map((k) => (
          <option key={k} value={k}>{keyed(t)(`iqac.designation.${k}`)}</option>
        ))}
      </SelectField>
      <Days t={t} p={p} />
      <Save t={t} />
    </ActionForm>
  );
}

function Teaches({ t, h }: { t: Translate; h: TeacherHistory }) {
  const said = [h.subjects.length ? h.subjects.join(", ") : t("teacherHistory.noSubjects"), ...h.eligibility.map((e) => [`${e.test}: ${e.subject}`, e.year].filter(Boolean).join(", "))];
  return (
    <section className="space-y-2 border-t border-border pt-3">
      <h3 className="font-semibold text-fg">{t("teacherHistory.teachesTitle")}</h3>
      {h.mayWriteTeaches ? (
        <ActionForm action={saveTeachesAction} className={GRID}>
          <Hidden of={{ membershipId: h.membershipId, version: h.teachesVersion }} />
          <div className="sm:col-span-3">
            <TextAreaField name="subjects" rows={3} maxLength={4000} label={t("teacherHistory.subjectsField")} hint={t("teacherHistory.subjectsHint")} defaultValue={h.subjects.join("\n")} />
          </div>
          {[...h.eligibility, ...Array.from({ length: MORE_TESTS }, () => null)].slice(0, 8).map((e, i) => (
            <div key={i} className="contents">
              <SelectField name={`test.${i}`} label={t("teacherHistory.testField")} defaultValue={e?.test ?? ""}>
                <option value="">{t("teacherHistory.testNone")}</option>
                {ELIGIBILITY_TESTS.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </SelectField>
              <TextField name={`subject.${i}`} maxLength={120} label={t("teacherHistory.testSubject")} defaultValue={e?.subject ?? ""} />
              <TextField name={`year.${i}`} type="number" min={1940} max={2100} label={t("teacherHistory.testYear")} defaultValue={e?.year ?? ""} />
            </div>
          ))}
          <p className="text-xs leading-relaxed text-fg-muted sm:col-span-3">{t(h.mayWrite ? "teacherHistory.teachesHintOwn" : "teacherHistory.teachesHint")}</p>
          <div className="sm:col-span-3">
            <Button type="submit" size="sm" variant="secondary">{t("teacherHistory.teachesSave")}</Button>
          </div>
        </ActionForm>
      ) : (
        <>
          {said.map((line) => (
            <p key={line}>{line}</p>
          ))}
          {h.hasRecord ? null : <p className="text-fg-muted">{t("teacherHistory.refuseNoRecord")}</p>}
        </>
      )}
    </section>
  );
}
