"use server";

import { PIN_CODE } from "@edulink/contracts";
import { revalidatePath } from "next/cache";
import { getT } from "@/lib/i18n/server";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { db } from "@/lib/db";
import { requireApiRole, AccessError } from "@/lib/tenancy";
import { deleteStoredFile, storeFile, UploadError } from "@/lib/storage";
import { schoolDetailsSchema, fieldErrors, type FieldErrors } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { normaliseLocation } from "@/lib/places";
import { setNotifThresholds, AUTO_READ_RANGE, EXPIRE_RANGE } from "@/lib/notification-housekeeping";
import { LOGO_MAX_BYTES, removeSchoolLogo, setSchoolLogo } from "@/lib/school-logo";
import { setSchoolWeek } from "@/lib/substitutions";
import { setSelfReadAge, SELF_READ_AGE_RANGE } from "@/lib/self-read";

export type SettingsState = { ok: boolean; errors: FieldErrors };


export async function saveNotifThresholds(input: {
  autoReadDays: string;
  expireDays: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await requireApiRole("ADMIN");
    const parse = (v: string) => (v.trim() === "" ? null : Number(v));
    const result = await setNotifThresholds(ctx, { autoReadDays: parse(input.autoReadDays), expireDays: parse(input.expireDays) });
    if (!result.ok) {
      const t = await getT();
      return {
        ok: false,
        error: t(result.errorKey, {
          min: result.errorKey === "notif.autoReadOutOfRange" ? AUTO_READ_RANGE.min : EXPIRE_RANGE.min,
          max: result.errorKey === "notif.autoReadOutOfRange" ? AUTO_READ_RANGE.max : EXPIRE_RANGE.max,
        }),
      };
    }
    revalidatePath("/admin/settings");
    revalidatePath("/notifications");
    return { ok: true };
  } catch (error) {
    if (error instanceof AccessError) return { ok: false, error: (await getT())(error.key, error.vars) };
    throw error;
  }
}

export async function saveSchoolDetails(input: unknown): Promise<SettingsState> {
  let ctx;
  try {
    ctx = await requireApiRole("ADMIN");
  } catch (error) {
    if (error instanceof AccessError)
      return { ok: false, errors: { _form: (await getT())(error.key, error.vars) } };
    throw error;
  }

  const parsed = schoolDetailsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error, await getT()) };

  const d = parsed.data;
  // A state typed into the country box, or "india" in lower case, is saved
  // in the one shape the directory groups on. See lib/places.ts.
  const location = normaliseLocation(d);
  // An Indian school's PIN is six digits: it is printed on every paper and filed on every sheet.
  const pin = d.postalCode?.replace(/\s+/g, "") ?? "";
  if (pin && location.country === "India" && !PIN_CODE.test(pin)) {
    return { ok: false, errors: { postalCode: (await getT())("pupilRecord.pinSixDigits") } };
  }

  await db.school.update({
    where: { id: ctx.schoolId },
    data: {
      name: d.name,
      contactEmail: d.contactEmail,
      contactPhone: d.contactPhone || null,
      website: d.website || null,
      addressLine: d.addressLine || null,
      city: d.city || null,
      region: location.region,
      postalCode: (location.country === "India" ? pin : d.postalCode) || null,
      country: location.country,
      gradeLow: d.gradeLow || null,
      gradeHigh: d.gradeHigh || null,
      timezone: d.timezone,
      brandPrimary: d.brandPrimary || null,
    },
  });

  await audit({
    schoolId: ctx.schoolId,
    actorUserId: ctx.user.id,
    action: "school.settings.update",
    targetType: "School",
    targetId: ctx.schoolId,
    meta: { name: d.name, timezone: d.timezone, brand: d.brandPrimary || null },
  });

  revalidatePath("/admin/settings");
  revalidatePath("/admin");
  return { ok: true, errors: {} };
}

/**
 * ⚠ `errorKey` AND `error`, and the split is honest rather than untidy.
 *
 * `errorKey` is everything this file decides itself, returned as a key so the
 * form resolves it in the reader's language. `error` is the one case it cannot:
 * an `AccessError` from the tenancy layer, whose message is minted app-wide.
 */
export type LogoState = { ok: boolean; error?: string; logoPath?: string;
  errorKey?: TranslationKey;
  errorVars?: Record<string, string | number>;
};

/**
 * Replaces the school logo.
 *
 * Takes FormData rather than a typed object because a File cannot cross a server
 * action boundary any other way. The old file is deleted only AFTER the new row
 * is committed — the reverse order would leave the school with no logo if the
 * write failed.
 */
export async function uploadLogo(formData: FormData): Promise<LogoState> {
  let ctx;
  try {
    ctx = await requireApiRole("ADMIN");
  } catch (error) {
    if (error instanceof AccessError)
      return { ok: false, error: (await getT())(error.key, error.vars) };
    throw error;
  }

  const file = formData.get("logo");
  if (!(file instanceof File)) return { ok: false, errorKey: "settings.chooseImageFirst" };

  let storedFileId: string;
  try {
    const result = await storeFile(file, { maxBytes: LOGO_MAX_BYTES });
    if (result.kind !== "image") {
      await deleteStoredFile(result.fileId);
      return { ok: false, errorKey: "settings.mustBeImage" };
    }
    storedFileId = result.fileId;
  } catch (error) {
    // UploadError messages are written for the person uploading, so pass them
    // through rather than replacing them with something generic.
    if (error instanceof UploadError) return { ok: false, error: (await getT())(error.key === "refusal.fileTypeUnsupported" ? "settings.unreadable" : error.key, error.vars) };
    console.error("[uploadLogo]", error);
    return { ok: false, errorKey: "settings.couldNotSaveImage" };
  }

  // The row, the old file and the audit line are the library's, shared with the phone's upload.
  const saved = await setSchoolLogo(ctx, storedFileId);
  if (!saved.ok) return { ok: false, errorKey: saved.errorKey };

  revalidatePath("/admin/settings");
  revalidatePath("/admin");
  return { ok: true, logoPath: storedFileId };
}

export async function removeLogo(): Promise<LogoState> {
  try {
    const ctx = await requireApiRole("ADMIN");

    await removeSchoolLogo(ctx);

    revalidatePath("/admin/settings");
    revalidatePath("/admin");
    return { ok: true };
  } catch (error) {
    if (error instanceof AccessError)
      return { ok: false, error: (await getT())(error.key, error.vars) };
    console.error("[removeLogo]", error);
    return { ok: false, errorKey: "common.somethingWrong" };
  }
}

/**
 * The days the school teaches on. The library keeps the rule — at least one
 * day, Monday first — and counts the timetable lessons left on a day the
 * school no longer teaches, so the form can say how many to move.
 */
export async function saveTeachingWeek(days: number[]): Promise<{ ok: boolean; error?: string; orphanedSlots?: number }> {
  try {
    const ctx = await requireApiRole("ADMIN");
    const wanted = Array.isArray(days) ? days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
    if (wanted.length === 0) return { ok: false, error: (await getT())("substitutions.weekAtLeastOne") };
    const { orphanedSlots } = await setSchoolWeek(ctx, { days: wanted });
    revalidatePath("/admin/settings");
    revalidatePath("/admin/timetable");
    revalidatePath("/admin/substitutions");
    revalidatePath("/admin/staff-attendance");
    revalidatePath("/admin/calendar");
    return { ok: true, orphanedSlots };
  } catch (error) {
    if (error instanceof AccessError) return { ok: false, error: (await getT())(error.key, error.vars) };
    console.error("[saveTeachingWeek]", error);
    return { ok: false, error: (await getT())("common.tryAgain") };
  }
}

/**
 * From what age a pupil may read their own health card and incidents
 * (self-read.ts). Blank means never. The range is the library's; the
 * sentence for a value outside it names the range.
 */
export async function saveSelfReadAge(input: { age: string }): Promise<{ ok: boolean; error?: string; selfReadAge?: number | null }> {
  try {
    const ctx = await requireApiRole("ADMIN");
    const raw = typeof input?.age === "string" ? input.age.trim() : "";
    const t = await getT();
    if (raw !== "" && !/^\d+$/.test(raw)) return { ok: false, error: t("familyCare.selfReadNotWhole") };
    const age = raw === "" ? null : Number(raw);
    if (age !== null && (age < SELF_READ_AGE_RANGE.min || age > SELF_READ_AGE_RANGE.max)) return { ok: false, error: t("familyCare.selfReadOutOfRange", SELF_READ_AGE_RANGE) };
    const result = await setSelfReadAge(ctx, age);
    revalidatePath("/admin/settings");
    return { ok: true, selfReadAge: result.selfReadAge };
  } catch (error) {
    if (error instanceof AccessError) return { ok: false, error: (await getT())(error.key, error.vars) };
    console.error("[saveSelfReadAge]", error);
    return { ok: false, error: (await getT())("common.tryAgain") };
  }
}
