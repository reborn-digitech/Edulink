import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { ROLE_META, type Role } from "@/lib/constants";
import { getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { postChoices } from "@/lib/staff-posts";
import { requireRole } from "@/lib/tenancy";
import { PostForm } from "../post-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("posts.add"), robots: { index: false, follow: false } };
}

/** A sanctioned post entered, or several like ones (26 Dec 2026): the office alone. */
export default async function NewPostPage() {
  const ctx = await requireRole("ADMIN");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const [t, choices] = await Promise.all([getT(), postChoices(ctx)]);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={t("posts.add")} description={t("posts.addIntro")} back={{ href: "/admin/posts", label: t("posts.back") }} />
      <Card>
        <CardBody className="pt-5">
          <PostForm today={choices.today} departments={choices.departments} people={choices.people.map((p) => ({ ...p, role: t(ROLE_META[p.role as Role].labelKey) }))} />
        </CardBody>
      </Card>
    </div>
  );
}
