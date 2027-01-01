"use server";

import { ELIGIBILITY_TESTS, teacherDegreeSaveSchema, teacherHistoryDecideSchema, teacherHistorySaveSchema, teacherPostSaveSchema, teacherTeachesSaveSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { decideTeacherRow, saveTeacherHistory } from "@/lib/teacher-history";
import { removeMyPublicPhoto, setMyPublicPhoto, setMyPublicProfile } from "@/lib/faculty-profile";
import { AccessError, RuleRefusal } from "@/lib/access-error";
import { answerForm } from "@/lib/form-action";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { getT } from "@/lib/i18n/server";
import type { FormState } from "@/lib/form-state";

/** My public page's one form (5 Oct 2026): publish, refresh or take down; answers in place on /faculty/profile (A3-journeys-27). */
export async function setPublicProfileAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(
    previous,
    formData,
    async () => {
      await setMyPublicProfile(await requireApiUser(), String(formData.get("publish") ?? "") === "1");
      return "collegeDesks.profileSaved";
    },
    { revalidate: ["/faculty/profile"] },
  );
}

/**
 * My public photo (website-three, 17 Oct 2026): a picture of me with my own consent tick, for the college website's
 * Faculty page and the public faculty page while the website is live; or removed. Answers in place on /faculty/profile.
 */
export async function setPublicPhotoAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(
    previous,
    formData,
    async () => {
      const file = formData.get("photo");
      if (!(file instanceof File) || file.size === 0) throw new AccessError("refusal.fileEmpty");
      const done = await setMyPublicPhoto(await requireApiUser(), file, formData.get("consent") === "on");
      if (!done.ok) throw new AccessError(done.errorKey, "FORBIDDEN", done.vars);
      return "facultyPhoto.saved";
    },
    { revalidate: ["/faculty/profile"] },
  );
}

export async function removePublicPhotoAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(
    previous,
    formData,
    async () => {
      await removeMyPublicPhoto(await requireApiUser());
      return "facultyPhoto.removed";
    },
    { revalidate: ["/faculty/profile"] },
  );
}

/* A teacher's degrees, posts and ranks (lib/teacher-history.ts), on this page and on the office's faculty records. */

const HISTORY_PAGES = ["/faculty/profile", "/admin/faculty-records"];
const said = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
/** The row that stands, or nothing for a new one. */
const standing = (form: FormData) => (said(form, "id") ? { id: said(form, "id"), version: said(form, "version") } : {});

export async function saveTeacherDegreeAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const degree = teacherDegreeSaveSchema.parse({ ...standing(form), level: said(form, "level"), title: said(form, "title"), subject: said(form, "subject"), university: said(form, "university"), year: Number(said(form, "year")), division: said(form, "division") || null });
      await saveTeacherHistory(await requireApiUser(), { degree });
      return "teacherHistory.saved";
    },
    { revalidate: HISTORY_PAGES },
  );
}

export async function saveTeacherPostAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const post = teacherPostSaveSchema.parse({ ...standing(form), kind: said(form, "kind"), employer: said(form, "employer"), post: said(form, "post"), fromKey: said(form, "fromKey"), toKey: said(form, "toKey") || null });
      await saveTeacherHistory(await requireApiUser(), { post });
      return "teacherHistory.saved";
    },
    { revalidate: HISTORY_PAGES },
  );
}

export async function removeTeacherRowAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await saveTeacherHistory(await requireApiUser(), teacherHistorySaveSchema.parse({ remove: { what: said(form, "what"), id: said(form, "id"), version: said(form, "version") } }));
      return "teacherHistory.removed";
    },
    { revalidate: HISTORY_PAGES },
  );
}

export async function decideTeacherRowAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const input = teacherHistoryDecideSchema.parse({ what: said(form, "what"), id: said(form, "id"), version: said(form, "version"), confirm: said(form, "confirm") === "1", reason: said(form, "reason") });
      const { less } = await decideTeacherRow(await requireApiUser(), input);
      if (!less) return input.confirm ? "teacherHistory.confirmed" : "teacherHistory.returned";
      // The record says less than before: that stays on the page, as a return made now would print it.
      const t = await getT();
      const says = (r: typeof less.was) => [t(`iqac.qualification.${r.highestQualification}` as TranslationKey), t("teacherHistory.years", { n: r.experienceBeforeYears })].join(" · ");
      return { key: "teacherHistory.confirmed", note: { key: "teacherHistory.confirmedLess", vars: { was: says(less.was), now: says(less.now) } } };
    },
    { revalidate: HISTORY_PAGES },
  );
}

export async function saveTeachesAction(previous: FormState, form: FormData): Promise<FormState> {
  // The lines of the form that say something, and which line each was: a refusal names its box.
  const lines = [...form.keys()].flatMap((k) => (/^test\.\d+$/.test(k) ? [k.slice(5)] : [])).map((n) => ({ n, test: said(form, `test.${n}`), subject: said(form, `subject.${n}`), year: said(form, `year.${n}`) })).filter((l) => l.test || l.subject || l.year);
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const nameless = lines.find((l) => !(ELIGIBILITY_TESTS as readonly string[]).includes(l.test));
      if (nameless) throw new RuleRefusal("teacherHistory.refuseNoTest", 422, undefined, `test.${nameless.n}`);
      const teaches = teacherTeachesSaveSchema.parse({
        // A teacher writes their own, whatever the page sent.
        ...(ctx.role === "ADMIN" ? { membershipId: said(form, "membershipId") } : {}),
        version: said(form, "version"),
        subjects: said(form, "subjects").split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
        eligibility: lines.map(({ test, subject, year }) => ({ test, subject, ...(year ? { year: Number(year) } : {}) })),
      });
      await saveTeacherHistory(ctx, { teaches });
      return "teacherHistory.teachesSaved";
    },
    { revalidate: HISTORY_PAGES, fields: Object.fromEntries(lines.flatMap((l, i) => ["subject", "year"].map((f) => [`eligibility.${i}.${f}`, `${f}.${l.n}`]))) },
  );
}
