import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { AccessError } from "@/lib/access-error";
import { getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { postChoices, postFacts } from "@/lib/staff-posts";
import { requireRole } from "@/lib/tenancy";
import { PostForm } from "../../post-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("posts.editTitle"), robots: { index: false, follow: false } };
}

/** A post's facts put right (26 Dec 2026). Its category is here, so nobody who holds it is named. */
export default async function EditPostPage({ params }: { params: Promise<{ postId: string }> }) {
  const ctx = await requireRole("ADMIN");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const { postId } = await params;
  const [t, choices, post] = await Promise.all([
    getT(),
    postChoices(ctx),
    postFacts(ctx, postId).catch((error: unknown) => {
      if (error instanceof AccessError && error.code === "NOT_FOUND") return null;
      throw error;
    }),
  ]);
  if (!post) notFound();
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={t("posts.editTitle")} description={t("posts.editBody")} back={{ href: `/admin/posts/${post.id}`, label: post.code }} />
      <Card>
        <CardBody className="pt-5">
          <PostForm key={post.version} post={post} today={choices.today} departments={choices.departments} people={[]} />
        </CardBody>
      </Card>
    </div>
  );
}
