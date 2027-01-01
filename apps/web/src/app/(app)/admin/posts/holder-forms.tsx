import { VACANT_REASONS, type StaffPostOne } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField } from "@/components/ui/field";
import type { Translate } from "@/lib/i18n/dictionary";
import { holderAction, removePostAction } from "./actions";
import { HolderField, type Person } from "./post-form";
import { word } from "./words";

/** What the office may do with a post's holder, by whether somebody holds it, and the removal of an entry nobody has used. */
export function HolderForms({ t, post, people, today }: { t: Translate; post: StaffPostOne; people: Person[]; today: string }) {
  const held = post.state === "HELD";
  const last = post.holdersBefore.at(-1);
  // A form drawn again after a write starts from what now stands.
  const step = (name: string) => (
    <>
      <input type="hidden" name="postId" value={post.id} />
      <input type="hidden" name="version" value={post.version} />
      <input type="hidden" name="step" value={name} />
    </>
  );
  const reasons = VACANT_REASONS.filter((r) => r !== "NEW_POST" || (!held && !last)).map((r) => <option key={r} value={r}>{word(t, "vacantReason", r)}</option>);
  return (
    <>
      {post.state === "ABOLISHED" ? null : held ? (
        <Card>
          <CardHeader title={t("posts.vacateTitle")} description={t("posts.vacateBody")} />
          <CardBody>
            <ActionForm key={`vacate-${post.version}`} action={holderAction} className="grid gap-4 sm:grid-cols-2">
              {step("VACATE")}
              <DateField name="until" required max={today} label={t("posts.fieldLastDay")} />
              <SelectField name="reason" required label={t("posts.fieldReason")}>
                <option value="">{t("posts.choose")}</option>
                {reasons}
              </SelectField>
              <div className="sm:col-span-2">
                <Button type="submit">{t("posts.vacateButton")}</Button>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardHeader title={t("posts.fillTitle")} />
          <CardBody>
            <ActionForm key={`fill-${post.version}`} action={holderAction} className="grid gap-4 sm:grid-cols-2">
              {step("FILL")}
              <HolderField people={people} />
              <DateField name="since" required={!!last} max={today} label={t("posts.fieldHeldSince")} />
              <div className="sm:col-span-2">
                <Button type="submit">{t("posts.fillButton")}</Button>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      )}
      {post.state === "ABOLISHED" ? null : (
        <Card>
          <CardHeader title={t(held ? "posts.correctHeldTitle" : "posts.correctVacantTitle")} />
          <CardBody>
            <ActionForm key={`correct-${post.version}`} action={holderAction} className="grid gap-4 sm:grid-cols-2">
              {step("CORRECT")}
              <DateField name="since" required={!!last} label={t(held ? "posts.fieldHeldSince" : "posts.fieldVacantSince")} defaultValue={(held ? post.heldSince : post.vacantSince) ?? ""} />
              {held ? null : (
                <SelectField name="reason" label={t("posts.fieldReason")} defaultValue={post.vacantReason ?? ""}>
                  <option value="">{t("posts.notOnRecord")}</option>
                  {reasons}
                </SelectField>
              )}
              <div className="sm:col-span-2">
                <Button type="submit" variant="secondary">{t("posts.correctButton")}</Button>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      )}
      {post.state !== "ABOLISHED" && (held || last) ? (
        <Card>
          <CardHeader title={t(held ? "posts.takeBackHeldTitle" : "posts.takeBackVacantTitle")} description={held ? t("posts.takeBackHeldBody") : t("posts.takeBackVacantBody", { name: last!.name })} />
          <CardBody>
            <ActionForm key={`back-${post.version}`} action={holderAction}>
              {step("TAKE_BACK")}
              <ConfirmSubmit variant="secondary" size="sm" confirm={t("posts.takeBackConfirm")}>{t("posts.takeBackButton")}</ConfirmSubmit>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
      {post.canRemove ? (
        <Card>
          <CardHeader title={t("posts.removeTitle")} description={t("posts.removeBody")} />
          <CardBody>
            <form action={removePostAction}>
              <input type="hidden" name="postId" value={post.id} />
              <input type="hidden" name="version" value={post.version} />
              <ConfirmSubmit variant="danger" size="sm" confirm={t("posts.removeConfirm")}>{t("posts.removeButton")}</ConfirmSubmit>
            </form>
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
