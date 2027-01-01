"use client";

import { useState } from "react";
import { POST_CATEGORIES, POST_DESIGNATIONS, POST_FUNDINGS, POST_KINDS, POST_STAFF_GROUPS, VACANT_REASONS } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import type { PostFacts } from "@/lib/staff-posts";
import { savePostAction } from "./actions";

export type Person = { id: string; name: string; role: string };
type Props = { post?: PostFacts; departments: { id: string; name: string }[]; people: Person[]; today: string };

/** A post entered, or its facts put right. Who holds a post that is on the register is changed on its own page. */
export function PostForm(props: Props) {
  return (
    <ActionForm action={savePostAction} className="grid gap-4 sm:grid-cols-2">
      <PostFields {...props} />
    </ActionForm>
  );
}

function PostFields({ post, departments, people, today }: Props) {
  const t = useT();
  const options = (group: string, codes: readonly string[]) => codes.map((c) => <option key={c} value={c}>{t(`posts.${group}.${c}` as TranslationKey)}</option>);
  const [kind, setKind] = useState(post?.staffKind ?? "TEACHING");
  const [holding, setHolding] = useState("VACANT");
  const teaching = kind === "TEACHING";
  return (
    <>
      {post ? <input type="hidden" name="postId" value={post.id} /> : null}
      {post ? <input type="hidden" name="version" value={post.version} /> : null}
      <SelectField name="staffKind" required label={t("posts.fieldKind")} value={kind} onChange={(e) => setKind(e.target.value)}>
        {options("kind", POST_KINDS)}
      </SelectField>
      {teaching ? (
        <SelectField name="designation" required label={t("posts.fieldDesignation")} defaultValue={post?.staffKind === "TEACHING" ? post.designation : "ASSISTANT_PROFESSOR"}>
          {POST_DESIGNATIONS.map((d) => <option key={d} value={d}>{t(`iqac.designation.${d}` as TranslationKey)}</option>)}
        </SelectField>
      ) : (
        <TextField name="otherName" required maxLength={120} label={t("posts.fieldOtherName")} hint={t("posts.fieldOtherNameHint")} defaultValue={post?.staffKind === "OTHER" ? post.designation : ""} />
      )}
      <TextField name="code" required maxLength={40} label={t("posts.fieldCode")} hint={t("posts.fieldCodeHint")} defaultValue={post?.code ?? ""} />
      {teaching ? null : (
        <SelectField name="staffGroup" label={t("posts.fieldGroup")} hint={t("posts.fieldGroupHint")} defaultValue={post?.staffGroup ?? ""}>
          <option value="">{t("posts.notOnRecord")}</option>
          {options("staffGroup", POST_STAFF_GROUPS)}
        </SelectField>
      )}
      <SelectField name="departmentId" label={t("posts.fieldDepartment")} defaultValue={post?.departmentId ?? ""}>
        <option value="">{t("posts.notOnRecord")}</option>
        {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </SelectField>
      <TextField name="subject" maxLength={120} label={t("posts.fieldSubject")} defaultValue={post?.subject ?? ""} />
      <SelectField name="category" label={t("posts.fieldCategory")} hint={t("posts.fieldCategoryHint")} defaultValue={post?.category ?? ""}>
        <option value="">{t("posts.notOnRecord")}</option>
        {options("category", POST_CATEGORIES)}
      </SelectField>
      <SelectField name="funding" label={t("posts.fieldFunding")} defaultValue={post?.funding ?? ""}>
        <option value="">{t("posts.notOnRecord")}</option>
        {options("funding", POST_FUNDINGS)}
      </SelectField>
      <TextField name="orderNumber" maxLength={120} label={t("posts.fieldOrderNumber")} defaultValue={post?.orderNumber ?? ""} />
      <DateField name="orderDay" max={today} label={t("posts.fieldOrderDay")} hint={t("posts.fieldOrderDayHint")} defaultValue={post?.orderDay ?? ""} />
      {post ? (
        post.held ? null : <DateField name="abolishedOn" max={today} label={t("posts.fieldAbolishedOn")} hint={t("posts.fieldAbolishedHint")} defaultValue={post.abolishedOn ?? ""} />
      ) : (
        <>
          <SelectField name="holding" required label={t("posts.fieldState")} value={holding} onChange={(e) => setHolding(e.target.value)}>
            {options("state", ["VACANT", "HELD"])}
          </SelectField>
          {holding === "HELD" ? (
            <>
              <HolderField people={people} />
              <DateField name="heldSince" max={today} label={t("posts.fieldHeldSince")} />
            </>
          ) : (
            <>
              <DateField name="vacantSince" max={today} label={t("posts.fieldVacantSince")} />
              <SelectField name="vacantReason" label={t("posts.fieldReason")}>
                <option value="">{t("posts.notOnRecord")}</option>
                {options("vacantReason", VACANT_REASONS)}
              </SelectField>
              <TextField name="count" type="number" min={1} max={60} step={1} required label={t("posts.fieldCount")} hint={t("posts.fieldCountHint")} defaultValue={1} />
            </>
          )}
        </>
      )}
      <div className="sm:col-span-2">
        <Button type="submit">{t("posts.save")}</Button>
      </div>
    </>
  );
}

/** Whoever is on the staff and holds no post; `role` comes in the reader's words. */
export function HolderField({ people }: { people: Person[] }) {
  const t = useT();
  return (
    <SelectField name="membershipId" required label={t("posts.fieldHolder")} hint={t("posts.fieldHolderHint")}>
      <option value="">{t("posts.choose")}</option>
      {people.map((p) => <option key={p.id} value={p.id}>{`${p.name} (${p.role})`}</option>)}
    </SelectField>
  );
}
