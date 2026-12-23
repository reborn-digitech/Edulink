"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "@/lib/navigation";
import { ClockIcon, ImageIcon, PaperPlaneTiltIcon, XIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { submitPost } from "../actions";
import { ACTION_BODY_LIMIT_MB, ACTION_FILES_MAX_BYTES } from "@/lib/action-body-limit";
import { useLocale, useT } from "@/lib/i18n";
import { FontSelect } from "@/components/font-select";
import type { FontKey } from "@/lib/fonts";
import { POSTABLE_CATEGORIES, type PostCategory, type Role } from "@/lib/constants";
import { CATEGORY_KEYS } from "../categories";
import { fieldClass } from "@/components/ui/field-class";
// meta-posting (16 Oct 2026)
import Link from "next/link";
import type { ComposerSocial } from "@/lib/social";
// end meta-posting

/**
 * Mirror MAX_UPLOAD_BYTES / MAX_VIDEO_BYTES in storage.ts. Duplicated rather
 * than imported because storage.ts is `server-only` and importing it here is a
 * build error, not a type error. The server is the one that enforces these; the
 * copies exist so a child is told before sending a hundred megabytes, not after.
 */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

/**
 * What the files of one post may add up to from the web (TA-134): they travel inside the server action, which Next
 * refuses above its body limit before the action runs, with nothing said about size. The phone sends through the
 * upload door and is not bound by it.
 */
const MAX_POST_FILES_BYTES = ACTION_FILES_MAX_BYTES;

/** Matches the `.max(10)` on `postSchema.media`, which is what actually enforces it. */
const MAX_PICTURES = 10;

const TARGET_GROUP_KEY = { PROGRAMME: "collegeHub.groupProgramme", DEPARTMENT: "collegeHub.groupDepartment", DIVISION: "collegeHub.groupDivision", BATCH: "collegeHub.groupBatch" } as const;

export function ComposeForm({
  classes,
  grades,
  targets = [],
  role,
  allowSchoolWide,
  className,
  initialTitle,
  initialTags,
  initialCategory,
  social = null,
}: {
  classes: { id: string; name: string }[];
  grades: string[];
  /** A college's programmes, departments, divisions and batches a staff notice may be narrowed to (4 Oct 2026). */
  targets?: { value: string; label: string; group: "PROGRAMME" | "DEPARTMENT" | "DIVISION" | "BATCH" }[];
  role: Role;
  allowSchoolWide: boolean;
  className?: string;
  /** From a "Post a wish" link: the title written, the tag on, the category chosen. */
  initialTitle?: string;
  initialTags?: string[];
  initialCategory?: PostCategory;
  /** meta-posting (16 Oct 2026): the school's Facebook Page and Instagram account, for the ADMIN's school-wide post; null offers nothing. */
  social?: ComposerSocial | null;
}) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const [scope, setScope] = useState<"CLASS" | "SCHOOL">(
    classes.length > 0 ? "CLASS" : "SCHOOL",
  );
  // Deliberately unset until chosen — every post carries one of the five, and
  // an unnoticed default would put half the school's life under "Updates".
  const [category, setCategory] = useState<PostCategory | "">(initialCategory ?? "");
  const [font, setFont] = useState<FontKey>("default");
  const locale = useLocale();
  const [classId, setClassId] = useState(classes[0]?.id ?? "");
  const [audience, setAudience] = useState<"ALL" | "PARENTS" | "TEACHERS" | "STUDENTS">("ALL");
  const [audienceGrade, setAudienceGrade] = useState("");
  const [audienceTarget, setAudienceTarget] = useState("");
  const [requiresAck, setRequiresAck] = useState(false);
  // A permission slip (5 Oct 2026): the yes-or-no each child's family answers, and the last day to answer.
  const [slip, setSlip] = useState(false);
  const [consentQuestion, setConsentQuestion] = useState("");
  const [consentBy, setConsentBy] = useState("");
  const [title, setTitle] = useState(initialTitle ?? "");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState<string[]>(initialTags ?? []);
  const [tagDraft, setTagDraft] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  // meta-posting (16 Oct 2026): "Also post to Facebook / Instagram" and the consent tick for the people pictured.
  const [toFacebook, setToFacebook] = useState(false);
  const [toInstagram, setToInstagram] = useState(false);
  const [socialConsent, setSocialConsent] = useState(false);

  /**
   * One entry per picture, each carrying its own alt text and its own preview.
   *
   * Alt text is per-image because it describes THAT image; a single shared
   * caption read out for four photographs tells a child who cannot see them
   * nothing about any of them. Validation has always required one per item.
   *
   * The preview is a blob URL the browser holds until it is revoked, so it is
   * created when the picture is added and released when it goes.
   */
  const [pictures, setPictures] = useState<
    { file: File; alt: string; preview: string }[]
  >([]);
  const pickerRef = useRef<HTMLInputElement>(null);

  // A ref so the unmount cleanup below sees the CURRENT list rather than the
  // empty one it closed over on first render. Written from an effect, not
  // during render: a render React throws away must not move the ref.
  const picturesRef = useRef(pictures);
  useEffect(() => {
    picturesRef.current = pictures;
  }, [pictures]);

  // Release every outstanding preview when the form goes away. Removal revokes
  // its own; this catches navigating away mid-compose.
  useEffect(() => {
    return () => {
      for (const picture of picturesRef.current) URL.revokeObjectURL(picture.preview);
    };
  }, []);

  // meta-posting (16 Oct 2026): offered only to the ADMIN, on a school-wide post that is not a staff-only notice.
  const socialOn = Boolean(social) && role === "ADMIN" && scope === "SCHOOL" && audience !== "TEACHERS";
  const hasImage = pictures.some((p) => p.file.type.startsWith("image/"));

  function choosePictures(chosen: FileList | null) {
    if (!chosen) return;
    const incoming = Array.from(chosen);

    const room = MAX_PICTURES - pictures.length;
    if (incoming.length > room) {
      setErrors((e) => ({
        ...e,
        image:
          room === 0
            ? t("bulletin.alreadyMax", { max: MAX_PICTURES })
            : room === 1
              ? t("bulletin.roomForOne")
              : t("bulletin.roomForMany", { count: room }),
      }));
      return;
    }

    // All checks are re-done on the server, which sniffs the actual bytes
    // rather than trusting `file.type`. Doing them here too just means a child
    // is told immediately instead of after a 100 MB upload. (§6)
    const wrongType = incoming.find(
      (f) => !f.type.startsWith("image/") && !f.type.startsWith("video/"),
    );
    if (wrongType) {
      setErrors((e) => ({ ...e, image: t("bulletin.notMedia", { name: wrongType.name }) }));
      return;
    }
    const tooBig = incoming.find((f) =>
      f.type.startsWith("video/") ? f.size > MAX_VIDEO_BYTES : f.size > MAX_IMAGE_BYTES,
    );
    if (tooBig) {
      setErrors((e) => ({
        ...e,
        image: tooBig.type.startsWith("video/")
          ? t("bulletin.videoTooBig", { name: tooBig.name })
          : t("bulletin.pictureTooBig", { name: tooBig.name }),
      }));
      return;
    }

    const total = [...pictures.map((p) => p.file), ...incoming].reduce((sum, f) => sum + f.size, 0);
    if (total > MAX_POST_FILES_BYTES) {
      setErrors((e) => ({ ...e, image: t("bulletin.postFilesTooBig", { size: ACTION_BODY_LIMIT_MB }) }));
      if (pickerRef.current) pickerRef.current.value = "";
      return;
    }

    setErrors((e) => ({ ...e, image: "" }));
    setPictures((current) => [
      ...current,
      ...incoming.map((file) => ({ file, alt: "", preview: URL.createObjectURL(file) })),
    ]);
    // Without this, picking the same file again fires no change event at all.
    if (pickerRef.current) pickerRef.current.value = "";
  }

  function describePicture(index: number, alt: string) {
    setPictures((current) => current.map((p, i) => (i === index ? { ...p, alt } : p)));
  }

  function removePicture(index: number) {
    setPictures((current) => {
      const going = current[index];
      if (going) URL.revokeObjectURL(going.preview);
      return current.filter((_, i) => i !== index);
    });
    setErrors((e) => ({ ...e, image: "", alt: "" }));
    if (pickerRef.current) pickerRef.current.value = "";
  }

  function addTag() {
    const value = tagDraft.trim().replace(/^#/, "").slice(0, 30);
    if (!value) return;
    if (tags.some((t) => t.toLowerCase() === value.toLowerCase())) {
      setTagDraft("");
      return;
    }
    if (tags.length >= 8) return;
    setTags((current) => [...current, value]);
    setTagDraft("");
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (title.trim().length < 2) next.title = t("bulletin.giveTitle");
    if (!category) next.category = t("bulletin.chooseCategory");
    if (scope === "CLASS" && !classId) next.classId = t("bulletin.chooseClass");
    // A picture nobody can hear is a picture some children cannot read at all.
    // Reported per picture, so it is obvious WHICH one is missing its words.
    pictures.forEach((picture, index) => {
      if (!picture.alt.trim()) {
        next[`alt-${index}`] = t("bulletin.describeThisPicture");
      }
    });
    // meta-posting (16 Oct 2026): the server checks again (checkSocialAsk); this only says it before the upload.
    if (socialOn && (toFacebook || toInstagram)) {
      if (toInstagram && !hasImage) next.social = t("social.refuseNoPicture");
      else if (pictures.length > 0 && !socialConsent) next.social = t("social.refuseConsent");
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    startTransition(async () => {
      // FormData, not an object: the file goes with the post in one request, and
      // the server mints the fileId. The client never names one. (§6)
      const payload = new FormData();
      payload.set("scope", scope);
      payload.set("category", category);
      payload.set("font", font);
      payload.set("classId", scope === "CLASS" ? classId : "");
      payload.set("audience", scope === "SCHOOL" ? audience : "ALL");
      payload.set("audienceGrade", scope === "SCHOOL" && audience !== "TEACHERS" ? audienceGrade : "");
      payload.set("audienceTarget", scope === "SCHOOL" && audience !== "TEACHERS" ? audienceTarget : "");
      payload.set("requiresAck", requiresAck || slip ? "on" : "");
      const asking = slip && !(scope === "SCHOOL" && audience === "TEACHERS");
      payload.set("consentQuestion", asking ? consentQuestion.trim() : "");
      payload.set("consentBy", asking ? consentBy : "");
      payload.set("title", title.trim());
      payload.set("body", body.trim());
      for (const tag of tags) payload.append("tags", tag);
      // Files and their alt text go in as two lists in the SAME order, and the
      // server zips them back together. FormData keeps insertion order per key,
      // so appending them in lockstep here is what keeps the pairing true.
      for (const picture of pictures) {
        payload.append("images", picture.file);
        payload.append("alts", picture.alt.trim());
      }
      // meta-posting (16 Oct 2026)
      if (socialOn) {
        payload.set("socialFacebook", toFacebook ? "on" : "");
        payload.set("socialInstagram", toInstagram && social?.instagram ? "on" : "");
        payload.set("socialConsent", socialConsent ? "on" : "");
      }

      const result = await submitPost(payload);

      if (!result.ok) {
        setErrors(result.errors);
        toast({
          tone: "danger",
          title: t("bulletin.couldNotPost"),
          description: result.errors._form ?? t("bulletin.checkHighlighted"),
        });
        return;
      }

      if (result.status === "PENDING") {
        toast({
          tone: "ok",
          title: t("bulletin.sentToTeacher"),
          description: t("bulletin.toldWhenChecked"),
          duration: 7000,
        });
        router.push("/bulletin?filter=mine");
      } else {
        toast({ tone: "ok", title: t("bulletin.posted") });
        // meta-posting (16 Oct 2026): the post is up; its copies for Meta are queued, or could not be.
        if (result.socialError) toast({ tone: "danger", title: result.socialError, duration: 9000 });
        else if (socialOn && (toFacebook || toInstagram) && result.postId) {
          toast({ tone: "ok", title: t("social.queuedToast") });
          router.push(`/bulletin/${result.postId}`);
          router.refresh();
          return;
        }
        router.push("/bulletin");
      }
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className={cn("space-y-5", className)} noValidate>
      {errors._form && (
        <p
          role="alert"
          className="rounded-[var(--radius-md)] border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger"
        >
          {errors._form}
        </p>
      )}

      {(classes.length > 0 || allowSchoolWide) && (
        <fieldset>
          <legend className="text-sm font-medium text-fg">{t("bulletin.whoSees")}</legend>
          <div
            role="radiogroup"
            aria-label={t("bulletin.whoSees")}
            className="mt-2 flex gap-1 rounded-[var(--radius-md)] bg-surface-muted p-1"
          >
            {classes.length > 0 && (
              <button
                type="button"
                role="radio"
                aria-checked={scope === "CLASS"}
                onClick={() => setScope("CLASS")}
                className={cn(
                  "min-h-11 flex-1 rounded-[var(--radius-sm)] px-3 text-sm font-medium",
                  scope === "CLASS" ? "bg-surface text-fg shadow-sm" : "text-fg-muted",
                )}
              >
                {t("bulletin.oneClass")}
              </button>
            )}
            {allowSchoolWide && (
              <button
                type="button"
                role="radio"
                aria-checked={scope === "SCHOOL"}
                onClick={() => setScope("SCHOOL")}
                className={cn(
                  "min-h-11 flex-1 rounded-[var(--radius-sm)] px-3 text-sm font-medium",
                  scope === "SCHOOL" ? "bg-surface text-fg shadow-sm" : "text-fg-muted",
                )}
              >
                {t("bulletin.wholeSchool")}
              </button>
            )}
          </div>
        </fieldset>
      )}

      <FontSelect value={font} locale={locale} onChange={setFont} testId="post-font" />

      <SelectField
        label={t("bulletin.categoryLabel")}
        required
        value={category}
        error={errors.category}
        onChange={(e) => setCategory(e.target.value as PostCategory | "")}
        hint={category ? t(CATEGORY_KEYS[category].hint) : t("bulletin.categoryIntro")}
      >
        <option value="" disabled>
          {t("bulletin.chooseCategory")}
        </option>
        {POSTABLE_CATEGORIES.map((key) => (
          <option key={key} value={key}>
            {t(CATEGORY_KEYS[key].name)}
          </option>
        ))}
      </SelectField>

      {scope === "CLASS" && classes.length > 0 && (
        <SelectField
          label={t("bulletin.classField")}
          required
          value={classId}
          error={errors.classId}
          onChange={(e) => setClassId(e.target.value)}
        >
          {classes.map((klass) => (
            <option key={klass.id} value={klass.id}>
              {klass.name}
            </option>
          ))}
        </SelectField>
      )}

      {/* A school-wide notice can be aimed: "Grade 5 parents" instead of
          everyone-or-nothing. Staff only — a student post is for everyone. */}
      {role !== "STUDENT" && scope === "SCHOOL" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={t("bulletin.audienceLabel")}
            value={audience}
            onChange={(e) => setAudience(e.target.value as typeof audience)}
          >
            <option value="ALL">{t("bulletin.audienceAll")}</option>
            <option value="PARENTS">{t("bulletin.audienceParents")}</option>
            <option value="STUDENTS">{t("bulletin.audienceStudents")}</option>
            <option value="TEACHERS">{t("bulletin.audienceTeachers")}</option>
          </SelectField>
          {audience !== "TEACHERS" && grades.length > 0 && (
            <SelectField
              label={t("bulletin.audienceGradeLabel")}
              value={audienceGrade}
              onChange={(e) => setAudienceGrade(e.target.value)}
            >
              <option value="">{t("bulletin.audienceGradeAny")}</option>
              {grades.map((grade) => (
                <option key={grade} value={grade}>
                  {t("bulletin.audienceGradeN", { n: grade })}
                </option>
              ))}
            </SelectField>
          )}
          {audience !== "TEACHERS" && targets.length > 0 && (
            <SelectField
              label={t("collegeHub.targetLabel")}
              value={audienceTarget}
              onChange={(e) => setAudienceTarget(e.target.value)}
            >
              <option value="">{t("collegeHub.targetAny")}</option>
              {(["PROGRAMME", "DEPARTMENT", "DIVISION", "BATCH"] as const).map((group) =>
                targets.some((x) => x.group === group) ? (
                  <optgroup key={group} label={t(TARGET_GROUP_KEY[group])}>
                    {targets.filter((x) => x.group === group).map((x) => (
                      <option key={x.value} value={x.value}>
                        {x.label}
                      </option>
                    ))}
                  </optgroup>
                ) : null,
              )}
            </SelectField>
          )}
        </div>
      )}

      {role !== "STUDENT" && (
        <label className="flex items-start gap-3 rounded-[var(--radius-md)] border border-border bg-surface p-3.5">
          <input
            type="checkbox"
            checked={requiresAck}
            onChange={(e) => setRequiresAck(e.target.checked)}
            className="mt-0.5 size-4 accent-[var(--accent)]"
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium text-fg">{t("bulletin.requireAckLabel")}</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-fg-muted">
              {t("bulletin.requireAckHint")}
            </span>
          </span>
        </label>
      )}

      {role !== "STUDENT" && !(scope === "SCHOOL" && audience === "TEACHERS") && (
        <div className="space-y-3 rounded-[var(--radius-md)] border border-border bg-surface p-3.5">
          <label className="flex items-start gap-3">
            <input type="checkbox" checked={slip} onChange={(e) => setSlip(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-fg">{t("collegeDesks.slipLabel")}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-fg-muted">{t("collegeDesks.slipHint")}</span>
            </span>
          </label>
          {slip ? (
            <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <TextField label={t("collegeDesks.slipQuestion")} value={consentQuestion} onChange={(e) => setConsentQuestion(e.target.value)} required minLength={3} maxLength={300} />
              <DateField label={t("collegeDesks.slipBy")} value={consentBy} onChange={(e) => setConsentBy(e.target.value)} />
            </div>
          ) : null}
        </div>
      )}

      <TextField
        label={t("bulletin.titleField")}
        required
        autoFocus
        placeholder={
          role === "STUDENT"
            ? t("bulletin.titlePlaceholderStudent")
            : t("bulletin.titlePlaceholderStaff")
        }
        value={title}
        error={errors.title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={200}
      />

      <div>
        <label htmlFor="post-body" className="block text-sm font-medium text-fg">
          {t("bulletin.bodyLabel")}
        </label>
        <textarea
          id="post-body"
          value={body}
          onChange={(e) => setBody(e.target.value.slice(0, 20_000))}
          rows={6}
          placeholder={
            role === "STUDENT"
              ? t("bulletin.bodyPlaceholderStudent")
              : t("bulletin.bodyPlaceholderStaff")
          }
          className={fieldClass("mt-1.5 resize-y leading-relaxed")}
        />
      </div>

      <div>
        <span className="block text-sm font-medium text-fg">{t("bulletin.pictures")}</span>

        {pictures.length > 0 && (
          <ul className="mt-1.5 space-y-3">
            {pictures.map((picture, index) => (
              <li
                key={picture.preview}
                className="space-y-3 rounded-[var(--radius-md)] border border-border bg-surface p-3"
              >
                <div className="flex items-start gap-3">
                  {/* Local blob preview — nothing has been uploaded yet. */}
                  {picture.file.type.startsWith("video/") ? (
                    <video
                      src={picture.preview}
                      muted
                      playsInline
                      preload="metadata"
                      className="size-20 shrink-0 rounded-[var(--radius-sm)] bg-black object-cover"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={picture.preview}
                      alt=""
                      className="size-20 shrink-0 rounded-[var(--radius-sm)] object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-fg">{picture.file.name}</p>
                    <p className="text-xs text-fg-muted">
                      {(picture.file.size / 1024 / 1024).toFixed(1)} MB
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => removePicture(index)}
                  >
                    {t("common.remove")}
                  </Button>
                </div>

                <TextField
                  label={
                    pictures.length === 1
                      ? t("bulletin.describeOne")
                      : t("bulletin.describeN", { n: index + 1 })
                  }
                  required
                  value={picture.alt}
                  error={errors[`alt-${index}`]}
                  onChange={(e) => describePicture(index, e.target.value)}
                  maxLength={300}
                  placeholder={t("bulletin.altPlaceholder")}
                  hint={t("bulletin.altHint")}
                />
              </li>
            ))}
          </ul>
        )}

        {pictures.length < MAX_PICTURES && (
          <>
            {/* The input is this picker's only keyboard stop, so it comes first and the label shows its focus
                (peer-focus-visible): focus-within never fired on a label the input was only beside (TA-506). */}
            <input
              ref={pickerRef}
              id="post-image"
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
              className="peer sr-only"
              aria-describedby={errors.image ? "post-image-error" : undefined}
              onChange={(e) => choosePictures(e.target.files)}
            />
            <label
              htmlFor="post-image"
              className="mt-1.5 flex min-h-24 cursor-pointer items-center justify-center gap-2 rounded-[var(--radius-md)] border border-dashed border-border bg-surface p-4 text-sm font-medium text-fg-muted hover:border-accent hover:text-accent-strong peer-focus-visible:border-accent peer-focus-visible:text-accent-strong peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-strong peer-focus-visible:outline-solid"
            >
              <ImageIcon weight="duotone" className="size-5" />
              {pictures.length === 0 ? t("bulletin.addPicture") : t("bulletin.addAnother")}
            </label>
          </>
        )}

        {errors.image && (
          <p id="post-image-error" role="alert" className="mt-1 text-xs font-medium text-danger">
            {errors.image}
          </p>
        )}
        <p className="mt-1 text-xs text-fg-muted">
          {/* TA-137: what the web can send (the files travel inside the action, under its body limit); the phone's hint names a video's 100 MB. */}
          {t("bulletin.picturesHintWeb", { max: MAX_PICTURES, size: ACTION_BODY_LIMIT_MB })}
        </p>
      </div>

      <div>
        <label htmlFor="post-tag" className="block text-sm font-medium text-fg">
          {t("bulletin.tags")}
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="post-tag"
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                addTag();
              }
            }}
            placeholder={t("bulletin.tagPlaceholder")}
            className={fieldClass("w-auto flex-1")}
          />
          <Button type="button" variant="secondary" onClick={addTag}>
            {t("common.add")}
          </Button>
        </div>
        {tags.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <li key={tag}>
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-1 pl-3 pr-1 text-xs font-semibold text-accent-strong">
                  #{tag}
                  <button
                    type="button"
                    onClick={() => setTags((c) => c.filter((t) => t !== tag))}
                    aria-label={t("bulletin.removeTag", { tag })}
                    className="grid size-6 place-items-center rounded-full hover:bg-surface/60"
                  >
                    <XIcon weight="bold" className="size-3" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1 text-xs text-fg-muted">{t("bulletin.tagsHint")}</p>
      </div>

      {/* meta-posting (16 Oct 2026): a copy to the school's Facebook Page and Instagram account. */}
      {socialOn && social ? (
        <fieldset className="space-y-3 rounded-[var(--radius-md)] border border-border bg-surface p-3.5" data-testid="post-social">
          <legend className="px-1 text-sm font-medium text-fg">{t("social.composerLegend")}</legend>
          {social.needsReconnect ? (
            <p role="status" className="text-sm text-danger" data-testid="post-social-reconnect">
              {t("social.composerReconnect")}{" "}
              <Link href="/admin/settings/social" className="font-semibold underline underline-offset-4">
                {t("social.reconnect")}
              </Link>
            </p>
          ) : (
            <>
              <label className="flex items-start gap-3">
                <input type="checkbox" checked={toFacebook} onChange={(e) => setToFacebook(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" data-testid="post-social-facebook" />
                <span className="min-w-0 text-sm font-medium text-fg">{t("social.alsoFacebook", { page: social.pageName })}</span>
              </label>
              {social.instagram ? (
                <label className="flex items-start gap-3">
                  <input type="checkbox" checked={toInstagram && hasImage} disabled={!hasImage} onChange={(e) => setToInstagram(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" data-testid="post-social-instagram" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-fg">{t("social.alsoInstagram", { username: social.igUsername ?? "" })}</span>
                    {!hasImage ? <span className="mt-0.5 block text-xs text-fg-muted">{t("social.instagramNeedsPicture")}</span> : null}
                  </span>
                </label>
              ) : null}
              {toFacebook || (toInstagram && hasImage) ? (
                <>
                  <p className="text-xs leading-relaxed text-fg-muted">{t("social.leavesPlatform")}</p>
                  {pictures.length > 0 ? (
                    <label className="flex items-start gap-3">
                      <input type="checkbox" checked={socialConsent} onChange={(e) => setSocialConsent(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" data-testid="post-social-consent" />
                      <span className="min-w-0 text-sm font-medium text-fg">{t("social.consentLabel")}</span>
                    </label>
                  ) : null}
                </>
              ) : null}
            </>
          )}
          {errors.social ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {errors.social}
            </p>
          ) : null}
        </fieldset>
      ) : null}
      {/* end meta-posting */}

      {/* The rule, restated right where they press the button. */}
      {role === "STUDENT" && (
        <p className="flex items-start gap-2 rounded-[var(--radius-md)] bg-surface-muted p-3.5 text-xs leading-relaxed text-fg-muted">
          <ClockIcon weight="fill" className="mt-0.5 size-4 shrink-0 text-accent" />
          <span>{t("bulletin.studentRule")}</span>
        </p>
      )}

      <Button
        type="submit"
        block
        size="lg"
        loading={pending}
        icon={<PaperPlaneTiltIcon weight="bold" />}
      >
        {pending ? t("common.sending") : role === "STUDENT" ? t("bulletin.sendToTeacher") : t("bulletin.postIt")}
      </Button>
    </form>
  );
}
